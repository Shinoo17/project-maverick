/*
Where a match aircraft appears (docs/game-design/09-offline.md, Respawn).

Each map lists every team's spawn points and a centre (MapDefinition.match). An aircraft always
starts level, facing the centre, at `matchSpawn.speed`.
- First spawn: the team's n-th aircraft takes the team's n-th point (wrapping round).
- Respawn: the team's point farthest from the nearest living enemy. When every point is
  closer than `minEnemyRange` this still picks the safest one, as doc 09 asks. A point a living
  teammate is still sitting on comes last.
*/
import type { MapDefinition } from '../../content/maps/types'
import type { AircraftState, Quat, Vec3 } from '../state/WorldState'
import type { Team } from './config'

/** `speed` in this world's m/s, before the arcade core scales it (GameRuntime.spawnSpeed). */
export const matchSpawn = { speed: 150, minEnemyRange: 1500, clearRange: 500 } as const

export interface SpawnPose { position: Vec3; heading: Vec3; orientation: Quat }

type MatchMap = NonNullable<MapDefinition['match']>

/** Level, nose toward the map's centre. */
function poseAt(map: MatchMap, point: Vec3): SpawnPose {
  let hx = map.centre.x - point.x, hz = map.centre.z - point.z
  const length = Math.hypot(hx, hz)
  if (length < 1e-6) { hx = 1; hz = 0 } else { hx /= length; hz /= length }
  // A yaw about world +Y that turns body +X (the nose) onto (hx, 0, hz).
  const yaw = Math.atan2(-hz, hx)
  return { position: { ...point }, heading: { x: hx, y: 0, z: hz }, orientation: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) } }
}

export function firstSpawn(map: MatchMap, team: Team, indexInTeam: number): SpawnPose {
  const points = map.spawns[team]
  return poseAt(map, points[indexInTeam % points.length])
}

const distance = (entity: AircraftState, point: Vec3) => Math.hypot(entity.position.x - point.x, entity.position.y - point.y, entity.position.z - point.z)

/** The safest point of `team`: farthest from the nearest living aircraft of another team. A point
 * with a living teammate within `matchSpawn.clearRange` comes last, so two teammates respawning
 * in the same tick never stack on one point. */
export function respawnPose(map: MatchMap, team: Team, aircraft: readonly AircraftState[]): SpawnPose {
  const alive = aircraft.filter(entity => entity.alive && entity.team !== undefined)
  const enemies = alive.filter(entity => entity.team !== team), friends = alive.filter(entity => entity.team === team)
  let best = map.spawns[team][0], bestScore = -Infinity
  for (const point of map.spawns[team]) {
    const range = Math.min(Infinity, ...enemies.map(entity => distance(entity, point)))
    const taken = friends.some(entity => distance(entity, point) < matchSpawn.clearRange)
    const score = taken ? -1e9 + Math.min(range, 1e8) : range
    if (score > bestScore) { best = point; bestScore = score }
  }
  return poseAt(map, best)
}
