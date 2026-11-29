/*
The team datalink (match only; owner decision 2026-11-30): what one aircraft's sensors show, its
whole team sees.

- Teammates: every living one, at any range and bearing (radarFrame.ts draws them).
- Enemies: any hostile that some living teammate sees (radar.ts `radarContacts`: painted by its
  radar, or within visual range) shows on everyone's scope, wherever they point.
- Seeing is not locking: target selection and the lock still need the aircraft's own radar
  (targeting.ts `candidates`), so a linked enemy behind you is on the scope but not in the box.
- Bots share it the same way on both sides (botPilot.ts `perceive`).

Without teams (Playground) there is no link: the result is empty.
*/
import type { AircraftState } from '../state/WorldState'
import { radarContacts } from './radar'
import { isHostile } from './teams'

/** Living teammates of `self`, itself left out; none without a team. */
export function teammatesOf(self: AircraftState, aircraft: readonly AircraftState[]) {
  if (self.team === undefined) return []
  return aircraft.filter(entity => entity.id !== self.id && entity.alive && entity.team === self.team)
}

/** Hostiles some teammate of `self` sees, each once, in roster order. */
export function linkedContacts(self: AircraftState, aircraft: readonly AircraftState[]): AircraftState[] {
  const seen = new Set<string>()
  for (const mate of teammatesOf(self, aircraft)) {
    for (const contact of radarContacts(mate, aircraft, null)) if (isHostile(self, contact.entity)) seen.add(contact.entity.id)
  }
  return aircraft.filter(entity => seen.has(entity.id))
}
