/*
The day of the year and the time of day, as presets. The sun's place comes from both.

The maps light their ground from the north-east. That is where the sun stands on a mid-morning
in the southern hemisphere: midsummer gives the light of Saltwind, Sea & Islands and Crimson
Canyon (62° up), and midwinter gives Alps Valley's (27° up). So one latitude serves every map,
and each map's own light is one of the presets.
*/
export const dayPresets = ['summer', 'equinox', 'winter'] as const
export type DayPreset = typeof dayPresets[number]
/** 'aurora' is the same hour as 'night', with the northern lights. */
export const timePresets = ['dawn', 'morning', 'noon', 'afternoon', 'sunset', 'dusk', 'night', 'aurora'] as const
export type TimePreset = typeof timePresets[number]

export interface DayTime {
  readonly day: DayPreset
  readonly time: TimePreset
  /** Any hour instead of the preset's, 0–24: the Studio's time slider. `time` then only says whether there are northern lights. */
  readonly hour?: number
}

export interface SunPlace {
  /** Local solar time, 0–24. */
  hour: number
  /** Degrees above the horizon; negative at night. */
  elevation: number
  /** Unit vector towards the sun: +X north, +Y up, +Z east. */
  direction: readonly [x: number, y: number, z: number]
}

const latitude = 33 * Math.PI / 180
const tilt: Record<DayPreset, number> = { summer: 23.4, equinox: 0, winter: -23.4 }
const declination = (day: DayPreset) => tilt[day] * Math.PI / 180

/** Hours from noon to sunset. */
export const halfDay = (day: DayPreset) => Math.acos(-Math.tan(latitude) * Math.tan(declination(day))) * 12 / Math.PI

/** Dawn, sunset and dusk follow the length of the day, so they look the same in every season. */
export function hourOf({ day, time, hour }: DayTime) {
  if (hour !== undefined) return hour
  const half = halfDay(day)
  switch (time) {
    case 'dawn': return 12 - half + .4
    case 'morning': return 10.25
    case 'noon': return 12
    case 'afternoon': return 12 + half * .62
    case 'sunset': return 12 + half - .28
    case 'dusk': return 12 + half + .62
    default: return 23
  }
}

/** Towards the sun, from its angle past noon and its declination, both in radians. */
export function solarDirection(angle: number, d: number): SunPlace['direction'] {
  const x = Math.sin(d) * -Math.cos(latitude) + Math.cos(d) * Math.cos(angle) * Math.sin(latitude)
  const y = Math.sin(d) * Math.sin(latitude) + Math.cos(d) * Math.cos(angle) * Math.cos(latitude)
  return [x, y, -Math.cos(d) * Math.sin(angle)]
}
/** The other way round, for any direction in the sky. */
export function solarPlace([x, y, z]: SunPlace['direction']) {
  const sine = y * Math.sin(latitude) - x * Math.cos(latitude)
  return { angle: Math.atan2(-z, x * Math.sin(latitude) + y * Math.cos(latitude)), declination: Math.asin(Math.min(1, Math.max(-1, sine))) }
}

/** The preset whose light an hour is closest to, for a name. Never 'aurora'. */
export function timeNear(day: DayPreset, hour: number): TimePreset {
  const apart = (time: TimePreset) => { const gap = Math.abs(hourOf({ day, time }) - hour) % 24; return Math.min(gap, 24 - gap) }
  // Night has no one hour: it lasts from dusk to dawn.
  if (hour > hourOf({ day, time: 'dusk' }) + .4 || hour < hourOf({ day, time: 'dawn' }) - 1) return 'night'
  return timePresets.filter(time => time !== 'aurora' && time !== 'night').reduce((best, time) => apart(time) < apart(best) ? time : best)
}

export function sunAt(when: DayTime): SunPlace {
  const hour = hourOf(when), direction = solarDirection((hour - 12) * Math.PI / 12, declination(when.day))
  return { hour, elevation: Math.asin(direction[1]) * 180 / Math.PI, direction }
}

/** 'HH:MM' for the menu. */
export function clockText(hour: number) {
  const minutes = Math.round(hour * 60) % 1440
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}
