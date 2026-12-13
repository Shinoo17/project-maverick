import { trainingMap } from '../../content/maps'
import type { AircraftState } from '../state/WorldState'

export const islandHalfWidth = 10_000

/** Signed distance to the nearest side or ceiling. HUD uses the interpolated position. */
export function flightEdge(state: AircraftState, { x, y, z } = state.position) {
  const side = state.islands ? islandHalfWidth - Math.max(Math.abs(x), Math.abs(z))
    : state.boundless ? Infinity : trainingMap.radius - Math.hypot(x, z)
  return Math.min(side, trainingMap.radius - y)
}
