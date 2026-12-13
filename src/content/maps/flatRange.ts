import type { MapDefinition } from './types'
import { airfieldSurface } from './saltwind'

/** The Saltwind training range: the one hand-made map. No edge; a 17.5 km canyon opens 3.5 km
 * straight ahead of the spawn, with two tunnels, five bridges and rock spires; three ring
 * courses (pause menu › COURSE). */
export const flatRange: MapDefinition = {
  id: 'flat-range', status: 'ready', pveModes: ['tdm'],
  name: { en: 'Saltwind Range', th: 'สนามฝึก Saltwind' },
  info: { en: 'Salt lake · alpine coast · canyon courses', th: 'ทะเลสาบเกลือ · เทือกเขาริมฝั่ง · คอร์สหุบเขา' },
  flight: { scene: 'range' },
  world: { boundless: true, canyon: true, courses: true, airfield: airfieldSurface },
  // Five a side for 5v5: a line of three 6 km apart across the range's west half, facing each
  // other, and two more 500 m nearer the middle, between them. The canyon's mesa starts at x 2.8
  // km, so the points and the centre stay west of it; the combat bot's edge guard turns for the
  // origin past 5 km, so every point is inside that.
  match: {
    centre: { x: -1500, z: 0 },
    spawns: {
      ally: [{ x: -1500, y: 1500, z: -3000 }, { x: -3000, y: 1700, z: -3000 }, { x: 0, y: 1300, z: -3000 },
        { x: -2250, y: 1400, z: -2500 }, { x: -750, y: 1600, z: -2500 }],
      enemy: [{ x: -1500, y: 1500, z: 3000 }, { x: 0, y: 1700, z: 3000 }, { x: -3000, y: 1300, z: 3000 },
        { x: -750, y: 1400, z: 2500 }, { x: -2250, y: 1600, z: 2500 }],
    },
  },
}
