/*
Where a match aircraft appears (docs/game-design/09-offline.md, Respawn).

Each map lists every team's spawn points and a centre (MapDefinition.match). An aircraft always
starts level, facing the centre, at `matchSpawn.speed`.
- First spawn: the team's n-th aircraft takes the team's n-th point (wrapping round).
- Respawn: the team's point farthest from the nearest living enemy. When every point is
  closer than `minEnemyRange` this still picks the safest one, as doc 09 asks. A point a living
  enemy's nose points at within `threatRange` ranks below every point no nose points at, and a
  point a living teammate is still sitting on comes last.
- Respawn heading (M2): the fight is usually near the centre, so facing the centre meant facing
  the enemy, a head-on gun pass the moment protection ended. When the nearest enemy sits within
  `offNoseDeg` of the centre heading, the heading turns until the enemy is `offNoseDeg` off the
  nose: a merge with room to the side, not a joust. Of the two sides, the one nearer the centre
  heading. The first spawn keeps the head-on opening.
*/
import type { MapDefinition } from '../../content/maps/types'
import type { AircraftState, Quat, Vec3 } from '../state/WorldState'
import type { Team } from './config'

/** `speed` in this world's m/s, before the arcade core scales it (GameRuntime.spawnSpeed). */
export const matchSpawn = {
  speed: 150, minEnemyRange: 1500, clearRange: 500,
  /** The nearest enemy at least this far off a respawned nose (degrees). Provisional, for playtest.
   * Bot-against-bot runs (2026-11-30, 12 matches per value): 60° and 90° lost more lives inside
   * 10 s, the new aircraft spending its first seconds turning back into the fight; 0° against 30°
   * was within noise. 30° keeps the spawn off a nose-on pass at the least cost. */
  offNoseDeg: 30,
  /** A point within this range (m) and `threatConeDeg` of a living enemy's nose is a poor spawn. */
  threatRange: 4000, threatConeDeg: 30,
} as const

export interface SpawnPose { position: Vec3; heading: Vec3; orientation: Quat }

type MatchMap = NonNullable<MapDefinition['match']>

/** Level, nose toward the map's centre, or along `heading` (horizontal, unit) when given. */
function poseAt(map: MatchMap, point: Vec3, heading?: { x: number; z: number }): SpawnPose {
  let hx = map.centre.x - point.x, hz = map.centre.z - point.z
  const length = Math.hypot(hx, hz)
  if (length < 1e-6) { hx = 1; hz = 0 } else { hx /= length; hz /= length }
  if (heading) { hx = heading.x; hz = heading.z }
  // A yaw about world +Y that turns body +X (the nose) onto (hx, 0, hz).
  const yaw = Math.atan2(-hz, hx)
  return { position: { ...point }, heading: { x: hx, y: 0, z: hz }, orientation: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) } }
}

export function firstSpawn(map: MatchMap, team: Team, indexInTeam: number): SpawnPose {
  const points = map.spawns[team]
  return poseAt(map, points[indexInTeam % points.length])
}

const distance = (entity: AircraftState, point: Vec3) => Math.hypot(entity.position.x - point.x, entity.position.y - point.y, entity.position.z - point.z)
const DEG = Math.PI / 180

/** The aircraft's nose, from its orientation (body +X). */
function noseOf(entity: AircraftState): Vec3 {
  const { x, y, z, w } = entity.orientation
  return { x: 1 - 2 * (y * y + z * z), y: 2 * (x * y + w * z), z: 2 * (x * z - w * y) }
}

/** `entity`'s nose points at `point` within `matchSpawn.threatRange` and `threatConeDeg`. */
function covers(entity: AircraftState, point: Vec3) {
  const range = distance(entity, point)
  if (range > matchSpawn.threatRange || range < 1e-6) return false
  const nose = noseOf(entity)
  const cos = (nose.x * (point.x - entity.position.x) + nose.y * (point.y - entity.position.y) + nose.z * (point.z - entity.position.z)) / range
  return cos >= Math.cos(matchSpawn.threatConeDeg * DEG)
}

/** The centre heading at `point`, turned so `enemy` is at least `offNoseDeg` off the nose. */
function headingAway(map: MatchMap, point: Vec3, enemy: AircraftState | undefined) {
  const centre = Math.atan2(map.centre.z - point.z, map.centre.x - point.x)
  if (!enemy) return { x: Math.cos(centre), z: Math.sin(centre) }
  const bearing = Math.atan2(enemy.position.z - point.z, enemy.position.x - point.x)
  const off = Math.atan2(Math.sin(centre - bearing), Math.cos(centre - bearing))
  const limit = matchSpawn.offNoseDeg * DEG
  // Already far enough off: the centre heading stands. Else the side the centre heading leans to
  // (left when it is dead on the enemy).
  const angle = Math.abs(off) >= limit ? centre : bearing + (off < 0 ? -limit : limit)
  return { x: Math.cos(angle), z: Math.sin(angle) }
}

/** The safest point of `team`: farthest from the nearest living aircraft of another team. A point
 * a living enemy's nose covers ranks below every uncovered one, and a point with a living teammate
 * within `matchSpawn.clearRange` comes last, so two teammates respawning in the same tick never
 * stack on one point. The heading keeps the nearest enemy off the nose (headingAway). */
export function respawnPose(map: MatchMap, team: Team, aircraft: readonly AircraftState[]): SpawnPose {
  const alive = aircraft.filter(entity => entity.alive && entity.team !== undefined)
  const enemies = alive.filter(entity => entity.team !== team), friends = alive.filter(entity => entity.team === team)
  let best = map.spawns[team][0], bestScore = -Infinity
  for (const point of map.spawns[team]) {
    const range = Math.min(1e8, ...enemies.map(entity => distance(entity, point)))
    const taken = friends.some(entity => distance(entity, point) < matchSpawn.clearRange)
    const covered = enemies.some(entity => covers(entity, point))
    const score = range - (covered ? 1e8 : 0) - (taken ? 1e9 : 0)
    if (score > bestScore) { best = point; bestScore = score }
  }
  let nearest: AircraftState | undefined
  for (const entity of enemies) if (!nearest || distance(entity, best) < distance(nearest, best)) nearest = entity
  return poseAt(map, best, headingAway(map, best, nearest))
}
