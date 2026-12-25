import { describe, expect, it } from 'vitest'
import { MathUtils, PerspectiveCamera, Vector3 } from 'three'
import { closedSky, precipitation, weatherKinds, weatherPresets } from '../src/game/weather/WeatherSystem'
import { weatherKeys } from '../src/game/weather/presets'
import { dayPresets, solarDirection, solarPlace, sunAt, timePresets, type DayTime } from '../src/game/weather/daytime'
import { CHANGE_SECONDS, changeWeather, sunBetween } from '../src/game/weather/transition'
import { weatherControls } from '../src/game/weather/tuning'
import { defaultGraphicsSettings } from '../src/render/graphicsSettings'
import { mapLight } from '../src/render/weather/mapAir'
import { FlightWeather } from '../src/render/weather/FlightWeather'

const steps = Array.from({ length: 121 }, (_, i) => i / 120)

describe('changing the weather', () => {
  it('moves every value from one preset to any other without a jump or a wild number', () => {
    // Plain comparisons: an expect for each of the 300,000 values would take seconds.
    const wrong: string[] = []
    for (const a of weatherKinds) for (const b of weatherKinds) {
      const from = weatherPresets[a], to = weatherPresets[b]
      let last = from, fallen = precipitation(from)
      for (const t of steps) {
        const now = changeWeather(from, to, t), falling = precipitation(now)
        for (const key of weatherKeys) {
          const { min, max } = weatherControls[key] as { min: number; max: number }
          // Haze goes with 1 / visibility, and shares mean nothing without anything in the air.
          const small = key === 'ice' || key === 'sand' ? true
            : key === 'visibility' ? Math.abs(1 / now[key] - 1 / last[key]) < .01
            : Math.abs(now[key] - last[key]) < .03 * (max - min)
          if (!small || !(now[key] >= min - 1e-9 && now[key] <= max + 1e-9)) wrong.push(`${a} to ${b}: ${key} ${last[key]} to ${now[key]} at ${t}`)
        }
        for (const kind of ['rain', 'snow', 'dust'] as const) if (!(Math.abs(falling[kind] - fallen[kind]) < .03)) wrong.push(`${a} to ${b}: ${kind} at ${t}`)
        last = now; fallen = falling
      }
      expect(changeWeather(from, to, 0)).toBe(from)
      expect(changeWeather(from, to, 1)).toBe(to)
    }
    expect(wrong).toEqual([])
  })

  it('gathers clouds before the rain, and stops the rain before they open', () => {
    const building = changeWeather(weatherPresets.clear, weatherPresets['heavy-rain'], .4)
    expect(closedSky(building)).toBeGreaterThan(0); expect(building.rain).toBe(0)
    const opening = changeWeather(weatherPresets['heavy-rain'], weatherPresets.clear, .6)
    expect(opening.rain).toBeCloseTo(0); expect(opening.cover).toBeGreaterThan(40)
  })

  it('never lets anything fall that neither weather has', () => {
    for (const t of steps) {
      expect(precipitation(changeWeather(weatherPresets.clear, weatherPresets.snow, t)).rain).toBeCloseTo(0)
      expect(precipitation(changeWeather(weatherPresets.blizzard, weatherPresets.sandstorm, t)).rain).toBeCloseTo(0)
      expect(precipitation(changeWeather(weatherPresets.rain, weatherPresets.snow, t)).dust).toBeCloseTo(0)
    }
  })
})

describe('the way of the sun', () => {
  const all: DayTime[] = dayPresets.flatMap(day => timePresets.map(time => ({ day, time })))
  it('finds back the hour and the day from a direction', () => {
    for (const when of all) {
      const { direction } = sunAt(when), { angle, declination } = solarPlace(direction)
      const back = solarDirection(angle, declination)
      direction.forEach((v, i) => expect(back[i]).toBeCloseTo(v))
    }
  })

  it('takes small steps between any two times, on the unit sphere', () => {
    for (const a of all) for (const b of all) {
      const from = sunAt(a).direction, to = sunAt(b).direction
      let last = new Vector3(...from)
      for (const t of steps) {
        const now = new Vector3(...sunBetween(from, to, t))
        expect(now.length()).toBeCloseTo(1)
        expect(MathUtils.radToDeg(now.angleTo(last))).toBeLessThan(2.6)
        last = now
      }
      expect(last.angleTo(new Vector3(...to))).toBeCloseTo(0)
    }
  })

  it('goes from dawn to night past midnight, not back over noon', () => {
    const from = sunAt({ day: 'equinox', time: 'dawn' }), to = sunAt({ day: 'equinox', time: 'night' })
    for (const t of steps) expect(sunBetween(from.direction, to.direction, t)[1]).toBeLessThanOrEqual(from.direction[1] + 1e-9)
  })
})

describe('a change picked in flight', () => {
  function setup() {
    const view = new FlightWeather(mapLight('flat-range')), camera = new PerspectiveCamera()
    const draw = (kind: typeof weatherKinds[number], clock: number, reset = false) => view.update(kind, clock, reset, camera, new Vector3(200, 0, 0), defaultGraphicsSettings, false)
    return { view, draw, cover: () => view.layer.uniforms.cover.value as number }
  }

  it('builds up over the flight clock, holds still while paused, and starts again from where it is', () => {
    const { draw, cover, view } = setup()
    draw('clear', 0, true); draw('clear', 50)
    draw('overcast', 50); draw('overcast', 50)
    expect(cover()).toBeCloseTo(.06)
    draw('overcast', 50 + CHANGE_SECONDS / 2)
    const half = cover()
    expect(half).toBeGreaterThan(.3); expect(half).toBeLessThan(.7)
    draw('clear', 50 + CHANGE_SECONDS / 2)
    expect(cover()).toBeCloseTo(half)
    draw('clear', 50 + CHANGE_SECONDS * 1.5)
    expect(cover()).toBeCloseTo(.06)
    view.dispose()
  })

  it('is there at once before take-off and after a restart', () => {
    const { draw, cover, view } = setup()
    draw('clear', 0, true); draw('overcast', 0)
    expect(cover()).toBeCloseTo(.93)
    draw('overcast', 20); draw('clear', 20); draw('clear', 21); draw('clear', 0, true)
    expect(cover()).toBeCloseTo(.06)
    view.dispose()
  })

  it('builds up from the first moment of flight, also when paused within a second of take-off', () => {
    const { draw, cover, view } = setup(), start = 1 / 60
    draw('clear', 0, true); draw('clear', start)
    const sun = view.sun.clone()
    view.when = { day: 'equinox', time: 'sunset' }; draw('overcast', start)
    expect(cover()).toBeCloseTo(.06)
    expect(view.sun.angleTo(sun)).toBeCloseTo(0)
    draw('overcast', start + CHANGE_SECONDS / 2)
    expect(cover()).toBeGreaterThan(.3); expect(cover()).toBeLessThan(.7)
    draw('overcast', start + CHANGE_SECONDS)
    expect(cover()).toBeCloseTo(.93)
    expect(view.sun.angleTo(new Vector3(...sunAt(view.when).direction))).toBeCloseTo(0)
    view.dispose()
  })

  it('keeps the cloud over the aircraft in place while clouds change size', () => {
    const { draw, view } = setup(), u = view.layer.uniforms
    const place = () => (u.eye.value.x - u.cloudOff.value.x) / u.scale.value
    draw('clear', 0, true); draw('clear', 10); draw('blizzard', 10)
    const before = place()
    for (let t = 10; t <= 40; t += .1) draw('blizzard', t)
    // Only the wind has carried it: 0.93 km at most in 30 s.
    expect(u.scale.value).toBeCloseTo(1.55)
    expect(Math.abs(place() - before)).toBeLessThan(.93)
    view.dispose()
  })

  it('moves the sun there and brings baked shadows after it, a slice at a time', () => {
    const { draw, view } = setup()
    draw('clear', 0, true)
    const baked: Vector3[] = []
    let slices = 0
    view.followSun(function* (key) { for (let i = 0; i < 3; i++) { slices++; yield true } baked.push(key.clone()) })
    expect(baked).toHaveLength(1)
    draw('clear', 10)
    const start = view.sun.clone()
    view.when = { day: 'equinox', time: 'sunset' }; draw('clear', 10)
    expect(view.sun.angleTo(start)).toBeCloseTo(0)
    slices = 0
    draw('clear', 10 + CHANGE_SECONDS / 2)
    expect(slices).toBe(1); expect(baked).toHaveLength(1)
    const goal = new Vector3(...sunAt(view.when).direction)
    expect(view.sun.angleTo(goal)).toBeGreaterThan(.2); expect(view.sun.angleTo(start)).toBeGreaterThan(.2)
    draw('clear', 10 + CHANGE_SECONDS)
    expect(view.sun.angleTo(goal)).toBeCloseTo(0)
    for (let i = 0; i < 12; i++) draw('clear', 11 + CHANGE_SECONDS)
    expect(baked.at(-1)!.angleTo(view.sky.key)).toBeCloseTo(0)
    view.when = undefined; draw('clear', 0, true)
    expect(view.sun.angleTo(start)).toBeCloseTo(0)
    expect(baked.at(-1)!.angleTo(view.sky.key)).toBeCloseTo(0)
    view.dispose()
  })

  it('follows the Studio\'s time slider at once, without a journey, and bakes shadows in slices', () => {
    const { draw, view } = setup()
    draw('clear', 0, true)
    const baked: Vector3[] = []
    view.followSun(function* (key) { for (let i = 0; i < 3; i++) yield true; baked.push(key.clone()) })
    draw('clear', 10)
    for (const hour of [15, 16, 17]) {
      view.when = { day: 'equinox', time: 'noon', hour }; draw('clear', 10)
      expect(view.sun.angleTo(new Vector3(...sunAt(view.when).direction))).toBeCloseTo(0)
    }
    expect(baked).toHaveLength(1)
    for (let i = 0; i < 12; i++) draw('clear', 10)
    expect(baked.at(-1)!.angleTo(view.sky.key)).toBeCloseTo(0)
    view.dispose()
  })

  it('starts baked shadows again from the newest sun once a draft shows, and finishes them when it rests', () => {
    const { draw, view } = setup()
    draw('clear', 0, true)
    const drafts: Vector3[] = [], sharp: Vector3[] = [], hurried: boolean[] = []
    view.followSun(function* (key, atOnce) {
      hurried.push(atOnce)
      if (!atOnce) { drafts.push(key.clone()); yield 'draft' }
      for (let i = 0; i < 3; i++) yield true
      sharp.push(key.clone())
    })
    expect(hurried).toEqual([true]); expect(sharp).toHaveLength(1)
    draw('clear', 10)
    const hours = [15, 15.5, 16, 16.5, 17]
    for (const hour of hours) {
      view.when = { day: 'equinox', time: 'noon', hour }; draw('clear', 10)
      expect(drafts.at(-1)!.angleTo(view.sky.key)).toBeCloseTo(0)
    }
    expect(drafts).toHaveLength(hours.length); expect(sharp).toHaveLength(1)
    for (let i = 0; i < 6; i++) draw('clear', 10)
    expect(drafts).toHaveLength(hours.length); expect(sharp).toHaveLength(2)
    expect(sharp[1].angleTo(view.sky.key)).toBeCloseTo(0)
    view.dispose()
  })

  it('fades the northern lights in', () => {
    const { draw, view } = setup(), power = () => view.layer.uniforms.arcPower.value as number
    view.when = { day: 'winter', time: 'night' }; draw('clear', 0, true); draw('clear', 10)
    view.when = { day: 'winter', time: 'aurora' }; draw('clear', 10)
    expect(power()).toBe(0)
    draw('clear', 10 + CHANGE_SECONDS / 2); const half = power()
    draw('clear', 10 + CHANGE_SECONDS)
    expect(half).toBeCloseTo(power() / 2)
    view.dispose()
  })
})
