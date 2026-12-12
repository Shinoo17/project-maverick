import { PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { FlightInput } from '../src/game/input/FlightInput'
import { defaultCameraSettings } from '../src/game/camera/cameraSettings'
import { ArcadeCamera } from '../src/render/ArcadeCamera'
import { CameraMotionMeter } from '../src/render/arcade/cameraMotion'
import { CAMERA } from '../src/game/control/config'

const dt = 1 / 60
function flight(id: 'f22' | 'su57' = 'f22', cobra = false) {
  const game = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: [id], flightCore: 'arcade' })
  game.start()
  if (cobra) game.reset('cobra')
  const input = new FlightInput(), rig = new ArcadeCamera(), meter = new CameraMotionMeter()
  const camera = new PerspectiveCamera(56, 16 / 9, 0.5, 14000)
  input.levelView = true
  const step = (frames: number) => {
    for (let i = 0; i < frames; i++) {
      game.advance(dt, (tick, entity) => {
        input.pose = game.snapshot().aircraft[0]
        return input.command(tick, entity, 'mouse')
      })
      const state = game.snapshot().aircraft[0]
      rig.aim = input.aim.direction
      rig.aimRides = input.aim.rides
      rig.update(camera, state, defaultCameraSettings, dt)
      camera.updateMatrixWorld()
      meter.sample(camera.quaternion, camera.fov, dt)
      input.setView(camera)
    }
    return game.snapshot().aircraft[0]
  }
  step(60)
  return { input, step, meter }
}

describe('manual flight to mouse aim', () => {
  it.each(['ArrowUp', 'KeyE'])('keeps the first mouse event on release of %s, and a fresh key wins again', key => {
    const { input, step } = flight()
    input.press(key)
    step(36)
    input.held.delete(key)
    input.move(100, 0)
    const requested = input.aim.direction.clone()
    step(12)
    expect(requested.angleTo(input.aim.direction)).toBeLessThan(1e-6)
    input.press(key)
    step(2)
    expect(input.aim.direction.angleTo(requested)).toBeGreaterThan(0.01)
  })

  it.each(['f22', 'su57'] as const)('keeps the mouse point without snapping the view after a keyboard Cobra on %s', id => {
    const { input, step, meter } = flight(id, true)
    input.press('Space')
    input.press('ArrowUp')
    expect(step(54).arcadeFlight?.fcs.mode).toBe('PSM')
    input.held.delete('Space')
    input.held.delete('ArrowUp')
    expect(step(6).arcadeFlight?.fcs.mode).toBe('RECOVERY')
    for (let i = 0; i < 6; i++) { input.move(100 / 6, 0); step(1) }
    const point = input.aim.direction.clone()
    expect(input.aim.rides).toBe(false)
    step(10)
    expect(input.aim.direction.angleTo(point)).toBeLessThan(1e-6)
    expect(step(210).alive).toBe(true)
    expect(meter.peak.lookAccelDeg).toBeLessThan(1100)
  })

  it('routes motion on either side of a Space press without waiting for a tick', () => {
    const { input, step } = flight()
    input.press('Space')
    input.move(0, -200)
    expect(input.virtualStick?.y).toBeGreaterThan(0.4)
    step(5)
    input.held.delete('Space')
    const before = input.aim.direction.clone()
    input.move(100, 0)
    expect(input.virtualStick).toBeNull()
    expect(input.aim.direction.angleTo(before)).toBeGreaterThan(0.1)
  })

  it('keeps residual roll below 37 degrees on release', () => {
    const { input, step } = flight()
    input.press('KeyD')
    step(36)
    input.held.delete('KeyD')
    let roll = 0
    for (let i = 0; i < 120; i++) roll += step(1).rates.roll * dt
    expect(Math.abs(roll) * 180 / Math.PI).toBeLessThan(37)
  })
})

describe('chase view', () => {
  const state = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: ['f22'], flightCore: 'arcade' }).snapshot().aircraft[0]
  it.each([30, 60, 144])('orbits smoothly into look back and home at %i fps with the jet in place', fps => {
    const camera = new PerspectiveCamera(56, 16 / 9, 0.5, 14000), rig = new ArcadeCamera()
    const jet = new Vector3().copy(state.position)
    const meter = new CameraMotionMeter()
    const update = () => { rig.update(camera, state, defaultCameraSettings, 1 / fps); camera.updateMatrixWorld() }
    update()
    const start = camera.quaternion.clone(), last = start.clone()
    for (const yaw of [Math.PI, 0]) {
      rig.lookTurn = { yaw, pitch: 0 }
      for (let i = 0; i < fps * 2; i++) {
        update()
        meter.sample(camera.quaternion, camera.fov, 1 / fps)
        // A quintic ease peaks at 1.875× the mean speed: 180° in 0.2 s is ~1690°/s.
        expect(last.angleTo(camera.quaternion) * fps * 180 / Math.PI).toBeLessThan(1.875 * 180 / CAMERA.orbit.flipHomeS + 20)
        // Out in 0.3 s, home in 0.2 s (the frame that reaches it).
        const flipS = yaw ? CAMERA.orbit.flipOutS : CAMERA.orbit.flipHomeS
        if (i === Math.ceil(fps * flipS)) expect(Math.abs(start.angleTo(camera.quaternion) - yaw) * 180 / Math.PI).toBeLessThan(0.5)
        if (i === Math.floor(fps * flipS * 0.5)) expect(Math.abs(start.angleTo(camera.quaternion) - yaw) * 180 / Math.PI).toBeGreaterThan(30)
        expect(Math.abs(jet.clone().project(camera).x)).toBeLessThan(0.01)
        last.copy(camera.quaternion)
      }
      expect(start.angleTo(camera.quaternion)).toBeCloseTo(yaw, 3)
    }
    expect(rig.lookingAway).toBe(false)
  })

  it('cuts straight to look back and home with the Cut setting', () => {
    const camera = new PerspectiveCamera(56, 16 / 9, 0.5, 14000), rig = new ArcadeCamera()
    const view = { ...defaultCameraSettings, lookBack: 'cut' as const }
    const update = () => { rig.update(camera, state, view, 1 / 60); camera.updateMatrixWorld() }
    update()
    const start = camera.quaternion.clone()
    for (const yaw of [Math.PI, 0]) {
      rig.lookTurn = { yaw, pitch: 0 }
      update()
      expect(start.angleTo(camera.quaternion)).toBeCloseTo(yaw, 3)
    }
    expect(rig.lookingAway).toBe(false)
  })

  it('keeps a steady lens and horizon with reduced motion', () => {
    const camera = new PerspectiveCamera(56, 16 / 9, 0.5, 14000), rig = new ArcadeCamera()
    const fast = { ...state, velocity: { x: 470, y: 0, z: 0 }, orientation: { x: 0.5, y: 0, z: 0, w: Math.sqrt(0.75) } }
    for (let i = 0; i < 120; i++) rig.update(camera, fast, defaultCameraSettings, dt, true)
    expect(camera.fov).toBeCloseTo(62, 2)
    expect(new Vector3(0, 1, 0).applyQuaternion(camera.quaternion).y).toBeCloseTo(1, 4)
  })
})
