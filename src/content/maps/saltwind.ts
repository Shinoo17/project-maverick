import { CANYON, centreZ, floorRadius, hitsRock, mesaTop, mouthArc, mouthDistance, ROCK_MARGIN, terrainHeight, tunnelAt } from './canyon'
import { fbm, noise } from './terrainNoise'
import type { AirfieldSurface } from '../../game/arcadeCore/landing'

// Metres, +x down the runway. The last tiles are entirely sea. No flight boundary.
export const CELL = 128
export const TILE = CELL * 32
export const region = { west: -6 * TILE, east: 8 * TILE, north: -5 * TILE, south: 5 * TILE }
/** Ellipse around the mainland, centred on z = 0. The open sea lies outside it. */
export const coastline = { x: 3000, rx: 22500, rz: 15100 }
export const solar = { x: 1350, z: -1200, height: 154 }
export const hangars = [380, 550, 720]
/**
 * The airfield's runway: 1,400 × 65 m along +X at ground level, centred on (600, 0) (drawn in
 * range/shaders.ts airfield()). The field is the playa it sits on: the grass verge across, and
 * 500 m of flat salt past each end as overrun. The takeoff starts 60 m in from the west end,
 * rolling east toward the canyon; the hangars and the tower stand on the field (hitsRangeStructure).
 */
export const airfieldSurface: AirfieldSurface = {
  height: 0,
  runway: { x0: -100, x1: 1300, z0: -32.5, z1: 32.5 },
  field: { x0: -600, x1: 1800, z0: -236, z1: 236 },
  start: { x: -40, z: 0, headingDeg: 90 },
}
export const turbines = Array.from({ length: 11 }, (_, i) => ({
  x: 1300 + 490 * i, z: 3510 + 490 * Math.cos(i * .64), height: 99 + i % 3 * 6,
}))

function ramp(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export { mouthArc }

// A signed distance proxy in metres. The shore shader adds small-scale breakup.
// The central lake drains to the west, the gorge opens into a delta to the east.
function sample(x: number, z: number) {
  const broad = fbm(x / 4300 + 63, z / 4300 + 14)
  const detail = fbm(x / 930, z / 930)
  const coast = (1 - Math.hypot((x - coastline.x) / coastline.rx, z / coastline.rz)) * 15500 + 5500 * (broad - .5) + 800 * (detail - .5)
  const islands = Math.min(coast + 3900, -coast - 680, (fbm(x / 2650, z / 2300 + 17) - .585) * 5500)
  const edge = Math.min(x - region.west, region.east - x, z - region.north, region.south - z)
  const lake = (Math.hypot((x - 120) / 2440, (z + 3190) / 2830) - 1) * 2600 + (detail - .5) * 590
  const isle = 496 - Math.hypot(x - solar.x, z - solar.z) + (detail - .5) * 125
  const river = Math.abs(z + 3280 + 1340 * Math.sin(x / 2460) + 320 * Math.sin(x / 620))
  const inlet = Math.max(x + 620, river - 178 - 470 * ramp(4500, 17000, -x))
  const delta = Math.hypot(x - 25300, (z + 570) * 1.32) - 2750 + 1050 * (detail - .5)
  // Saltwind Lake receives the canyon river around the east of the solar island.
  // A second basin at the opposite end gives the fast course a water finish.
  const basin = Math.hypot(x - 23200, (z + 310) * 1.26) - 1680 + 470 * (detail - .5)
  // A quarter circle gives a wide bank into the lake, including the
  // near-vertical tangent where the river can't be described by z(x).
  const mouth = Math.max(1520 - x, x - 3710, -2220 - z,
    mouthDistance(x, z)
      - 132 - 69 * ramp(0, 1250, -z) + 67 * (detail - .5))
  const shore = Math.min(Math.max(coast, islands), edge - 700, Math.max(lake, isle), inlet, delta, basin, mouth)
  const wet = ramp(600, 4000, Math.abs(z)) + ramp(0, 4800, -x)
  const green = Math.min(1, .14 + .58 * wet + .65 * (broad - .5) + .51 * (1 - ramp(40, 900, shore)))
  // A broad, flat approach for the three courses and an uninterrupted canyon floor.
  const valley = Math.max(Math.abs(z) - 2640, -x - 3100, Math.min(x - 21500, Math.abs(z) - 1320))
  const rise = ramp(0, 3150, valley) * ramp(240, 1350, shore)
  const ridge = 1 - Math.abs(fbm(x / 3180 + 7, z / 2830) * 2 - 1)
  const highlands = ramp(4300, 9200, Math.hypot(x * .83, z)) * ramp(1800, 5500, Math.abs(z) + Math.max(0, -x))
  const relief = (60 + 390 * detail + highlands * (300 + 1820 * broad)) * (.16 + .84 * ridge ** 3)
  return { height: rise * relief, shore, green }
}

// Lazy deterministic lattice. The headless game only computes the few cells it actually visits.
// The renderer reads the same Float32 heights, including the same diagonal in each grid square.
const stride = (region.east - region.west) / CELL + 1
const count = stride * ((region.south - region.north) / CELL + 1)
const heights = new Float32Array(count).fill(NaN)
const shores = new Float32Array(count)
const greenery = new Float32Array(count)
function lattice(x: number, z: number) {
  const i = ((z - region.north) * stride + x - region.west) / CELL
  if (Number.isNaN(heights[i])) {
    const s = sample(x, z)
    heights[i] = s.height
    shores[i] = s.shore
    greenery[i] = s.green
  }
  return i
}

export function landscape(x: number, z: number) {
  if (x < region.west || x >= region.east || z < region.north || z >= region.south) {
    return { height: 0, shore: -3000, green: 0 }
  }
  const a = Math.floor(x / CELL) * CELL, b = Math.floor(z / CELL) * CELL
  const u = (x - a) / CELL, v = (z - b) / CELL
  const left = lattice(a, b + CELL), right = lattice(a + CELL, b)
  const lower = u + v <= 1
  const corner = lower ? lattice(a, b) : lattice(a + CELL, b + CELL)
  const mix = (data: Float32Array) => data[corner] + (data[right] - data[corner]) * (lower ? u : 1 - v)
    + (data[left] - data[corner]) * (lower ? v : 1 - u)
  return { height: mix(heights), shore: mix(shores), green: mix(greenery) }
}

export function rangeElevation(x: number, y: number, z: number) {
  if (y > CANYON.ceiling && tunnelAt(x, z)) return mesaTop(x, z) + 4
  return Math.max(terrainHeight(x, z), landscape(x, z).height)
}

export function hitsRange(x: number, y: number, z: number, margin = ROCK_MARGIN) {
  if (y > 2600) return false // upper bound on relief, including the 3 m margin
  if (hitsRock(x, y, z, margin)) return true
  if (y - margin <= landscape(x, z).height) return true
  return hitsRangeStructure(x, y, z, margin)
}

/** What stands on the range: the solar tower, the tower, the hangars, the wind turbines. Over the
 * airfield this alone is tested: there the ground is the landing gear's (arcadeCore/landing.ts). */
export function hitsRangeStructure(x: number, y: number, z: number, margin = ROCK_MARGIN) {
  const h = y - margin
  if (h <= solar.height && Math.hypot(x - solar.x, z - solar.z) <= 12) return true
  if (h <= 37 && Math.hypot(x - 960, z - 130) <= 10) return true
  if (h <= 24 && Math.abs(z - 178) <= 26 && hangars.some(at => Math.abs(x - at) <= 39)) return true
  if (z >= 2900 && z <= 4100) {
    for (const t of turbines) {
      if (Math.abs(x - t.x) > 58 || Math.abs(z - t.z) > 13) continue
      const dy = h - landscape(t.x, t.z).height
      if (Math.hypot(x - t.x, z - t.z) < 8 && dy <= t.height) return true
      if (Math.abs(z - t.z + 6) < 5 && Math.hypot(x - t.x, dy - t.height) < 55) return true
    }
  }
  return false
}

// Let the river loop past the end of the runway without cutting the island.
// The centre and width travel as vertex attributes, so the shore stays smooth
// even where a bend is narrower than a landscape cell.
export function riverCentre(x: number) {
  const dx = Math.max(0, mouthArc.x - Math.max(x, 3100))
  const bend = Math.sqrt(mouthArc.radius ** 2 - dx ** 2) - mouthArc.radius
  const ripple = 22 * Math.sin(x / 410) + 14 * (noise(x / 270, 22) - .5)
  return centreZ(x) + bend + ripple * ramp(3500, 4700, x)
}

export function riverWidth(x: number) {
  if (x < 3150 || x > 24100) return 0
  const bank = 114 + 32 * Math.sin(x / 625) + 27 * (noise(x / 550, 14) - .5)
  const width = Math.min(floorRadius(x) - 64, bank) + 50 * (1 - ramp(3650, 4050, x))
  return (width + 320 * ramp(20500, 22200, x)) * ramp(3150, 3650, x) * (1 - ramp(23100, 24100, x))
}
