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
  // Two lines of three, 6 km apart across the range's west half, facing each other. The canyon's
  // mesa starts at x 2.8 km, so the points and the centre stay west of it; the combat bot's
  // edge guard turns for the origin past 5 km, so every point is inside that.
  match: {
    centre: { x: -1500, z: 0 },
    spawns: {
      ally: [{ x: -1500, y: 1500, z: -3000 }, { x: -3000, y: 1700, z: -3000 }, { x: 0, y: 1300, z: -3000 }],
      enemy: [{ x: -1500, y: 1500, z: 3000 }, { x: 0, y: 1700, z: 3000 }, { x: -3000, y: 1300, z: 3000 }],
    },
  },
}
