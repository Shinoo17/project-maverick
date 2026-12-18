/*
Terrain masking: what the map's solid ground hides from sensors. One rule for every reader, so
what the HUD shows, what can be locked and what a missile's seeker tracks always agree:

- radar.ts: an aircraft behind terrain is not painted and not seen visually (so it cannot be
  locked, and drops off the scope and the datalink);
- targeting.ts: a lock on a masked target runs the same grace timer as one outside the cone;
- seeker.ts: a masked target bleeds the missile lock away;
- rwr.ts: a hostile radar behind terrain does not show;
- missiles.ts: an active seeker loses a masked target and flies on memory or searches; a radar
  missile's datalink needs its launcher's radar to paint the target;
- the combat bot (botPilot.ts) only perceives what it or a teammate can see.

Only Sea & Islands has terrain to hide behind so far (content/maps/islandSight.ts). Every other
map answers clear, as before.
*/
import { hitsIsland } from '../../content/maps/archipelago'
import { islandSightClear } from '../../content/maps/islandSight'
import type { AircraftState, Vec3 } from '../state/WorldState'

/** The map flags that decide what solid ground there is (they ride on every aircraft). */
export type SightMap = Pick<AircraftState, 'islands'>

/** True when terrain does not block the line from `a` to `b` on `map`. */
export function clearSight(map: SightMap | undefined, a: Vec3, b: Vec3) {
  if (map?.islands) return islandSightClear(a.x, a.y, a.z, b.x, b.y, b.z)
  return true
}

/** True when the point is inside the map's solid ground, as for an aircraft (missiles.ts). */
export function solidGround(map: SightMap | undefined, p: Vec3) {
  return !!map?.islands && hitsIsland(p.x, p.y, p.z)
}
