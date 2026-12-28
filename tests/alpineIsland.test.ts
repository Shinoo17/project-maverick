import { PerspectiveCamera, Vector3 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { getMap } from '../src/content/maps'
import { alpineIsland } from '../src/content/maps/alpineIsland'
import { atBase, islandAirfield, islandDish, islandLake, islandPeak, islandRoads, islandRunway, islandVillage } from '../src/content/maps/islandLayout'
import { hitsIsland, hitsIslandStructure, islandApproach, islandElevation, islandGround, islandHalfWidth, islandSkyline, islandWater, islandWaterNear, onIslandLake, turnIslandDish } from '../src/content/maps/islandWorld'
import { inRect } from '../src/game/arcadeCore/landing'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { defaultGraphicsSettings } from '../src/render/graphicsSettings'
import { FlightWeather } from '../src/render/weather/FlightWeather'
import { mapLight } from '../src/render/weather/mapAir'
import { groundIsland } from './alpineIsland'

beforeAll(groundIsland)

describe('Alpine Island', () => {
  it('reads the author’s ground: the summit, the lake, the sea and the flats', () => {
    expect(islandElevation(islandPeak.x, islandPeak.z)).toBeCloseTo(islandPeak.height, -1)
    expect(islandWater(islandLake.x, islandLake.z)).toBe(330)
    expect(onIslandLake(islandLake.x, islandLake.z)).toBe(true)
    expect(islandGround(islandLake.x, islandLake.z)).toBeLessThan(300)
    expect(islandWater(islandHalfWidth, 0)).toBe(0)
    expect(islandWater(islandVillage.x, islandVillage.z)).toBeNull()
    for (let a = 0; a < 6.28; a += .3) for (const r of [0, 200, 400]) expect(islandGround(islandDish.x + r * Math.cos(a), islandDish.z + r * Math.sin(a))).toBeCloseTo(islandDish.height, -1)
    // The waves around the camera stand at the lake's height over the lake, at the sea's elsewhere.
    expect([islandWaterNear(islandLake.x, islandLake.z), islandWaterNear(0, 14_000)]).toEqual([330, 0])
  })
  it('has a level field under the whole runway, its margins and its taxiways', () => {
    for (let along = -2050; along <= 2050; along += 50) for (let across = -1025; across <= 205; across += 41) {
      const { x, z } = atBase(along, across)
      // A metre in from the edge: the points on it fall either way by rounding.
      const inner = atBase(along * .9995, across * .999)
      expect(inRect(islandAirfield.field, inner.x, inner.z), `${along}, ${across}`).toBe(true)
      expect(Math.abs(islandGround(x, z) - islandRunway.height), `${along}, ${across}`).toBeLessThan(.3)
    }
    for (let along = -1600; along <= 1600; along += 20) for (const across of [-30, 0, 30]) { const { x, z } = atBase(along, across); expect(hitsIslandStructure(x, islandRunway.height + 4, z)).toBe(false) }
  })
  it('keeps every road out of the water', () => {
    for (const road of islandRoads) for (const [x, z] of road) expect(islandWater(x, z)).toBeNull()
  })
  it('lets a jet through under the dish, and stops it at the bowl, wherever it points', () => {
    for (const seconds of [0, 40, 90, 200]) {
      turnIslandDish(seconds)
      const at = (up: number, x = 0, z = 0) => hitsIsland(islandDish.x + x, islandDish.height + up, islandDish.z + z)
      // Straight down through the middle the bowl is in the way; far above it is open sky.
      let solid = 0; for (let up = 150; up < 700; up += 5) if (at(up)) solid++
      expect(solid, `at ${seconds} s`).toBeGreaterThan(2)
      expect(at(800)).toBe(false)
      expect(at(60, 0, 430)).toBe(false)
    }
    turnIslandDish(0)
  })
  it('starts free flight over the sea, and a match with every aircraft clear of the ground', () => {
    const free = new GameRuntime({ mode: 'playground', mapId: 'alpine-island', aircraftIds: ['f22'], flightCore: 'arcade' }).snapshot().aircraft[0]
    expect(free.island).toBe(true)
    expect([free.position.x, free.position.z]).toEqual([islandApproach.x, islandApproach.z])
    expect(islandWater(free.position.x, free.position.z)).toBe(0)
    for (const spawns of Object.values(alpineIsland.match!.spawns)) for (const { x, y, z } of spawns) {
      expect(y).toBeLessThan(islandSkyline)
      // Room below, and 15 s of straight flight ahead towards the other side.
      const ahead = Math.sign(alpineIsland.match!.centre.x - x)
      for (let d = 0; d <= 3000; d += 50) expect(y - islandElevation(x + ahead * d, z), `${x}, ${z}`).toBeGreaterThan(150)
    }
  })
})

describe('snow line', () => {
  it('is offered on this map only, with its own height inside the range', () => {
    const { line, min, max, step } = getMap('alpine-island').snow!
    expect(line).toBeGreaterThan(min); expect(line).toBeLessThan(max)
    expect((line - min) % step).toBe(0); expect((max - min) % step).toBe(0)
    expect(mapLight('alpine-island').snowLine).toBe(line)
    for (const id of ['flat-range', 'crimson-canyon', 'alps', 'falls']) expect(getMap(id).snow).toBeUndefined()
  })
  it('starts at the map’s own, and creeps to a new one in flight', () => {
    const weather = new FlightWeather(mapLight('alpine-island')), { uSnow } = weather.uniforms, camera = new PerspectiveCamera()
    const fly = (from: number, to: number) => { for (let t = from; t < to; t += 1 / 30) weather.update('clear', t, t === 0, camera, new Vector3(200, 0, 0), defaultGraphicsSettings, false) }
    expect(uSnow.value).toBe(1300)
    // Before take-off a change is there at once.
    weather.snowLine = 900; fly(0, .01); expect(uSnow.value).toBe(900)
    weather.snowLine = undefined; fly(0, 1); expect(uSnow.value).toBeCloseTo(1300, 0)
    weather.snowLine = 600; fly(1, 1.2)
    expect(uSnow.value).toBeLessThan(1300); expect(uSnow.value).toBeGreaterThan(900)
    fly(1.2, 30)
    expect(uSnow.value).toBeCloseTo(600, 0)
    weather.snowLine = undefined; fly(30, 60)
    expect(uSnow.value).toBeCloseTo(1300, 0)
  })
})
