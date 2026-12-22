import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { FlightInput } from '../src/game/input/FlightInput'
import { createArcadeFlight } from '../src/game/arcadeCore/step'
import { ArcadeCamera } from '../src/render/ArcadeCamera'
import { defaultCameraSettings, type CameraMode } from '../src/game/camera/cameraSettings'
import { defaultMouseSettings } from '../src/game/control/mouseSettings'
import { CameraMotionMeter } from '../src/render/arcade/cameraMotion'
import { flightWarning } from '../src/features/flight/telemetry'

/*
PSM flown with the mouse in the loop FlightScene runs (input, arcade core, chase camera).
The virtual stick goes by the screen under a level camera: in body axes a hand straight up moved
the nose 37° off it at 45° of bank and 78° at 90° (2026-12-23). And letting go turns the view
round without the leash catching it (3,300–4,500°/s² in one frame before).
*/
const W = 1280, H = 720, DT = 1 / 60, DEG = 180 / Math.PI
type Aircraft = 'f22' | 'su57'
interface Flight { aircraft?: Aircraft; bank?: number; mode?: CameraMode; seconds: number; hand: [number, number]; release?: number; burner?: boolean }

/** 500 km/h, Space at 0.1 s, `hand` (pixels) moved over 0.15 s, Space let go at `release`. */
function fly({ aircraft = 'f22', bank = 0, mode = 'aim', seconds, hand, release = Infinity, burner = false }: Flight) {
  const runtime = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: [aircraft], flightCore: 'arcade' })
  runtime.start()
  const start = (runtime as unknown as { world: { aircraft: ReturnType<GameRuntime['snapshot']>['aircraft'] } }).world.aircraft[0]
  const level = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), bank / DEG)
  start.orientation = { x: level.x, y: level.y, z: level.z, w: level.w }
  start.position = { x: 0, y: 2000, z: 0 }; start.velocity = { x: 500 / 3.6, y: 0, z: 0 }
  start.arcadeFlight = createArcadeFlight(start)
  const input = new FlightInput({ ...defaultMouseSettings, aimMode: 'world' })
  input.setViewport(W, H)
  const rig = new ArcadeCamera(), camera = new PerspectiveCamera(56, W / H, 0.5, 14000), steady = new PerspectiveCamera(56, W / H, 0.5, 14000)
  const meter = new CameraMotionMeter(), warnings = new Set<string>()
  let first: Vector3 | null = null, off = NaN, peakRoll = 0
  for (let i = -30; i < seconds / DT; i++) {
    const t = i * DT
    if (i === 6) input.press('Space')
    if (i === Math.round(release / DT)) { input.held.delete('Space'); if (burner) input.press('ShiftLeft') }
    if (i >= 8 && i < 17) input.move(hand[0] / 9, hand[1] / 9)
    runtime.advance(DT, (tick, id) => { input.pose = runtime.snapshot().aircraft[0]; return input.command(tick, id, 'mouse') })
    const state = runtime.snapshot().aircraft[0]
    rig.aim = input.aim.synced ? input.aim.direction : null; rig.aimRides = input.aim.rides
    rig.update(camera, state, { ...defaultCameraSettings, mode }, DT); camera.updateMatrixWorld()
    steady.position.copy(rig.chasePosition); steady.quaternion.copy(rig.chase); steady.fov = camera.fov; steady.updateProjectionMatrix(); steady.updateMatrixWorld()
    input.setView(steady); input.levelView = mode !== 'aircraft'
    meter.sample(camera.quaternion, camera.fov, DT)
    if (i === 0) meter.reset()
    const o = state.orientation, nose = new Vector3(1, 0, 0).applyQuaternion(new Quaternion(o.x, o.y, o.z, o.w))
    const warning = i > 0 ? flightWarning(state) : null
    if (warning) warnings.add(warning)
    peakRoll = Math.max(peakRoll, Math.abs(state.rates.roll) * DEG)
    if (i === 6) first = nose.clone()
    if (first && Number.isNaN(off) && nose.angleTo(first) > 30 / DEG) {
      const view = camera.quaternion.clone().invert(), moved = nose.clone().applyQuaternion(view).sub(first.clone().applyQuaternion(view))
      const angle = (Math.atan2(moved.y, moved.x) - Math.atan2(-hand[1], hand[0])) * DEG
      off = Math.abs((angle + 540) % 360 - 180)
    }
    if (t >= seconds) break
  }
  return { off, peakRoll, warnings, accel: meter.peak.lookAccelDeg, stick: { ...input.mixer.stick }, bank: input.mixer.stickBank * DEG, command: input.lastCommand! }
}

describe('PSM virtual stick along the screen', () => {
  for (const aircraft of ['f22', 'su57'] as const) for (const mode of ['aim', 'horizon'] as const) for (const bank of [45, -45, 90]) {
    it(`hand up is nose up on screen at ${bank}° of bank (${aircraft}, ${mode})`, () => {
      expect(fly({ aircraft, mode, bank, seconds: 1.5, hand: [0, -360] }).off).toBeLessThan(20)
    })
    it(`a hand into the turn pulls into it at ${bank}° of bank (${aircraft}, ${mode})`, () => {
      expect(fly({ aircraft, mode, bank, seconds: 1.5, hand: [Math.sign(bank) * 640, 0] }).off).toBeLessThan(25)
    })
  }

  it('wings level is as it was: up is pure pitch, across is a flat yaw with no roll', () => {
    const up = fly({ seconds: 0.6, hand: [0, -360] }), across = fly({ aircraft: 'su57', seconds: 0.6, hand: [640, 0] })
    expect(up.off).toBeLessThan(1); expect(up.peakRoll).toBeLessThan(1)
    expect(across.command.yaw).toBeGreaterThan(0.95); expect(across.peakRoll).toBeLessThan(2)
  })

  it('Aircraft lock, which rolls with the jet, keeps the stick in body axes', () => {
    const r = fly({ mode: 'aircraft', bank: 60, seconds: 0.5, hand: [0, -360] })
    expect(r.bank).toBe(0); expect(r.command.roll).toBe(0); expect(r.command.pitch).toBeGreaterThan(0.95)
  })
})

describe('letting go of PSM', () => {
  for (const [name, release, burner] of [['a Cobra on afterburner', 1.2, true], ['a 180° flip', 1.8, false]] as const) for (const mode of ['aim', 'horizon'] as const) {
    it(`${name} turns the view round without a jerk (${mode})`, () => {
      const r = fly({ mode, seconds: 5, hand: [0, -400], release, burner })
      expect(r.accel).toBeLessThan(900)
      // No plate for PSM or the recovery from it.
      expect([...r.warnings]).toEqual([])
    })
  }
})

describe('the arcade stall warning', () => {
  it('shows for a jet too slow to carry itself, and not while the pilot holds PSM', () => {
    const runtime = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: ['f22'], flightCore: 'arcade' })
    const state = runtime.snapshot().aircraft[0]
    state.position.y = 2000; state.arcadeFlight = createArcadeFlight(state)
    expect(flightWarning(state)).toBeNull()
    state.arcadeFlight.model.stalled = true
    expect(flightWarning(state)).toBe('hudStall')
    for (const mode of ['ARMED', 'PSM', 'RECOVERY'] as const) { state.arcadeFlight.fcs.mode = mode; expect(flightWarning(state)).toBeNull() }
  })
})
