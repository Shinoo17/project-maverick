import { Vector3 } from 'three'
import { hitsIsland, hitsIslandStructure, islandElevation, islandSkyline, islandWater } from '../../content/maps/islandWorld'
import { ROCK_MARGIN } from '../../content/maps/canyon'
import { alpsElevation, alpsSkyline, alpsWater, hitsAlps } from '../../content/maps/alpsWorld'
import { crimsonElevation, hitsCrimson } from '../../content/maps/crimson'
import { fallsElevation, fallsSkyline, fallsWater, hitsFalls } from '../../content/maps/fallsWorld'
import { hitsRange, hitsRangeStructure, rangeElevation } from '../../content/maps/saltwind'
import type { AircraftState, Vec3 } from '../state/WorldState'
import { inRect } from '../arcadeCore/landing'

export type TerrainMap = Pick<AircraftState, 'island' | 'crimson' | 'canyon' | 'alps' | 'falls'>
export const terrainClearance = ROCK_MARGIN

/** Height of the water surface at a place: sea level, or a lake or river of the Alps, of
 * Worldsend Falls or of Alpine Island at its own height. 0 as well where there is no water; ask waterAt (water.ts) for that. */
export function waterLevel(map: TerrainMap, x: number, z: number) {
  return map.alps ? alpsWater(x, z) ?? 0 : map.falls ? fallsWater(x, z) ?? 0 : map.island ? islandWater(x, z) ?? 0 : 0
}

/** Includes the sea-level plane. Use the altitude-aware volumes to keep the
 * space under arches, tunnel ceilings and bridge decks open. */
export function hitsTerrain(map: TerrainMap, x: number, y: number, z: number, margin = terrainClearance) {
  if (y <= margin) return true
  if (map.island) return hitsIsland(x, y, z, margin)
  if (map.crimson) return hitsCrimson(x, y, z, margin)
  if (map.alps) return hitsAlps(x, y, z, margin)
  if (map.falls) return hitsFalls(x, y, z, margin)
  return !!map.canyon && hitsRange(x, y, z, margin)
}

/** Whether a flying jet cannot be at a place. The gear owns the runway and stepSurface the water. */
export function blocksFlight(map: TerrainMap & Pick<AircraftState, 'airfield'>, x: number, y: number, z: number) {
  if (map.airfield && inRect(map.airfield.field, x, z)) {
    return map.island ? hitsIslandStructure(x, y, z) : !!map.canyon && hitsRangeStructure(x, y, z)
  }
  return hitsTerrain(map, x, Math.max(waterLevel(map, x, z) + terrainClearance + .001, y), z)
}

/** Test the whole step in intervals shorter than the narrowest obstacles,
 * then bisect only the first occupied interval. In flight the gear owns the
 * runway and stepSurface owns the water. Weapons reach the actual surface
 * without the aircraft clearance, including the underside of a roof. */
export function terrainEntry(map: TerrainMap & Pick<AircraftState, 'airfield'>, from: Vec3, to: Vec3, mode: 'flight' | 'wreck' | 'weapon') {
  const weapon = mode === 'weapon'
  if (weapon) {
    const low = Math.min(from.y, to.y)
    if (low > (map.alps ? alpsSkyline : map.falls ? fallsSkyline : map.island ? islandSkyline : 2600)) return null
  }
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / 1.5))
  const occupied = (t: number) => {
    const x = from.x + dx * t, y = from.y + dy * t, z = from.z + dz * t
    return mode === 'flight' ? blocksFlight(map, x, y, z) : hitsTerrain(map, x, y, z, weapon ? 0 : terrainClearance)
  }
  if (weapon && occupied(0)) return 0
  for (let i = 1; i <= steps; i++) {
    let hi = i / steps
    if (!occupied(hi)) continue
    let lo = (i - 1) / steps
    for (let j = 0; j < 12; j++) {
      const mid = (lo + hi) / 2
      if (occupied(mid)) hi = mid
      else lo = mid
    }
    return weapon ? hi : lo
  }
  return null
}

export function traceTerrain(map: TerrainMap & Pick<AircraftState, 'airfield'>, from: Vec3, to: Vec3, mode: 'flight' | 'wreck' = 'wreck') {
  const t = terrainEntry(map, from, to, mode)
  if (t === null) return null
  const hit = new Vector3().copy(from).lerp(to, t)
  hit.y = Math.max(terrainClearance, hit.y)
  return hit
}

/** Height of the solid surface under a point: below an arch, a roof or a deck it is the ground, not the top. */
export function surfaceBelow(map: TerrainMap, x: number, y: number, z: number) {
  return map.island ? islandElevation(x, z) : map.crimson ? crimsonElevation(x, z, y) : map.alps ? alpsElevation(x, z) : map.falls ? fallsElevation(x, z) : map.canyon ? rangeElevation(x, y, z) : 0
}

/** Use the actual gradient on terrain triangles. On a vertical face, roof or
 * other solid without a height field, estimate the outward direction from
 * opposing samples of its collision volume. */
export function surfaceNormal(map: TerrainMap, p: Vec3, velocity: Vec3, margin = terrainClearance) {
  const { x, y, z } = p
  const height = (a: number, b: number) => margin + surfaceBelow(map, a, y, b)
  const floor = height(x, z)
  // At the foot of a wall a horizontal impact must not read as a flat
  // touchdown. Sample the wall just above the supporting floor.
  const nearFloor = Math.abs(y - floor) < .25
  const wall = nearFloor && hitsTerrain(map, x + velocity.x * .001, y + .6, z + velocity.z * .001, margin)
  if (!wall && Math.abs(y - floor) < .02 && !hitsTerrain(map, x, y + .05, z, margin)) {
    return new Vector3(height(x - .5, z) - height(x + .5, z), 1, height(x, z - .5) - height(x, z + .5)).normalize()
  }
  const normal = new Vector3()
  const centreY = wall ? floor + .6 : y
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
    if (hitsTerrain(map, x + a * .5, centreY + b * .5, z + c * .5, margin)) {
      normal.x -= a
      normal.y -= b
      normal.z -= c
    }
  }
  if (normal.lengthSq() === 0) normal.copy(velocity).negate()
  return normal.lengthSq() ? normal.normalize() : normal.set(0, 1, 0)
}
