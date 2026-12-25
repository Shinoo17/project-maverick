/*
What happens between two weathers, and between two places of the sun, when the player picks another
one in flight. Plain numbers on simulation time, so a paused flight holds the change where it is.
*/
import { weatherKeys, type WeatherKey, type WeatherState } from './presets'
import { solarDirection, solarPlace } from './daytime'

/** Seconds of flight that a change picked by the player takes. */
export const CHANGE_SECONDS = 30
/** Before this much flight there is nothing to change from: the pick is the weather to start in. */
export const SETUP_SECONDS = 1

const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** 0 up to `from`, 1 from `to` on, with soft ends. */
const ease = (t: number, from = 0, to = 1) => { const u = Math.min(1, Math.max(0, (t - from) / (to - from))); return u * u * (3 - 2 * u) }

/**
The air on the way from one weather to another, `t` 0–1. Clouds gather before anything falls from
them, and it stops falling before they open. Rain turns to snow through a lull, never into dust.
*/
export function changeWeather(from: Readonly<WeatherState>, to: Readonly<WeatherState>, t: number): Readonly<WeatherState> {
  if (t <= 0) return from
  if (t >= 1) return to
  const sky = to.rain > from.rain ? ease(t, 0, .8) : to.rain < from.rain ? ease(t, .2, 1) : ease(t)
  const comes = ease(t, .4, 1), goes = ease(t, 0, .6)
  const state = {} as WeatherState
  for (const key of weatherKeys) state[key] = mix(from[key], to[key], sky)
  // Haze goes with 1 / visibility. Blended in km, fog would arrive all at once in the last seconds.
  state.visibility = 1 / mix(1 / from.visibility, 1 / to.visibility, sky)
  state.bow = mix(from.bow, to.bow, to.bow > from.bow ? ease(t, .5, 1) : ease(t, 0, .5))

  const amount = (a: number, b: number) => mix(a, b, b > a ? comes : goes)
  const share = (w: Readonly<WeatherState>, key: WeatherKey) => w.rain * w[key]
  const ice = amount(share(from, 'ice'), share(to, 'ice')), sand = amount(share(from, 'sand'), share(to, 'sand'))
  const rain = amount(from.rain - share(from, 'ice') - share(from, 'sand'), to.rain - share(to, 'ice') - share(to, 'sand'))
  state.rain = Math.max(0, rain) + ice + sand
  if (state.rain > 1e-5) { state.ice = ice / state.rain; state.sand = sand / state.rain }
  return state
}

type Direction = readonly [x: number, y: number, z: number]

/** The sun on its way from one place in the sky to another: along its daily path, the short way round the clock. */
export function sunBetween(from: Direction, to: Direction, t: number): Direction {
  if (t <= 0) return from
  if (t >= 1) return to
  const a = solarPlace(from), b = solarPlace(to), s = ease(t)
  let turn = b.angle - a.angle
  if (turn > Math.PI) turn -= 2 * Math.PI
  else if (turn < -Math.PI) turn += 2 * Math.PI
  return solarDirection(a.angle + turn * s, mix(a.declination, b.declination, s))
}
