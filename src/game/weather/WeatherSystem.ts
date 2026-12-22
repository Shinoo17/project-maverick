export const weatherKinds = ['sunny', 'cloudy', 'rain', 'storm'] as const
export type WeatherKind = typeof weatherKinds[number]

/** Seconds since flight start. A change begins at 'at' and takes 'duration' seconds (0 = cut). */
export type WeatherConfig = WeatherKind | {
  readonly initial: WeatherKind
  readonly changes: readonly { at: number; to: WeatherKind; duration?: number }[]
}

export interface WeatherState {
  /** Extra cloud cover over the fair-weather sky, precipitation and storm strength, all 0–1. */
  cover: number
  rain: number
  storm: number
}

export const weatherPresets: Record<WeatherKind, Readonly<WeatherState>> = {
  sunny: { cover: 0, rain: 0, storm: 0 },
  cloudy: { cover: .78, rain: 0, storm: 0 },
  rain: { cover: 1, rain: 1, storm: 0 },
  storm: { cover: 1, rain: 1, storm: 1 },
}

/** Samples simulation time directly so pause, time scaling, restart and seeking need no timers. */
export class WeatherSystem {
  constructor(private readonly config: WeatherConfig = 'sunny') {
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
        const blend = t * t * (3 - 2 * t)
        return {
          cover: state.cover + (next.cover - state.cover) * blend,
          rain: state.rain + (next.rain - state.rain) * blend,
          storm: state.storm + (next.storm - state.storm) * blend,
        }
      }
      state = next
    }
    return state
  }
}
