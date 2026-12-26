import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3, type WebGLRenderer } from 'three'
import { defaultWeather, weatherForFlight } from '../src/content/maps'
import { firstOperation } from '../src/content/campaign/firstOperation'
import { weatherPresets, WeatherSystem, type WeatherConfig } from '../src/game/weather/WeatherSystem'
import { CHANGE_SECONDS } from '../src/game/weather/transition'
import { FlightWeather, SUN_POSITION } from '../src/render/weather/FlightWeather'
import { flareStrength } from '../src/render/weather/lens'
import { defaultGlassLook, glassOptions, waterOf } from '../src/render/weather/glassWater'
import { glassSize, KT_TO_MS } from '../src/render/weather/rainConfig'
import { RaindropSim } from '../src/render/weather/rainny/RaindropSim.js'
import { defaultGraphicsSettings, graphicsPreset, parseGraphicsSettings, presetValues } from '../src/render/graphicsSettings'
import { flatRangeAtmosphere } from '../src/render/vapor/atmosphere'

const clearing = { initial: 'rain', changes: [{ at: 20, to: 'partly-cloudy', duration: 10 }] } as const
describe('WeatherSystem', () => {
  it('lets a mission supply a forecast or use the map default', () => {
    const mission = firstOperation.missions[0]
    expect(weatherForFlight(mission)).toBe(defaultWeather)
    expect(weatherForFlight({ mapId: 'alps' })).toBe('clear')
    expect(weatherForFlight({ ...mission, weather: clearing })).toBe(clearing)
  })

  it('holds a constant preset indefinitely and defaults to a clear sky', () => {
    expect(new WeatherSystem().sample(0)).toEqual(weatherPresets.clear)
    const wet = new WeatherSystem('rain')
    expect(wet.sample(3600)).toEqual(wet.sample(0))
    expect(wet.sample(0).rain).toBeGreaterThan(0)
  })

  it('samples ramps and cuts at absolute simulation times, including after a rewind', () => {
    const weather = new WeatherSystem({ ...clearing, changes: [...clearing.changes, { at: 40, to: 'thunderstorm' }] })
    const rain = weather.sample(0)
    expect(weather.sample(20)).toEqual(rain)
    expect(weather.sample(25).rain).toBeCloseTo(rain.rain / 2)
    expect(weather.sample(30)).toEqual(new WeatherSystem('partly-cloudy').sample(0))
    expect(weather.sample(39.99).cover).toBe(weatherPresets['partly-cloudy'].cover)
    expect(weather.sample(40).storm).toBe(1)
    expect(weather.sample(1)).toEqual(rain)
  })

  it('rejects overlapping changes, negative durations and non-finite times', () => {
    for (const step of [{ at: 29 }, { at: 32, duration: -1 }, { at: NaN }, { at: Infinity }]) {
      expect(() => new WeatherSystem({ ...clearing, changes: [...clearing.changes, { ...step, to: 'thunderstorm' }] })).toThrow(RangeError)
    }
  })
})

describe('flight weather', () => {
  function setup() {
    const camera = new PerspectiveCamera(56, 16 / 9, .5, 14000)
    camera.lookAt(new Vector3(...SUN_POSITION))
    const view = new FlightWeather()
    const graphics = { ...defaultGraphicsSettings }
    function draw(config: WeatherConfig, time = 0, reset = false, reducedMotion = false) {
      camera.updateMatrixWorld()
      view.update(config, time, reset, camera, new Vector3(160, 0, 0), graphics, reducedMotion)
    }
    return { draw, camera, view, graphics }
  }

  it('starts a new forecast on selection, freezes while paused and restarts with the flight', () => {
    const { draw, view } = setup()
    draw('partly-cloudy', 0, true)
    expect(view.air).toEqual(flatRangeAtmosphere)
    draw(clearing, 100)
    const u = view.rain.material.uniforms
    // Picked in flight: the rain has to build up first, and the forecast's own 20 s start after that.
    expect(view.rain.visible).toBe(false)
    const built = 100 + CHANGE_SECONDS
    draw(clearing, built)
    const streaks = view.rain.geometry.instanceCount
    expect(streaks).toBeGreaterThan(500)
    expect(view.air.humidity).toBeGreaterThan(flatRangeAtmosphere.humidity)
    draw(clearing, built + 25)
    const distance = u.uTravel.value
    const wetness = view.glass.wetness
    expect(wetness).toBeGreaterThan(0)
    draw(clearing, built + 25)
    expect(view.glass.wetness).toBe(wetness)
    expect(u.uTravel.value).toBe(distance)
    expect(view.rain.geometry.instanceCount).toBeLessThan(streaks)
    expect(view.rain.geometry.instanceCount).toBeGreaterThan(0)
    draw(clearing, built + 30)
    expect(view.rain.visible).toBe(false)
    expect(view.glass.wetness).toBeLessThan(wetness)
    draw(clearing, 0, true)
    expect(view.rain.geometry.instanceCount).toBe(streaks)
    expect(view.glass.wetness).toBe(0)
    expect(u.uTravel.value).toBe(0)
    view.dispose()
  })

  it('builds the sea from sunny to storm and follows the forecast back to a light swell', () => {
    const { draw, view, graphics } = setup()
    const waves = view.uniforms.uWaveHeight
    graphics.rain = 'off'
    draw('partly-cloudy')
    const sunny = waves.value
    expect(sunny).toBeGreaterThan(0)
    draw('overcast')
    const cloudy = waves.value
    expect(cloudy).toBeGreaterThan(sunny)
    draw('thunderstorm')
    const storm = waves.value
    draw(clearing, 0, true)
    const rain = waves.value
    expect(rain).toBeGreaterThan(cloudy)
    expect(storm).toBeGreaterThan(rain)
    draw(clearing, 25)
    expect(waves.value).toBeGreaterThan(sunny)
    expect(waves.value).toBeLessThan(rain)
    draw(clearing, 30)
    expect(waves.value).toBeCloseTo(sunny)
    view.dispose()
  })

  it('keeps fair weather flat below High water effects, but not rain', () => {
    const { draw, view, graphics } = setup()
    const waves = view.uniforms.uWaveHeight
    for (const quality of ['off', 'low'] as const) {
      graphics.waterEffects = quality
      draw('partly-cloudy')
      expect(waves.value).toBe(0)
      draw('overcast')
      expect(waves.value).toBe(0)
      draw('rain')
      expect(waves.value).toBeGreaterThan(.1)
    }
    view.dispose()
  })

  it('changes wave speed without jumping phase on pause, and resets on restart', () => {
    const { draw, view } = setup()
    const time = view.uniforms.uWaveTime
    draw('rain', 0, true)
    draw('rain', 1)
    const rainSpeed = time.value
    expect(rainSpeed).toBeGreaterThan(1)
    draw('thunderstorm', 1)
    expect(time.value).toBe(rainSpeed)
    draw('thunderstorm', 40)
    const built = time.value
    draw('thunderstorm', 41)
    const stormSpeed = time.value - built
    expect(stormSpeed).toBeGreaterThan(rainSpeed)
    draw('thunderstorm', 0, true)
    expect(time.value).toBe(0)
    draw('thunderstorm', 1)
    expect(time.value).toBeCloseTo(stormSpeed)
    view.dispose()
  })

  it('skips the wave passes on a flat sea and restores the previous target', () => {
    const { draw, view, graphics } = setup()
    graphics.waterEffects = 'low'
    const original = {}
    let target = original, passes = 0
    const renderer = {
      extensions: { has: () => true },
      getRenderTarget: () => target,
      setRenderTarget: (next: object) => { target = next },
      render: () => { passes++ },
    } as unknown as WebGLRenderer
    draw('overcast')
    view.waves.render(renderer)
    expect(passes).toBe(0)
    const wet = .5 + CHANGE_SECONDS, calm = wet + .1
    draw('rain', .5); draw('rain', wet)
    view.waves.render(renderer)
    expect(passes).toBeGreaterThan(0)
    expect(target).toBe(original)
    expect(view.uniforms.uWaveReady.value).toBe(true)
    const wetPasses = passes
    draw('rain', wet)
    view.waves.render(renderer)
    draw('partly-cloudy', calm); draw('partly-cloudy', calm + CHANGE_SECONDS)
    view.waves.render(renderer)
    expect(passes).toBe(wetPasses)
    expect(view.uniforms.uWaveReady.value).toBe(false)
    view.dispose()
  })

  it('updates the waves on every frame at 60 fps, and less often on fast displays or from high up', () => {
    const { draw, view } = setup()
    let passes = 0
    const renderer = {
      extensions: { has: () => true }, getRenderTarget: () => null, setRenderTarget: () => {}, render: () => { passes++ },
    } as unknown as WebGLRenderer
    function updates(altitude: number, fps = 120) {
      let count = 0
      draw('partly-cloudy', 0, true)
      for (let i = 1; i <= fps; i++) {
        draw('partly-cloudy', i / fps)
        const before = passes
        view.waves.render(renderer, altitude)
        if (passes > before) count++
      }
      return count
    }
    expect(updates(50, 60)).toBe(60)
    expect(updates(50)).toBeLessThanOrEqual(61)
    expect(updates(800)).toBeLessThanOrEqual(31)
    expect(updates(3000)).toBeLessThanOrEqual(16)
    // A paused sea draws once.
    draw('thunderstorm', 1)
    const before = passes
    draw('thunderstorm', 40)
    view.waves.render(renderer, 3000)
    const storm = passes
    expect(storm).toBeGreaterThan(before)
    view.waves.render(renderer, 3000)
    expect(passes).toBe(storm)
    view.dispose()
  })

  it('keeps weather independent of streak detail, glass and reduced motion', () => {
    const { draw, view, graphics } = setup()
    draw('overcast')
    const dry = view.fog.density
    expect(view.rain.visible).toBe(false)
    draw('rain')
    const count = view.rain.geometry.instanceCount
    expect(count).toBeGreaterThan(0)
    const built = .5 + CHANGE_SECONDS
    draw('thunderstorm', .5); draw('thunderstorm', built)
    draw('thunderstorm', built + 2)
    const storm = view.rain.geometry.instanceCount
    expect(storm).toBeGreaterThan(count)
    expect(view.glass.wetness).toBeGreaterThan(0)
    graphics.rain = 'low'
    graphics.screenDrops = false
    draw('thunderstorm', built + 2, false, true)
    expect(view.uniforms.uFlash.value).toBe(0)
    expect(view.rain.geometry.instanceCount).toBeLessThan(storm)
    expect(view.rain.visible).toBe(true)
    expect(view.glass.wetness).toBe(0)
    graphics.rain = 'off'
    graphics.screenDrops = true
    draw('thunderstorm', built + 2.5)
    expect(view.rain.visible).toBe(false)
    expect(view.fog.density).toBeGreaterThan(dry)
    expect(view.glass.wetness).toBeGreaterThan(0)
    view.dispose()
  })

  it('flashes in a storm, but never with reduced motion or in plain rain', () => {
    const flashes = (kind: WeatherConfig, reduced = false) => {
      const { draw, view } = setup()
      let most = 0
      for (let t = 0; t < 40; t += 1 / 30) { draw(kind, t, t === 0, reduced); most = Math.max(most, view.uniforms.uFlash.value) }
      view.dispose()
      return most
    }
    expect(flashes('thunderstorm')).toBeGreaterThan(.2)
    expect(flashes('thunderstorm', true)).toBe(0)
    expect(flashes('overcast')).toBe(0)
  })

  it('leaves one short set of beads after surfacing without starting rain or mist', () => {
    const { view, camera, graphics } = setup()
    const draw = (time: number, coverage?: number) =>
      view.update('clear', time, false, camera, new Vector3(), graphics, false, 0, coverage)
    draw(0, 0)
    draw(.1, .5)
    draw(.2, .1)
    expect(view.glass.beads).toBe(0)
    draw(.3, 1)
    expect(view.glass.beads).toBe(0)
    draw(.4, .15)
    const lifted = view.glass.beads
    expect(lifted).toBeGreaterThan(0)
    expect(view.glass.wetness).toBe(0)
    expect(view.rain.visible).toBe(false)
    draw(.4, 0)
    expect(view.glass.beads).toBe(lifted)
    draw(.5, .4)
    draw(.6, .1)
    expect(view.glass.beads).toBeLessThan(lifted)
    draw(2.5, 0)
    expect(view.glass.beads).toBe(0)
    draw(2.6, 1)
    draw(2.7)
    expect(view.glass.beads).toBe(0)
    graphics.screenDrops = false
    draw(2.8, 1)
    draw(2.9, 0)
    expect(view.glass.beads).toBe(0)
    view.dispose()
  })

  it('grows the flare steadily as the view turns towards the sun', () => {
    const at = (degrees: number) => flareStrength(Math.cos(degrees * Math.PI / 180))
    expect(at(0)).toBeCloseTo(1); expect(at(30)).toBeGreaterThan(.7); expect(at(45)).toBeGreaterThan(.2); expect(at(61)).toBe(0); expect(at(180)).toBe(0)
    for (let d = 1; d <= 61; d++) { expect(at(d)).toBeLessThanOrEqual(at(d - 1)); expect(at(d - 1) - at(d)).toBeLessThan(.08) }
  })

  it('projects the sun and shows its flare wherever it is in the frame, most for a look straight at it', () => {
    const { draw, view, camera, graphics } = setup()
    const sun = view.lens.sunUV.value
    draw('partly-cloudy')
    expect(sun.x).toBeCloseTo(.5)
    expect(sun.y).toBeCloseTo(.5)
    expect(sun.z).toBeCloseTo(1)
    expect(view.lens.lensGhosts.value).toBe(true)
    draw('rain')
    expect(sun.z).toBe(0)
    graphics.lensFlare = 'off'
    draw('partly-cloudy')
    expect(sun.z).toBe(0)
    graphics.lensFlare = 'low'
    camera.rotateY(.12)
    draw('partly-cloudy')
    expect(view.lens.lensGhosts.value).toBe(false)
    expect(sun.z).toBeGreaterThan(0)
    expect(sun.z).toBeLessThan(1)
    // Well off the middle there is still plenty of it. Out of the frame there is none.
    camera.rotateY(.18)
    draw('partly-cloudy')
    expect(sun.z).toBeGreaterThan(.4)
    camera.rotateY(.6)
    draw('partly-cloudy')
    // Just past the edge a little glare is left, but no star and no ghosts. The plain flare has none.
    const { x: glare, y: star, z: ghosts } = view.lens.sunParts.value
    expect(glare).toBeGreaterThan(0); expect(glare).toBeLessThan(.3); expect(star).toBe(0); expect(ghosts).toBe(0)
    view.tuning = { look: { refined: false } }
    draw('partly-cloudy')
    expect(sun.z).toBe(0)
    view.tuning = undefined
    camera.rotateY(Math.PI)
    draw('partly-cloudy')
    expect(sun.z).toBe(0)
    view.dispose()
  })

  it('migrates older presets and preserves independent saved overrides', () => {
    for (const [name, preset] of Object.entries(presetValues)) {
      const { rain, lensFlare, screenDrops, ...old } = preset
      expect(graphicsPreset(parseGraphicsSettings(old))).toBe(name)
      expect(parseGraphicsSettings({ ...old, rain: 'off', screenDrops: !screenDrops, lensFlare: 'invalid' }))
        .toMatchObject({ rain: 'off', screenDrops: !screenDrops, lensFlare })
    }
  })
})

describe('rainny reference', () => {
  it('keeps the reference spawn density on large and high-DPI screens', () => {
    expect(glassSize(1280, 800, 1)).toEqual({ width: 1280, height: 800, scale: 1 })
    for (const [w, h, pixelRatio] of [[1280, 800, 2], [1920, 1080, 1], [3840, 2160, 1.5], [3840, 2160, .6]]) {
      const { width, height, scale } = glassSize(w, h, pixelRatio)
      expect(width * height / scale).toBeLessThanOrEqual(1280 * 800)
      expect(width / height).toBeCloseTo(w / h, 2)
    }
  })

  it('fans out from the middle of the glass in all four quadrants', () => {
    // Exercise the real field without the canvas and sprite initialisation.
    class FieldOnly extends RaindropSim { init() {} }
    const sprite = {} as HTMLImageElement
    const sim = new FieldOnly(1280, 720, 1, sprite, sprite, glassOptions(waterOf('rain', 1), defaultGlassLook, 300 * KT_TO_MS, 0).options)
    for (const dx of [-320, 320]) for (const dy of [-180, 180]) {
      const [fx, fy] = sim.field(640 + dx, 360 + dy, 1)
      expect(fx * dx).toBeGreaterThan(0)
      expect((fy + sim.options.gravity) * dy).toBeGreaterThan(0)
    }
  })
})
