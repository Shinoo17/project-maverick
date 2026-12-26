/*
The light of one moment: sky colours, the sun's colour and what falls on the ground, from the
weather, the sun's height and how high the eye is. Plain numbers, ported from `updateSky` in
example/Strata-Weather.html. The parts under "the maps" are the game's own: how much of each map's
midday light is left.
*/
import { MathUtils, Vector3 } from 'three'
import { closedSky, precipitation, type WeatherState } from '../../game/weather/WeatherSystem'
import type { SkyLook } from '../../game/weather/tuning'

const { smoothstep, lerp } = MathUtils
const vec = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)

/** Where the moon stands on every night, and how low the key light may shine: shadows end somewhere. */
export const moonDirection = vec(-.305, .295, -1).normalize()
/** What the example gives a clear midday: the maps' own light stands for exactly this. */
const clearSun = vec(1.21, 1.052, .89)
const clearHorizon = vec(.502, .727, 1.06)
const lowestKey = Math.sin(MathUtils.degToRad(7))
/** What a covered sun leaves of the sky's light. Really far less, but a pilot's eyes adapt. */
const ECLIPSED_SKY = .13
/** And of its own: the corona. Never 0, for the sun's disc is drawn from it. */
const CORONA_LIGHT = .035

export class SkyLight {
  /** 0 at night, 1 by day. */
  day = 1
  /** Radiance of the sun as clouds and haze take it, of the zenith and of the horizon. */
  readonly sun = vec()
  /** The same of what an eclipse leaves uncovered: as bright as ever, only smaller. */
  readonly disc = vec()
  readonly zenith = vec()
  readonly horizon = vec()

  // The maps. Tints are 1 on a clear midday, and follow the example's sun and horizon from there.
  /** Direct light of the sun, or of the moon at night. */
  readonly sunTint = vec(1, 1, 1)
  /** Light from the sky. */
  readonly skyTint = vec(1, 1, 1)
  /** Both together, on something white in the open: vapor, smoke, foam. */
  readonly airTint = vec(1, 1, 1)
  /** Towards the light that casts the shadows. */
  readonly key = vec(0, 1, 0)
  /** Closed cloud deck, 0–1, and fair-weather clouds, 0–1. */
  cover = 0
  cumulus = 0
  /** Share of the sun that reaches the ground, and that reaches the eye's height. */
  sunlight = 1
  sunlightHere = 1
  /** Wet ground is darker. The weather's own gloom is in the tints. */
  light = 1

  /**
  `altitude`: the eye's height in km on the weather's own scale (a map may move its cloud base).
  `sunlit`: share of the sun's disc that an eclipse leaves uncovered. `umbra`: the moon can cover all of it.
  */
  update(w: Readonly<WeatherState>, look: Readonly<SkyLook>, toSun: Vector3, altitude: number, sunlit = 1, umbra = true) {
    const elevation = MathUtils.radToDeg(Math.asin(MathUtils.clamp(toSun.y, -1, 1)))
    const day = this.day = smoothstep(elevation, -9, 6)
    const gold = smoothstep(elevation, -10, 0) * (1 - smoothstep(elevation, 0, 36))
    const dark = .4 * w.sheet + .38 * w.storm
    const above = smoothstep(altitude * 1000, w.base, w.base + w.thick * 1.1)
    const weather = dark * (1 - above)
    const power = look.sunPower * .01 * smoothstep(elevation, -4, 13)
    const { sun, zenith, horizon } = this
    sun.set(1.21, 1.052 - .68 * gold, .89 - .8 * gold).multiplyScalar(power * (1 - weather * .7))
    zenith.set(.022, .148, .406).multiplyScalar(day * (1 - weather) * Math.exp(-altitude * .088))
      .add(vec(.005, .012, .035)).addScaledVector(vec(.15, .044, .04), gold).addScaledVector(vec(.004, .008, .02), 1 - day)
    horizon.set(.49, .70, 1).multiplyScalar(day * (1 - weather * .96) * (1 - .62 * gold))
      .addScaledVector(vec(.95, .38, .085), gold * (1 - weather) ** 2).add(vec(.018, .035, .071)).addScaledVector(vec(.023, .037, .077), 1 - day)
    const falling = precipitation(w), low = 1 - smoothstep(altitude, 1.6, 3.95)
    const winter = falling.snow * low, desert = falling.dust * low
    horizon.lerp(vec(.55, .68, .835).multiplyScalar(.065 + day * .83), winter * .87)
    zenith.lerp(vec(.205, .32, .51).multiplyScalar(.055 + day), winter * .7)
    sun.multiply(vec(1 - .23 * winter, 1 - .1 * winter, 1 + .14 * winter))
    horizon.lerp(vec(.91, .49, .172).multiplyScalar(.056 + day * .83), desert * .95)
    zenith.lerp(vec(.39, .25, .135).multiplyScalar(.055 + day), desert * .94)
    sun.multiply(vec(1 + .04 * desert, 1 - .42 * desert, 1 - .76 * desert)).multiplyScalar(1 - .34 * desert)

    // The moon covers the sun. The eye makes up for much of what is lost, so the sky goes down slower than
    // the sun until its last sliver goes. After sunset there is nothing left to cover.
    this.disc.copy(sun)
    const left = lerp(1, ECLIPSED_SKY + (1 - ECLIPSED_SKY) * sunlit ** .75, day)
    sun.multiplyScalar(CORONA_LIGHT + (1 - CORONA_LIGHT) * sunlit)
    zenith.multiplyScalar(left); horizon.multiplyScalar(left)
    this.day = day * left

    const rain = Math.min(1, falling.rain / .6)
    const blown = Math.max(falling.snow, falling.dust)
    this.cover = Math.max(closedSky(w), .75 * blown)
    this.cumulus = smoothstep(w.cover, 6, 36)
    // The sun comes back above the deck.
    this.sunlight = 1 - .97 * this.cover
    this.sunlightHere = lerp(this.sunlight, 1, above)
    this.light = 1 - .27 * rain * (1 - above)

    // Moonlight is a few thousandths of the sun. A pilot's eyes adapt, so the game keeps far more.
    const moon = 1 - smoothstep(elevation, -9, -3)
    this.sunTint.copy(sun).divide(clearSun).addScaledVector(vec(.10, .14, .22), moon)
    // Shadows take the colour of the horizon: blue by day, orange with a low sun, slate under a storm.
    this.skyTint.copy(horizon).divide(clearHorizon).multiplyScalar(.95).addScalar(.05 * left).addScaledVector(vec(.09, .108, .15), 1 - this.day)
      .multiplyScalar(look.ambient * .01)
    this.airTint.copy(this.skyTint).multiplyScalar(.45).addScaledVector(this.sunTint, .55 * this.sunlightHere)
      // Under a deck the light comes from everywhere, so white things stay fairly bright.
      .addScaledVector(this.skyTint, .28 * (1 - this.sunlightHere))
    // All around, past the edge of the moon's shadow, it is still day: a sunset on every side. It colours
    // the horizon and the haze, and comes after the tints, for it hardly lights the ground.
    if (umbra) horizon.addScaledVector(vec(.115, .052, .024), day * (1 - sunlit) ** 6 * (1 - weather) ** 2)
    this.key.copy(elevation < -4 ? moonDirection : toSun)
    if (this.key.y < lowestKey) {
      const flat = Math.sqrt((1 - lowestKey * lowestKey) / Math.max(1e-6, this.key.x ** 2 + this.key.z ** 2))
      this.key.set(this.key.x * flat, lowestKey, this.key.z * flat)
    }
  }
}
