import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { FlightInput } from '../src/game/input/FlightInput'
import { ArcadeCamera } from '../src/render/ArcadeCamera'
import { defaultCameraSettings } from '../src/game/camera/cameraSettings'
import { defaultMouseSettings } from '../src/game/control/mouseSettings'
import { CameraMotionMeter } from '../src/render/arcade/cameraMotion'

/*
PSM under world aim (Aim lock, free range), flown in the loop as FlightScene wires it. On the
virtual stick, and in RECOVERY until the hand moves, the aim only rides on the nose; the camera
then looks as it does under screen steering (no aim), and takes the aim back slowly afterwards.
Before (owner 2026-12-10): the reticle box held the nose in the picture through the pull, dragging
the view after it at up to 6,100°/s², and swung it back down at 90°/s the moment the key was let go.
*/
const W = 1280, H = 720, DT = 1 / 60
const sweep = (t: number, t0: number, t1: number, px: number) => (t >= t0 && t < t1 ? px / Math.round((t1 - t0) / DT) : 0)

/** PSM key held 0.3–3.0 s, the stick pulled full up at 0.4 s; `slow`: airbrake first; `handAt`: the mouse moves then. */
function fly({ slow = false, handAt = -1 }) {
  const runtime = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: ['f22'], flightCore: 'arcade' })
  runtime.start()
  const input = new FlightInput({ ...defaultMouseSettings, aimMode: 'world', aimLimit: 'free' })
  input.setViewport(W, H)
  const rig = new ArcadeCamera(), camera = new PerspectiveCamera(56, W / H, 0.5, 14000), steady = new PerspectiveCamera()
  const meter = new CameraMotionMeter()
  const lastLook = new Vector3()
  let pitchReversals = 0, lastPitch = 0, alive = true
  for (let i = 0; i < 360 + 7 / DT; i++) {
    const t = (i - 360) * DT
    if (slow && i === 0) input.press('KeyX')
    if (slow && i === 300) input.held.delete('KeyX')
    if (Math.abs(t - 0.3) < DT / 2) input.press('Space')
    if (Math.abs(t - 3.0) < DT / 2) input.held.delete('Space')
    const dy = sweep(t, 0.4, 0.6, -400) + (handAt > 0 ? sweep(t, handAt, handAt + 0.3, 150) : 0)
    const dx = handAt > 0 ? sweep(t, handAt, handAt + 0.3, 200) : 0
    if (dx || dy) input.move(dx, dy)
    runtime.advance(DT, (tick, id) => { input.pose = runtime.snapshot().aircraft[0]; return input.command(tick, id, 'mouse') })
    const s = runtime.snapshot().aircraft[0]
    alive = s.alive
    rig.aim = input.aim.synced && s.alive ? input.aim.direction : null
    rig.aimRides = input.aim.rides
    rig.psm = input.lastCommand?.psm ?? false
    rig.update(camera, s, defaultCameraSettings, DT); camera.updateMatrixWorld()
    steady.position.copy(rig.chasePosition); steady.quaternion.copy(rig.chase); steady.fov = camera.fov; steady.aspect = camera.aspect; steady.updateProjectionMatrix(); steady.updateMatrixWorld()
    input.setView(steady)
    meter.sample(camera.quaternion, camera.fov, DT)
    const look = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion), up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion)
    if (t < 0) { meter.reset(); lastLook.copy(look); continue }
    const pitch = look.clone().sub(lastLook).dot(up) / DT * 180 / Math.PI
    lastLook.copy(look)
    if (Math.abs(pitch) > 20) { if (lastPitch && Math.sign(pitch) !== Math.sign(lastPitch)) pitchReversals++; lastPitch = pitch }
  }
  return { alive, pitchReversals, rate: meter.peak.lookRateDeg, accel: meter.peak.lookAccelDeg }
}

describe('PSM under world aim: the camera does not chase an aim riding on the nose', () => {
  it('a fast PSM pull and its release turn the view smoothly, without a swing back', () => {
    const r = fly({})
    expect(r.alive).toBe(true)
    expect(r.accel).toBeLessThan(600)
    expect(r.pitchReversals).toBe(0)
  })

  it('a slow PSM pull, the mouse moved in RECOVERY: the view takes the aim back without a jerk', () => {
    const r = fly({ slow: true, handAt: 3.4 })
    expect(r.alive).toBe(true)
    // Was 3,500–6,800°/s²: the edge's push dropped in a frame and the leash caught the view.
    expect(r.accel).toBeLessThan(1500)
    expect(r.rate).toBeLessThan(260)
  })
})
