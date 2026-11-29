/*
Who is on whose side. Only match aircraft have a team; with no team (Playground: the player,
the target drone, the combat bot) everyone is hostile to everyone else, as before teams existed.
Every place that picks a target or deals damage asks `isHostile`, so friendly fire is off.
*/
import type { AircraftState } from '../state/WorldState'

export function isHostile(a: Pick<AircraftState, 'team'>, b: Pick<AircraftState, 'team'>) {
  return a.team === undefined || b.team === undefined || a.team !== b.team
}
