import { crimsonHalfWidth, crimsonCeiling } from '../../content/maps/crimson'
import { alpsHalfWidth } from '../../content/maps/alpsWorld'
import { trainingMap } from '../../content/maps'
import type { AircraftState } from '../state/WorldState'

export const islandHalfWidth = 10_000

/** Signed distance to the nearest side or ceiling. HUD uses the interpolated position. */
export function flightEdge(state: AircraftState, { x, y, z } = state.position) {
  const side = state.crimson ? crimsonHalfWidth - Math.max(Math.abs(x), Math.abs(z))
    : state.islands ? islandHalfWidth - Math.max(Math.abs(x), Math.abs(z))
    : state.alps ? alpsHalfWidth - Math.max(Math.abs(x), Math.abs(z))
    : state.boundless ? Infinity : trainingMap.radius - Math.hypot(x, z)
  return Math.min(side, (state.crimson === 'match' ? crimsonCeiling : trainingMap.radius) - y)
}
