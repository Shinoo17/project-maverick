import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { weatherPresets, type WeatherKind } from '../src/game/weather/WeatherSystem'
import { defaultGraphicsSettings } from '../src/render/graphicsSettings'
import { FlightWeather } from '../src/render/weather/FlightWeather'
import { defaultGlassLook, glassControls, glassKinds, glassOptions, glassPresets, lookControls, mixWater, parseGlass, passing, sprayRain, waterOf, type GlassTuning, type GlassWater } from '../src/render/weather/glassWater'
import { RAIN_MAX, rainStreaks } from '../src/render/weather/rainConfig'
import { RaindropSim } from '../src/render/weather/rainny/RaindropSim.js'

const options = (of: 'rain' | 'cloud', amount: number, speed = 200, wind = 0) => glassOptions(waterOf(of, amount), defaultGlassLook, speed, wind)

describe('water on the glass', () => {
  it('stays inside the ranges the Studio offers', () => {
    for (const kind of glassKinds) for (const key of Object.keys(glassControls) as (keyof GlassWater)[]) {
      const [min, max] = glassControls[key], value = glassPresets[kind].water[key]
      expect(value, `${kind}.${key}`).toBeGreaterThanOrEqual(min); expect(value, `${kind}.${key}`).toBeLessThanOrEqual(max)
    }
    for (const key of Object.keys(lookControls) as (keyof typeof lookControls)[]) {
      expect(defaultGlassLook[key], key).toBeGreaterThanOrEqual(lookControls[key][0]); expect(defaultGlassLook[key], key).toBeLessThanOrEqual(lookControls[key][1])
    }
  })

  it('grows with every percent of rain, up to 100', () => {
    for (let i = 1; i <= 100; i++) {
      const less = waterOf('rain', (i - 1) / 100), more = waterOf('rain', i / 100)
      for (const key of ['film', 'beads', 'drops'] as const) expect(more[key], `${key} at ${i} %`).toBeGreaterThan(less[key])
      for (const key of ['beadMax', 'dropMax', 'trail'] as const) expect(more[key], `${key} at ${i} %`).toBeGreaterThanOrEqual(less[key])
      expect(rainStreaks(i / 100)).toBeGreaterThan(rainStreaks((i - 1) / 100))
    }
    expect(rainStreaks(1)).toBeLessThanOrEqual(RAIN_MAX)
  })

  it('gives each preset back at its own strength, and blends between two', () => {
    for (const kind of glassKinds) { const { of, at, water } = glassPresets[kind]; expect(waterOf(of, at)).toEqual(water) }
    const edited: GlassTuning = { presets: { heavy: { beads: 150 } } }
    expect(waterOf('rain', .75, edited).beads).toBe(150)
    expect(waterOf('rain', .6, edited).beads).toBeCloseTo(100)
    expect(waterOf('rain', .3, edited)).toEqual(waterOf('rain', .3))
  })

  it('wets the glass more in each rainier weather', () => {
    const film = (kind: WeatherKind) => {
      const view = new FlightWeather(), camera = new PerspectiveCamera()
      camera.updateMatrixWorld()
      for (let t = 0; t <= 12; t += .1) view.update(kind, t, t === 0, camera, new Vector3(200, 0, 0), defaultGraphicsSettings, false)
      const { wetness } = view.glass, { rain } = view.wetting
      view.dispose()
      expect(rain).toBeCloseTo(weatherPresets[kind].ice || weatherPresets[kind].sand ? 0 : weatherPresets[kind].rain / 100)
      return wetness
    }
    const films = (['pre-rain', 'light-rain', 'rain', 'heavy-rain', 'thunderstorm'] as const).map(film)
    for (let i = 1; i < films.length; i++) expect(films[i]).toBeGreaterThan(films[i - 1])
    expect(film('snow')).toBe(0)
  })

  it('dries once nothing more comes', () => {
    for (const of of ['rain', 'cloud'] as const) {
      const { options: dry, wetTarget } = options(of, 0)
      expect(dry).toMatchObject({ raining: false, rainChance: 0, dropletsRate: 0, rainLimit: 0 }); expect(dry.evaporation).toBeGreaterThan(0); expect(wetTarget).toBe(0)
      expect(options(of, 1).options).toMatchObject({ raining: true, evaporation: 0 })
    }
  })

  it('takes the greater of rain and cloud, whichever comes first', () => {
    const rain = waterOf('rain', .3), cloud = waterOf('cloud', 1), both = mixWater(rain, cloud)
    expect(both.beads).toBe(cloud.beads); expect(both.film).toBe(Math.max(rain.film, cloud.film))
    expect(mixWater(rain, waterOf('cloud', 0))).toEqual(rain); expect(mixWater(waterOf('rain', 0), cloud)).toEqual(cloud)
    expect(sprayRain(0)).toBe(0)
  })

  it('blows the drops the way the wind does', () => {
    class FieldOnly extends RaindropSim { init() {} }
    const push = (wind: number) => {
      const sprite = {} as HTMLImageElement, sim = new FieldOnly(1280, 720, 1, sprite, sprite, options('rain', 1, 150, wind).options)
      ;(sim as unknown as { crossWind: number }).crossWind = sim.options.sideWind!
      return sim.field(640, 100, 1)[0]
    }
    expect(push(6)).toBeGreaterThan(push(0)); expect(push(-6)).toBeLessThan(push(0))
    expect(options('rain', 1, 200, 500).options.sideWind).toBe(1.5)
  })

  it('shows water by hand under a clear sky, and lets go of it', () => {
    const view = new FlightWeather(), camera = new PerspectiveCamera(), graphics = { ...defaultGraphicsSettings, screenDrops: false }
    camera.updateMatrixWorld()
    const run = (from: number, to: number) => { for (let t = from; t < to; t += 1 / 30) view.update('clear', t, false, camera, new Vector3(), graphics, false) }
    view.glassTuning = { show: { rain: .75, cloud: 0, speed: 200, wind: 0, pass: null } }
    run(0, 6)
    expect(view.wetting.water).toEqual(glassPresets.heavy.water); expect(view.glass.wetness).toBeGreaterThan(.2); expect(view.rain.visible).toBe(false)
    view.glassTuning = { show: { rain: 0, cloud: 1, speed: 200, wind: 0, pass: 6 } }
    run(6, 8.4)
    const thick = view.wetting.cloud
    expect(thick).toBeGreaterThan(.8)
    run(8.4, 14.5)
    expect(view.wetting.cloud).toBeLessThan(.05)
    view.glassTuning = {}
    run(14.5, 14.6)
    expect(view.glass.wetness).toBe(0)
    view.dispose()
  })

  it('passes a cloud again and again', () => {
    expect([0, 2, 4, 8, 9.5].map(passing)).toEqual([true, true, false, false, true])
    expect(passing(-1)).toBe(false)
  })

  it('reads back saved edits and drops what it does not know', () => {
    const edits = { presets: { heavy: { beads: 90 } }, look: { blur: .4 } }
    expect(parseGlass(JSON.parse(JSON.stringify(edits)))).toEqual(edits)
    expect(parseGlass({ presets: { heavy: { beads: 1e9, film: 'x', nope: 1 }, none: { film: 1 }, rain: 3 }, look: [] })).toEqual({ presets: { heavy: { beads: 200 } } })
    expect(parseGlass(null)).toEqual({})
  })
})
