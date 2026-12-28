import type { MapDefinition } from './types'
import { islandAirfield } from './islandLayout'

/** Five a side over the base, the dish and the lake, with the high range to the north to hide behind
 * (src/game/combat/sight.ts). The teams start 8 km apart, west and east, clear of every slope under them. */
const centre = { x: 1400, z: 3600 }
const line = (x: number, ahead: number) => [
  { x, y: 1700, z: centre.z }, { x, y: 1900, z: centre.z - 1500 }, { x, y: 1500, z: centre.z + 1500 },
  { x: x + ahead, y: 1600, z: centre.z - 750 }, { x: x + ahead, y: 1800, z: centre.z + 750 },
]

export const alpineIsland: MapDefinition = {
  id: 'alpine-island', status: 'ready', pveModes: ['tdm'],
  name: { en: 'Alpine Island', th: 'เกาะแอลป์' },
  info: { en: '32 × 32 km · peaks to 3,172 m · air base and giant dish · mountain lake', th: '32 × 32 กม. · ยอดเขาสูง 3,172 ม. · ฐานทัพและจานยักษ์ · ทะเลสาบบนเขา' },
  weather: 'clear', daytime: { day: 'winter', time: 'morning' },
  flight: { scene: 'island' },
  world: { island: true, airfield: islandAirfield },
  // The author's own snow line, and how far it may be moved: from snow at the shore to bare peaks.
  snow: { line: 1300, min: 300, max: 3200, step: 25 },
  match: { centre, spawns: { ally: line(centre.x - 4000, 500), enemy: line(centre.x + 4000, -500) } },
}
