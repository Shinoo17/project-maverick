/*
Alpine Island's world: the ground, the water, and everything built on it. The ground is an image file
(public/alpine-island/height.png), so it is loaded before the flight is built (FlightScene waits for it);
after that every reader calls the plain functions below. Trees have no collision.

The picture is read by the simulation, the renderer and scripts/alpine-island/, so the jet hits the
ground that is drawn, and an edited picture changes both.

1 unit = 1 m, y is altitude, the sea is at 0 and the mountain lake at 330.
*/
import { Vector3 } from 'three'
import { islandDish, islandGrid, islandHarbour, islandLake, islandRoads, islandRunway, islandVillage } from './islandLayout'
import { DISH, buildBase, buildDish, dishBack, dishFace, dishPose, type IslandPart, type IslandSolid } from './islandStructures'

/** Flight area, metres from the middle to each side: the island (11 km) and open sea to come in over. */
export const islandHalfWidth = 16_000
/** Above the summit (3173 m) and every mast. */
export const islandSkyline = 3250
/** The start: over the sea in the south, looking across the harbour and the runway to the peak. */
export const islandApproach = { x: 3300, y: 900, z: 11_600, heading: { x: -.3179, z: -.9481 } }

export interface IslandWorld {
  /** `islandGrid.size` squared ground heights, north-west corner first, below 0 under the sea. */
  heights: Float32Array
  base: IslandPart
  dish: ReturnType<typeof buildDish>
}

let world: IslandWorld | null = null
let loading: Promise<IslandWorld> | null = null

/** The decoded map; fetched once and kept. A failed load is forgotten, so Retry asks again. */
export function loadIsland(): Promise<IslandWorld> {
  loading ??= fetch(`${import.meta.env.BASE_URL}alpine-island/height.png`).then(async response => {
    if (!response.ok) throw new Error(`Alpine Island terrain: HTTP ${response.status}`)
    return installIsland(new Uint8Array(await response.arrayBuffer()))
  }).catch(error => { loading = null; throw error })
  return loading
}

/** Decodes the picture's bytes and makes them the map every query reads (tests call it directly). */
export async function installIsland(png: Uint8Array<ArrayBuffer>): Promise<IslandWorld> {
  const heights = await decodeHeights(png)
  buildCeilings(heights)
  const { x, z, angle, height: elev } = islandRunway
  const base = buildBase({ runway: { x, z, angle, elev }, village: islandVillage, harbour: islandHarbour, roads: islandRoads }, (x, z) => surface(heights, x, z))
  const dish = buildDish()
  buildCells(base.solids)
  world = { heights, base, dish }
  // Whoever asks later gets this one.
  loading ??= Promise.resolve(world)
  return world
}

function ready() {
  if (!world) throw new Error('Alpine Island: loadIsland() must finish before a flight on this map')
  return world
}

/* ---------- The ground ---------- */

const { size: N, cell: CELL, half: HALF } = islandGrid

/** A 16-bit grey PNG, read without a canvas, which would cut it to 8 bits. Metres = value / 16 - 128. */
export async function decodeHeights(png: Uint8Array<ArrayBuffer>) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength), packed: Uint8Array<ArrayBuffer>[] = []
  for (let at = 8; at < png.byteLength;) {
    const length = view.getUint32(at), type = view.getUint32(at + 4)
    if (type === 0x49484452 && (view.getUint32(at + 8) !== N || view.getUint32(at + 12) !== N || view.getUint8(at + 16) !== 16 || view.getUint8(at + 17) !== 0)) throw new Error(`height.png must be ${N} x ${N}, 16-bit grey`)
    if (type === 0x49444154) packed.push(png.subarray(at + 8, at + 8 + length))
    at += length + 12
  }
  const raw = new Uint8Array(await new Response(new Blob(packed).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer())
  const stride = N * 2, out = new Float32Array(N * N)
  let above = new Uint8Array(stride), row = new Uint8Array(stride)
  for (let y = 0, p = 0; y < N; y++) {
    const filter = raw[p++]
    for (let x = 0; x < stride; x++, p++) {
      const a = x > 1 ? row[x - 2] : 0, b = above[x], c = x > 1 ? above[x - 2] : 0
      let guess = 0
      if (filter === 1) guess = a
      else if (filter === 2) guess = b
      else if (filter === 3) guess = a + b >> 1
      else if (filter === 4) {
        const e = a + b - c, pa = Math.abs(e - a), pb = Math.abs(e - b), pc = Math.abs(e - c)
        guess = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      row[x] = raw[p] + guess
    }
    for (let x = 0; x < N; x++) out[y * N + x] = (row[x * 2] << 8 | row[x * 2 + 1]) / 16 - 128
    ;[above, row] = [row, above]
  }
  return out
}

function groundOf(heights: Float32Array, x: number, z: number) {
  const u = Math.min(N - 1.001, Math.max(0, (x + HALF) / CELL)), v = Math.min(N - 1.001, Math.max(0, (z + HALF) / CELL))
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * N + i
  return (heights[k] * (1 - a) + heights[k + 1] * a) * (1 - b) + (heights[k + N] * (1 - a) + heights[k + N + 1] * a) * b
}
/** The level of the water that would stand at a place: the lake's inside its ellipse, else the sea's. */
export function islandLevel(x: number, z: number) {
  const a = (x - islandLake.x) / islandLake.rx, b = (z - islandLake.z) / islandLake.rz
  return a * a + b * b < 1 ? islandLake.level : 0
}
const surface = (heights: Float32Array, x: number, z: number) => Math.max(groundOf(heights, x, z), islandLevel(x, z))

/** Bare ground, under water too. The sea bed goes on level past the edge of the picture. */
export function islandGround(x: number, z: number) { return groundOf(ready().heights, x, z) }
/** Ground height, water at its surface. */
export function islandElevation(x: number, z: number) { return surface(ready().heights, x, z) }
/** Height of the water surface at a place, or null on land. */
export function islandWater(x: number, z: number) {
  const level = islandLevel(x, z)
  return islandGround(x, z) < level ? level : null
}
/** Metres of water, 0 on land. */
export function islandDepth(x: number, z: number) { return Math.max(0, islandLevel(x, z) - islandGround(x, z)) }
export const onIslandLake = (x: number, z: number) => islandWater(x, z) === islandLake.level

/** The level the moving waves around the camera are drawn at: the lake's near it, else the sea's. */
export function islandWaterNear(x: number, z: number) {
  return ((x - islandLake.x) / islandLake.rx) ** 2 + ((z - islandLake.z) / islandLake.rz) ** 2 < 1.5 ? islandLake.level : 0
}

/** Highest ground within `radius` metres: where a drone or a bot can be put without starting in a hillside. */
export function islandCrest(x: number, z: number, radius: number) {
  let top = 0
  for (let i = -radius; i <= radius; i += 100) for (let j = -radius; j <= radius; j += 100) {
    if (Math.hypot(i, j) <= radius) top = Math.max(top, islandElevation(x + i, z + j))
  }
  return top
}

/* ---------- Line of sight ---------- */

// The highest ground in each square of 16 cells and in the eight around it, so any point is at least
// one square away from ground that the number leaves out.
const SQUARE = 16 * CELL, squares = N / 16
const ceilings = new Float32Array(squares * squares)
function buildCeilings(heights: Float32Array) {
  const own = new Float32Array(squares * squares)
  for (let j = 0; j < squares; j++) for (let i = 0; i < squares; i++) {
    let top = 0
    for (let y = j * 16; y <= Math.min(N - 1, j * 16 + 16); y++) for (let x = i * 16; x <= Math.min(N - 1, i * 16 + 16); x++) top = Math.max(top, heights[y * N + x])
    own[j * squares + i] = Math.max(top, islandLevel((i + .5) * SQUARE - HALF, (j + .5) * SQUARE - HALF))
  }
  for (let j = 0; j < squares; j++) for (let i = 0; i < squares; i++) {
    let top = 0
    for (let b = Math.max(0, j - 1); b <= Math.min(squares - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(squares - 1, i + 1); a++) top = Math.max(top, own[b * squares + a])
    ceilings[j * squares + i] = top
  }
}

/**
True when no ground lies on the straight line from a to b. Sensors use it (game/combat/sight.ts), so
a jet behind a ridge cannot be painted, locked or tracked. Buildings and the dish are left out.
*/
export function islandSightClear(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  if (ay > islandSkyline && by > islandSkyline) return true
  const { heights } = ready(), dx = bx - ax, dy = by - ay, dz = bz - az, length = Math.hypot(dx, dy, dz)
  if (length < 1e-6) return true
  for (let s = 0; s <= length;) {
    const t = s / length, x = ax + dx * t, y = ay + dy * t, z = az + dz * t
    const i = Math.floor((x + HALF) / SQUARE), j = Math.floor((z + HALF) / SQUARE)
    const ceiling = i < 0 || j < 0 || i >= squares || j >= squares ? 0 : ceilings[j * squares + i]
    if (Math.min(y, y + dy / length * SQUARE) > ceiling) { s += SQUARE; continue }
    const over = y - surface(heights, x, z)
    if (over < 0) return false
    // Far over the ground the next steps cannot meet it: no slope here rises 3 m a metre for long.
    s += Math.max(CELL, over * .3)
  }
  return true
}

/* ---------- Buildings and the dish ---------- */

const REACH = 512, side = 2 * HALF / REACH
/** The base's solids by square of the map, each square with its highest point. */
let cells = new Map<number, { top: number; solids: IslandSolid[] }>()
function buildCells(solids: readonly IslandSolid[]) {
  cells = new Map()
  for (const solid of solids) {
    const [x0, z0, x1, z1, top] = extent(solid)
    // A little wide, so a query's margin never needs the neighbour.
    const at = (v: number) => Math.min(side - 1, Math.max(0, Math.floor((v + HALF) / REACH)))
    for (let j = at(z0 - 12); j <= at(z1 + 12); j++) for (let i = at(x0 - 12); i <= at(x1 + 12); i++) {
      const cell = cells.get(j * side + i) ?? { top: -Infinity, solids: [] }
      cell.top = Math.max(cell.top, top); cell.solids.push(solid)
      cells.set(j * side + i, cell)
    }
  }
}
function extent(solid: IslandSolid): [x0: number, z0: number, x1: number, z1: number, top: number] {
  if (solid.t === 'rod') {
    const { ax, ay, az, bx, by, bz, r } = solid
    return [Math.min(ax, bx) - r, Math.min(az, bz) - r, Math.max(ax, bx) + r, Math.max(az, bz) + r, Math.max(ay, by) + r]
  }
  const { x, y, z } = solid, r = solid.t === 'box' ? Math.hypot(solid.w, solid.d) : solid.r
  return [x - r, z - r, x + r, z + r, y + (solid.t === 'ball' ? r : solid.h)]
}

/** Whether a solid lies within `margin` of a point of its own frame. */
function touches(solid: IslandSolid, x: number, y: number, z: number, margin: number) {
  if (solid.t === 'rod') {
    const { ax, ay, az } = solid, bx = solid.bx - ax, by = solid.by - ay, bz = solid.bz - az, px = x - ax, py = y - ay, pz = z - az
    const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)))
    return Math.hypot(px - bx * t, py - by * t, pz - bz * t) <= solid.r + margin
  }
  const dx = x - solid.x, dy = y - solid.y, dz = z - solid.z
  if (solid.t === 'ball') return Math.hypot(dx, dy, dz) <= solid.r + margin
  const up = Math.max(-dy, 0, dy - solid.h)
  if (up > margin) return false
  if (solid.t === 'cylinder') return Math.hypot(Math.max(0, Math.hypot(dx, dz) - solid.r), up) <= margin
  const u = solid.cos * dx - solid.sin * dz, v = solid.sin * dx + solid.cos * dz
  return Math.hypot(Math.max(0, Math.abs(u) - solid.w), up, Math.max(0, Math.abs(v) - solid.d)) <= margin
}

let dishNow = dishPose(0)
/** Points the giant dish where it stands `seconds` into the flight. The simulation calls it every step. */
export function turnIslandDish(seconds: number) { dishNow = dishPose(seconds) }

const dishReach = 1.35 * islandDish.radius, local = new Vector3(), X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0)
/** The reflector is a thin bowl on a deep truss: one can fly under it, between its legs. */
function hitsDish(x: number, y: number, z: number, margin: number) {
  const { x: cx, z: cz, height } = islandDish
  if (y > height + DISH.scale * DISH.axis + dishReach + margin || Math.hypot(x - cx, z - cz) > dishReach + 90 + margin) return false
  const { ground, alidade, reflector } = ready().dish, m = margin / DISH.scale
  const p = local.set(x - cx, y - height, z - cz).divideScalar(DISH.scale)
  if (ground.solids.some(solid => touches(solid, p.x, p.y, p.z, m))) return true
  p.applyAxisAngle(Y, -dishNow.azimuth)
  if (alidade.solids.some(solid => touches(solid, p.x, p.y, p.z, m))) return true
  p.y -= DISH.axis
  p.applyAxisAngle(X, dishNow.elevation - Math.PI / 2)
  const r = Math.hypot(p.x, p.z)
  if (r < DISH.radius + 2 + m && p.y > dishBack(r) - m && p.y < dishFace(r) + 2 + m) return true
  return reflector.solids.some(solid => touches(solid, p.x, p.y, p.z, m))
}

/** True within `margin` metres of a building, a parked aircraft, a ship or the dish. */
export function hitsIslandStructure(x: number, y: number, z: number, margin = 3) {
  if (y > islandSkyline) return false
  const i = Math.floor((x + HALF) / REACH), j = Math.floor((z + HALF) / REACH)
  if (i < 0 || j < 0 || i >= side || j >= side) return false
  const cell = cells.get(j * side + i)
  if (cell && y <= cell.top + margin && cell.solids.some(solid => touches(solid, x, y, z, margin))) return true
  return hitsDish(x, y, z, margin)
}

/** True within `margin` metres of the ground, the water or anything built. */
export function hitsIsland(x: number, y: number, z: number, margin = 3) {
  if (y > islandSkyline + margin) return false
  return y - margin <= islandElevation(x, z) || hitsIslandStructure(x, y, z, margin)
}
