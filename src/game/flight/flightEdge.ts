import { crimsonHalfWidth, crimsonCeiling } from '../../content/maps/crimson'
import { alpsHalfWidth } from '../../content/maps/alpsWorld'
import { fallsHalfWidth } from '../../content/maps/fallsWorld'
import { islandHalfWidth } from '../../content/maps/islandWorld'
import { trainingMap } from '../../content/maps'
import type { AircraftState, Vec3 } from '../state/WorldState'

/** `graceSeconds`: how long the player may stay outside the zone in one go before the flight ends. */
export const zoneRules = { graceSeconds: 10 } as const

/** Signed distance to the nearest side or ceiling. HUD uses the interpolated position. */
export function flightEdge(state: AircraftState, position = state.position) {
  return Math.min(sideEdge(state, position), ceilingEdge(state, position))
}
/** Which way the aircraft left the zone, for the order to come back. */
export const leftBy = (state: AircraftState) => sideEdge(state, state.position) <= 0 ? 'side' as const : 'ceiling' as const

function sideEdge(state: AircraftState, { x, z }: Vec3) {
  return state.crimson ? crimsonHalfWidth - Math.max(Math.abs(x), Math.abs(z))
    : state.island ? islandHalfWidth - Math.max(Math.abs(x), Math.abs(z))
    : state.alps ? alpsHalfWidth - Math.max(Math.abs(x), Math.abs(z))
    : state.falls ? fallsHalfWidth - Math.max(Math.abs(x), Math.abs(z))
    : state.boundless ? Infinity : trainingMap.radius - Math.hypot(x, z)
}
const ceilingEdge = (state: AircraftState, { y }: Vec3) => (state.ceiling ?? (state.crimson === 'match' ? crimsonCeiling : trainingMap.radius)) - y

/** The zone's edge after a step, on every flight core. Past it the player has `graceSeconds` to come
 * back, counted afresh on each exit; a bot is lost at once, as its own edge guard keeps it inside. */
export function stepZone(state: AircraftState, dt: number) {
  if (!state.alive) return
  if (flightEdge(state) > 0) { delete state.outsideSeconds; return }
  if (state.control === 'pilot') {
    state.outsideSeconds = (state.outsideSeconds ?? 0) + dt
    // A hair under: summed float steps land just below the full time.
    if (state.outsideSeconds < zoneRules.graceSeconds - 1e-9) return
  }
  state.alive = false
  state.stopReason = 'boundary'
}
