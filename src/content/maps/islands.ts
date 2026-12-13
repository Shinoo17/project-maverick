import type { MapDefinition } from './types'
import { sharedMatch } from './shared'
import { airfieldSurface } from './archipelago'

export const islands: MapDefinition = {
  id: 'islands', status: 'ready', pveModes: ['tdm'],
  name: { en: 'Sea & Islands', th: 'ทะเลและหมู่เกาะ' },
  info: { en: 'Coastal airbase · Andaman arches · winding straits', th: 'ฐานทัพริมทะเล · ซุ้มหินอันดามัน · ช่องแคบคดเคี้ยว' },
  flight: { scene: 'islands' },
  world: { islands: true, airfield: airfieldSurface },
  match: sharedMatch,
}
