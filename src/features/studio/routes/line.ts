/*
The line a route flies, worked out from its waypoints. Seen from above it is the same smooth curve
the game uses for Alps Valley (content/maps/alpsCourse.ts). Its height comes from the waypoints:

  auto       the route's own clearance over the ground. The line follows the highest ground around it,
             smoothed, so it clears a ridge early instead of hopping over it.
  agl        the same, with this waypoint's own metres over the ground
  y          exactly this altitude. Between two of these the ground is not looked at: a line can dive
             over a cliff, or run through a tunnel.

Between a waypoint of one kind and one of the other the line changes over smoothly. Where a line that
follows the ground goes under a bridge that has room for it, it ducks (`Passage`).
*/
import { alpsCourse, STEP } from '../../../content/maps/alpsCourse'
import { hitsTerrain, surfaceBelow, waterLevel, type TerrainMap } from '../../../game/flight/terrain'
import type { Vec3 } from '../../../game/state/WorldState'

export { STEP }

export interface Waypoint {
  x: number
  z: number
  /** Metres over the ground. */
  agl?: number
  /** Altitude, metres. */
  y?: number
  /** Players see it, as the way to go next. Without it the waypoint only shapes the line. */
  guide?: true
}
export type HeightMode = 'auto' | 'ground' | 'altitude'
export const heightMode = (point: Waypoint): HeightMode => point.y !== undefined ? 'altitude' : point.agl !== undefined ? 'ground' : 'auto'

/** An opening a low line goes through: `y` is the height to pass at, (dx, dz) the way through. */
export interface Passage { x: number; z: number; y: number; dx: number; dz: number }

export interface RouteLine {
  /** Metres over the map, which every distance along the line is measured in. */
  length: number
  /** Metres flown, climbs and dives included. */
  flown: number
  /** Metres along the line of each waypoint. */
  marks: readonly number[]
  /** One point every `STEP` metres. */
  points: Float32Array
  /** Ground or water right under each point. */
  ground: Float32Array
  /** The height a line with no clearance would fly at each point: the ground around it, smoothed. */
  floor: Float32Array
  /** 1 where the line runs into the ground or something built. */
  blocked: Uint8Array
  at<T extends Vec3>(s: number, out: T): T
  groundAt(s: number): number
  /** How the line bends there: times the speed squared, this is the acceleration that keeps a jet on it. */
  turn(s: number): Vec3
  nearest(x: number, z: number): number
}

/** Room asked for around the line, metres: half a jet's span and a little more. */
const ROOM = 9
/** Metres to each side whose ground counts as under the line. */
const SIDE = 40
const smoothstep = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u) }

function blur(a: Float32Array, sigma: number) {
  const reach = Math.ceil(sigma * 3), weights = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)))
  const total = weights.reduce((sum, w) => sum + w, 0), n = a.length, out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let sum = 0
    for (let j = -reach; j <= reach; j++) sum += a[Math.min(n - 1, Math.max(0, i + j))] * weights[j + reach]
    out[i] = sum / total
  }
  return out
}
function highest(a: Float32Array, reach: number) {
  const n = a.length, out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let top = -Infinity
    for (let j = Math.max(0, i - reach); j <= Math.min(n - 1, i + reach); j++) if (a[j] > top) top = a[j]
    out[i] = top
  }
  return out
}
/** Smooth, and nowhere under `ground`. */
function envelope(ground: Float32Array) {
  const line = blur(highest(ground, 8), 15)
  for (let pass = 0; pass < 5; pass++) {
    const short = new Float32Array(line.length)
    for (let i = 0; i < line.length; i++) short[i] = Math.max(0, ground[i] - line[i])
    const lift = blur(highest(short, 12), 9)
    for (let i = 0; i < line.length; i++) line[i] += 1.1 * lift[i]
  }
  return line
}

/** A curve through (t, y) that never overshoots a point: a level run between two climbs stays level. */
export function through(t: readonly number[], y: readonly number[]) {
  const n = t.length, slopes = t.map(() => 0), rise = (i: number) => (y[i + 1] - y[i]) / Math.max(1e-6, t[i + 1] - t[i])
  for (let i = 1; i < n - 1; i++) {
    const a = rise(i - 1), b = rise(i), before = t[i] - t[i - 1], after = t[i + 1] - t[i]
    if (a * b > 0) slopes[i] = 3 * (before + after) / ((2 * after + before) / a + (after + 2 * before) / b)
  }
  if (n > 1) { slopes[0] = rise(0); slopes[n - 1] = rise(n - 2) }
  return (i: number, at: number) => {
    const h = Math.max(1e-6, t[i + 1] - t[i]), u = Math.min(1, Math.max(0, (at - t[i]) / h)), v = 1 - u
    return y[i] * (1 + 2 * u) * v * v + y[i + 1] * (3 - 2 * u) * u * u + h * u * v * (slopes[i] * v - slopes[i + 1] * u)
  }
}

/** `clearance`: metres over the ground of the waypoints that name no height. Takes two waypoints or more. */
export function buildLine(waypoints: readonly Waypoint[], map: TerrainMap, clearance: number, passages: readonly Passage[] = []): RouteLine {
  const plan = waypoints.map(({ x, z }): [number, number] => [x, z]), [end, before] = [plan[plan.length - 1], plan[plan.length - 2]]
  // The curve needs a few steps to have a direction at all, so a route shorter than that is drawn out.
  if (plan.every(([x, z]) => Math.hypot(x - plan[0][0], z - plan[0][1]) < 3 * STEP)) {
    const dx = end[0] - before[0], dz = end[1] - before[1], run = Math.hypot(dx, dz), far = 4 * STEP
    plan[plan.length - 1] = run ? [before[0] + dx / run * far, before[1] + dz / run * far] : [before[0] + far, before[1]]
  }
  const course = alpsCourse(plan), { marks, length } = course
  const n = Math.round(length / STEP) + 1, points = new Float32Array(n * 3), ground = new Float32Array(n), around = new Float32Array(n), flat = { x: 0, z: 0 }
  for (let i = 0; i < n; i++) { course.at(i * STEP, flat); points[i * 3] = flat.x; points[i * 3 + 2] = flat.z }
  const heading = (i: number) => {
    const a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3, dx = points[b] - points[a], dz = points[b + 2] - points[a + 2], run = Math.hypot(dx, dz) || 1
    return { dx: dx / run, dz: dz / run }
  }
  // The dam and what else stands across the way with no room under it counts as ground.
  const solid = (x: number, z: number) => {
    let y = Math.max(waterLevel(map, x, z), surfaceBelow(map, x, Infinity, z))
    if (map.alps) for (let k = 0; k < 20 && hitsTerrain(map, x, y + 6, z, 3); k++) y += 10
    return y
  }
  // A bridge with room under it must not count, or the line would climb over it first.
  const gates = passages.flatMap(passage => {
    let best = -1, near = 45
    for (let i = 0; i < n; i++) { const d = Math.hypot(points[i * 3] - passage.x, points[i * 3 + 2] - passage.z); if (d < near) { near = d; best = i } }
    if (best < 0) return []
    const { dx, dz } = heading(best)
    return Math.abs(dx * passage.dx + dz * passage.dz) > .8 ? [{ i: best, y: passage.y }] : []
  })
  const open = (i: number) => gates.some(gate => Math.abs(gate.i - i) < 8)
  for (let i = 0; i < n; i++) {
    const x = points[i * 3], z = points[i * 3 + 2], { dx, dz } = heading(i), free = open(i)
    const under = (px: number, pz: number) => free ? Math.max(waterLevel(map, px, pz), surfaceBelow(map, px, Infinity, pz)) : solid(px, pz)
    ground[i] = around[i] = under(x, z)
    for (const k of [-SIDE, -SIDE / 2, SIDE / 2, SIDE]) around[i] = Math.max(around[i], under(x - dz * k, z + dx * k))
  }
  const floor = envelope(around), sample = (a: Float32Array, s: number) => { const f = Math.min(n - 1.001, Math.max(0, s / STEP)), i = Math.floor(f); return a[i] + (a[Math.min(n - 1, i + 1)] - a[i]) * (f - i) }

  const fixed = waypoints.map(point => point.y !== undefined ? 1 : 0)
  const over = waypoints.map((point, i) => point.y !== undefined ? point.y - sample(floor, marks[i]) : point.agl ?? clearance)
  const altitude = through(marks, waypoints.map((_, i) => over[i] + sample(floor, marks[i])))
  for (let i = 0, leg = 0; i < n; i++) {
    const s = i * STEP
    while (leg < waypoints.length - 2 && s > marks[leg + 1]) leg++
    const u = smoothstep((s - marks[leg]) / Math.max(1, marks[leg + 1] - marks[leg])), share = fixed[leg] + (fixed[leg + 1] - fixed[leg]) * u
    let follow = 0
    if (share < 1) {
      const above = over[leg] + (over[leg + 1] - over[leg]) * u
      follow = floor[i] + above
      if (above <= 300) for (const gate of gates) {
        const t = smoothstep((1300 - Math.abs(i - gate.i) * STEP) / 1100)
        if (t > 0) follow += (Math.min(follow, Math.max(gate.y, ground[i] + 20)) - follow) * t
      }
    }
    const y = points[i * 3 + 1] = follow * (1 - share) + (share > 0 ? altitude(leg, s) * share : 0)
    // Read again from the line's own height: in a tunnel it is the floor that counts, not the hill.
    if (map.canyon || map.crimson || map.islands) ground[i] = Math.max(waterLevel(map, points[i * 3], points[i * 3 + 2]), surfaceBelow(map, points[i * 3], y, points[i * 3 + 2]))
  }

  const at = <T extends Vec3>(s: number, out: T) => {
    course.at(s, out)
    const f = Math.min(n - 1.001, Math.max(0, s / STEP)), i = Math.floor(f), u = f - i
    const p = points[Math.max(0, i - 1) * 3 + 1], q = points[i * 3 + 1], r = points[Math.min(n - 1, i + 1) * 3 + 1], e = points[Math.min(n - 1, i + 2) * 3 + 1]
    out.y = .5 * (2 * q + (r - p) * u + (2 * p - 5 * q + 4 * r - e) * u * u + (3 * q - p - 3 * r + e) * u * u * u)
    return out
  }
  const blocked = new Uint8Array(n), probe = { x: 0, y: 0, z: 0 }
  for (let i = 0; i < n; i++) for (let part = 0; part < 2; part++) {
    at((i + part / 2) * STEP, probe)
    if (hitsTerrain(map, probe.x, probe.y, probe.z, ROOM)) blocked[i] = 1
  }
  let flown = 0
  for (let i = 3; i < points.length; i += 3) flown += Math.hypot(points[i] - points[i - 3], points[i + 1] - points[i - 2], points[i + 2] - points[i - 1])
  return {
    length, flown, marks, points, ground, floor, blocked, at,
    groundAt: s => sample(ground, s),
    turn(s) {
      const reach = Math.min(75, length / 2 - 1), mid = Math.min(length - reach, Math.max(reach, s))
      const a = at(mid - reach, { x: 0, y: 0, z: 0 }), b = at(mid, { x: 0, y: 0, z: 0 }), c = at(mid + reach, { x: 0, y: 0, z: 0 })
      const l1 = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 1, l2 = Math.hypot(c.x - b.x, c.y - b.y, c.z - b.z) || 1, ds = (l1 + l2) / 2
      return { x: ((c.x - b.x) / l2 - (b.x - a.x) / l1) / ds, y: ((c.y - b.y) / l2 - (b.y - a.y) / l1) / ds, z: ((c.z - b.z) / l2 - (b.z - a.z) / l1) / ds }
    },
    nearest(x, z) {
      let best = 0, near = Infinity
      for (let i = 0; i < n; i++) { const d = (points[i * 3] - x) ** 2 + (points[i * 3 + 2] - z) ** 2; if (d < near) { near = d; best = i } }
      return best * STEP
    },
  }
}

const G = 9.81
/** What a jet at `speed` metres per second pulls to stay on the line, G. */
export function loadAt(line: RouteLine, s: number, speed: number) {
  const { x, y, z } = line.turn(s), v2 = speed * speed / G, a = line.at(s - 10, { x: 0, y: 0, z: 0 }), b = line.at(s + 10, { x: 0, y: 0, z: 0 })
  // Weight along the way of flight is the engine's to carry, not the wing's.
  const run = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 1, climb = (b.y - a.y) / run
  const lift = { x: x * v2 - climb * (b.x - a.x) / run, y: y * v2 + 1 - climb * climb, z: z * v2 - climb * (b.z - a.z) / run }
  return Math.hypot(lift.x, lift.y, lift.z)
}

export interface LineReport {
  /** The hardest pull, and where. */
  load: number
  loadAt: number
  /** The lowest the line gets over the ground, and where. */
  lowest: number
  lowestAt: number
  /** Metres along the line where each stretch that runs into something starts. */
  hits: number[]
}
export function inspect(line: RouteLine, speed: number): LineReport {
  const report: LineReport = { load: 1, loadAt: 0, lowest: Infinity, lowestAt: 0, hits: [] }
  for (let i = 0; i < line.ground.length; i++) {
    const s = i * STEP, over = line.points[i * 3 + 1] - line.ground[i]
    if (i % 4 === 0) { const load = loadAt(line, s, speed); if (load > report.load) { report.load = load; report.loadAt = s } }
    if (over < report.lowest) { report.lowest = over; report.lowestAt = s }
    if (line.blocked[i] && !line.blocked[i - 1]) report.hits.push(s)
  }
  return report
}

/** Highest ground up to `reach` metres to each side, one value every 200 m: the valley walls behind the profile. */
export function ridge(line: RouteLine, map: TerrainMap, reach = 2200) {
  const step = 8, n = Math.ceil((line.ground.length - 1) / step) + 1, out = new Float32Array(n)
  for (let k = 0; k < n; k++) {
    const i = Math.min(line.ground.length - 1, k * step), a = Math.max(0, i - 1) * 3, b = Math.min(line.ground.length - 1, i + 1) * 3
    const dx = line.points[b] - line.points[a], dz = line.points[b + 2] - line.points[a + 2], run = Math.hypot(dx, dz) || 1
    let top = line.ground[i]
    for (let u = -reach; u <= reach; u += 200) top = Math.max(top, surfaceBelow(map, line.points[i * 3] - dz / run * u, Infinity, line.points[i * 3 + 2] + dx / run * u))
    out[k] = top
  }
  return out
}

/** The fewest waypoints whose line stays within `slack` metres of points measured along a path. */
export function fitWaypoints(path: readonly (readonly [x: number, y: number, z: number])[], slack: number): Waypoint[] {
  const chosen = [0, path.length - 1]
  const along = [0]
  for (let i = 1; i < path.length; i++) along.push(along[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][2] - path[i - 1][2]))
  for (;;) {
    const course = alpsCourse(chosen.map(i => [path[i][0], path[i][2]])), height = through(course.marks, chosen.map(i => path[i][1]))
    const flat = { x: 0, z: 0 }
    let worst = slack, where = -1
    for (let leg = 0; leg < chosen.length - 1; leg++) for (let i = chosen[leg] + 1; i < chosen[leg + 1]; i++) {
      const u = (along[i] - along[chosen[leg]]) / (along[chosen[leg + 1]] - along[chosen[leg]] || 1), s = course.marks[leg] + (course.marks[leg + 1] - course.marks[leg]) * u
      course.at(s, flat)
      const off = Math.hypot(flat.x - path[i][0], flat.z - path[i][2], height(leg, s) - path[i][1])
      if (off > worst) { worst = off; where = i }
    }
    if (where < 0) return chosen.map(i => ({ x: Math.round(path[i][0]), z: Math.round(path[i][2]), y: Math.round(path[i][1]) }))
    chosen.push(where)
    chosen.sort((a, b) => a - b)
  }
}
