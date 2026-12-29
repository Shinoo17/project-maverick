import { beforeAll, describe, expect, it } from 'vitest'
import { DataTexture, Group, Matrix4, PerspectiveCamera, Vector2, Vector3, type InstancedBufferGeometry, type InstancedMesh, type WebGLRenderer } from 'three'
import { groundIsland } from './alpineIsland'
import { coralDepth, meadowAt, meadowTile, reefAt, reefTile } from '../src/content/maps/bedPattern'
import { buoysOf } from '../src/content/maps/buoys'
import { islandLake } from '../src/content/maps/islandLayout'
import { bedHeight, DIVE_CLEARANCE, diveFloor, mapName, openSea, waterDepth } from '../src/game/flight/seabed'
import { waterLevel } from '../src/game/flight/terrain'
import { waterAt } from '../src/game/flight/water'
import { createBuoys } from '../src/render/water/buoys'
import { createFish } from '../src/render/water/fish'
import { createReef } from '../src/render/water/reef'
import { transmissionUniforms } from '../src/render/water/transmission'
import { createUnderwater, PEEK_TOP } from '../src/render/water/underwater'
import { FlightWeather } from '../src/render/weather/FlightWeather'
import { createStudioView, EYE_CLEARANCE, placeStudioCamera, SWIM } from '../src/render/studio/studioView'

const island = { island: true as const }, coast = { canyon: true as const }
/** Over the reefs off the island's west coast, over deep sea, and over the mountain lake. */
const reef = { x: -10700, z: -1020 }, deep = { x: 2800, z: 10900 }, lake = { x: 2850, z: 350 }

beforeAll(groundIsland)

describe('the pattern of the bed', () => {
  it('repeats, and reads the same from its texture as from its function', () => {
    for (const [tile, at] of [[reefTile, reefAt], [meadowTile, meadowAt]] as const) {
      expect(tile).toHaveLength(256 * 256)
      let low = 1, high = 0
      for (let i = 0; i < 400; i++) {
        const x = i * 37.3, z = i * 91.7, share = at(x, z)
        low = Math.min(low, share); high = Math.max(high, share)
      }
      expect(low).toBe(0)
      expect(high).toBeGreaterThan(.9)
    }
  })
  it('lets corals grow only where light reaches them', () => {
    expect(coralDepth(.5)).toBe(0)
    expect(coralDepth(8)).toBe(1)
    expect(coralDepth(40)).toBe(0)
  })
  it('raises the reefs of the sea without breaking the surface, and leaves the lakes alone', () => {
    let raised = 0
    for (let i = 0; i < 300; i++) {
      const x = reef.x + (i % 20) * 13, z = reef.z + Math.floor(i / 20) * 13
      if (waterDepth(island, x, z) > 0) { expect(bedHeight(island, x, z)).toBeLessThan(.001); raised += reefAt(x, z) > .5 ? 1 : 0 }
    }
    expect(raised).toBeGreaterThan(10)
    expect(openSea(island, reef.x, reef.z)).toBe(true)
    expect(openSea(island, lake.x, lake.z)).toBe(false)
    expect(openSea(coast, 0, 0)).toBe(false)
  })
  it('names a map by its flags, whatever else the object holds', () => {
    expect(mapName({ ...island, canyon: undefined })).toBe('island')
    expect(mapName({ crimson: 'free', canyon: true })).toBe('crimson')
    expect(mapName({})).toBe('')
  })
})

describe('buoys', () => {
  it.each([['island', island], ['coast', coast]] as const)('%s: each lies in open water, with room for its chain', (_, map) => {
    const list = buoysOf(map)
    expect(list.length).toBeGreaterThan(8)
    for (const { x, z, level, sea } of list) {
      expect(waterLevel(map, x, z)).toBe(level)
      expect(waterDepth(map, x, z), `${x},${z}`).toBeGreaterThan(4)
      expect(openSea(map, x, z) || !sea).toBe(true)
      // Waves are at their full height from 87 m off the shore.
      for (let a = 0; a < 6.28; a += .5) expect(waterAt(map, x + 90 * Math.cos(a), z + 90 * Math.sin(a)), `${x},${z}`).not.toBeNull()
    }
  })
  it('has none on the maps without a place for them', () => {
    expect(buoysOf({ crimson: 'free', canyon: true })).toHaveLength(0)
    expect(buoysOf({ alps: true })).toHaveLength(0)
    expect(buoysOf({ falls: true })).toHaveLength(0)
    expect(buoysOf({})).toHaveLength(0)
  })
  it('shows them near the camera only, and below the surface only on the same water', () => {
    const weather = new FlightWeather(), buoys = createBuoys(island, weather.uniforms, {})
    const far = { x: -10740, y: 9000, z: -900 }, [first] = buoys.list, close = { x: first.x + 20, y: 5, z: first.z }
    for (let i = 0; i < 4; i++) buoys.update(far, 0)
    expect(buoys.above.visible).toBe(false)
    buoys.update(close, 0)
    expect(buoys.above.visible).toBe(true)
    expect(buoys.below.visible).toBe(true)
    buoys.update(close, islandLake.level)
    expect(buoys.below.visible).toBe(false)
    expect((buoys.above.geometry as InstancedBufferGeometry).instanceCount).toBe(buoys.list.length)
    buoys.dispose(); weather.dispose()
  })
})

describe('life on the bed', () => {
  const at = (x: number, z: number) => ({ x: Math.round(x / 16) * 16, z: Math.round(z / 16) * 16 })
  function planted(x: number, z: number, map: typeof island | typeof coast = island, out = 1) {
    const life = createReef({ value: 0 }), counts: number[] = [], origin = at(x, z)
    life.update(map, new Vector3(x, -2, z), new Vector3(0, -1, 0), origin, 1, out, Infinity)
    for (const child of life.group.children) counts.push((child as InstancedMesh).count)
    return { life, counts, origin }
  }
  it('grows corals on a reef, and none in a lake', () => {
    // Two rocks, seven kinds of coral with the far branches last, grass and kelp (reef.ts).
    const corals = (counts: number[]) => counts[2] + counts[3] + counts[4] + counts[5] + counts[6] + counts[9]
    const sea = planted(reef.x, reef.z), fresh = planted(lake.x - 1700, lake.z + 380)
    expect(corals(sea.counts)).toBeGreaterThan(200)
    expect(corals(fresh.counts)).toBe(0)
    sea.life.dispose(); fresh.life.dispose()
  })
  it('keeps the corals in until the aircraft lies in the water, and the rocks where they are', () => {
    const before = planted(reef.x, reef.z, island, 0), after = planted(reef.x, reef.z)
    for (const i of [2, 3, 4, 5, 6, 9]) expect(before.counts[i]).toBe(0)
    for (const i of [0, 1, 7, 8]) expect(before.counts[i]).toBe(after.counts[i])
    expect(transmissionUniforms().uReef.value).toBe(0)
    before.life.dispose(); after.life.dispose()
  })
  it('stands on the bed and stays under water', () => {
    const { life, origin } = planted(reef.x, reef.z), m = new Matrix4(), p = new Vector3()
    for (const child of life.group.children) for (let i = 0; i < (child as InstancedMesh).count; i += 3) {
      (child as InstancedMesh).getMatrixAt(i, m)
      p.setFromMatrixPosition(m)
      const ground = bedHeight(island, origin.x + p.x, origin.z + p.z)
      expect(p.y).toBeLessThan(0)
      expect(p.y - ground).toBeLessThan(.02)
      expect(p.y - ground).toBeGreaterThan(-1)
    }
    life.dispose()
  })
  it('brings back the same fish at the same place', () => {
    const shared = { clock: { value: 0 }, uSea: { value: 1 } }, [a, b] = [createFish(shared), createFish(shared)], eye = new Vector3(reef.x, -3, reef.z), origin = at(reef.x, reef.z)
    a.update(island, eye, origin, 1)
    b.update(coast, new Vector3(26000, -3, -600), at(26000, -600), 1)
    b.update(island, eye, origin, 1)
    const geometry = (fish: typeof a) => (fish.group.children[0] as unknown as { geometry: InstancedBufferGeometry }).geometry
    expect(geometry(a).instanceCount).toBeGreaterThan(100)
    expect(geometry(b).instanceCount).toBe(geometry(a).instanceCount)
    expect([...geometry(b).attributes.home.array.slice(0, 40)]).toEqual([...geometry(a).attributes.home.array.slice(0, 40)])
    a.dispose(); b.dispose()
  })
})

describe('looking into the water', () => {
  const setup = () => {
    const weather = new FlightWeather(), view = createUnderwater(new Group(), weather.uniforms), camera = new PerspectiveCamera(60, 1.6, 1.5, 90000)
    view.setQuality('high', false)
    return { weather, view, camera, look: (p: { x: number; z: number }, y: number, diving: boolean, level = 0) => { camera.position.set(p.x, level + y, p.z); view.look(island, camera, level, 3, false, diving) } }
  }
  it('shows the bed from the air over shallows, up to a height, and only at high quality', () => {
    const { weather, view, look } = setup()
    look(reef, 40, false)
    expect(view.active).toBe(true); expect(view.coverage).toBe(0); expect(view.sinking).toBe(false)
    look(reef, PEEK_TOP + 5, false); expect(view.active).toBe(false)
    look(deep, 40, false); expect(view.active).toBe(false)
    view.setQuality('low', false)
    look(reef, 40, false); expect(view.active).toBe(false)
    view.dispose(); weather.dispose()
  })
  it('takes the studio camera under in the sea and in the lake, and never the pilot’s', () => {
    const { weather, view, camera, look } = setup()
    look(reef, -3, true); expect(view.coverage).toBe(1); expect(camera.near).toBe(1.5); expect(camera.position.y).toBe(-3)
    look(lake, -3, true, islandLake.level); expect(view.coverage).toBe(1)
    look(reef, .4, false); expect(view.coverage).toBe(0)
    expect(weather.uniforms.uBelow.value.w).toBe(0)
    look(reef, .4, true); expect(weather.uniforms.uBelow.value.w).toBe(1)
    view.clear(); expect(view.active).toBe(false); expect(weather.uniforms.uBelow.value.w).toBe(0)
    view.dispose(); weather.dispose()
  })
  it('puts the light, the lens and the camera back after drawing', () => {
    const { weather, view, camera, look } = setup(), still = weather.uniforms.uCaustics.value as DataTexture
    const renderer = {
      localClippingEnabled: false, autoClear: true, getRenderTarget: () => null, setRenderTarget() {}, render() {},
      getDrawingBufferSize: (size: Vector2) => size.set(1200, 750),
    } as unknown as WebGLRenderer
    look(reef, .2, true)
    let near = 0
    view.cross(renderer, camera, weather.transmission, () => { near = camera.near })
    // Half under, the sea just before the lens must be in the picture.
    expect(near).toBe(.5)
    expect(camera.near).toBe(1.5); expect(camera.position.y).toBeCloseTo(.2)
    expect(weather.uniforms.uCaustics.value).toBe(still)
    expect(transmissionUniforms().uLiveNet.value).toBe(0)
    view.dispose(); weather.dispose()
  })
})

describe('diving with the studio camera', () => {
  const dive = (p: { x: number; z: number }, map: Parameters<typeof diveFloor>[0], level = 0) => {
    const view = createStudioView(), camera = new PerspectiveCamera()
    view.eye.set(p.x, level + 5, p.z); view.pitch = 0; view.move.up = -1
    for (let i = 0; i < 400; i++) placeStudioCamera(view, camera, new Group(), map, .1)
    return view
  }
  it('goes down to the bed and stops over it', () => {
    const view = dive(reef, island)
    expect(view.eye.y).toBeLessThan(-1)
    expect(view.eye.y).toBeCloseTo(diveFloor(island, reef.x, reef.z)! + DIVE_CLEARANCE)
    expect(dive(lake, island, islandLake.level).eye.y).toBeLessThan(islandLake.level - 20)
  })
  it('swims slowly once it is under', () => {
    const view = createStudioView(), camera = new PerspectiveCamera()
    view.eye.set(deep.x, -5, deep.z); view.pitch = 0; view.speed = 250; view.move.ahead = 1
    placeStudioCamera(view, camera, new Group(), island, .1)
    expect(view.velocity.length()).toBeCloseTo(SWIM)
  })
  it('stays over land, over thin water and on a map without water as before', () => {
    expect(diveFloor({}, 0, 0)).toBeNull()
    expect(diveFloor(island, 2300, 5250)).toBeNull()
    expect(dive({ x: 0, z: 0 }, {}).eye.y).toBe(EYE_CLEARANCE)
  })
})
