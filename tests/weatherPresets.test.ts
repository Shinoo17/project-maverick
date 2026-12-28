import { describe, expect, it } from 'vitest'
import { MathUtils, PerspectiveCamera, Vector3 } from 'three'
import { getMap, flightMaps, mapDayTime } from '../src/content/maps'
import { clockText, dayPresets, hourOf, sunAt, timePresets } from '../src/game/weather/daytime'
import { blendWeather, closedSky, precipitation, weatherKinds, weatherPresets } from '../src/game/weather/WeatherSystem'
import { weatherKeys } from '../src/game/weather/presets'
import { defaultLook, lookControls, tunedLook, tunedWeather, weatherControls } from '../src/game/weather/tuning'
import { cloudQualities, defaultGraphicsSettings, parseGraphicsSettings, presetValues } from '../src/render/graphicsSettings'
import { cloudDensity, cloudTop, type CloudShape } from '../src/render/weather/clouds/field'
import { cloudNoise } from '../src/render/weather/clouds/noise'
import { cloudDrawing, cloudModes, cloudShare } from '../src/render/weather/clouds/WeatherLayer'
import { FlightWeather } from '../src/render/weather/FlightWeather'
import { mapLight } from '../src/render/weather/mapAir'
import { SkyLight } from '../src/render/weather/sky'
import { en } from '../src/locales/en'
import { th } from '../src/locales/th'

describe('weather presets', () => {
  it('stay inside the ranges the Studio offers', () => {
    for (const kind of weatherKinds) for (const key of weatherKeys) {
      const value = weatherPresets[kind][key], control = weatherControls[key]
      expect(Number.isFinite(value), `${kind}.${key}`).toBe(true)
      if (!('min' in control)) continue
      expect(value, `${kind}.${key}`).toBeGreaterThanOrEqual(control.min)
      expect(value, `${kind}.${key}`).toBeLessThanOrEqual(control.max)
    }
  })

  it('drop rain, snow or dust, one at a time', () => {
    expect(precipitation(weatherPresets['heavy-rain'])).toEqual({ rain: .92, snow: 0, dust: 0 })
    expect(precipitation(weatherPresets.blizzard)).toEqual({ rain: 0, snow: 1, dust: 0 })
    expect(precipitation(weatherPresets.sandstorm)).toEqual({ rain: 0, snow: 0, dust: .92 })
    expect(closedSky(weatherPresets['partly-cloudy'])).toBe(0)
    expect(closedSky(weatherPresets.overcast)).toBe(1)
  })

  it('never rain on the way from a clear sky to snow', () => {
    for (const t of [.1, .5, .9]) {
      const falling = precipitation(blendWeather(weatherPresets.clear, weatherPresets.snow, t))
      expect(falling.rain).toBeCloseTo(0)
      expect(falling.snow).toBeGreaterThan(0)
    }
    expect(blendWeather(weatherPresets.rain, weatherPresets.fog, 1)).toMatchObject({ cover: 24, fog: 96, rain: 0 })
  })

  it('have a name in both languages, like every day and time', () => {
    for (const texts of [en, th] as unknown as Record<string, string>[]) {
      for (const key of [...weatherKinds.map(kind => `weather_${kind}`), ...dayPresets.map(day => `day_${day}`), ...timePresets.map(time => `time_${time}`)]) expect(texts[key], key).toBeTruthy()
    }
  })
})

describe('day and time', () => {
  it('keep the sun up from dawn to sunset and below the horizon after', () => {
    for (const day of dayPresets) {
      for (const time of ['dawn', 'morning', 'noon', 'afternoon', 'sunset'] as const) expect(sunAt({ day, time }).elevation, `${day} ${time}`).toBeGreaterThan(1)
      expect(sunAt({ day, time: 'dusk' }).elevation).toBeLessThan(-3)
      expect(sunAt({ day, time: 'night' }).elevation).toBeLessThan(-20)
      expect(Math.hypot(...sunAt({ day, time: 'noon' }).direction)).toBeCloseTo(1)
    }
    expect(sunAt({ day: 'winter', time: 'noon' }).elevation).toBeLessThan(sunAt({ day: 'summer', time: 'noon' }).elevation - 40)
    expect(hourOf({ day: 'winter', time: 'sunset' })).toBeLessThan(hourOf({ day: 'summer', time: 'sunset' }))
    expect(clockText(5.5)).toBe('05:30')
  })

  it('give each map its own light at its default day and time', () => {
    for (const { id } of flightMaps) {
      const own = new Vector3(...mapLight(id).sun).normalize(), preset = new Vector3(...sunAt(mapDayTime(id)).direction)
      // Alpine Island keeps its author's sun, lower and further round than the hour's.
      expect(MathUtils.radToDeg(own.angleTo(preset)), id).toBeLessThan(id === 'alpine-island' ? 7 : 4)
    }
    expect(getMap('alps').daytime).toEqual({ day: 'winter', time: 'morning' })
  })

  it('move the light, darken the night and tell what is baked from the sun', () => {
    const view = new FlightWeather(mapLight('flat-range')), camera = new PerspectiveCamera()
    const seen: Vector3[] = []
    const stop = view.followSun(key => { seen.push(key.clone()) })
    const draw = () => view.update('clear', 0, false, camera, new Vector3(), defaultGraphicsSettings, false)
    draw()
    const noon = view.light.intensity * view.light.color.r
    expect(seen).toHaveLength(1)
    view.when = { day: 'equinox', time: 'sunset' }; draw(); draw()
    expect(seen).toHaveLength(2)
    view.when = { day: 'equinox', time: 'night' }; draw()
    expect(view.light.intensity * view.light.color.r).toBeLessThan(noon * .2)
    // The moon lights the night from above the horizon.
    expect(view.uniforms.uSun.value.y).toBeGreaterThan(.1)
    expect(view.reflection().horizon.x).toBeLessThan(.1)
    stop()
    view.when = undefined; draw()
    expect(seen).toHaveLength(3)
    expect(view.light.intensity * view.light.color.r).toBeCloseTo(noon)
    view.dispose()
  })
})

describe('tuning seam', () => {
  it('returns the preset untouched without a patch, and clamps what a patch sets', () => {
    expect(tunedWeather(weatherPresets.rain)).toBe(weatherPresets.rain)
    expect(tunedLook()).toBe(defaultLook)
    const tuned = tunedWeather(weatherPresets.rain, { weather: { cover: 400, wind: NaN, base: 1000 } })
    expect(tuned).toMatchObject({ cover: 100, base: 1000, wind: weatherPresets.rain.wind })
    expect(tunedLook({ look: { godRays: false, sunPower: -5 } })).toMatchObject({ godRays: false, sunPower: 0 })
  })

  it('describes every value it can change', () => {
    expect(Object.keys(weatherControls).sort()).toEqual([...weatherKeys].sort())
    expect(Object.keys(lookControls).sort()).toEqual(Object.keys(defaultLook).sort())
  })
})

describe('clouds', () => {
  const { volume, jitter } = cloudNoise()
  const shape = (kind: typeof weatherKinds[number]): CloudShape => {
    const w = weatherPresets[kind]
    return { base: 1.2, thick: w.thick / 1000, cover: w.cover / 100, rho: w.density / 100, scale: w.scale / 100, sheet: w.sheet, storm: w.storm, turb: w.turb / 100, evo: 0, cloudOff: { x: 4, y: 0 } }
  }
  /** Share of a 40 km square with cloud at any height. */
  const covered = (kind: typeof weatherKinds[number]) => {
    const s = shape(kind)
    let hits = 0
    for (let x = -20; x < 20; x += 2) for (let z = -20; z < 20; z += 2) for (let h = .1; h < 1; h += .15) if (cloudDensity(volume, s, x, s.base + h * s.thick, z) > .05) { hits++; break }
    return hits / 400
  }

  it('fill the sky the way each preset says', () => {
    const clear = covered('clear'), partly = covered('partly-cloudy'), overcast = covered('overcast')
    expect(clear).toBeLessThan(.2)
    expect(partly).toBeGreaterThan(clear)
    expect(partly).toBeLessThan(.85)
    expect(overcast).toBeGreaterThan(.9)
  })

  it('leave clear air below their base and above their top', () => {
    const s = shape('thunderstorm')
    for (let x = -20; x < 20; x += 3) {
      expect(cloudDensity(volume, s, x, s.base - s.thick * .2, 0)).toBe(0)
      expect(cloudDensity(volume, s, x, cloudTop(s) + .01, 0)).toBe(0)
    }
  })

  it('spread the ray steps evenly', () => {
    const counts = new Array(256).fill(0)
    for (const value of jitter) counts[value]++
    expect(new Set(counts).size).toBe(1)
  })

  it('cost more with each quality level, and old saves get the level of their preset', () => {
    const cost = (['low', 'medium', 'high', 'ultra'] as const).map(name => cloudModes[name][1] * cloudModes[name][2])
    expect([...cost].sort((a, b) => a - b)).toEqual(cost)
    expect(cloudQualities).toContain(defaultGraphicsSettings.clouds)
    for (const preset of Object.values(presetValues)) {
      const { clouds, ...old } = preset
      expect(parseGraphicsSettings(old).clouds).toBe(clouds)
    }
    expect(parseGraphicsSettings({ clouds: 'extreme' }).clouds).toBe(defaultGraphicsSettings.clouds)
  })

  it('draw with the numbers of their level, or with those set by hand', () => {
    const levels = ['low', 'medium', 'high', 'ultra'] as const
    expect(levels.map(level => cloudDrawing(level, defaultLook).steps)).toEqual([24, 44, 64, 84])
    expect(levels.map(level => cloudDrawing(level, defaultLook).lightSteps)).toEqual([2, 4, 5, 5])
    const look = tunedLook({ look: { cloudScale: 80, cloudSteps: 120, cloudLightSteps: 99 } }), drawing = cloudDrawing('low', look)
    expect(drawing).toEqual({ share: .8, pixels: Infinity, steps: 120, lightSteps: 8 })
    // The pixel limit holds for a level, not for a share set by hand.
    expect(cloudShare(drawing, 3840, 2160)).toBe(.8)
    expect(cloudShare(cloudDrawing('high', defaultLook), 3840, 2160)).toBeLessThan(cloudModes.high[0])
    expect(cloudShare(cloudDrawing('high', defaultLook), 1280, 720)).toBe(cloudModes.high[0])
  })

  it('hang within a short climb over sea-level maps and above the ground everywhere', () => {
    for (const { id } of flightMaps) for (const kind of weatherKinds) {
      const map = mapLight(id), base = map.cloudBase(weatherPresets[kind].base)
      expect(base).toBeGreaterThan(map.floor + 1000)
      if (!['alps', 'falls', 'alpine-island'].includes(id)) expect(base).toBeLessThan(2000)
      // Alpine Island's peaks stand up to 3,172 m: the clouds hang around them, never over the valleys' floor.
      if (id === 'alpine-island') expect(base).toBeLessThan(3200)
    }
  })
})

describe('sky light', () => {
  it('returns the maps\' own daylight on a clear day, and warms and dims towards night', () => {
    const at = (elevation: number) => {
      const sky = new SkyLight(), e = MathUtils.degToRad(elevation)
      sky.update(weatherPresets.clear, defaultLook, new Vector3(Math.cos(e), Math.sin(e), 0), .5)
      return sky
    }
    const day = at(62), low = at(4), night = at(-30)
    for (const value of [...day.sunTint, ...day.skyTint]) expect(value).toBeCloseTo(1, 1)
    expect(low.sunTint.x).toBeGreaterThan(low.sunTint.z * 2)
    expect(night.airTint.length()).toBeLessThan(day.airTint.length() * .25)
    expect(night.key.y).toBeGreaterThan(0)
  })
})
