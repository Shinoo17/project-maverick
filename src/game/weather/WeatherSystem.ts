import { weatherKeys, weatherPresets, type WeatherKind, type WeatherState } from './presets'

export { weatherKinds, weatherPresets, type WeatherKind, type WeatherState } from './presets'

/** Seconds since flight start. A change begins at 'at' and takes 'duration' seconds (0 = cut). */
export type WeatherConfig = WeatherKind | {
  readonly initial: WeatherKind
  readonly changes: readonly { at: number; to: WeatherKind; duration?: number }[]
}

/** Snow and dust blend by amount, not by share. Otherwise rain appears halfway from clear to snow. */
export function blendWeather(from: Readonly<WeatherState>, to: Readonly<WeatherState>, t: number): WeatherState {
  const state = {} as WeatherState
  for (const key of weatherKeys) state[key] = from[key] + (to[key] - from[key]) * t
  if (state.rain > 1e-5) for (const key of ['ice', 'sand'] as const) {
    const amount = from.rain * from[key] + (to.rain * to[key] - from.rain * from[key]) * t
    state[key] = Math.min(1, Math.max(0, amount / state.rain))
  }
  return state
}

/** Samples simulation time directly so pause, time scaling, restart and seeking need no timers. */
export class WeatherSystem {
  constructor(private readonly config: WeatherConfig = 'clear') {
    if (typeof config === 'string') return
    let end = 0
    for (const { at, duration = 0 } of config.changes) {
      if (at < end || duration < 0 || !Number.isFinite(at + duration)) {
        throw new RangeError('Weather changes need finite, non-negative times in order without overlap')
      }
      end = at + duration
    }
  }

  sample(seconds: number): Readonly<WeatherState> {
    if (typeof this.config === 'string') return weatherPresets[this.config]
    let state = weatherPresets[this.config.initial]
    for (const { at, to, duration = 0 } of this.config.changes) {
      if (seconds < at) break
      const next = weatherPresets[to]
      if (seconds < at + duration) {
        const t = (seconds - at) / duration
        return blendWeather(state, next, t * t * (3 - 2 * t))
      }
      state = next
    }
    return state
  }
}

export interface Precipitation {
  /** Rain, snow and dust in the air, each 0–1. */
  rain: number
  snow: number
  dust: number
}
export function precipitation({ rain, ice, sand }: Readonly<WeatherState>): Precipitation {
  const amount = rain / 100
  return { rain: amount * Math.max(0, 1 - ice - sand), snow: amount * ice, dust: amount * sand }
}

/** 0 under a mostly open sky, 1 under a closed deck. */
export function closedSky({ cover }: Readonly<WeatherState>) {
  const t = Math.min(1, Math.max(0, (cover - 45) / 40))
  return t * t * (3 - 2 * t)
}
