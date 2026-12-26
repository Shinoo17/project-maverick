import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import type { WeatherTuning } from '../src/game/weather/tuning'
import { tunedLook } from '../src/game/weather/tuning'
import { defaultGraphicsSettings } from '../src/render/graphicsSettings'
import { EyeExposure, IN_CLOUD, restingExposure, STARE } from '../src/render/weather/exposure'
import { FlightWeather } from '../src/render/weather/FlightWeather'
import { mapLight, type MapLight } from '../src/render/weather/mapAir'

const open = { toSun: 1, open: 1, cloud: 0, day: 1 }

describe('the eye', () => {
  it('closes a little for the sun, opens a little in a cloud, and rests at 1', () => {
    expect(restingExposure(open)).toBeCloseTo(1 - STARE)
    expect(restingExposure({ ...open, toSun: 0 })).toBe(1)
    expect(restingExposure({ ...open, open: 0, cloud: 1 })).toBeCloseTo(1 + IN_CLOUD)
    expect(restingExposure(open, 0)).toBe(1)
  })

  it('never makes up for an eclipse', () => {
    for (const toSun of [-1, 0, .9, 1]) expect(restingExposure({ toSun, open: 0, cloud: 0, day: .13 })).toBeLessThanOrEqual(1)
  })

  it('takes the time it is given, without swinging past, at any frame rate', () => {
    for (const fps of [30, 60, 144]) {
      const eye = new EyeExposure()
      let last = 1, settled = 0
      for (let i = 1; i <= 3 * fps; i++) {
        const now = eye.step(1 - STARE, 1 / fps, .8)
        expect(now).toBeLessThanOrEqual(last + 1e-9); expect(now).toBeGreaterThanOrEqual(1 - STARE - 1e-6)
        if (!settled && now < 1 - STARE * .95) settled = i / fps
        last = now
      }
      expect(settled, `${fps}`).toBeGreaterThan(.5); expect(settled).toBeLessThan(.7)
    }
  })

  it('stands still while the flight is paused', () => {
    const eye = new EyeExposure()
    eye.step(.9, .1, .8); const { value } = eye
    expect(eye.step(.9, 0, .8)).toBe(value)
  })
})

describe('refined sunlight in flight', () => {
  function setup(map: MapLight = mapLight('flat-range')) {
    const view = new FlightWeather(map), camera = new PerspectiveCamera(56, 16 / 9, .5, 14000)
    camera.position.y = 500
    const look = (toSun = true) => { const at = view.sun.clone(); if (!toSun) at.negate(); camera.lookAt(at.add(camera.position)); camera.updateMatrixWorld() }
    const draw = (clock: number, reset = false, tuning?: WeatherTuning) => { view.tuning = tuning; view.update('clear', clock, reset, camera, new Vector3(200, 0, 0), defaultGraphicsSettings, false) }
    return { view, look, draw }
  }

  it('darkens the picture for the sun and gives it back', () => {
    const { view, look, draw } = setup()
    look(); draw(0, true)
    expect(view.exposure).toBeCloseTo(1 - STARE, 2)
    look(false)
    for (let i = 1; i <= 120; i++) draw(i / 60)
    expect(view.exposure).toBeCloseTo(1, 2)
    view.dispose()
  })

  it('knows a mountain in front of the sun', () => {
    const { view, look, draw } = setup({ ...mapLight('flat-range'), ground: (x, z) => Math.hypot(x, z) > 2000 ? 4400 : 0 })
    look(); draw(0, true)
    expect(view.exposure).toBeCloseTo(1, 2)
    expect(view.lens.sunOpen.value.y).toBe(0)
    view.dispose()
  })

  it('leaves everything as it was when it is off', () => {
    const { view, look, draw } = setup()
    look(); draw(0, true, { look: { refined: false } })
    expect(view.exposure).toBe(1)
    expect(view.uniforms.uRefine.value.toArray()).toEqual([0, 0])
    expect(view.layer.uniforms.refine.value.toArray()).toEqual([0, 0, 0, 0])
    expect(view.lens.sunParts.value.toArray()).toEqual([1, 1, 1, 0])
    view.dispose()
  })

  it('keeps a clear sky as it was', () => {
    const { view, look, draw } = setup()
    look(); draw(0, true)
    expect(view.layer.uniforms.refine.value.w).toBe(0)
    view.dispose()
  })

  it('gives one look for one patch, or the clouds would start afresh every frame', () => {
    const tuning = { look: { starDetail: 50 } }
    expect(tunedLook(tuning)).toBe(tunedLook(tuning))
  })
})
