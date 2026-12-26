import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { ECLIPSE_SECONDS, eclipseKinds, MoonPassage, sunlitShare } from '../src/game/weather/eclipse'
import { sunAt, type DayTime } from '../src/game/weather/daytime'
import { CHANGE_SECONDS } from '../src/game/weather/transition'
import { weatherKinds, weatherPresets } from '../src/game/weather/presets'
import { defaultLook } from '../src/game/weather/tuning'
import { defaultGraphicsSettings } from '../src/render/graphicsSettings'
import { SUN_RADIUS } from '../src/render/weather/clouds/glsl'
import { FlightWeather } from '../src/render/weather/FlightWeather'
import { flareInEclipse } from '../src/render/weather/lens'
import { mapLight } from '../src/render/weather/mapAir'
import { SkyLight } from '../src/render/weather/sky'

describe('the moon on its way', () => {
  const travel = (moon: MoonPassage, wanted: boolean, seconds: number) => { for (let i = 0; i < seconds * 60; i++) moon.step(wanted, 1 / 60); return moon }

  it('takes its own time to cover the sun, waits, and leaves on the other side', () => {
    const moon = new MoonPassage()
    expect(moon.away).toBe(true); expect(moon.sunlit).toBe(1)
    travel(moon, true, ECLIPSE_SECONDS / 2)
    expect(moon.at).toBeCloseTo(-.5); expect(moon.sunlit).toBeGreaterThan(0); expect(moon.sunlit).toBeLessThan(1)
    travel(moon, true, ECLIPSE_SECONDS / 2 + .1)
    expect(moon.at).toBe(0); expect(moon.sunlit).toBe(0)
    travel(moon, true, 60); expect(moon.sunlit).toBe(0)
    travel(moon, false, ECLIPSE_SECONDS / 2); expect(moon.at).toBeCloseTo(.5)
    travel(moon, false, ECLIPSE_SECONDS / 2 + .1); expect(moon.away).toBe(true); expect(moon.sunlit).toBe(1)
    travel(moon, true, 1); expect(moon.at).toBeLessThan(-.9)
  })

  it('turns back when the player changes their mind, and never makes it darker first', () => {
    const moon = travel(new MoonPassage(), true, ECLIPSE_SECONDS * .6)
    let last = moon.sunlit
    for (let i = 0; i < ECLIPSE_SECONDS * 60; i++) { const now = moon.step(false, 1 / 60).sunlit; expect(now).toBeGreaterThanOrEqual(last - 1e-9); last = now }
    expect(moon.away).toBe(true)
  })

  it('covers the sun without a jump', () => {
    let last = 1
    for (let d = 2.1; d >= 0; d -= .002) { const now = sunlitShare(d); expect(now).toBeLessThanOrEqual(last + 1e-9); expect(last - now).toBeLessThan(.003); last = now }
    expect(last).toBe(0)
  })
})

describe('the kinds of eclipse', () => {
  const deepest = (kind: typeof eclipseKinds[number]) => { const moon = new MoonPassage(); moon.kind = kind; return moon.step(true, 0, true).sunlit }

  it('covers all of the sun, leaves a ring, or leaves a crescent', () => {
    expect(deepest('total')).toBe(0)
    expect(deepest('annular')).toBeCloseTo(1 - .94 ** 2)
    expect(deepest('partial')).toBeGreaterThan(.25); expect(deepest('partial')).toBeLessThan(.6)
  })

  it('starts and ends each of them off the sun, without a jump on the way', () => {
    for (const kind of eclipseKinds) {
      const moon = new MoonPassage(); moon.kind = kind
      let last = moon.sunlit
      expect(last).toBeCloseTo(1)
      for (let i = 0; i <= ECLIPSE_SECONDS * 60; i++) { const now = moon.step(true, 1 / 60).sunlit; expect(now, kind).toBeLessThanOrEqual(last + 1e-9); expect(last - now).toBeLessThan(.003); last = now }
    }
  })

  it('takes the whole flare away with the sun, ghosts first', () => {
    expect(flareInEclipse(1)).toEqual({ glare: 1, star: 1, ghosts: 1 })
    expect(flareInEclipse(0)).toEqual({ glare: 0, star: 0, ghosts: 0 })
    const { glare, star, ghosts } = flareInEclipse(.2)
    expect(ghosts).toBeLessThan(star); expect(star).toBeLessThan(glare)
  })
})

describe('the light of an eclipse', () => {
  const lit = (kind: typeof weatherKinds[number], when: DayTime, sunlit: number) => { const sky = new SkyLight(); sky.update(weatherPresets[kind], defaultLook, new Vector3(...sunAt(when).direction), .3, sunlit); return sky }
  const noon: DayTime = { day: 'equinox', time: 'noon' }

  it('goes down with the sun in every weather, and is not black at the end', () => {
    for (const kind of weatherKinds) {
      let last = lit(kind, noon, 1)
      for (const share of [.75, .5, .25, .05, 0]) {
        const now = lit(kind, noon, share)
        for (const key of ['sunTint', 'skyTint', 'airTint', 'zenith'] as const) expect(now[key].y, `${kind} ${key} ${share}`).toBeLessThan(last[key].y)
        expect(now.day).toBeLessThan(last.day)
        last = now
      }
      expect(last.skyTint.y).toBeGreaterThan(.1); expect(last.skyTint.y).toBeLessThan(.4)
    }
  })

  it('leaves the uncovered part of the sun as bright as before', () => expect(lit('clear', noon, .1).disc).toEqual(lit('clear', noon, 1).disc))

  it('changes nothing at night', () => {
    const a = lit('clear', { day: 'winter', time: 'night' }, 1), b = lit('clear', { day: 'winter', time: 'night' }, 0)
    for (const key of ['sunTint', 'skyTint', 'airTint', 'zenith', 'horizon'] as const) expect(b[key].distanceTo(a[key]), key).toBeCloseTo(0)
  })
})

describe('an eclipse in flight', () => {
  function setup() {
    const view = new FlightWeather(mapLight('flat-range')), camera = new PerspectiveCamera()
    const draw = (clock: number, reset = false, kind: typeof weatherKinds[number] = 'clear') => view.update(kind, clock, reset, camera, new Vector3(200, 0, 0), defaultGraphicsSettings, false)
    return { view, draw }
  }

  it('follows the flight clock, apart from a change of weather', () => {
    const { view, draw } = setup()
    draw(0, true); draw(10)
    const light = view.light.color.g * view.light.intensity
    view.eclipse = true
    draw(10); expect(view.moon.away).toBe(true)
    draw(10, false, 'overcast'); draw(10 + CHANGE_SECONDS, false, 'overcast')
    expect(view.moon.at).toBeCloseTo(CHANGE_SECONDS / ECLIPSE_SECONDS - 1)
    draw(10 + ECLIPSE_SECONDS + .1, false, 'clear'); draw(40)
    expect(view.moon.sunlit).toBe(0)
    expect(view.light.color.g * view.light.intensity).toBeLessThan(light * .05)
    expect(view.uniforms.uDay.value).toBeLessThan(.2)
    view.eclipse = false; draw(40 + ECLIPSE_SECONDS + .1)
    expect(view.moon.away).toBe(true)
    expect(view.light.color.g * view.light.intensity).toBeCloseTo(light)
    view.dispose()
  })

  it('takes the time a mission gives it', () => {
    const { view, draw } = setup()
    draw(0, true); draw(10); view.eclipse = true; view.eclipseSeconds = 60
    draw(10 + ECLIPSE_SECONDS); expect(view.moon.at).toBeCloseTo(ECLIPSE_SECONDS / 60 - 1)
    draw(70.1); expect(view.moon.sunlit).toBe(0)
    view.eclipse = false; draw(100.1); expect(view.moon.at).toBeCloseTo(.5)
    view.dispose()
  })

  it('is there at once before take-off and after a restart', () => {
    const { view, draw } = setup()
    draw(0, true); view.eclipse = true; draw(0); expect(view.moon.at).toBe(0)
    draw(5); view.eclipse = false; draw(5); expect(view.moon.at).toBe(0)
    draw(0, true); expect(view.moon.away).toBe(true)
    view.dispose()
  })

  it('points the flare at the crescent', () => {
    const { view, draw } = setup()
    draw(0, true); draw(1); view.eclipse = true
    const out = new Vector3()
    draw(1 + ECLIPSE_SECONDS / 2)
    const u = view.layer.uniforms, bright = view.layer.crescent(out).clone().sub(view.sun)
    expect(bright.dot(u.sunX.value) * u.eclipse.value.x + bright.dot(u.sunY.value) * u.eclipse.value.y).toBeLessThan(0)
    expect(bright.length()).toBeLessThan(SUN_RADIUS)
    view.dispose()
  })
})
