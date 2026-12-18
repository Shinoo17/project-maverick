/*
Line of sight over Sea & Islands: whether the straight line between two points in the air
passes clear of every island, ridge and karst. Sensors use it (src/game/combat/sight.ts), so a
jet behind a karst cannot be painted, locked or tracked by a seeker.

The solid it tests is the one the aircraft crash into (islandElevation): the terrain lattice
and the baked karst columns, arches and overhangs included, so a target under Moon Gate's
arch is seen through the opening and one behind its pillar is not. Buildings are left out.

Most lines never come near the ground. The test skips anything above `skyline`, clips the line
to the islands' square, and walks it a cell at a time against a coarse ceiling (the highest
solid within one cell, dilated by one cell, built on demand). Only stretches lower than their
ceiling are sampled finely, every `fineStep` metres.
*/
import shapes from './andaman.json'
import { gridStep, islandElevation, islandVertex, shoreLimit } from './archipelago'
import { outcrops } from './karsts'

/** Metres. Above every summit (1184 m) and karst top (842 m). Tested in islands.test.ts. */
export const skyline = 1250
/** Ceiling cell side: twelve terrain lattice steps. */
const cell = 12 * gridStep
/** Fine sample spacing along a line, in metres. Narrower solids than this can be missed. */
export const fineStep = 15

const cells = Math.ceil(2 * shoreLimit / cell)
const cellOf = (v: number) => Math.min(cells - 1, Math.max(0, Math.floor((v + shoreLimit) / cell)))

// Each karst's highest point over every cell its footprint touches.
const rockTops = new Float32Array(cells * cells)
for (const rock of outcrops) {
  const top = shapes[rock.id].height * rock.scale
  for (let i = cellOf(rock.x - rock.dx); i <= cellOf(rock.x + rock.dx); i++) {
    for (let j = cellOf(rock.z - rock.dz); j <= cellOf(rock.z + rock.dz); j++) {
      rockTops[i * cells + j] = Math.max(rockTops[i * cells + j], top)
    }
  }
}

const own = new Float32Array(cells * cells).fill(NaN)
/** The highest solid in cell (i, j): its lattice vertices bound the triangles between them. */
function cellTop(i: number, j: number) {
  const k = i * cells + j
  if (Number.isNaN(own[k])) {
    let top = rockTops[k]
    const x0 = -shoreLimit + i * cell, z0 = -shoreLimit + j * cell
    for (let x = x0; x <= x0 + cell; x += gridStep) for (let z = z0; z <= z0 + cell; z += gridStep) {
      top = Math.max(top, islandVertex(x, z).height)
    }
    own[k] = top
  }
  return own[k]
}

const ceilings = new Float32Array(cells * cells).fill(NaN)
/** The highest solid within one cell of cell (i, j). */
function ceiling(i: number, j: number) {
  const k = i * cells + j
  if (Number.isNaN(ceilings[k])) {
    let top = 0
    for (let a = Math.max(0, i - 1); a <= Math.min(cells - 1, i + 1); a++) {
      for (let b = Math.max(0, j - 1); b <= Math.min(cells - 1, j + 1); b++) top = Math.max(top, cellTop(a, b))
    }
    ceilings[k] = top
  }
  return ceilings[k]
}

/** Clips the share [t0, t1] of a line to `lo <= p + t·d <= hi` (one axis). Null when it misses. */
function clip(p: number, d: number, lo: number, hi: number, t0: number, t1: number): [number, number] | null {
  if (Math.abs(d) < 1e-9) return p < lo || p > hi ? null : [t0, t1]
  let a = (lo - p) / d, b = (hi - p) / d
  if (a > b) [a, b] = [b, a]
  t0 = Math.max(t0, a); t1 = Math.min(t1, b)
  return t0 <= t1 ? [t0, t1] : null
}

/** True when nothing solid of the islands lies on the straight line from a to b. */
export function islandSightClear(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  if (ay > skyline && by > skyline) return true
  const dx = bx - ax, dy = by - ay, dz = bz - az
  let span: [number, number] | null = [0, 1]
  // Only the part below the skyline, and inside the square where land can be.
  span = clip(ay, dy, -Infinity, skyline, span[0], span[1])
  if (span) span = clip(ax, dx, -shoreLimit, shoreLimit, span[0], span[1])
  if (span) span = clip(az, dz, -shoreLimit, shoreLimit, span[0], span[1])
  if (!span) return true
  const length = Math.hypot(dx, dy, dz) * (span[1] - span[0])
  if (length < 1e-6) return true
  const coarse = Math.ceil(length / cell)
  for (let k = 0; k < coarse; k++) {
    const t0 = span[0] + (span[1] - span[0]) * k / coarse, t1 = span[0] + (span[1] - span[0]) * (k + 1) / coarse
    const x0 = ax + dx * t0, z0 = az + dz * t0
    // Every point of this stretch lies within one cell of its start.
    if (Math.min(ay + dy * t0, ay + dy * t1) > ceiling(cellOf(x0), cellOf(z0))) continue
    const fine = Math.max(1, Math.ceil(length / coarse / fineStep))
    for (let m = 0; m <= fine; m++) {
      const t = t0 + (t1 - t0) * m / fine
      const y = ay + dy * t
      if (y <= islandElevation(ax + dx * t, az + dz * t, y)) return false
    }
  }
  return true
}
