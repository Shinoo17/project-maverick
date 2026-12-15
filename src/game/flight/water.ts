import { hitsIsland } from '../../content/maps/archipelago'
import { hitsCrimson } from '../../content/maps/crimson'
import { hitsRange, landscape, riverCentre, riverWidth } from '../../content/maps/saltwind'
import { gearClearance } from '../arcadeCore/landing'
import type { AircraftState, Quat } from '../state/WorldState'

export type WaterMap = Pick<AircraftState, 'islands' | 'crimson' | 'canyon'>
export type Water = 'sea' | 'shallow'

/** Probe just above the static 3 m collision margin. This excludes rocks, bridge
 * supports and buildings even where the shoreline shader paints water. */
export function waterAt(map: WaterMap, x: number, z: number): Water | null {
  const probe = 3.001
  if (map.islands) return hitsIsland(x, probe, z) ? null : 'sea'
  if (map.crimson) return hitsCrimson(x, probe, z) ? null : 'shallow'
  if (!map.canyon || hitsRange(x, probe, z)) return null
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

/** Resolve the sea-level floor on every flight core. Vertical speed is in
 * simulation m/s. Preserve upward velocity so the pilot can pull away at once. */
export function stepSurface(state: AircraftState, dt: number) {
  const p = state.position
  if (p.y > 3 || !state.alive) return
  if (!waterAt(state, p.x, p.z)) {
    p.y = 3
    state.alive = false
    state.stopReason = 'terrain'
    return
  }
  const { belly, wheels } = gearClearance(state.aircraftId)
  const clearance = belly + (wheels - belly) * (state.landing?.gear ?? 0)
  if (p.y > clearance) return
  p.y = clearance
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
