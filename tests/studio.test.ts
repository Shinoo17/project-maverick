import { readFile } from 'node:fs/promises'
import { PerspectiveCamera, Object3D, Vector3 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { isStudioRoute, routes, type RouteId } from '../src/app/routes'
import { aircraft } from '../src/content/aircraft'
import { installAlps } from '../src/content/maps/alpsWorld'
import { installFalls } from '../src/content/maps/fallsWorld'
import { flightMaps } from '../src/content/maps'
import { writePath } from '../src/features/studio/EffectsPanel'
import { flightAttitude } from '../src/features/flight/telemetry'
import { flyManeuver, getManeuver, maneuvers } from '../src/features/studio/maneuvers'
import { groundAt, mapBox, overview, placesOf, terrainOf, visit, warp } from '../src/features/studio/places'
import { dayStrip, isOwnLight } from '../src/features/studio/sky'
import { parseStore } from '../src/features/studio/store'
import { readFlight } from '../src/game/flight/readout'
import { hitsTerrain, surfaceBelow, waterLevel } from '../src/game/flight/terrain'
import { DIVE_CLEARANCE, diveFloor } from '../src/game/flight/seabed'
import { dayPresets, hourOf, sunAt, timeNear, timePresets } from '../src/game/weather/daytime'
import { weatherPresets } from '../src/game/weather/presets'
import { defaultLook } from '../src/game/weather/tuning'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { catalog, disposeObject, modelFacts, modelGroups, shownBox } from '../src/render/studio/modelCatalog'
import { gridCell } from '../src/render/studio/ModelViewer'
import { attitudeInFlow, createStudioView, EYE_CEILING, EYE_CLEARANCE, lookAtPlace, lookDirection, orbitShot, placeStudioCamera, setOrbitPlane, skyClock, tunnelFlight, tunnelFlow, tunnelOrientation } from '../src/render/studio/studioView'
import { groundIsland } from './alpineIsland'

beforeAll(async () => {
  await groundIsland()
  await installAlps(new Uint8Array(await readFile('public/alps/terrain.bin')))
  await installFalls(new Uint8Array(await readFile('public/falls/terrain.bin')))
})
const flat = () => new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: ['f22'], flightCore: 'arcade' })
const forward = (q: { x: number; y: number; z: number; w: number }) => new Vector3(1, 0, 0).applyQuaternion(q as never)

describe('studio routes', () => {
  it('has a front page and one address per system', () => {
    const own = (Object.keys(routes) as RouteId[]).filter(isStudioRoute)
    expect(own.map(route => routes[route])).toEqual(['#/studio', '#/studio/map', '#/studio/weather', '#/studio/effects', '#/studio/models'])
    expect(isStudioRoute('flight')).toBe(false)
  })
})

describe('taking the jet from a point', () => {
  it.each([[0, 0, 1], [.7, .4, -.6], [-1, -.5, .01]])('flies along %s %s %s', (x, y, z) => {
    const runtime = flat(), wanted = new Vector3(x, y, z).normalize()
    runtime.placePlayer({ x: 100, y: 3000, z: -50 }, { x, y, z }, 200)
    const [player] = runtime.snapshot().aircraft, velocity = new Vector3().copy(player.velocity)
    expect(player.position).toEqual({ x: 100, y: 3000, z: -50 })
    expect(velocity.length()).toBeCloseTo(200, 6)
    expect(velocity.normalize().distanceTo(wanted)).toBeLessThan(1e-6)
    expect(forward(player.orientation).distanceTo(wanted)).toBeLessThan(1e-6)
    // The wings stay level.
    expect(new Vector3(0, 0, 1).applyQuaternion(player.orientation as never).y).toBeCloseTo(0, 6)
  })
})

describe('studio places', () => {
  it.each(flightMaps.map(map => map.id))('%s: every place is inside the map, and the camera stands clear of the ground', id => {
    const box = mapBox(id), map = terrainOf(id), places = placesOf(id)
    expect(places.length).toBeGreaterThan(0)
    expect(new Set(places.map(place => place.id)).size).toBe(places.length)
    for (const place of places) {
      expect(place.x, place.id).toBeGreaterThanOrEqual(box.x0); expect(place.x, place.id).toBeLessThanOrEqual(box.x1)
      expect(place.z, place.id).toBeGreaterThanOrEqual(box.z0); expect(place.z, place.id).toBeLessThanOrEqual(box.z1)
      const view = createStudioView()
      visit(view, map, place)
      if (place.depth) {
        // A dive: under water, and clear of the bed.
        const { x, y, z } = view.eye, floor = diveFloor(map, x, z)
        expect(floor, place.id).not.toBeNull()
        expect(y, place.id).toBeLessThan(waterLevel(map, x, z) - 1)
        expect(y, place.id).toBeGreaterThanOrEqual(floor! + DIVE_CLEARANCE - .01)
        continue
      }
      expect(view.eye.y, place.id).toBeGreaterThanOrEqual(surfaceBelow(map, view.eye.x, view.eye.y, view.eye.z) + EYE_CLEARANCE - .01)
      expect(hitsTerrain(map, view.eye.x, view.eye.y, view.eye.z, 0), place.id).toBe(false)
    }
    const view = createStudioView()
    overview(view, id)
    expect(view.pitch).toBeLessThan(0)
  })
  it('a warp keeps the height over the ground and the way the camera looks', () => {
    const map = terrainOf('alps'), view = createStudioView()
    view.eye.set(0, groundAt(map, 0, 0) + 300, 0); view.heading = 123; view.pitch = -20
    warp(view, map, 2000, -3000)
    expect(view.eye.y - groundAt(map, 2000, -3000)).toBeCloseTo(300, 3)
    expect([view.eye.x, view.eye.z, view.heading, view.pitch]).toEqual([2000, -3000, 123, -20])
  })
})

describe('studio camera', () => {
  it('looks north, east and at a place', () => {
    expect(lookDirection({ heading: 0, pitch: 0 }).x).toBeCloseTo(1)
    expect(lookDirection({ heading: 90, pitch: 0 }).z).toBeCloseTo(1)
    const view = createStudioView(), at = new Vector3(500, 900, -300)
    lookAtPlace(view, at)
    expect(lookDirection(view).distanceTo(at.sub(view.eye).normalize())).toBeLessThan(1e-6)
  })
  it('moves by its speed, and stays between the ground and the ceiling', () => {
    const view = createStudioView(), camera = new PerspectiveCamera(), jet = new Object3D()
    view.pitch = 0; view.speed = 100; view.move.ahead = 1
    placeStudioCamera(view, camera, jet, {}, .5)
    expect(camera.position.x).toBeCloseTo(50); expect(view.velocity.x).toBeCloseTo(100)
    view.move = { right: 0, up: -1, ahead: 0, fast: true }
    for (let i = 0; i < 20; i++) placeStudioCamera(view, camera, jet, {}, .1)
    expect(view.eye.y).toBe(EYE_CLEARANCE)
    view.move.up = 1; view.speed = 1e6
    placeStudioCamera(view, camera, jet, {}, 1)
    expect(view.eye.y).toBe(EYE_CEILING)
  })
  it('orbits the jet, and leaves the free camera on the same shot', () => {
    const view = createStudioView(), camera = new PerspectiveCamera(), jet = new Object3D()
    jet.position.set(10, 500, 20); view.camera = 'orbit'
    placeStudioCamera(view, camera, jet, {}, .016)
    expect(camera.position.distanceTo(jet.position)).toBeCloseTo(view.orbit.distance)
    expect(view.eye.distanceTo(camera.position)).toBe(0)
    expect(lookDirection(view).distanceTo(jet.position.clone().sub(view.eye).normalize())).toBeLessThan(1e-6)
  })
  it('changes the plane of the orbit without moving the camera, and only the level one keeps the horizon', () => {
    const view = createStudioView(), camera = new PerspectiveCamera(), jet = new Object3D(), place = () => { placeStudioCamera(view, camera, jet, {}, .016); camera.updateMatrixWorld() }
    const side = () => new Vector3(1, 0, 0).applyQuaternion(camera.quaternion).y
    jet.position.set(10, 500, 20); jet.rotation.set(.9, .2, 0); view.camera = 'orbit'
    place()
    const before = camera.position.clone()
    expect(Math.abs(side())).toBeGreaterThan(.1)
    setOrbitPlane(view, false); place()
    expect(camera.position.distanceTo(before)).toBeLessThan(1e-6); expect(side()).toBeCloseTo(0)
    jet.rotation.set(-1, .2, .4); place()
    expect(camera.position.distanceTo(before)).toBeLessThan(1e-6)
    setOrbitPlane(view, true); place()
    expect(camera.position.distanceTo(before)).toBeLessThan(1e-6)
    jet.rotation.set(0, 0, 0); place()
    expect(camera.position.distanceTo(before)).toBeGreaterThan(1)
  })
  it('a shot from behind is behind the nose in both planes', () => {
    const view = createStudioView(), camera = new PerspectiveCamera(), jet = new Object3D()
    jet.rotation.set(0, 2, 0); view.camera = 'orbit'
    for (const body of [true, false]) {
      placeStudioCamera(view, camera, jet, {}, .016)
      setOrbitPlane(view, body); orbitShot(view, { yaw: 0, elevation: 0, distance: 20 })
      placeStudioCamera(view, camera, jet, {}, .016)
      expect(camera.position.distanceTo(forward(jet.quaternion).multiplyScalar(-20))).toBeLessThan(1e-6)
    }
  })
  it('the sky runs with the flight, on its own while paused, and never back', () => {
    const view = createStudioView()
    expect(skyClock(view, 5, .1, true, false)).toBe(5)
    view.skyRate = 10
    expect(skyClock(view, 5, .1, false, false)).toBeCloseTo(6)
    expect(skyClock(view, 0, .1, true, false)).toBeCloseTo(6)
    expect(skyClock(view, 1, .1, true, false)).toBeCloseTo(7)
    expect(skyClock(view, 1, .1, true, true)).toBe(0)
  })
})

describe('studio physics', () => {
  const fly = (id: string) => {
    const runtime = flat(), maneuver = getManeuver(id), run = flyManeuver(maneuver)
    runtime.placePlayer({ x: 0, y: 3000, z: 0 }, { x: 1, y: 0, z: 0 }, maneuver.speed)
    runtime.start()
    let alpha = 0, g = 0, bank = 0, [state] = runtime.snapshot().aircraft
    for (let i = 0; i < maneuver.seconds * 60; i++) {
      runtime.advance(1 / 60, (tick, entity) => run.command(tick, entity, state))
      state = runtime.snapshot().aircraft[0]
      const flight = readFlight(state)
      alpha = Math.max(alpha, flight.noseVelocityDeg); g = Math.max(g, flight.g)
      bank = Math.max(bank, 1 - new Vector3(0, 1, 0).applyQuaternion(state.orientation as never).y)
    }
    return { alpha, g, bank, time: run.time }
  }
  it('level stays level', () => { const { alpha, bank } = fly('level'); expect(alpha).toBeLessThan(15); expect(bank).toBeLessThan(.02) })
  it('the break turn pulls hard', () => expect(fly('turn').g).toBeGreaterThan(6))
  it('the cobra passes the stall', () => expect(fly('cobra').alpha).toBeGreaterThan(70))
  it('an unknown maneuver is the first', () => expect(getManeuver('nothing')).toBe(maneuvers[0]))
  it('the wind tunnel shows its own engine and stick, and leaves the aircraft alone', () => {
    const [state] = flat().snapshot().aircraft, before = structuredClone(state)
    const { state: posed, flight } = tunnelFlight(state, { throttle: .6, burner: true, nozzlePitch: 10, nozzleSplit: 4, pitch: 1, roll: -1, yaw: 0, attitude: { pitch: 20, roll: 0, yaw: 0 } })
    expect(flight.power).toBe(.6); expect(flight.burner.active).toBe(true)
    expect(flight.nozzle).toEqual({ left: 6, right: 14 })
    expect(posed.rates.pitch).toBeGreaterThan(0); expect(posed.rates.roll).toBeLessThan(0)
    expect(state).toEqual(before)
    const read = readFlight(posed)
    expect(read.alphaDeg).toBeCloseTo(20); expect(read.betaDeg).toBeCloseTo(0)
  })
  it('the attitude and the wind on the airframe follow each other, as the flight reads them', () => {
    const [state] = flat().snapshot().aircraft, still = { throttle: 1, burner: false, nozzlePitch: 0, nozzleSplit: 0, pitch: 0, roll: 0, yaw: 0 }
    for (const attitude of [{ pitch: 18, roll: 0, yaw: 0 }, { pitch: -30, roll: 60, yaw: 25 }, { pitch: 10, roll: -170, yaw: -40 }]) {
      const flow = tunnelFlow(attitude), read = readFlight(tunnelFlight(state, { ...still, attitude }).state), told = flightAttitude(tunnelOrientation(attitude))
      expect(flow.aoa).toBeCloseTo(read.alphaDeg); expect(flow.beta).toBeCloseTo(read.betaDeg)
      expect(told.pitch).toBeCloseTo(attitude.pitch); expect(told.bank).toBeCloseTo(attitude.roll)
      expect(attitudeInFlow(attitude, flow)).toEqual(attitude)
      const next = tunnelFlow(attitudeInFlow(attitude, { aoa: 56, beta: 21 }))
      expect(next.aoa).toBeCloseTo(56, 2); expect(next.beta).toBeCloseTo(21, 2)
    }
    expect(attitudeInFlow({ pitch: 0, roll: 0, yaw: 0 }, { aoa: 25, beta: 0 })).toEqual({ pitch: 25, roll: 0, yaw: 0 })
  })
})

describe('studio values', () => {
  it('drops what it cannot read from the browser', () => {
    expect(parseStore('{broken')).toEqual({ shots: {}, marks: {}, weather: [], routes: {}, routeView: {} })
    const shot = { x: 1, y: 2, z: 3, heading: 4, pitch: 5 }
    const read = parseStore(JSON.stringify({ mapId: 'alps', modelId: 3, shots: { alps: shot, bad: { x: 'a' } }, marks: { alps: [{ ...shot, id: 'a', name: 'A' }, shot], x: 4 }, weather: [{ id: 'a', name: 'A', kind: 'no-such', tuning: {} }] }))
    expect(read).toEqual({ mapId: 'alps', shots: { alps: shot }, marks: { alps: [{ ...shot, id: 'a', name: 'A' }], x: [] }, weather: [], routes: {}, routeView: {} })
    expect(parseStore('{"speed":1000}').speed).toBe(1000)
    for (const speed of [0, -5, 1e9, '"fast"', null]) expect(parseStore(`{"speed":${speed}}`).speed).toBeUndefined()
  })
  it('writes one nested value into a new object', () => {
    const base = { a: { b: 1, c: 2 }, d: 3 }, next = writePath(base, 'a.b', 9)
    expect(next).toEqual({ a: { b: 9, c: 2 }, d: 3 }); expect(base.a.b).toBe(1)
  })
})

describe('time slider', () => {
  it('takes any hour, and the presets keep theirs', () => {
    expect(hourOf({ day: 'summer', time: 'noon', hour: 3.25 })).toBe(3.25)
    for (const day of dayPresets) for (const time of timePresets) expect(sunAt({ day, time, hour: hourOf({ day, time }) })).toEqual(sunAt({ day, time }))
  })
  it('names an hour after the preset beside it', () => {
    for (const day of dayPresets) for (const time of timePresets) expect(timeNear(day, hourOf({ day, time })), `${day} ${time}`).toBe(time === 'aurora' ? 'night' : time)
    for (const hour of [0, 1, 24]) expect(timeNear('equinox', hour)).toBe('night')
  })
  it('leaves the light a map was made in as soon as an hour is picked', () => {
    expect(isOwnLight('flat-range', { day: 'summer', time: 'morning' })).toBe(true)
    expect(isOwnLight('flat-range', { day: 'summer', time: 'morning', hour: 10.25 })).toBe(false)
  })
  it('draws the whole day: highest at noon, bright by day and dark by night', () => {
    const { colours, elevations } = dayStrip('equinox', weatherPresets.clear, defaultLook), noon = (elevations.length - 1) / 2
    expect(Math.max(...elevations)).toBe(elevations[noon])
    const brightness = (colour: string) => colour.match(/\d+/g)!.reduce((sum, value) => sum + Number(value), 0)
    expect(brightness(colours[noon])).toBeGreaterThan(2 * brightness(colours[0]))
  })
})

describe('model catalogue', () => {
  it('names every entry once, in a known group, with every aircraft', () => {
    expect(new Set(catalog.map(entry => entry.id)).size).toBe(catalog.length)
    for (const entry of catalog) { expect(modelGroups[entry.group]).toBeDefined(); expect(entry.name.th).toBeTruthy() }
    expect(catalog.filter(entry => entry.group === 'aircraft').map(entry => entry.id)).toEqual(aircraft.map(({ id }) => id))
  })
  // The pieces built by code need no file. Alps' own come from the installed world.
  it.each(catalog.filter(entry => entry.source.endsWith('()') || entry.source.endsWith('(true)')).map(entry => [entry.id, entry] as const))('%s stands on the ground at the centre', async (_, entry) => {
    const model = await entry.load(undefined as never), box = shownBox(model.object), facts = modelFacts(model.object)
    expect(box.min.y).toBeCloseTo(0, 1)
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(0, 1); expect((box.min.z + box.max.z) / 2).toBeCloseTo(0, 1)
    expect(facts.triangles).toBeGreaterThan(10); expect(Math.max(...facts.size)).toBeLessThan(6000)
    expect(facts.size.every(Number.isFinite)).toBe(true)
    disposeObject(model.object)
  })
  it('the grid keeps to whole decades of metres', () => { expect([3, 19, 120, 1240].map(gridCell)).toEqual([1, 1, 10, 100]) })
})
