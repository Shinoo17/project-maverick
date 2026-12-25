/*
What the Studio works out about the sky it shows: where the sun stands, where the clouds hang, the camera
angles onto them, and the colours of a whole day for the time slider.
*/
import { Vector3 } from 'three'
import { mapDayTime } from '../../content/maps'
import { sunAt, type DayPreset, type DayTime } from '../../game/weather/daytime'
import type { WeatherState } from '../../game/weather/presets'
import type { SkyLook, WeatherTuning } from '../../game/weather/tuning'
import type { StudioView } from '../../render/studio/studioView'
import { mapLight } from '../../render/weather/mapAir'
import { SkyLight } from '../../render/weather/sky'

/** The day and time are the map's own, so it is lit by exactly the light it was made in. */
export function isOwnLight(mapId: string, { day, time, hour }: DayTime) {
  const own = mapDayTime(mapId)
  return hour === undefined && own.day === day && own.time === time
}

/** Where the sun stands: the slider's place, the chosen time, or the light the map was made in. */
export function sunOf({ mapId, when, tuning }: { mapId: string; when: DayTime; tuning: WeatherTuning }): { elevation: number; azimuth: number } {
  if (tuning.sun) return tuning.sun
  const [x, y, z] = isOwnLight(mapId, when) ? mapLight(mapId).sun : sunAt(when).direction
  return { elevation: Math.atan2(y, Math.hypot(x, z)) * 180 / Math.PI, azimuth: (Math.atan2(z, x) * 180 / Math.PI + 360) % 360 }
}

/** The cloud deck as the map hangs it, metres. */
export function cloudDeck(mapId: string, weather: { base: number; thick: number }) {
  const light = mapLight(mapId), base = Math.max(light.floor + 350, light.cloudBase(weather.base))
  return { base, top: base + weather.thick }
}

export type CloudAngle = 'ground' | 'under' | 'inside' | 'above' | 'high' | 'sun'
/** Moves only what the angle is about: the height or the direction. The place on the map stays. */
export function cloudAngle(view: StudioView, angle: CloudAngle, deck: { base: number; top: number }, ground: number, sun: { elevation: number; azimuth: number }) {
  const { eye } = view
  if (angle === 'ground') { eye.y = ground + 3; view.pitch = 12 }
  if (angle === 'under') { eye.y = Math.max(ground + 30, deck.base - 500); view.pitch = 14 }
  if (angle === 'inside') { eye.y = Math.max(ground + 30, (deck.base + deck.top) / 2); view.pitch = 0 }
  if (angle === 'above') { eye.y = deck.top + 500; view.pitch = -10 }
  if (angle === 'high') { eye.y = Math.max(15_000, deck.top + 4000); view.pitch = -35 }
  if (angle === 'sun') { view.heading = sun.azimuth; view.pitch = Math.min(80, Math.max(-5, sun.elevation - 6)) }
}

/** Moments of the day strip: one every half hour, midnight to midnight. */
const MOMENTS = 48
export interface DayStrip { colours: string[]; elevations: number[] }
/** The sky's own colour, low over the horizon, and the sun's height through one day under one weather. */
export function dayStrip(day: DayPreset, weather: Readonly<WeatherState>, look: Readonly<SkyLook>): DayStrip {
  const light = new SkyLight(), toSun = new Vector3(), colours: string[] = [], elevations: number[] = []
  const channel = (value: number) => Math.round(255 * Math.pow(1 - Math.exp(-1.15 * Math.max(0, value)), 1 / 1.8))
  for (let i = 0; i <= MOMENTS; i++) {
    const sun = sunAt({ day, time: 'noon', hour: i / MOMENTS * 24 })
    light.update(weather, look, toSun.set(...sun.direction), .3)
    const { horizon: h, zenith: z } = light
    colours.push(`rgb(${channel(h.x * .55 + z.x * .45)} ${channel(h.y * .55 + z.y * .45)} ${channel(h.z * .55 + z.z * .45)})`)
    elevations.push(sun.elevation)
  }
  return { colours, elevations }
}
