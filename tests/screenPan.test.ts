import { describe, expect, it } from 'vitest'
import { PerspectiveCamera } from 'three'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { FlightInput } from '../src/game/input/FlightInput'
import { cursorRay } from '../src/game/control/Instructor'
import { ArcadeCamera } from '../src/render/ArcadeCamera'
import { defaultCameraSettings } from '../src/game/camera/cameraSettings'
import { defaultMouseSettings } from '../src/game/control/mouseSettings'

/*
Screen steering with the free aim range: a × taken past the edge of the window turns the camera
after it (FlightInput.cursorPan), through the real chase rig, as the flight scene wires it: the ×
is a place in the look-free chase view, and the HUD draws it through the turned camera.
*/
const W = 1280, H = 720, DT = 1 / 60

function fly(moveX: number, moveY: number) {
  const runtime = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: ['f22'], flightCore: 'arcade' })
  runtime.start()
  const input = new FlightInput({ ...defaultMouseSettings, aimMode: 'screen', aimLimit: 'free' })
  input.setViewport(W, H)
  const rig = new ArcadeCamera(), camera = new PerspectiveCamera(56, W / H, 0.5, 14000), steady = new PerspectiveCamera()
  let shown = { px: 0, py: 0 }, look = { yaw: 0, pitch: 0 }, alive = true
  for (let i = 0; i < 150; i++) {
    if (i === 60) input.move(moveX, moveY)
    runtime.advance(DT, (tick, id) => { input.pose = runtime.snapshot().aircraft[0]; return input.command(tick, id, 'mouse') })
    const s = runtime.snapshot().aircraft[0]
    alive = s.alive
    look = input.lookTarget()
    rig.lookTurn = look
    rig.update(camera, s, defaultCameraSettings, DT); camera.updateMatrixWorld()
    steady.position.copy(rig.chasePosition); steady.quaternion.copy(rig.chase); steady.fov = camera.fov; steady.aspect = camera.aspect; steady.updateProjectionMatrix(); steady.updateMatrixWorld()
    input.setView(steady)
    input.setViewport(W, H)
    const steerView = rig.lookingAway ? steady : camera
    input.settleCursor(steerView)
    input.cursorRay = cursorRay(steerView, input.cursor.px, input.cursor.py, W, H, s.position)
    input.setLens(camera.fov)
    shown = input.drawnCursor(steerView, camera)
  }
  return { shown, look, turned: rig.lookingAway, alive }
}

describe('screen steering, free aim range: the camera turns after a × past the edge', () => {
  it.each([[-1400, 0], [1400, 0], [0, -900], [0, 900], [-1200, -800]])('a × pushed %i, %i px', (x, y) => {
    const r = fly(x, y)
    expect(r.alive).toBe(true)
    expect(r.turned).toBe(true)
    // The × shows on the window, near the edge it went past, on the side it went.
    expect(Math.abs(r.shown.px)).toBeLessThanOrEqual(W / 2); expect(Math.abs(r.shown.py)).toBeLessThanOrEqual(H / 2)
    if (x) expect(Math.sign(r.shown.px)).toBe(Math.sign(x))
    if (y) expect(Math.sign(r.shown.py)).toBe(Math.sign(y))
    // Within reach of an edge: the pitch after the yaw draws a corner × a little in from the side.
    const gap = Math.min(x ? W / 2 - Math.abs(r.shown.px) : Infinity, y ? H / 2 - Math.abs(r.shown.py) : Infinity)
    expect(gap).toBeLessThan(80)
  })

  it('a × on the window leaves the camera on the chase shot', () => {
    const r = fly(-300, 150)
    expect(r.look).toEqual({ yaw: 0, pitch: 0 })
  })
})
