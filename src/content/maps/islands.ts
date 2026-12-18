import type { MapDefinition } from './types'
import { airfieldSurface } from './archipelago'

/** Five a side, over the karst field: the centre sits over the middle of the winding passage,
 * between the tallest towers (karsts.ts), so a jet can dive in and use the rock to break a lock
 * (src/game/combat/sight.ts). The teams start 8 km apart, south and north, above every karst
 * (top 842 m) and every summit (1184 m), and inside the combat bot's 5.7 km square. */
const centre = { x: 500, z: 2300 }
const line = (x: number, ahead: number) => [
  { x, y: 1500, z: centre.z }, { x, y: 1700, z: centre.z - 1500 }, { x, y: 1300, z: centre.z + 1500 },
  { x: x + ahead, y: 1400, z: centre.z - 750 }, { x: x + ahead, y: 1600, z: centre.z + 750 },
]

export const islands: MapDefinition = {
  id: 'islands', status: 'ready', pveModes: ['tdm'],
  name: { en: 'Sea & Islands', th: 'ทะเลและหมู่เกาะ' },
  info: { en: 'Coastal airbase · Andaman arches · winding straits', th: 'ฐานทัพริมทะเล · ซุ้มหินอันดามัน · ช่องแคบคดเคี้ยว' },
  flight: { scene: 'islands' },
  world: { islands: true, airfield: airfieldSurface },
  match: { centre, spawns: { ally: line(-3500, 500), enemy: line(4500, -500) } },
}
