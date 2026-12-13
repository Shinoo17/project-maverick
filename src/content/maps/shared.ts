import type { MapDefinition } from './types'
import type { PveModeId } from '../pve/modes'

export const allPveModes: PveModeId[] = ['tdm', 'control-point', 'ctf', 'priority-target', 'flyover']

/** Match spawns for the survey grid and islands (above all peaks), five a side for 5v5: a line of three 6 km apart,
 * facing across the middle, and two more 500 m nearer it. Every point is well inside the edge and
 * the combat bot's edge guard (5 km). */
export const sharedMatch: NonNullable<MapDefinition['match']> = {
  centre: { x: 0, z: 0 },
  spawns: {
    ally: [{ x: 0, y: 1500, z: -3000 }, { x: -1500, y: 1700, z: -3000 }, { x: 1500, y: 1300, z: -3000 },
      { x: -750, y: 1400, z: -2500 }, { x: 750, y: 1600, z: -2500 }],
    enemy: [{ x: 0, y: 1500, z: 3000 }, { x: 1500, y: 1700, z: 3000 }, { x: -1500, y: 1300, z: 3000 },
      { x: 750, y: 1400, z: 2500 }, { x: -750, y: 1600, z: 2500 }],
  },
}
