import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { ArcadeChase } from '../src/render/arcade/ArcadeChase'
import { ArcadeCamera } from '../src/render/ArcadeCamera'
import { CameraMotionMeter } from '../src/render/arcade/cameraMotion'
import { createSpeedStreaks, flowSpeed, turnFade } from '../src/render/speedStreaks'
import { aircraft, getAircraft } from '../src/content/aircraft'
import { RUSH_FROM, speedRush, streakShare, type SpeedFeel } from '../src/game/camera/speedFeel'
import { defaultCameraSettings, parseCameraSettings } from '../src/game/camera/cameraSettings'
import { FLIGHT } from '../src/game/arcadeCore/config'
import { CAMERA } from '../src/game/control/config'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { neutralCommand } from '../src/game/runtime/commands'
import { createAircraft } from '../benchmarks/flight/harness'

const f22 = getAircraft('f22').speedFeel, su57 = getAircraft('su57').speedFeel
// Jets still to come.
const mach3: SpeedFeel = { topSpeedMps: 1030, rush: 1, punch: 1 }, mach6: SpeedFeel = { topSpeedMps: 2050, rush: 1, punch: 1 }
const DT = 1 / 60

/** A jet flying straight at each speed of `speeds`, one per frame, through the camera itself. */
function chase(feel: SpeedFeel, speeds: number[], fovScale = 1) {
  const rig = new ArcadeChase(16 / 9), meter = new CameraMotionMeter(), position = new Vector3(0, 3000, 0)
  rig.fovScale = fovScale
  let fovRate = 0, moveRate = 0, lastFov = 0, lastDistance = 0
  speeds.forEach((speed, i) => {
    position.z += speed * DT
    rig.update({ position, quaternion: new Quaternion(), speed, afterburner: 0, airbrake: 0, g: 1, pathDir: new Vector3(0, 0, 1),
      rush: speedRush(feel, speed), punch: feel.punch, fovStretch: Math.sqrt(Math.max(1, (feel.topSpeedMps - RUSH_FROM) / (FLIGHT.afterburnerSpeed - RUSH_FROM))) }, DT)
    meter.sample(rig.camera.quaternion, rig.camera.fov, DT)
    const distance = rig.camera.position.distanceTo(position)
    if (i) { fovRate = Math.max(fovRate, Math.abs(rig.camera.fov - lastFov) / DT); moveRate = Math.max(moveRate, Math.abs(distance - lastDistance) / DT) }
    lastFov = rig.camera.fov; lastDistance = distance
  })
  const jet = position.clone().project(rig.camera)
  return { fov: rig.camera.fov, distance: lastDistance, jetY: jet.y, fovRate, moveRate, look: meter.peak.lookRateDeg }
}
const steady = (speed: number) => Array<number>(600).fill(speed)

describe('the feel of speed', () => {
  it('grows with speed, and leaves slow flight and post-stall flying alone', () => {
    for (const feel of [f22, su57, mach3, mach6]) {
      expect(speedRush(feel, RUSH_FROM)).toBe(0)
      let last = 0
      for (let v = 300; v <= feel.topSpeedMps; v += 50) { const now = speedRush(feel, v); expect(now).toBeGreaterThan(last); last = now }
    }
    expect(chase(f22, steady(200)).fov).toBeCloseTo(chase({ ...f22, rush: 0 }, steady(200)).fov, 6)
  })

  it('tells the aircraft apart: faster jets feel faster flat out, and calmer at the same speed', () => {
    const top = [su57, f22, mach3, mach6].map(feel => speedRush(feel, feel.topSpeedMps))
    for (let i = 1; i < top.length; i++) expect(top[i] - top[i - 1]).toBeGreaterThan(.05)
    expect(speedRush(mach6, 600)).toBeLessThan(speedRush(mach3, 600))
    expect(speedRush(mach3, 600)).toBeLessThan(speedRush(su57, 600))
  })

  it('opens the lens further for each faster jet, closes in, and keeps the jet in its place', () => {
    const views = [su57, f22, mach3, mach6].map(feel => chase(feel, steady(feel.topSpeedMps)))
    for (let i = 1; i < views.length; i++) { expect(views[i].fov).toBeGreaterThan(views[i - 1].fov); expect(views[i].distance).toBeLessThan(views[i - 1].distance) }
    for (const view of views) { expect(view.fov).toBeLessThanOrEqual(CAMERA.rush.maxFov); expect(view.jetY).toBeGreaterThan(-.45); expect(view.jetY).toBeLessThan(-.2) }
    // A wide field of view chosen by the player is not pushed past the limit by the rush.
    expect(chase(mach6, steady(2050), 70 / 56).fov * 70 / 56).toBeLessThan(96)
  })

  it('never turns the view, and changes the lens and the distance gently, even for a jet that leaps to Mach 6', () => {
    const run = [...steady(240), ...Array.from({ length: 1200 }, (_, i) => 240 + i * DT * 90), ...steady(2050)]
    const r = chase(mach6, run)
    expect(r.look).toBeLessThan(.01)
    expect(r.fovRate).toBeLessThan(22); expect(r.moveRate).toBeLessThan(16)
  })

  it('matches the top speed that the arcade core flies the fighters at', () => {
    for (const entry of aircraft) expect(entry.speedFeel.topSpeedMps).toBe(FLIGHT.afterburnerSpeed)
  })
})

describe('the kick of the afterburner', () => {
  /** FOV over cruise at each frame, for a jet at a steady speed whose burner follows `lit`. */
  const run = (kick: number, lit: (t: number) => boolean, seconds: number, options: { reduced?: boolean; gunLock?: boolean } = {}) => {
    const rig = new ArcadeChase(16 / 9), position = new Vector3(0, 3000, 0), out: number[] = []
    rig.reducedMotion = !!options.reduced
    let burner = 0
    for (let i = 0; i < seconds * 60; i++) {
      burner += ((lit(i * DT) ? 1 : 0) - burner) * (1 - Math.exp(-3.5 * DT))
      position.z += 230 * DT
      rig.update({ position, quaternion: new Quaternion(), speed: 230, afterburner: burner, airbrake: 0, g: 1, pathDir: new Vector3(0, 0, 1), kick, gunLock: options.gunLock }, DT)
      out.push(rig.camera.fov - CAMERA.fovBase)
    }
    return { fov: out, peak: Math.max(...out), at: out.indexOf(Math.max(...out)) * DT }
  }

  it('opens the lens a little, more for the Su-57 than for the F-22, and lets go of it by itself', () => {
    const a = run(f22.punch, t => t > 1, 6), b = run(su57.punch, t => t > 1, 6)
    expect(a.peak).toBeGreaterThan(1.5); expect(b.peak).toBeGreaterThan(a.peak + .4); expect(b.peak).toBeLessThan(3.5)
    expect(a.at - 1).toBeLessThan(1)
    expect(Math.abs(a.fov.at(-1)!)).toBeLessThan(.02)
  })

  // Owner, 2026-12-30: 5° in 0.16 s was a jerk. Flown on the real core, with everything that moves the lens at once.
  it.each(['f22', 'su57'])('is one smooth move of the lens with the %s, never a jerk and never back', id => {
    const runtime = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: [id], flightCore: 'arcade' })
    runtime.start()
    const rig = new ArcadeCamera(), camera = new PerspectiveCamera(56, 16 / 9), fov: number[] = []
    for (let i = 0; i < 300; i++) {
      runtime.advance(DT, (tick, entity) => ({ ...neutralCommand(tick, entity), afterburner: i > 120 }))
      rig.update(camera, runtime.snapshot().aircraft[0], defaultCameraSettings, DT)
      fov.push(camera.fov)
    }
    runtime.dispose()
    const rate = fov.slice(1).map((value, i) => (value - fov[i]) / DT).slice(118)
    expect(Math.max(...rate)).toBeLessThan(11); expect(Math.min(...rate)).toBeGreaterThan(-.05)
  })

  it('does not pump when the key is tapped, and none comes with a gun lock or Reduced motion', () => {
    const taps = run(1, t => t > 1 && Math.floor(t * 5) % 2 === 0, 5).fov
    let kicks = 0
    for (let i = 1; i < taps.length; i++) if (taps[i] > .5 && taps[i - 1] <= .5) kicks++
    expect(kicks).toBeLessThanOrEqual(4)
    expect(run(1, t => t > 3, 5, { gunLock: true }).peak).toBeLessThan(.05)
    expect(run(1, t => t > 1, 3, { reduced: true }).peak).toBeLessThan(.02)
  })
})

describe('streaks of air', () => {
  it('show a little at fighting speed when the jet works, and nothing in a calm cruise', () => {
    expect(streakShare(0, 230, 1, 0)).toBe(0)
    expect(streakShare(0, 280, 8, 0)).toBeGreaterThan(.1)
    expect(streakShare(0, 280, 8, 1)).toBeLessThan(.35)
    expect(streakShare(0, 100, 8, 1)).toBe(0)
    // Skimming the ground adds to them, up high nothing does.
    expect(streakShare(0, 280, 1, 0, 10)).toBeGreaterThan(.25)
    expect(streakShare(0, 280, 1, 0, 60)).toBeLessThan(streakShare(0, 280, 1, 0, 20))
    expect(streakShare(0, 280, 1, 0, 200)).toBe(0)
  })

  it('never run faster than the eye can follow, and fade while the view turns', () => {
    expect(flowSpeed(400)).toBe(400)
    expect(flowSpeed(2050)).toBeLessThan(900)
    expect(flowSpeed(2050)).toBeGreaterThan(flowSpeed(1030))
    expect(turnFade(10)).toBe(1); expect(turnFade(90)).toBeCloseTo(.1)
    const streaks = createSpeedStreaks(), view = new Quaternion(), frame = { share: 1, velocity: new Vector3(0, 0, 600), view, dt: DT, tint: new Vector3(1, 1, 1), width: 1280, height: 720 }
    for (let i = 0; i < 60; i++) streaks.update(frame)
    expect(streaks.share).toBe(1)
    for (let i = 0; i < 60; i++) { view.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 80 * DT * Math.PI / 180)); streaks.update(frame) }
    expect(streaks.share).toBeLessThan(.15)
    streaks.dispose()
  })

  it('follow the setting and Reduced motion', () => {
    const fly = (speedSense: number, reduced = false) => {
      const state = createAircraft('f22'), rig = new ArcadeCamera(), camera = new PerspectiveCamera(56, 16 / 9)
      state.position.y = 3000; state.velocity = { x: 640, y: 0, z: 0 }
      for (let i = 0; i < 300; i++) rig.update(camera, state, { ...defaultCameraSettings, speedSense }, DT, reduced)
      return { streaks: rig.streaks, fov: camera.fov }
    }
    const full = fly(100), half = fly(50), none = fly(0), reduced = fly(100, true)
    expect(full.streaks).toBeGreaterThan(half.streaks); expect(half.streaks).toBeGreaterThan(0)
    expect(none.streaks).toBe(0); expect(reduced.streaks).toBe(0)
    // At 0 the lens is the camera's own from before, and Reduced motion holds it still.
    expect(none.fov).toBeCloseTo(76, 1); expect(reduced.fov).toBeCloseTo(CAMERA.fovBase, 1)
    expect(full.fov).toBeGreaterThan(80)
    expect(parseCameraSettings({ speedSense: 400 }).speedSense).toBe(100); expect(parseCameraSettings({}).speedSense).toBe(100)
  })
})
