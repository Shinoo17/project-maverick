import { beforeAll, describe, expect, it } from 'vitest'
import { BufferAttribute, DepthTexture, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Quaternion, Vector2, Vector3, type WebGLRenderer } from 'three'
import { flightCoreIds, type FlightCoreId } from '../src/game/flight/core'
import { bedHeight, waterDepth } from '../src/game/flight/seabed'
import { createSeabed } from '../src/render/water/seabed'
import { stepSurface, waterAt } from '../src/game/flight/water'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { FlightInput } from '../src/game/input/FlightInput'
import { neutralCommand } from '../src/game/runtime/commands'
import type { WorldState } from '../src/game/state/WorldState'
import { riverCentre } from '../src/content/maps/saltwind'
import { frameImpact, impactEntry, lensCrossing, lensHeight, sampleImpact, waterImpact } from '../src/render/water/impact'
import { FlightWeather } from '../src/render/weather/FlightWeather'
import { lapLevel, mediumUniforms, setMedium, sunBelow } from '../src/render/water/medium'
import { createReef } from '../src/render/water/reef'
import { flightWarning } from '../src/features/flight/telemetry'
import { jetFootprint, wakeResponse } from '../src/render/water/response'
import { rippleUniforms } from '../src/render/water/ripples'
import { createUnderwater, lensCoverage } from '../src/render/water/underwater'
import { transmissionUniforms } from '../src/render/water/transmission'
import { createSurface } from '../src/render/water/surface'
import { createParticleLayer } from '../src/render/vfx/particles'
import { advanceWreck, createWreck } from '../src/render/vfx/wreck'
import { groundIsland } from './alpineIsland'

beforeAll(groundIsland)

function flight(core: FlightCoreId = 'arcade', id = 'f22') {
  const game = new GameRuntime({ mode: 'playground', mapId: 'alpine-island', aircraftIds: [id], flightCore: core })
  game.start()
  const jet = (game as unknown as { world: WorldState }).world.aircraft[0]
  jet.position = { x: -14000, y: 2, z: 0 }
  jet.velocity = { x: 185, y: -2, z: 0 }
  jet.orientation = { x: 0, y: 0, z: 0, w: 1 }
  return { game, jet }
}

describe('Water contact', () => {
  it('distinguishes flat dry ground, runways, open sea and both canyon rivers', () => {
    expect(waterAt({ canyon: true }, 0, 0)).toBeNull()
    expect(waterAt({ canyon: true }, -30000, 0)).toBe('sea')
    expect(waterAt({ canyon: true }, 10000, riverCentre(10000))).toBe('shallow')
    expect(waterAt({ island: true }, 2300, 5250)).toBeNull()
    expect(waterAt({ island: true }, 14000, 0)).toBe('sea')
    expect(waterAt({ island: true }, 2850, 350)).toBe('sea')
    expect(waterAt({ crimson: 'free' }, 0, 0)).toBe('shallow')
    expect(waterAt({}, 0, 0)).toBeNull()
  })

  it('uses the signed canyon bed and maps the island shelf and Saltwind channel to metres', () => {
    expect(waterDepth({ crimson: 'free' }, 0, 0)).toBeCloseTo(15)
    expect(waterDepth({ canyon: true }, 10000, riverCentre(10000))).toBeCloseTo(6)
    expect(waterDepth({ canyon: true }, 0, 0)).toBe(0)
    const sea = { island: true } as const
    expect(waterDepth(sea, 2300, 5250)).toBe(0)
    expect(waterDepth(sea, -2800, -7450)).toBeLessThan(6)
    expect(waterDepth(sea, 14000, 0)).toBeGreaterThan(15)
    expect(waterDepth(sea, 14000, 0)).not.toBe(waterDepth(sea, 14040, 0))
  })

  it.each(flightCoreIds)('skims and can pull away again on %s', core => {
    const { jet, game } = flight(core)
    for (let i = 0; i < 60; i++) game.advance(1/60)
    expect(jet.alive).toBe(true)
    expect(jet.position.y).toBeGreaterThanOrEqual(2)
    expect(jet.position.x).toBeGreaterThan(-13900)
    for (let i = 0; i < 60; i++) game.advance(1/60, (tick, id) => ({ ...neutralCommand(tick, id), pitch: .8 }))
    expect(jet.position.y).toBeGreaterThan(4)
    expect(game.drainEvents().some(e => e.type === 'aircraft-destroyed')).toBe(false)
  })

  it('uses belly height and adds more drag on a firm touch', () => {
    const { jet } = flight('arcade', 'su57')
    jet.position.y = 1.4
    const firm = structuredClone(jet)
    firm.velocity.y = -10
    for (const craft of [jet, firm]) {
      stepSurface(craft, 1/120)
      expect(craft.alive).toBe(true)
      expect(craft.position.y).toBe(1.5)
      expect(craft.velocity.y).toBe(0)
    }
    expect(firm.velocity.x).toBeLessThan(jet.velocity.x)
  })

  it('clears the low warning on a steady skim, then warns again on a dive', () => {
    const { jet } = flight()
    expect(flightWarning(jet)).toBeNull()
    jet.velocity.y = -14
    expect(flightWarning(jet)).toBe('lowAltitude')
    jet.velocity.y = 0
    jet.orientation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)
    stepSurface(jet, 1/120)
    expect(jet.stopReason).toBe('water')
  })

  it('adds spray at the low wing only and clears the wake on reset', () => {
    const { jet } = flight()
    const layer = createParticleLayer({ capacity: 128, additive: false, order: 1 })
    const uniforms = rippleUniforms()
    const surface = createSurface({ smoke: layer, glow: layer }, uniforms)
    const p = new Vector3(-14000, 5, 0)
    jet.orientation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), .8)
    surface.flyby(jet, p, 0)
    surface.flyby(jet, p.setX(-13997), .02)
    surface.update(.02)
    const geo = surface.mesh.geometry
    // Two V arms, one wing, two independently projected nozzle footprints.
    expect(geo.instanceCount).toBe(5)
    expect(geo.getAttribute('path').getY(2)).toBeGreaterThan(3)
    expect(surface.sprayMesh.geometry.instanceCount).toBeGreaterThan(0)
    expect(uniforms.uWakeCount.value).toBeGreaterThan(0)
    expect(uniforms.uWash.value[0].y).not.toBe(uniforms.uWash.value[1].y)
    surface.begin('off', 1)
    surface.flyby(jet, p, .03)
    surface.update(.03)
    expect(surface.sprayMesh.visible).toBe(false)
    expect(uniforms.uWakeCount.value).toBe(0)
    expect(uniforms.uWash.value.every(point => point.w === 0)).toBe(true)
    surface.update(5)
    expect(surface.mesh.visible).toBe(false)
    surface.reset()
    expect(geo.instanceCount).toBe(0)
    surface.dispose()
    layer.dispose()
  })

  it.each([[185,-30], [35,-1]])('reports one water loss at %s m/s forward and %s m/s vertical', (speed, vertical) => {
    const { jet, game } = flight()
    jet.velocity = { x: speed, y: vertical, z: 0 }
    for (let i = 0; i < 20; i++) game.advance(1/60)
    expect(jet.stopReason).toBe('water')
    expect(game.drainEvents().filter(e => e.type === 'aircraft-destroyed')).toMatchObject([{ cause: 'water' }])
  })
})

describe('Water cameras', () => {
  const weather = new FlightWeather()
  const pose = { position: new Vector3(14000, 2, 0), velocity: new Vector3(42,-1,0), orientation: new Quaternion() }
  it('preserves the starting azimuth while easing from a high view to the waterline', () => {
    const hit = waterImpact({ island: true }, pose, 0, false)!
    const camera = new PerspectiveCamera(69)
    camera.position.set(13976, 6, 12)
    camera.lookAt(pose.position)
    const entry = impactEntry(camera, hit)
    frameImpact(camera, hit, .97, false, entry)
    const high = camera.getWorldDirection(new Vector3())
    expect(-Math.asin(high.y) * 180 / Math.PI).toBeCloseTo(45, 0)
    for (const time of [.97, 1.6, 2.4]) {
      frameImpact(camera, hit, time, true, entry)
      const dir = camera.getWorldDirection(new Vector3())
      expect(dir.z / dir.x).toBeCloseTo(-.5)
    }
    // At the crossing the lens is level with still water, looking slightly down at the wreck.
    frameImpact(camera, hit, lensCrossing(hit), true, entry)
    expect(camera.position.y).toBeCloseTo(0, 1)
    // Then it swings to the sunlit side and looks up past the wreck. Reduced motion keeps the azimuth.
    frameImpact(camera, hit, 8, false, entry)
    const late = camera.getWorldDirection(new Vector3())
    expect(late.y).toBeGreaterThan(0)
    expect(late.x * .316 + late.z * .949).toBeGreaterThan(high.x * .316 + high.z * .949)
    frameImpact(camera, hit, 8, true, entry)
    const still = camera.getWorldDirection(new Vector3())
    expect(still.z / still.x).toBeCloseTo(-.5)
  })
  it('takes over the current view with the mouse and holds the chosen angle without C', () => {
    const hit = waterImpact({ island: true }, pose, 0, false)!
    const camera = new PerspectiveCamera(69)
    camera.position.set(13976, 6, 0)
    const entry = impactEntry(camera, hit)
    const input = new FlightInput()
    input.waterLook = entry.turn
    frameImpact(camera, hit, 1.25, false, entry)
    const aim = input.aim.direction.clone()
    input.move(0, 0)
    expect(entry.orbit.manual).toBe(false)
    const before = { ...entry.orbit }
    input.move(150, -50)
    expect(entry.orbit.yaw).toBeLessThan(before.yaw)
    expect(entry.orbit.pitch).toBeLessThan(before.pitch)
    const selected = { ...entry.orbit }
    frameImpact(camera, hit, 4, false, entry)
    expect(entry.orbit).toEqual(selected)
    expect(input.aim.direction).toEqual(aim)
    input.mouse.invertPitch = true
    input.move(0, -50)
    expect(entry.orbit.pitch).toBeCloseTo(before.pitch)
  })
  it.each([
    { hard: false, x: 14000, z: 0 },
    { hard: true, x: 14000, z: 0 },
    { hard: false, x: -2800, z: -7450 },
  ])('lets the mouse cross the surface both ways on contact (hard=$hard, x=$x)', ({ hard, x, z }) => {
    const hit = waterImpact({ island: true }, { ...pose, position: new Vector3(x, 2, z) }, 10, false, hard)!
    const camera = new PerspectiveCamera(50, 1.6, .5, 14000)
    camera.position.set(x - 24, 6, z)
    camera.lookAt(hit.origin)
    const entry = impactEntry(camera, hit)
    const input = new FlightInput()
    input.waterLook = entry.turn
    const model = new Group()
    const view = createUnderwater(new Group(), weather.uniforms)
    const move = (dy: number) => {
      input.move(0, dy)
      const wet = frameImpact(camera, hit, hit.start, false, entry)
      view.update(hit, model, hit.start, camera, false)
      expect(camera.getWorldDirection(new Vector3()).angleTo(hit.origin.clone().sub(camera.position))).toBeLessThan(1e-6)
      expect(camera.position.y).toBeGreaterThanOrEqual(bedHeight(hit.terrain, camera.position.x, camera.position.z) + 1)
      return wet
    }
    expect(move(-96)).toBe(true)
    expect(view.coverage).toBeGreaterThan(0)
    expect(view.coverage).toBeLessThan(1)
    expect(move(-114)).toBe(true)
    expect(view.coverage).toBe(1)
    expect(move(210)).toBe(false)
    expect(view.coverage).toBe(0)
    view.dispose()
  })
  it.each([false, true])('keeps the entry pose and descends continuously (hard=%s)', hard => {
    const hit = waterImpact({ island: true }, pose, 10, false, hard)!
    const camera = new PerspectiveCamera(69)
    camera.position.set(13976, 6, -3)
    camera.lookAt(pose.position)
    const entry = impactEntry(camera, hit)
    const start = camera.position.clone()
    frameImpact(camera, hit, 10, false, entry)
    expect(camera.position.distanceTo(start)).toBeLessThan(1e-6)
    expect(camera.quaternion.angleTo(entry.rotation)).toBeLessThan(1e-6)
    expect(camera.fov).toBe(69)
    let crossing = 0, splitFrames = 0
    for (let i = 1; i <= 60 * hit.duration; i++) {
      const last = camera.position.clone(), rotation = camera.quaternion.clone(), fov = camera.fov
      const wet = frameImpact(camera, hit, 10 + i / 60, false, entry)
      expect(camera.position.distanceTo(last)).toBeLessThan(2)
      expect(camera.quaternion.angleTo(rotation)).toBeLessThan(.12)
      expect(Math.abs(camera.fov - fov)).toBeLessThan(1)
      expect(wet).toBe(camera.position.y < 0)
      if (Math.abs(camera.position.y) < 1.5) splitFrames++
      if (wet && !crossing) crossing = i / 60
      if (crossing) expect(wet).toBe(true)
    }
    expect(splitFrames).toBeGreaterThan(10)
    expect(crossing).toBeCloseTo(lensCrossing(hit), 1)
    expect(hit.duration - crossing).toBeGreaterThan(5)
    expect(sampleImpact(hit, 10 + crossing).position.y).toBeLessThan(0)
    const frozen = camera.position.clone()
    frameImpact(camera, hit, 10 + hit.duration, false, entry)
    expect(camera.position).toEqual(frozen)
  })
  it('keeps a slide visible and carries a shot-down aircraft under quickly even at a flat angle', () => {
    const slide = waterImpact({ island: true }, pose, 0, false)!
    const wreck = waterImpact({ island: true }, pose, 0, false, true)!
    expect(sampleImpact(slide, 1).position.y).toBeGreaterThan(0)
    expect(sampleImpact(slide, 2).position.x).toBeGreaterThan(14010)
    expect(sampleImpact(slide, 5).position.y).toBeLessThan(sampleImpact(slide, 4).position.y)
    expect(sampleImpact(wreck, .5).position.y).toBeLessThan(0)
    expect(sampleImpact(wreck, 2).position.y).toBeGreaterThan(-2)
    expect(sampleImpact(slide, 3).position.y).toBeGreaterThan(-2)
    expect(sampleImpact(wreck, .5).position.x).toBeLessThan(sampleImpact(slide, .5).position.x)
  })
  it('settles after one small rebound, then loses buoyancy nose first', () => {
    const hit = waterImpact({ island: true }, pose, 0, false)!
    const height = (s: number) => sampleImpact(hit, s).position.y
    expect(height(.5)).toBeLessThan(height(1))
    expect(height(1) - height(.5)).toBeLessThan(.35)
    expect(height(1.5)).toBeGreaterThan(0)
    const { position, orientation } = sampleImpact(hit, 2)
    expect(new Vector3(9, 0, 0).applyQuaternion(orientation).add(position).y).toBeLessThan(0)
    expect(new Vector3(-8, 0, 0).applyQuaternion(orientation).add(position).y).toBeGreaterThan(0)
    for (let i = 20; i < 60; i++) {
      const descent = height(i / 10) - height((i + 1) / 10)
      expect(descent).toBeGreaterThan(0)
      expect(descent).toBeLessThan(.24)
    }
  })
  it('preserves the low wing and does not turn a sideways slide into a yaw spin', () => {
    for (const sign of [-1, 1]) {
      const heading = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), .65)
      const orientation = heading.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), .2 * sign))
      const hit = waterImpact({ island: true }, { ...pose, orientation }, 0, false)!
      const sample = sampleImpact(hit, 3)
      expect(new Vector3(0, 0, sign).applyQuaternion(sample.orientation).y).toBeLessThan(0)
      const nose = new Vector3(1, 0, 0).applyQuaternion(sample.orientation).setY(0).normalize()
      expect(nose.angleTo(new Vector3(1, 0, 0).applyQuaternion(heading))).toBeLessThan(1e-6)
    }
  })
  it('plunges farther with greater entry speed and keeps the same motion on a short match clock', () => {
    const plunge = (vy: number, fallSeconds: number) => waterImpact({ island: true },
      { ...pose, velocity: new Vector3(160, vy, 0) }, 0, true, true, fallSeconds)!
    const slow = plunge(-16, 0), fast = plunge(-65, 0), short = plunge(-65, 2)
    expect(sampleImpact(fast, .5).position.y).toBeLessThan(sampleImpact(slow, .5).position.y - 1)
    for (const time of [.1, .5, 1.2, 2.5, 3.9]) {
      const a = sampleImpact(fast, time), b = sampleImpact(short, time)
      expect(a.position).toEqual(b.position)
      expect(a.orientation).toEqual(b.orientation)
      expect(a.position.y).toBeGreaterThan(sampleImpact(fast, time + .1).position.y)
    }
  })
  it('splits the image at the near plane rather than using a fixed height band', () => {
    const lens = new PerspectiveCamera(50, 1.6, .5, 14000)
    expect(lensCoverage(lens)).toBeCloseTo(.5)
    lens.rotation.x = Math.PI / 4
    expect(lensCoverage(lens)).toBe(0)
    lens.rotation.x = -Math.PI / 4
    expect(lensCoverage(lens)).toBe(1)
    lens.rotation.x = 0
    lens.position.y = .31
    expect(lensCoverage(lens)).toBe(0)
    lens.rotation.z = Math.PI / 2
    expect(lensCoverage(lens)).toBeGreaterThan(0)
  })
  it('blends both views only during a deep crossing, including on a short match clock', () => {
    const hit = waterImpact({ island: true }, pose, 12, true, true, 2)!
    expect(hit.duration).toBe(4)
    const model = new Group()
    const view = createUnderwater(new Group(), weather.uniforms)
    const camera = new PerspectiveCamera(50, 1.6, .5, 14000)
    camera.position.set(13976, .85, 1)
    const entry = impactEntry(camera, hit)
    let split = 0
    for (let i = 0; i < 60 * hit.duration; i++) {
      const now = 12 + i / 60
      frameImpact(camera, hit, now, true, entry)
      const before = view.coverage
      view.update(hit, model, now, camera, true)
      expect(view.coverage).toBeGreaterThanOrEqual(before)
      if (view.coverage > 0 && view.coverage < 1) split++
      if (i < 60) expect(view.coverage).toBe(0)
    }
    expect(split).toBeGreaterThan(8)
    expect(view.coverage).toBe(1)
    view.dispose()
  })
  it('clips only submerged copies at sea level as the camera orbits a partially sunken aircraft', () => {
    const hit = waterImpact({ island: true }, pose, 0, false)!
    const aircraft = new Group(), copy = new Group()
    const paint = new MeshStandardMaterial(), glass = new MeshBasicMaterial()
    const hull = new Mesh(undefined, paint), parts = new Mesh(undefined, [paint, glass])
    copy.add(hull, parts)
    const view = createUnderwater(copy, weather.uniforms)
    const camera = new PerspectiveCamera(50, 1.6, .5, 14000)
    const sample = sampleImpact(hit, 3)
    aircraft.position.copy(sample.position)
    aircraft.quaternion.copy(sample.orientation)
    for (const height of [7, 0, -8, 7]) {
      camera.position.set(hit.end.x - 24, height, hit.end.z)
      camera.lookAt(aircraft.position)
      view.update(hit, aircraft, 3, camera, false)
      const nose = hull.localToWorld(new Vector3(8, 0, 0))
      const tail = hull.localToWorld(new Vector3(-8, 0, 0))
      expect(nose.y).toBeLessThan(0)
      expect(tail.y).toBeGreaterThan(0)
      for (const material of [hull.material, ...parts.material]) {
        const plane = material.clippingPlanes![0]
        expect(plane.distanceToPoint(nose)).toBeCloseTo(-nose.y)
        expect(plane.distanceToPoint(tail)).toBeCloseTo(-tail.y)
      }
    }
    expect(paint.clippingPlanes).toBeNull()
    expect(glass.clippingPlanes).toBeNull()
    view.dispose()
    paint.dispose()
    glass.dispose()
    hull.geometry.dispose()
    parts.geometry.dispose()
  })
  it('restores renderer clipping even when the underwater draw fails', () => {
    const view = createUnderwater(new Group(), weather.uniforms)
    const renderer = {
      localClippingEnabled: false, autoClear: true,
      getRenderTarget: () => null, setRenderTarget() {},
      getDrawingBufferSize(size: Vector2) { return size.set(800, 500) },
      render() {
        expect(renderer.localClippingEnabled).toBe(true)
        throw new Error('interrupted draw')
      },
    } as unknown as WebGLRenderer
    expect(() => view.cross(renderer, new PerspectiveCamera(), transmissionUniforms())).toThrow('interrupted draw')
    expect(renderer.localClippingEnabled).toBe(false)
    view.dispose()
  })
  it('provides hull color and depth above the waterline only during the water pass', () => {
    const hit = waterImpact({ island: true }, pose, 0, false)!
    const view = createUnderwater(new Group(), weather.uniforms)
    const camera = new PerspectiveCamera(50, 1.6, .5, 14000)
    camera.position.y = 6
    const uniforms = transmissionUniforms()
    const renderer = {
      localClippingEnabled: false, autoClear: true, getRenderTarget: () => null, setRenderTarget() {}, render() {},
      getDrawingBufferSize(size: Vector2) { return size.set(1200, 750) },
    } as unknown as WebGLRenderer
    view.update(hit, new Group(), 2.4, camera, false)
    expect(view.active).toBe(true)
    expect(view.coverage).toBe(0)
    view.cross(renderer, camera, uniforms, () => {
      expect(renderer.localClippingEnabled).toBe(false)
      expect(uniforms.uHullColor.value?.isTexture).toBe(true)
      expect(uniforms.uHullDepth.value).toBeInstanceOf(DepthTexture)
      const params = uniforms.uHullView.value
      expect(params.x).toBeCloseTo(1/1200, 8)
      const point = new Vector3(0, 0, -31).applyMatrix4(camera.projectionMatrix)
      expect(params.w / (point.z + params.z)).toBeCloseTo(31)
    })
    expect(uniforms.uHullView.value.x).toBe(0)
    expect(uniforms.uHullColor.value).toBeNull()
    expect(uniforms.uHullDepth.value).toBeNull()
    view.clear()
    expect(view.active).toBe(false)
    view.dispose()
  })
  it('reuses a bed aligned with the collision grid until the next splash', () => {
    const hit = waterImpact({ island: true }, pose, 0, false)!
    const bed = createSeabed(weather.uniforms)
    bed.update(hit.terrain, hit.end, hit.end)
    const p = bed.mesh.geometry.getAttribute('position')
    const i = Math.floor(p.count / 2)
    const x = hit.end.x + bed.mesh.position.x + p.getX(i)
    const z = hit.end.z + bed.mesh.position.z + p.getZ(i)
    expect(p.getY(i)).toBeCloseTo(bedHeight(hit.terrain, x, z), 4)
    const normals = bed.mesh.geometry.attributes.normal as BufferAttribute
    const version = normals.version
    bed.update(hit.terrain, hit.end, hit.end)
    expect(normals.version).toBe(version)
    bed.dispose()
  })
  it('lowers the lens through the surface slowly, then faster, without a jump at the crossing', () => {
    const speed = (u: number) => (lensHeight(u - .01) - lensHeight(u + .01)) / .02
    expect(lensHeight(0)).toBeCloseTo(0)
    expect(speed(-.02)).toBeCloseTo(speed(.02), 1)
    for (let u = -2; u < 6; u += .1) expect(speed(u)).toBeGreaterThan(.3)
    expect(speed(4)).toBeGreaterThan(4 * speed(0))
    // Half a metre of near plane takes the best part of a second to go under.
    expect(lensHeight(-.4) - lensHeight(.4)).toBeLessThan(.65)
  })
  it('keeps the whole lap of the water inside the margin of the split', () => {
    const size = .16
    for (let t = 0; t < 6; t += .37) for (let a = 0; a < 6.28; a += .5) {
      // Half the width of the near plane at 50 degrees on a wide screen.
      const across = lapLevel(3 + .45 * Math.cos(a), 5 + .45 * Math.sin(a), t, size) - lapLevel(3, 5, t, size)
      expect(Math.abs(across)).toBeLessThan(.024 + .85 * size)
    }
  })
  it('stops sampling the underwater shot when it ends, and starts it dry again', () => {
    const hit = waterImpact({ island: true }, pose, 0, false)!
    const view = createUnderwater(new Group(), weather.uniforms)
    const camera = new PerspectiveCamera(50, 1.6, .5, 14000)
    camera.position.set(hit.end.x - 20, -3, hit.end.z)
    view.update(hit, new Group(), 4, camera, false)
    expect(view.coverage).toBe(1)
    view.clear()
    expect(view.active).toBe(false)
    expect(view.coverage).toBe(0)
    view.dispose()
  })
  it('refracts the sun towards the zenith and gives each water its own clarity', () => {
    expect(sunBelow.length()).toBeCloseTo(1)
    expect(sunBelow.y).toBeGreaterThan(600 / Math.hypot(100, 600, 300))
    const u = mediumUniforms()
    setMedium(u, { island: true }, { x: 14000, z: 0 })
    const sea = u.uExtinction.value.y
    setMedium(u, { canyon: true }, { x: -20000, z: -15000 })
    expect(u.uSwell.value).toBe(1)
    setMedium(u, { canyon: true }, { x: 120, z: -3190 })
    expect(u.uExtinction.value.y).toBeGreaterThan(sea)
    expect(u.uSwell.value).toBeLessThan(1)
  })
  it('dresses the bed the same way for the same splash, standing on the ground and below the surface', () => {
    const hit = waterImpact({ island: true }, pose, 0, false)!
    const [a, b] = [createReef({ value: 0 }), createReef({ value: 0 })]
    // Planted at once, and over many frames.
    const eye = new Vector3(hit.end.x, 0, hit.end.z), ahead = new Vector3(1, 0, 0)
    a.update(hit.terrain, eye, ahead, hit.end, 1, 1, Infinity)
    for (let i = 0; i < 400; i++) b.update(hit.terrain, eye, ahead, hit.end, 1, 1, 0)
    const at = new Vector3(), m = new Matrix4()
    let placed = 0
    a.group.children.forEach((child, i) => {
      const mesh = child as InstancedMesh, twin = b.group.children[i] as InstancedMesh
      expect(mesh.count).toBe(twin.count)
      for (let n = 0; n < mesh.count; n++) {
        mesh.getMatrixAt(n, m)
        at.setFromMatrixPosition(m)
        expect(at.y).toBeLessThan(-1)
        // Rocks are sunk in by up to a fifth of their size. Nothing floats.
        const sunk = bedHeight(hit.terrain, hit.end.x + at.x, hit.end.z + at.z) - at.y
        expect(sunk).toBeGreaterThan(-.02)
        expect(sunk).toBeLessThan(1)
        placed++
      }
    })
    expect(placed).toBeGreaterThan(100)
    a.dispose(); b.dispose()
  })
  it('stops the belly at the shallow island shelf and keeps the camera out of the bed', () => {
    const hit = waterImpact({ island: true }, { ...pose, position: new Vector3(-2800, 2, -7450) }, 0, false)!
    expect(hit.deep).toBe(false)
    const { position, orientation } = sampleImpact(hit, 6)
    const belly = new Vector3(0, -1.7, 0).applyQuaternion(orientation).add(position)
    const gap = belly.y - bedHeight(hit.terrain, belly.x, belly.z)
    expect(gap).toBeGreaterThan(0)
    expect(gap).toBeLessThan(.25)
    const camera = new PerspectiveCamera()
    camera.position.set(13976, 6, 0)
    const open = waterImpact({ island: true }, pose, 0, false)!
    const entry = impactEntry(camera, open)
    entry.turn(1, -2)
    frameImpact(camera, open, 6, false, entry)
    expect(camera.position.y).toBeGreaterThanOrEqual(bedHeight(open.terrain, camera.position.x, camera.position.z) + 1)
  })
  it('keeps the river camera above water for the full respawn interval', () => {
    const hit = waterImpact({ crimson: 'free' }, { ...pose, position: new Vector3(0, 2, 0) }, 0, true)!
    expect(hit.duration).toBe(6)
    expect(frameImpact(new PerspectiveCamera(), hit, 6, false)).toBe(false)
    expect(sampleImpact(hit, 3).submerged).toBe(false)
  })
  it('classifies an airborne wreck at its landing point', () => {
    const wreck = createWreck({ ...pose, position: new Vector3(14000, 40, 0) }, 0, 7)
    expect(advanceWreck(wreck, 3)).toBe(true)
    const hit = waterImpact({ island: true }, wreck, 3, false)!
    expect(hit.hard).toBe(true)
    expect(sampleImpact(hit, 4).submerged).toBe(true)
    expect(waterImpact({ island: true }, { ...wreck, position: new Vector3(2300, 3, 5250) }, 3, false)).toBeNull()
  })
})

describe('Water disturbance tuning', () => {
  it('keeps wake density stable across frame rates and scales the spray budget with quality', () => {
    const { jet } = flight()
    const layer = createParticleLayer({ capacity: 128, additive: false, order: 1 })
    const surface = createSurface({ smoke: layer, glow: layer })
    const sample = (quality: 'off' | 'low' | 'high', fps: number) => {
      surface.reset()
      const p = new Vector3(-14000, 3, 0)
      let feedback = 0
      for (let frame = 0; frame <= fps; frame++) {
        const now = frame / fps
        surface.begin(quality, 1)
        feedback = surface.flyby(jet, p.setX(-14000 + now * jet.velocity.x), now)
        surface.update(now)
      }
      return { foam: surface.mesh.geometry.instanceCount, spray: surface.sprayMesh.geometry.instanceCount, feedback }
    }
    const high = sample('high', 30)
    expect(sample('high', 144)).toEqual(high)
    const low = sample('low', 60)
    expect(low.foam).toBeLessThan(high.foam)
    expect(low.spray).toBeGreaterThan(0)
    expect(low.spray).toBeLessThan(high.spray)
    expect(sample('off', 60)).toEqual({ foam: 0, spray: 0, feedback: high.feedback })
    surface.dispose()
    layer.dispose()
  })

  it('keeps increasing through cruise, military power and burner speeds', () => {
    const levels = [400,800,1200,1600,2000,2400].map(kph => wakeResponse(3, kph / 3.6))
    expect(levels.map(v => Math.round(v.ripple * 100))).toEqual([35,63,74,81,86,90])
    expect(levels.map(v => Math.round((v.ripple + v.boost) * 100))).toEqual([69,89,94,97,99,100])
    expect(wakeResponse(4, 1000 / 3.6).ripple).toBeCloseTo((63 + 74 + 56 + 68) / 400)
  })
  it('introduces the layers separately, without white foam at altitude', () => {
    expect(wakeResponse(100, 600).ripple).toBe(0)
    expect(wakeResponse(75, 600).ripple).toBeGreaterThan(0)
    expect(wakeResponse(40, 600)).toMatchObject({ spray: 0, foam: 0, boost: 0 })
    expect(wakeResponse(30, 600).foam).toBeGreaterThan(0)
    expect(wakeResponse(25, 600).spray).toBe(0)
    expect(wakeResponse(12, 600).spray).toBeGreaterThan(0)
    expect(wakeResponse(3, 0).foam).toBe(0)
  })
  it('uses the real nozzle axis and lip height and responds to thrust at constant speed', () => {
    const shape = { axis: new Vector3(-1, 0, 0), origin: new Vector3(-8, -1, 1), up: new Vector3(0, 1, 0), width: .45, height: .21 }
    const sample = (pitch: number, power: number, burner: number) => jetFootprint(shape, new Vector3(0, 7, 0),
      new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), pitch), power, burner, .15)
    const idle = sample(0, .1, 0), cruise = sample(0, .65, 0), full = sample(0, 1, 0), ab = sample(0, 1, 1)
    expect(idle.intensity).toBeLessThan(cruise.intensity)
    expect(cruise.intensity).toBeLessThan(full.intensity)
    expect(full.intensity).toBeLessThan(ab.intensity)
    expect(sample(-.3, 1, 0).intensity).toBeLessThan(full.intensity)
    const down = sample(.35, 1, 0)
    expect(down.intensity).toBeGreaterThan(full.intensity)
    expect(down.point.x).toBeGreaterThan(full.point.x)
    expect(down.point.y).toBe(0)
    expect(down.point.z).toBe(1)
  })
})
