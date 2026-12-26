/*
Worldsend Falls' world: the plateau with the upper river, the gorge and plain 1,800 m below, and the
cliffs between them. The ground is a 6.5 MB file, so it is loaded before the flight is built
(FlightScene waits for `loadFalls`); after that every reader calls the plain functions below. Trees
have no collision, and neither has falling water: a jet may fly through the curtain, to the rock behind.

Three routes: `shared` from above the clouds to the split over the upper river, then `gorge` (Route B,
down the second falls and through the narrow gorge) or `valley` (Route C, up the rapids to the lake).
*/
import data from './falls.json'
import { decodeFallsTerrain, lowerWater, lowSize, readGrid, RIM, topSize, type FallsField } from './fallsTerrain'

/** Flight area, metres from the centre to each side. */
export const fallsHalfWidth = 19_500
/** Above every summit. */
export const fallsSkyline = data.skyline
export const fallsRoutes = data.routes as unknown as Record<'shared' | 'gorge' | 'valley', readonly (readonly [x: number, y: number, z: number])[]>
/** Good places for radar stations, from the plan. Nothing stands there yet. */
export const fallsRadars = data.radars
/** The start: above the clouds south-west of the falls, looking down the shared route. `y` is altitude. */
export const fallsApproach = (() => {
  const from = fallsRoutes.shared[0], to = fallsRoutes.shared[8], run = Math.hypot(to[0] - from[0], to[2] - from[2])
  return { x: from[0], y: Math.round(from[1]), z: from[2], heading: { x: (to[0] - from[0]) / run, z: (to[2] - from[2]) / run } }
})()

/** Cells of the lookup from a place to the cliff columns near it. */
const CELL = 80, CELLS = Math.ceil(lowSize * 40 / CELL)
export interface FallsWorld extends FallsField {
  /** Column nearest to each cell of `CELL` metres, -1 far from the cliffs. */
  nearest: Int32Array
  /** Neighbours of each column along its edge. */
  next: Int32Array
  previous: Int32Array
}

let world: FallsWorld | null = null
let loading: Promise<FallsWorld> | null = null

/** The decoded map; fetched once and kept. A failed load is forgotten, so Retry asks again. */
export function loadFalls(): Promise<FallsWorld> {
  loading ??= fetch(`${import.meta.env.BASE_URL}falls/terrain.bin`).then(async response => {
    if (!response.ok) throw new Error(`Worldsend Falls terrain: HTTP ${response.status}`)
    return installFalls(new Uint8Array(await response.arrayBuffer()))
  }).catch(error => { loading = null; throw error })
  return loading
}

/** Decodes the file's bytes and makes them the map every query reads (tests call it directly). */
export async function installFalls(bytes: Uint8Array<ArrayBuffer>): Promise<FallsWorld> {
  const field = await decodeFallsTerrain(bytes), { rims } = field, count = rims.length / RIM.size
  const nearest = new Int32Array(CELLS * CELLS).fill(-1), near = new Float32Array(CELLS * CELLS).fill(Infinity)
  const next = new Int32Array(count), previous = new Int32Array(count)
  let first = 0
  for (const { columns, open } of field.loops) {
    for (let i = 0; i < columns; i++) {
      next[first + i] = i < columns - 1 ? first + i + 1 : open ? first + i : first
      previous[first + i] = i ? first + i - 1 : open ? first : first + columns - 1
    }
    first += columns
  }
  for (let c = 0; c < count; c++) {
    const x = rims[c * RIM.size], z = rims[c * RIM.size + 1], ci = Math.floor((x + lowSize * 20) / CELL), cj = Math.floor((z + lowSize * 20) / CELL)
    for (let j = Math.max(0, cj - 3); j <= Math.min(CELLS - 1, cj + 3); j++) for (let i = Math.max(0, ci - 3); i <= Math.min(CELLS - 1, ci + 3); i++) {
      const d = Math.hypot((i + .5) * CELL - lowSize * 20 - x, (j + .5) * CELL - lowSize * 20 - z), k = j * CELLS + i
      if (d < near[k]) { near[k] = d; nearest[k] = c }
    }
  }
  return world = { ...field, nearest, next, previous }
}

function ready() {
  if (!world) throw new Error('Worldsend Falls: loadFalls() must finish before a flight on this map')
  return world
}

/** Metres to the cliff edge: negative on the plateau, positive below it. */
export function fallsEdge(x: number, z: number) { return readGrid(ready().sd, lowSize, x, z) }

const topAt = (field: FallsWorld, x: number, z: number) => Math.max(readGrid(field.bed, topSize, x, z), levelAt(field, x, z))
const groundAt = (field: FallsWorld, x: number, z: number) => lowerWater + Math.max(0, readGrid(field.low, lowSize, x, z))
/** The upper water's surface; it runs on under dry ground. */
const levelAt = (field: FallsWorld, x: number, z: number) => readGrid(field.level, lowSize, x, z)

/** Ground height, water at its surface: the plateau, or the land below the cliffs. */
export function fallsElevation(x: number, z: number) {
  const field = ready()
  return readGrid(field.sd, lowSize, x, z) < 0 ? topAt(field, x, z) : groundAt(field, x, z)
}

/** Height of the water surface at a place, or null on land. The upper river falls with its bed. */
export function fallsWater(x: number, z: number) {
  const field = ready()
  if (readGrid(field.sd, lowSize, x, z) > 0) return readGrid(field.low, lowSize, x, z) < 0 ? lowerWater : null
  const level = levelAt(field, x, z)
  return readGrid(field.bed, topSize, x, z) < level ? level : null
}
/** Metres of water, 0 on land. */
export function fallsDepth(x: number, z: number) {
  const field = ready()
  if (readGrid(field.sd, lowSize, x, z) > 0) return Math.max(0, -readGrid(field.low, lowSize, x, z))
  return Math.max(0, levelAt(field, x, z) - readGrid(field.bed, topSize, x, z))
}
/** The level the moving waves around the camera are drawn at. */
export function fallsWaterNear(x: number, z: number) {
  const field = ready()
  return readGrid(field.sd, lowSize, x, z) > 0 ? lowerWater : levelAt(field, x, z)
}

/** How far the rock reaches out from the cliff edge at a place and height. */
function wallReach(field: FallsWorld, x: number, y: number, z: number) {
  const i = Math.floor((x + lowSize * 20) / CELL), j = Math.floor((z + lowSize * 20) / CELL)
  let c = i < 0 || j < 0 || i >= CELLS || j >= CELLS ? -1 : field.nearest[j * CELLS + i]
  if (c < 0) return null
  const { rims, walls, wallRows, next, previous } = field
  const away = (k: number) => Math.hypot(rims[k * RIM.size] - x, rims[k * RIM.size + 1] - z)
  // The cell's column is close; walk along the edge to the nearest one.
  for (let d = away(c), k = 0; k < 8; k++) {
    const a = next[c], b = previous[c], da = away(a), db = away(b)
    if (da >= d && db >= d) break
    if (da < db) { c = a; d = da } else { c = b; d = db }
  }
  const o = c * RIM.size, along = (x - rims[o]) * -rims[o + RIM.nz] + (z - rims[o + 1]) * rims[o + RIM.nx]
  const other = Math.abs(along) < .01 ? c : [next[c], previous[c]].find(k => ((rims[k * RIM.size] - rims[o]) * -rims[o + RIM.nz] + (rims[k * RIM.size + 1] - rims[o + 1]) * rims[o + RIM.nx]) * along > 0) ?? c
  const gap = other === c ? 1 : Math.hypot(rims[other * RIM.size] - rims[o], rims[other * RIM.size + 1] - rims[o + 1]), t = Math.min(1, Math.abs(along) / gap)
  const reach = (k: number) => {
    const crown = rims[k * RIM.size + RIM.crown], bottom = rims[k * RIM.size + RIM.bottom], f = Math.min(wallRows - 1.001, Math.max(0, (crown - 2 - y) / (crown - 2 - bottom) * (wallRows - 1))), row = Math.floor(f)
    return walls[k * wallRows + row] * (1 - f + row) + walls[k * wallRows + row + 1] * (f - row)
  }
  return { reach: reach(c) * (1 - t) + reach(other) * t, crown: rims[o + RIM.crown] * (1 - t) + rims[other * RIM.size + RIM.crown] * t }
}

/** True within `margin` metres of the ground, the water or a cliff. */
export function hitsFalls(x: number, y: number, z: number, margin = 3) {
  if (y > fallsSkyline + margin) return false
  const field = ready(), edge = readGrid(field.sd, lowSize, x, z)
  // The rock leans out up to 72 m, and behind the curtains it stands back up to 110 m.
  if (edge > 90 + margin) return y - margin <= groundAt(field, x, z)
  if (edge < -130 - margin) return y - margin <= topAt(field, x, z)
  if (y - margin <= groundAt(field, x, z)) return true
  const wall = wallReach(field, x, y, z)
  if (!wall) return edge < 0 && y - margin <= topAt(field, x, z)
  return edge < wall.reach + margin && y - margin <= (edge < 0 ? topAt(field, x, z) : wall.crown)
}

/** Spray in the air near the foot of the falls, 0–1: it wets the camera's glass. */
export function fallsMist(x: number, y: number, z: number) {
  const field = ready()
  if (y > 1400 || readGrid(field.sd, lowSize, x, z) < 0) return 0
  const away = Math.min(Math.abs(readGrid(field.fallA, 512, x, z)), Math.abs(readGrid(field.fallB, 512, x, z)))
  return Math.min(1, Math.max(0, (650 - away) / 500)) * Math.exp(-Math.max(0, y - lowerWater) / 420)
}

/** Highest ground within `radius` metres: where a drone or a bot can be put without starting in a hillside. */
export function fallsCrest(x: number, z: number, radius: number) {
  let top = -Infinity
  for (let i = -radius; i <= radius; i += 100) for (let j = -radius; j <= radius; j += 100) {
    if (Math.hypot(i, j) <= radius) top = Math.max(top, fallsElevation(x + i, z + j))
  }
  return top
}
