import type { MapDefinition } from './types'

/** Two waterfalls 1,800 m high between a river plateau and a plain of flat-topped mountains, with three
 * planned routes. Playground only for now. The land and the routes are in fallsWorld.ts. */
export const falls: MapDefinition = {
  id: 'falls', status: 'planned', pveModes: [],
  name: { en: 'Worldsend Falls', th: 'น้ำตกสุดขอบโลก' },
  info: { en: '39 × 39 km · waterfalls 1,800 m high · river plateau · narrow gorge', th: '39 × 39 กม. · น้ำตกสูง 1,800 ม. · แม่น้ำบนที่ราบสูง · หุบแคบ' },
  flight: { scene: 'falls' },
  weather: 'clear', daytime: { day: 'equinox', time: 'morning' },
  world: { falls: true },
}
