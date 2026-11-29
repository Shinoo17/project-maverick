import type { MapDefinition } from './types'

/** The desert training range: the one hand-made map. No edge; a 17.5 km canyon opens 3.5 km
 * straight ahead of the spawn, with two tunnels, five bridges and rock spires; three ring
 * courses (pause menu › COURSE). */
export const flatRange: MapDefinition = {
  id: 'flat-range', status: 'ready', pveModes: ['tdm'],
  name: { en: 'Flat Training Range', th: 'สนามฝึกพื้นราบ' },
  info: { en: 'No edge · canyon, tunnels & bridges · ring courses', th: 'ไม่มีขอบเขต · หุบเขา อุโมงค์ สะพาน · สนามวงแหวน' },
  flight: { scene: 'range' },
  world: { boundless: true, canyon: true, courses: true },
}
