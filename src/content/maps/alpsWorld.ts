/*
Alps Valley's world: the ground, the water, the bridges, the dam and the rock arch. The ground is
a 7 MB file, so it is loaded before the flight is built (FlightScene waits for `loadAlps`); after
that every reader calls the plain functions below. Trees and houses have no collision.

The map has two routes. The checkpoint route is `course`; the strike route is `strike`, which
passes over `site`, level ground kept free for the plant.
*/
import data from './alps.json'
import { alpsCourse, type AlpsCourse } from './alpsCourse'
import { buildAlpsStructures, type AlpsGate, type AlpsSolid, type AlpsStructures } from './alpsStructures'
import { decodeAlpsTerrain, lakeLevel, type AlpsField } from './alpsTerrain'

/** Flight area, metres from the centre to each side. The detailed ground ends 2.5 km further out,
 * where the coarse far mountains take over, so nobody sees that seam up close. */
export const alpsHalfWidth = 18_000
/** Above every summit (4313 m). */
export const alpsSkyline = 4400
/** The start: over the south lake, looking down both routes. `y` is altitude; the lake is at 560 m. */
export const alpsApproach = { x: -13800, y: 710, z: 11580, heading: { x: .9405, z: -.3397 } }

/** The clearing for the plant of the strike route: `y` is its ground, (dx, dz) its long side. */
export const alpsSite = data.site
const dam = data.gates.find(gate => gate.n === 'dam')!

export interface AlpsWorld extends AlpsField {
  /** Route 1, for checkpoints. */
  course: AlpsCourse
  /** Route 2, to the clearing and past it. */
  strike: AlpsCourse
  site: typeof alpsSite
  gates: readonly AlpsGate[]
  /** Good places for radar stations, on ridges over the routes: (x, z, ground). Nothing stands there yet. */
  stations: readonly (readonly number[])[]
  falls: readonly (readonly number[][])[]
  structures: AlpsStructures
}

interface Block { solids: { solid: AlpsSolid; box: Box }[]; box: Box }
type Box = [x0: number, y0: number, z0: number, x1: number, y1: number, z1: number]

let world: AlpsWorld | null = null
let blocks: Block[] = []
let loading: Promise<AlpsWorld> | null = null

/** The decoded map; fetched once and kept. A failed load is forgotten, so Retry asks again. */
export function loadAlps(): Promise<AlpsWorld> {
  loading ??= fetch(`${import.meta.env.BASE_URL}alps/terrain.bin`).then(async response => {
    if (!response.ok) throw new Error(`Alps terrain: HTTP ${response.status}`)
    return installAlps(new Uint8Array(await response.arrayBuffer()))
  }).catch(error => { loading = null; throw error })
  return loading
}

/** Decodes the file's bytes and makes them the map every query reads (tests call it directly). */
export async function installAlps(bytes: Uint8Array<ArrayBuffer>): Promise<AlpsWorld> {
  const field = await decodeAlpsTerrain(bytes, { tiles: data.tiles, lakes: data.lakes, dam })
  const structures = buildAlpsStructures(data.gates, field.elevation)
  blocks = data.gates.map(gate => {
    const solids = structures.prims.filter(solid => solid.gate === gate.n).map(solid => ({ solid, box: boxOf(solid) }))
    return { solids, box: solids.map(entry => entry.box).reduce(join) }
  })
  world = { ...field, course: alpsCourse(data.waypoints), strike: alpsCourse(data.strike), site: alpsSite, gates: data.gates, stations: data.radars, falls: data.falls, structures }
  return world
}

function ready() {
  if (!world) throw new Error('Alps Valley: loadAlps() must finish before a flight on this map')
  return world
}

/** Ground height, lakes and rivers at their surface. */
export function alpsElevation(x: number, z: number) { return ready().elevation(x, z) }

/** Height of the water surface at a place, or null on land. Each lake is level, at its own height;
 * a river falls with its valley. */
export function alpsWater(x: number, z: number) {
  const field = ready(), level = lakeLevel(data.lakes, dam, x, z), ground = field.elevation(x, z)
  if (level && ground <= level + .01) return level
  return field.shore(x, z) > 1 ? ground : null
}

/** True where the water is a lake, not a river. */
export function onAlpsLake(x: number, z: number) { return alpsWater(x, z) === lakeLevel(data.lakes, dam, x, z) }

/** Metres of water: the lake bed, or a stream that deepens from its bank. */
export function alpsDepth(x: number, z: number) {
  const field = ready()
  return Math.max(field.lakeDepth(x, z), Math.min(5, Math.max(0, field.shore(x, z)) * .22))
}

/** Surface of the lake nearest to a place: the level the moving waves are drawn at. */
export function alpsLakeNear(x: number, z: number) {
  let best = 0, nearest = Infinity
  for (const { level, box: [x0, z0, x1, z1] } of data.lakes) {
    const far = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1))
    if (far < nearest) { nearest = far; best = level }
  }
  return best
}

/** `metres` before the clearing on the strike route, over the ground, looking down the route. */
export function alpsStrikeRun(metres: number, above: number) {
  const { strike } = ready(), point = { x: 0, z: 0 }
  let site = 0, nearest = Infinity
  for (let s = 0; s < strike.length; s += 100) {
    strike.at(s, point)
    const away = Math.hypot(point.x - alpsSite.x, point.z - alpsSite.z)
    if (away < nearest) { nearest = away; site = s }
  }
  const from = strike.at(site - metres, { x: 0, z: 0 }), to = strike.at(site - metres + 150, { x: 0, z: 0 })
  const run = Math.hypot(to.x - from.x, to.z - from.z)
  return { x: from.x, y: alpsCrest(from.x, from.z, 200) + above, z: from.z, heading: { x: (to.x - from.x) / run, z: (to.z - from.z) / run } }
}

/** True within `margin` metres of the ground or a structure. */
export function hitsAlps(x: number, y: number, z: number, margin = 3) {
  if (y > alpsSkyline + margin) return false
  return y - margin <= alpsElevation(x, z) || hitsAlpsStructure(x, y, z, margin)
}

export function hitsAlpsStructure(x: number, y: number, z: number, margin = 3) {
  for (const block of blocks) {
    if (!inside(block.box, x, y, z, margin)) continue
    for (const { solid, box } of block.solids) if (inside(box, x, y, z, margin) && touches(solid, x, y, z, margin)) return true
  }
  return false
}

function touches(solid: AlpsSolid, x: number, y: number, z: number, margin: number) {
  if (solid.t === 0) {
    const dx = x - solid.x, dz = z - solid.z, a = solid.dx * dz - solid.dz * dx, b = solid.dx * dx + solid.dz * dz
    return Math.hypot(Math.max(solid.a0 - a, 0, a - solid.a1), Math.max(Math.abs(b) - solid.hb, 0), Math.max(solid.y0 - y, 0, y - solid.y1)) <= margin
  }
  const [ax, ay, az] = solid.a, bx = solid.b[0] - ax, by = solid.b[1] - ay, bz = solid.b[2] - az
  const px = x - ax, py = y - ay, pz = z - az
  const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)))
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) <= solid.r + margin
}

function boxOf(solid: AlpsSolid): Box {
  if (solid.t === 0) {
    const corners = [solid.a0, solid.a1].flatMap(a => [-solid.hb, solid.hb].map(b => [solid.x - solid.dz * a + solid.dx * b, solid.z + solid.dx * a + solid.dz * b]))
    const xs = corners.map(c => c[0]), zs = corners.map(c => c[1])
    return [Math.min(...xs), solid.y0, Math.min(...zs), Math.max(...xs), solid.y1, Math.max(...zs)]
  }
  const { a, b, r } = solid
  return [0, 1, 2].map(i => Math.min(a[i], b[i]) - r).concat([0, 1, 2].map(i => Math.max(a[i], b[i]) + r)) as Box
}
function join(a: Box, b: Box): Box {
  return a.map((v, i) => i < 3 ? Math.min(v, b[i]) : Math.max(v, b[i])) as Box
}
const inside = (box: Box, x: number, y: number, z: number, margin: number) =>
  x >= box[0] - margin && x <= box[3] + margin && y >= box[1] - margin && y <= box[4] + margin && z >= box[2] - margin && z <= box[5] + margin

/** Highest ground within `radius` metres: where a drone or a bot can be put without starting in a hillside. */
export function alpsCrest(x: number, z: number, radius: number) {
  let top = -Infinity
  for (let i = -radius; i <= radius; i += 100) for (let j = -radius; j <= radius; j += 100) {
    if (Math.hypot(i, j) <= radius) top = Math.max(top, alpsElevation(x + i, z + j))
  }
  return top
}
