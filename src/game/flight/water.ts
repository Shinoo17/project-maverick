import { hitsTerrain, terrainClearance, waterLevel, type TerrainMap } from './terrain'
import { alpsWater, hitsAlps, onAlpsLake } from '../../content/maps/alpsWorld'
import { hitsIsland, islandDepth, islandWater } from '../../content/maps/islandWorld'
import { fallsDepth, fallsWater, hitsFalls } from '../../content/maps/fallsWorld'
import { landscape, riverCentre, riverWidth } from '../../content/maps/saltwind'
import { gearClearance } from '../arcadeCore/landing'
import type { AircraftState, Quat } from '../state/WorldState'

export type WaterMap = TerrainMap
export type Water = 'sea' | 'shallow'

/** Probe just above the static 3 m collision margin. This excludes rocks, bridge
 * supports and buildings even where the shoreline shader paints water. */
export function waterAt(map: WaterMap, x: number, z: number): Water | null {
  if (map.alps) {
    const level = alpsWater(x, z)
    if (level === null || hitsAlps(x, level + terrainClearance + .001, z, terrainClearance)) return null
    return onAlpsLake(x, z) ? 'sea' : 'shallow'
  }
  if (map.falls) {
    const level = fallsWater(x, z)
    if (level === null || hitsFalls(x, level + terrainClearance + .001, z, terrainClearance)) return null
    return fallsDepth(x, z) > 9 ? 'sea' : 'shallow'
  }
  if (map.island) {
    const level = islandWater(x, z)
    if (level === null || hitsIsland(x, level + terrainClearance + .001, z, terrainClearance)) return null
    return islandDepth(x, z) > 9 ? 'sea' : 'shallow'
  }
  if (hitsTerrain(map, x, terrainClearance + .001, z)) return null
  if (map.crimson) return 'shallow'
  if (!map.canyon) return null
  const shore = landscape(x, z).shore
  if (shore < -180) return 'sea'
  if (shore < 0 || Math.abs(z - riverCentre(x)) < riverWidth(x)) return 'shallow'
  return null
}

export const waterLimits = { minSpeed: 55, softSink: 5, maxSink: 12, maxNoseDown: .22, minUp: .52 }

export function hardImpact(q: Quat, verticalSpeed: number) {
  const nose = 2 * (q.x * q.y + q.w * q.z)
  const up = 1 - 2 * (q.x * q.x + q.z * q.z)
  return -verticalSpeed > waterLimits.maxSink || nose < -waterLimits.maxNoseDown || up < waterLimits.minUp
}

/** Resolve the water surface, and the sea-level floor, on every flight core. Vertical speed is in
 * simulation m/s. Preserve upward velocity so the pilot can pull away at once. */
export function stepSurface(state: AircraftState, dt: number) {
  const p = state.position
  if (!state.alive || (!state.alps && !state.falls && !state.island && p.y > terrainClearance)) return
  const level = waterLevel(state, p.x, p.z)
  if (p.y > level + terrainClearance) return
  if (!waterAt(state, p.x, p.z)) {
    p.y = level + terrainClearance
    state.alive = false
    state.stopReason = 'terrain'
    return
  }
  const { belly, wheels } = gearClearance(state.aircraftId)
  const clearance = belly + (wheels - belly) * (state.landing?.gear ?? 0)
  if (p.y > level + clearance) return
  p.y = level + clearance
  const v = state.velocity
  if (hardImpact(state.orientation, v.y) || Math.hypot(v.x, v.z) < waterLimits.minSpeed) {
    state.alive = false
    state.stopReason = 'water'
    return
  }
  const drag = Math.exp(-.035 * dt - .018 * Math.max(0, -v.y - waterLimits.softSink))
  v.x *= drag
  v.z *= drag
  v.y = Math.max(0, v.y)
}
