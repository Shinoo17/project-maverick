/*
The water on the glass: the one place for how much of it there is and how it looks. The game reads
it from the weather of the moment (FlightWeather.ts); the Studio's Weather page, tab Glass, shows and
edits the same rows on any weather and copies them back into this file.

A row is the water at one strength of rain, or in one thickness of cloud. Between two rows the values
are blended, so the glass follows the rain from the first drops to 100 %.
*/
import type { DropOptions } from './rainny/RaindropSim'
import { KT_TO_MS, rainConfig } from './rainConfig'

export interface GlassWater {
  /** The thin film that softens the view, 0–1, before the airflow thins it. */
  film: number
  /** Small beads that land in 1/60 s on a 1024 × 768 glass, and their radius in pixels. */
  beads: number
  beadMin: number
  beadMax: number
  /** Chance of a large drop in the same time, and the radius: these grow heavy and run. */
  drops: number
  dropMin: number
  dropMax: number
  /** Largest drop left behind in a track, as a share of the drop that runs. */
  trail: number
  /** How well a drop holds on before it runs. 1 = the simulation's own. */
  cling: number
  /** Share of the airspeed the water feels. The air next to the glass is slow, so small beads feel least:
   * with the whole of it, anything below a downpour is swept off before it can be seen. */
  air: number
}
const keys = ['film', 'beads', 'beadMin', 'beadMax', 'drops', 'dropMin', 'dropMax', 'trail', 'cling', 'air'] as const satisfies readonly (keyof GlassWater)[]
const row = (...values: number[]) => Object.freeze(Object.fromEntries(keys.map((key, i) => [key, values[i]]))) as Readonly<GlassWater>

/** `at`: the strength of rain (`rain` in game/weather/presets.ts), or the thickness of cloud, 0–1. */
export const glassPresets = {
  // Rain: few fine beads first; heavy rain is large drops, close together, that run in tracks.
  //                           film beads bead radius drops  drop radius trail cling air
  drizzle: { of: 'rain', at: .1, water: row(.07, 16, 3.6, 6, .04, 16, 28, .25, 1.4, .3) },
  light: { of: 'rain', at: .22, water: row(.17, 30, 3.6, 6.8, .12, 18, 38, .28, 1.2, .37) },
  rain: { of: 'rain', at: .45, water: row(.36, 50, 3.6, 7.4, .27, 20, 48, .33, 1, .44) },
  heavy: { of: 'rain', at: .75, water: row(.56, 78, 3.6, 8, .46, 23, 60, .38, .85, .5) },
  downpour: { of: 'rain', at: 1, water: row(.75, 110, 3.6, 8.4, .6, 24, 68, .42, .7, .56) },
  // Cloud water arrives as mist: many fine beads, few of them heavy enough to run.
  cloudThin: { of: 'cloud', at: .4, water: row(.2, 44, 3.4, 7, .12, 22, 50, .3, 1, .38) },
  cloudThick: { of: 'cloud', at: 1, water: row(.5, 110, 3.4, 7, .3, 22, 50, .3, 1, .38) },
} as const satisfies Record<string, { of: 'rain' | 'cloud'; at: number; water: Readonly<GlassWater> }>
export type GlassKind = keyof typeof glassPresets
export const glassKinds = Object.keys(glassPresets) as GlassKind[]
const rowsOf = { rain: glassKinds.filter(kind => glassPresets[kind].of === 'rain'), cloud: glassKinds.filter(kind => glassPresets[kind].of === 'cloud') }

/** How the water is drawn and moves, whatever the amount. */
export interface GlassLook {
  /** Pixels a thick drop bends the view. */
  refraction: number
  /** Bend at the edges of the wet tracks. */
  filmRefraction: number
  specular: number
  blur: number
  haze: number
  vignette: number
  gravity: number
  turbulence: number
  /** How fast the beads go once no more water comes. */
  drying: number
}
export const defaultGlassLook: Readonly<GlassLook> = {
  refraction: rainConfig.maxRefraction, filmRefraction: rainConfig.wetRefract, specular: rainConfig.specular,
  blur: rainConfig.blurStrength, haze: rainConfig.fogStrength, vignette: rainConfig.vignette,
  gravity: rainConfig.gravity, turbulence: rainConfig.turbulence, drying: .022,
}

type Range = readonly [min: number, max: number, step: number]
export const glassControls: Record<keyof GlassWater, Range> = {
  film: [0, 1, .01], beads: [0, 200, 1], beadMin: [1, 10, .1], beadMax: [1, 14, .1], drops: [0, .8, .005], dropMin: [8, 40, 1], dropMax: [10, 90, 1],
  trail: [.2, .6, .01], cling: [.2, 3, .05], air: [0, 1, .01],
}
export const lookControls: Record<keyof GlassLook, Range> = {
  refraction: [256, 1024, 8], filmRefraction: [0, .05, .001], specular: [0, 2, .05], blur: [0, 1, .01], haze: [0, .5, .01], vignette: [0, 1, .01],
  gravity: [0, 2, .05], turbulence: [0, 3, .05], drying: [.002, .1, .001],
}

/** The Studio's edits. The game has none. */
export interface GlassTuning {
  presets?: Partial<Record<GlassKind, Partial<GlassWater>>>
  look?: Partial<GlassLook>
  /** Puts this water on the glass, whatever the weather. */
  show?: GlassShow
}
export interface GlassShow {
  rain: number
  cloud: number
  /** Airspeed and wind towards the right of the view, m/s. */
  speed: number
  wind: number
  /** The sky clock at the start of a repeated dash through the cloud, or null to stay in it. */
  pass: number | null
}
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
function patchOf<T extends object>(from: unknown, controls: Record<keyof T, Range>): Partial<T> {
  if (!isObject(from)) return {}
  return Object.fromEntries((Object.keys(controls) as (keyof T & string)[]).flatMap(key => {
    const value = from[key], [min, max] = controls[key]
    return typeof value === 'number' && Number.isFinite(value) ? [[key, Math.min(max, Math.max(min, value))]] : []
  })) as Partial<T>
}
/** Saved edits, without what this version does not know. */
export function parseGlass(from: unknown): Pick<GlassTuning, 'presets' | 'look'> {
  const data = isObject(from) ? from : {}, saved = isObject(data.presets) ? data.presets : {}, look = patchOf<GlassLook>(data.look, lookControls)
  const presets = Object.fromEntries(glassKinds.map(kind => [kind, patchOf<GlassWater>(saved[kind], glassControls)] as const).filter(([, patch]) => Object.keys(patch).length))
  return { ...(Object.keys(presets).length ? { presets } : {}), ...(Object.keys(look).length ? { look } : {}) }
}

export const glassRow = (kind: GlassKind, tuning?: GlassTuning): Readonly<GlassWater> => ({ ...glassPresets[kind].water, ...tuning?.presets?.[kind] })
export const glassLook = (tuning?: GlassTuning): Readonly<GlassLook> => ({ ...defaultGlassLook, ...tuning?.look })

const blend = (a: Readonly<GlassWater>, b: Readonly<GlassWater>, t: number) =>
  Object.fromEntries(keys.map(key => [key, a[key] + (b[key] - a[key]) * t])) as unknown as GlassWater

/** The water of this much rain or cloud, 0–1. Below the first row there is less of the same water. */
export function waterOf(of: 'rain' | 'cloud', amount: number, tuning?: GlassTuning): GlassWater {
  const kinds = rowsOf[of], at = Math.min(1, Math.max(0, amount)), next = kinds.findIndex(kind => glassPresets[kind].at >= at)
  const upper = kinds[next], end = glassPresets[upper].at, water = glassRow(upper, tuning)
  if (next > 0) { const lower = kinds[next - 1], start = glassPresets[lower].at; return blend(glassRow(lower, tuning), water, (at - start) / (end - start)) }
  const share = at / end
  return { ...water, film: water.film * share, beads: water.beads * share, drops: water.drops * share }
}

/** Rain and cloud at once: the greater amount of each, with the look of whichever brings more. */
export function mixWater(a: GlassWater, b: GlassWater): GlassWater {
  const share = a.beads + b.beads > 0 ? b.beads / (a.beads + b.beads) : 0
  return { ...blend(a, b, share), film: Math.max(a.film, b.film), beads: Math.max(a.beads, b.beads), drops: Math.max(a.drops, b.drops) }
}

/** Water thrown up from the sea, 0–1, as the rain that wets the glass as much. */
export const sprayRain = (spray: number) => .65 * spray ** 1.6

/** Cloud on the glass follows the cloud around the aircraft with a short lag, slower to leave. */
export const followCloud = (mist: number, inside: number, dt: number) => mist + (inside - mist) * Math.min(1, dt * (inside > mist ? 1.6 : 1.1))
/** A dash through a cloud some 500 m wide, again and again: seconds in it, and seconds from one to the next. */
const PASS_IN = 2.5, PASS_EVERY = 9
export const passing = (seconds: number) => (seconds % PASS_EVERY + PASS_EVERY) % PASS_EVERY < PASS_IN

/** Side wind, m/s, that pushes the drops as hard as the simulation's own strongest sway. */
const SIDE_WIND = 8

/** What the drop simulation runs on. `wind`: towards the right of the view, m/s. */
export function glassOptions(water: GlassWater, look: Readonly<GlassLook>, speed: number, wind: number) {
  const c = rainConfig, airspeed = speed * water.air / KT_TO_MS, raining = water.beads > 2
  const options: DropOptions = {
    airspeed, flowCenter: [c.flowCenterX, c.flowCenterY], flowSpread: c.flowSpread,
    airflow: c.airflow, turbulence: look.turbulence, crosswind: c.crosswind, sideWind: Math.min(1.5, Math.max(-1.5, wind / SIDE_WIND)),
    drag: c.drag, adhesion: water.cling, gravity: look.gravity,
    maxDrops: c.maxDrops, trailRate: c.trailRate, impactStreaks: c.impactStreaks,
    collisionRadius: c.collisionRadius, dropletsCleaningRadiusMultiplier: c.dropletsCleaningRadiusMultiplier,
    evaporation: raining ? 0 : look.drying * (1 + airspeed / 300),
    raining, rainIntensity: raining ? c.rainIntensity * water.film : 0,
    rainChance: raining ? water.drops : 0, rainLimit: raining ? Math.max(1, Math.round(water.drops * 15)) : 0,
    dropletsRate: raining ? water.beads : 0, dropletsSize: [water.beadMin, Math.max(water.beadMin, water.beadMax)],
    minR: water.dropMin, maxR: Math.max(water.dropMin + 1, water.dropMax),
    trailScaleRange: [.75 * water.trail, water.trail],
  }
  return { options, wetTarget: raining ? water.film / (1 + airspeed / 650) : 0 }
}
