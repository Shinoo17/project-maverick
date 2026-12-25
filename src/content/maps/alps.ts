import type { MapDefinition } from './types'

/** Deep valleys with two low-level routes: 93 km for checkpoints, and 41 km to a clearing kept free
 * for a strike target. Playground only for now. Both are in alpsWorld.ts. */
export const alps: MapDefinition = {
  id: 'alps', status: 'planned', pveModes: [],
  name: { en: 'Alps Valley', th: 'หุบเขาแอลป์' },
  info: { en: '36 × 36 km · mountain valleys · three lakes · bridges to fly under', th: '36 × 36 กม. · หุบเขาสูง · ทะเลสาบ 3 แห่ง · สะพานให้บินลอด' },
  flight: { scene: 'alps' },
  weather: 'clear', daytime: { day: 'winter', time: 'morning' },
  world: { alps: true },
}
