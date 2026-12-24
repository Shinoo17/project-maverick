/*
What the Arcade map page shows for a stage: its small 3D map (baked from the real terrain by
scripts/arcade-charts.ts into charts.json) and each mode's draft rules. The numbers here are
first proposals from docs/arcade-idea.md; the modes will tune them when they are built.
*/
import charts from './charts.json'

interface At { x: number; y: number }
/** All positions are pixels in the 1440 × 810 chart picture. */
export interface StageChart {
  /** Compass direction at the top of the picture. */
  up: 'north' | 'west'
  metresPerPixel: number
  /** Metres at full white in the height picture. */
  peak: number
  /** How much the 3D map stretches heights, so low ground still reads as relief. */
  lift: number
  /** Look down more steeply, where near walls would hide the route. */
  steep?: boolean
  /** SVG path the player flies, or the targets on Interception, and its length in metres. */
  route?: string
  length?: number
  /** Heights in metres at even steps along the route: ground below, highest rock within 400 m and 720 m, and an example flight. */
  profile?: { ground: number[]; far: number[]; walls: number[]; flight: number[] }
  /** Silent Strike: per profile step, 1 where the radar sees the aircraft. */
  seen?: number[]
  /** Silent Strike: the profile step nearest the radar, where the attack happens. */
  strike?: number
  /** Precision Flight: height in metres and bank in degrees, right wing down is positive. */
  points?: (At & { alt: number; bank: number })[]
  dots?: At[]
  radar?: At & { label: string }
  sites?: At[]
  zone?: At & { r: number; radius: number }
  start?: At
  /** Survival: where each wave comes from, as an angle in the picture (clockwise from the top) and a compass bearing. */
  waves?: { angle: number; bearing: number; count: number }[]
}
export const chartSize = { width: 1440, height: 810 } as const
const catalog = charts as Record<string, StageChart>

export function getStageChart(stageId: string): StageChart {
  const chart = catalog[stageId]
  if (!chart) throw new Error(`arcadeChart: no chart for "${stageId}", run scripts/bake-arcade-charts.mjs`)
  return chart
}

/** Terrain Hugging: seconds to fly, and points per second at a height above the ground. */
export const hugging = { seconds: 90, scoring: [{ metres: 5, points: 100 }, { metres: 20, points: 75 }, { metres: 50, points: 45 }, { metres: 150, points: 0 }] } as const
/** Points per second at a height above the ground, between the rows above. */
export function huggingRate(metres: number): number {
  const rows = hugging.scoring, next = rows.findIndex(row => metres <= row.metres)
  if (next === 0) return rows[0].points
  if (next < 0) return 0
  const low = rows[next - 1], high = rows[next]
  return low.points + (high.points - low.points) * (metres - low.metres) / (high.metres - low.metres)
}
/** Interception: the targets' speed, which sets the time to the zone. */
export const interception = { targets: 4, metresPerSecond: 140 } as const
/** Missile Gauntlet: launches come closer together towards the end; every third is radar guided. */
const launches = 24, gauntletSeconds = 180
export const gauntlet = {
  seconds: gauntletSeconds,
  launches: Array.from({ length: launches }, (_, i) => ({ at: 6 + (gauntletSeconds - 12) * (i / (launches - 1)) ** .7, radar: i % 3 === 2 })),
} as const

export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`
export const kilometres = (metres: number) => `${(metres / 1000).toFixed(1)} km`
