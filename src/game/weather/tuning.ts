/*
Single weather values on top of a preset, for the Studio's Weather page (features/studio). Players
only get presets.

`FlightSession.weatherTuning` holds the patch. The scene reads it every frame, so a slider that
writes a new patch and calls `session.invalidate()` shows at once, paused or not. An empty patch is
the preset. `weatherControls` describes every slider and switch: label, range, step, unit, group.
*/
import { eclipseKinds } from './eclipse'
import type { WeatherKey, WeatherState } from './presets'

/** How the sky is drawn, whatever the weather. */
export interface SkyLook {
  /** Percent. */
  sunPower: number
  ambient: number
  scatter: number
  cloudShadows: boolean
  godRays: boolean
  /** Reuse of the last frames' clouds, against grain. */
  temporal: boolean
  autoLightning: boolean
  /** Strikes a minute, at full storm. */
  lightningRate: number
  /** Percent. */
  lightningPower: number
  auroraPower: number
  auroraCover: number
  auroraSpeed: number
  auroraTurb: number
  /** Lower edge of the aurora, km. */
  auroraHeight: number
  /** Index into `auroraPalettes`. */
  auroraPalette: number
  /** Clouds: share of the picture's width and height (percent), most steps along a ray, and steps from each of them
   * towards the sun. 0 = from Graphics. */
  cloudScale: number
  cloudSteps: number
  cloudLightSteps: number
  /** The fine work on sunlight: everything below, and flares that follow how much of the sun shows. Off: as it was before, to compare. */
  refined: boolean
  /** Percent: fine lines in the sun's star, haze lit from behind, bright edges and leaves against the sun, sky light and
   * shade in the folds of the land, and how far the eye adapts to brightness. */
  starDetail: number
  sunHaze: number
  backlight: number
  landDepth: number
  adaptation: number
  /** Seconds the eye takes to adapt. */
  adaptTime: number
  /** Index into `eclipseKinds`. */
  eclipseKind: number
}

export const defaultLook: Readonly<SkyLook> = {
  sunPower: 100, ambient: 100, scatter: 100, cloudShadows: true, godRays: true, temporal: true,
  autoLightning: true, lightningRate: 8, lightningPower: 105,
  auroraPower: 100, auroraCover: 79, auroraSpeed: 100, auroraTurb: 64, auroraHeight: 102, auroraPalette: 0,
  cloudScale: 0, cloudSteps: 0, cloudLightSteps: 0,
  refined: true, starDetail: 100, sunHaze: 100, backlight: 100, landDepth: 100, adaptation: 100, adaptTime: .8, eclipseKind: 0,
}

/** [name, lower, middle, upper, fringe], sRGB hex. */
export const auroraPalettes = [
  ['Boreal spectrum', 0x27ff75, 0x16e5ed, 0x8551ff, 0xff6ac2],
  ['Oxygen green', 0x72ff63, 0x14ffa6, 0x20bcd9, 0xfb9665],
  ['Glacier blue', 0x18f5ff, 0x3980ff, 0x8d5aff, 0x34ffc9],
  ['Magnetic violet', 0x9661ff, 0x4779ff, 0xff4ea9, 0x47ffdb],
  ['Rose horizon', 0xff5988, 0xec67ff, 0x704fff, 0xffb451],
] as const

export interface WeatherTuning {
  weather?: Partial<WeatherState>
  look?: Partial<SkyLook>
  /** The sun's place in degrees (azimuth clockwise from north), instead of the time of day. */
  sun?: { elevation: number; azimuth: number }
}

type LookKey = keyof SkyLook
interface Range { label: string; min: number; max: number; step: number; unit: string }
type Control = { group: 'weather' | 'wind' | 'light' | 'lightning' | 'aurora' | 'graphics' } & (Range | { label: string; toggle: true })
const range = (group: Control['group'], label: string, min: number, max: number, step: number, unit = '%'): Control => ({ group, label, min, max, step, unit })
const toggle = (group: Control['group'], label: string): Control => ({ group, label, toggle: true })

export const weatherControls: Record<WeatherKey, Control> = {
  cover: range('weather', 'Cloud coverage', 0, 100, 1),
  density: range('weather', 'Cloud density', 0, 160, 1),
  base: range('weather', 'Cloud base', 400, 6000, 50, 'm'),
  thick: range('weather', 'Cloud thickness', 300, 6500, 50, 'm'),
  scale: range('weather', 'Cloud scale', 40, 240, 1),
  sheet: range('weather', 'Layered cloud', 0, 1, .01, ''),
  storm: range('weather', 'Storm towers', 0, 1, .01, ''),
  rain: range('weather', 'Precipitation', 0, 100, 1),
  ice: range('weather', 'Share of snow', 0, 1, .01, ''),
  sand: range('weather', 'Share of dust', 0, 1, .01, ''),
  humidity: range('weather', 'Humidity', 0, 100, 1),
  fog: range('weather', 'Fog density', 0, 100, 1),
  bank: range('weather', 'Fog near the ground', 0, 1, .01, ''),
  visibility: range('weather', 'Visibility', 2, 120, 1, 'km'),
  bow: range('weather', 'Rainbow', 0, 1, .01, ''),
  wind: range('wind', 'Wind speed', 0, 220, 1, 'km/h'),
  turb: range('wind', 'Turbulence', 0, 100, 1),
  evolve: range('wind', 'Cloud evolution', 0, 350, 5),
}

export const lookControls: Record<LookKey, Control> = {
  sunPower: range('light', 'Sunlight', 0, 200, 1),
  ambient: range('light', 'Ambient light', 0, 200, 1),
  scatter: range('light', 'Scattering', 0, 200, 1),
  cloudShadows: toggle('light', 'Cloud shadows'),
  godRays: toggle('light', 'God rays'),
  autoLightning: toggle('lightning', 'Automatic lightning'),
  lightningRate: range('lightning', 'Lightning rate', 1, 40, 1, '/min'),
  lightningPower: range('lightning', 'Lightning power', 10, 250, 5),
  auroraPower: range('aurora', 'Intensity', 0, 250, 1),
  auroraCover: range('aurora', 'Coverage', 0, 100, 1),
  auroraSpeed: range('aurora', 'Speed', 0, 300, 5),
  auroraTurb: range('aurora', 'Turbulence', 0, 150, 1),
  auroraHeight: range('aurora', 'Base altitude', 85, 165, 1, 'km'),
  auroraPalette: range('aurora', 'Palette', 0, auroraPalettes.length - 1, 1, ''),
  temporal: toggle('graphics', 'Temporal reprojection'),
  cloudScale: range('graphics', 'Cloud resolution (0 = Graphics setting)', 0, 100, 1),
  cloudSteps: range('graphics', 'Ray steps (0 = Graphics setting)', 0, 156, 1, ''),
  cloudLightSteps: range('graphics', 'Light steps (0 = Graphics setting)', 0, 8, 1, ''),
  refined: toggle('light', 'Refined sunlight'),
  starDetail: range('light', 'Fine lines of the star', 0, 200, 1),
  sunHaze: range('light', 'Haze towards the sun', 0, 200, 1),
  backlight: range('light', 'Light from behind', 0, 200, 1),
  landDepth: range('light', 'Depth of the land', 0, 200, 1),
  adaptation: range('light', 'Eye adaptation', 0, 200, 1),
  adaptTime: range('light', 'Time to adapt', .3, 3, .1, 's'),
  eclipseKind: range('light', 'Kind of eclipse', 0, eclipseKinds.length - 1, 1, ''),
}

function patched<T extends object>(base: Readonly<T>, patch: Partial<T> | undefined, controls: Record<keyof T, Control>): Readonly<T> {
  if (!patch) return base
  const result: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(patch)) {
    const control = controls[key as keyof T]
    if (!control) continue
    if ('toggle' in control) { if (typeof value === 'boolean') result[key] = value }
    else if (typeof value === 'number' && Number.isFinite(value)) result[key] = Math.min(control.max, Math.max(control.min, value))
  }
  return result as T
}

export const tunedWeather = (preset: Readonly<WeatherState>, tuning?: WeatherTuning) => patched(preset, tuning?.weather, weatherControls)
const looks = new WeakMap<Partial<SkyLook>, Readonly<SkyLook>>()
/** One object for one patch: the clouds start afresh whenever the look is another. */
export function tunedLook(tuning?: WeatherTuning): Readonly<SkyLook> {
  const patch = tuning?.look
  if (!patch) return defaultLook
  let look = looks.get(patch)
  if (!look) looks.set(patch, look = patched(defaultLook, patch, lookControls))
  return look
}
