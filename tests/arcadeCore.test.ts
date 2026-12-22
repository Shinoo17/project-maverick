import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { WORLD_STEP } from '../src/game/runtime/clock'
import { neutralCommand } from '../src/game/runtime/commands'
import type { AircraftState } from '../src/game/state/WorldState'
import { FlightInput, type InputPreset } from '../src/game/input/FlightInput'
import { defaultMouseSettings } from '../src/game/control/mouseSettings'
import { readFlight } from '../src/game/flight/readout'
import { FLIGHT } from '../src/game/arcadeCore/config'
import { ArcadeCamera } from '../src/render/ArcadeCamera'
import { PerspectiveCamera } from 'three'

/*
The 'arcade' flight core: example/flight-control's FlightModel + Fcs flying this project's
AircraftState (src/game/arcadeCore). Spawns at the example's cruise, PSM through the FCS from
the real input (Space + ↑), recovery back inside the limits, mouse aim converging on its own
rate limits, deterministic replays, and snapshot-safe state.
*/
const forwardOf = (q: { x: number; y: number; z: number; w: number }) => new Vector3(1, 0, 0).applyQuaternion(new Quaternion(q.x, q.y, q.z, q.w))
const speedOf = (s: AircraftState) => Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z)

function arcade(aircraft: 'f22' | 'su57' = 'f22') {
  const runtime = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: [aircraft], flightCore: 'arcade' })
  runtime.start()
  return runtime
}

function fly(runtime: GameRuntime, input: FlightInput, seconds: number, preset: InputPreset = 'keyboard', each?: (state: AircraftState, tick: number) => void) {
  for (let i = 0; i < Math.round(seconds / WORLD_STEP); i++) runtime.advance(WORLD_STEP, (tick, id) => {
    const live = runtime.snapshot().aircraft[0]
    input.pose = live
    each?.(live, tick)
    return input.command(tick, id, preset)
  })
  return runtime.snapshot().aircraft[0]
}

describe('arcade core', () => {
  it('spawns at the example\'s cruise and holds level flight hands-off', () => {
    const runtime = arcade(), input = new FlightInput()
    const start = runtime.snapshot().aircraft[0]
    expect(start.flightCore).toBe('arcade')
    expect(speedOf(start)).toBeCloseTo(FLIGHT.cruiseSpeed, 6)
    const after = fly(runtime, input, 5)
    expect(after.alive).toBe(true)
    expect(Math.abs(speedOf(after) - FLIGHT.cruiseSpeed)).toBeLessThan(5)
    expect(Math.abs(after.position.y - start.position.y)).toBeLessThan(60)
    // The HUD reads the example's km/h.
    expect(readFlight(after).hudSpeed).toBeCloseTo(speedOf(after) * 3.6, 6)
  })

  for (const id of ['f22', 'su57'] as const) {
    it(`Cobra from Space + ↑ at 500 km/h, then recovers inside the α limit on release (${id})`, () => {
      const runtime = arcade(id), input = new FlightInput()
      // Cobra ready: 500 km/h, where PSM is easiest (w = 1).
      runtime.reset('cobra')
      expect(speedOf(runtime.snapshot().aircraft[0]) * 3.6).toBeCloseTo(500, 6)
      expect(runtime.snapshot().aircraft[0].arcadeFlight).toBeDefined()
      let sigma = 0
      const modes = new Set<string>()
      input.press('Space'); input.press('ArrowUp')
      // Held 0.9 s the nose stands past 70° (a Cobra); held 1.6 s it goes on round (a Kulbit).
      fly(runtime, input, 0.9, 'keyboard', state => {
        sigma = Math.max(sigma, readFlight(state).incidenceDeg)
        if (state.arcadeFlight) modes.add(state.arcadeFlight.fcs.mode)
      })
      expect(modes.has('PSM')).toBe(true)
      expect(sigma).toBeGreaterThan(70)
      input.held.delete('Space'); input.held.delete('ArrowUp')
      const after = fly(runtime, input, 8, 'keyboard', state => { if (state.arcadeFlight) modes.add(state.arcadeFlight.fcs.mode) })
      expect(modes.has('RECOVERY')).toBe(true)
      expect(after.alive).toBe(true)
      expect(after.arcadeFlight!.fcs.mode).toBe('NORMAL')
      expect(readFlight(after).incidenceDeg).toBeLessThan(22)
    })
  }

  it('without Space the α limiter holds a full pull under the limit', () => {
    const runtime = arcade(), input = new FlightInput()
    let alpha = 0
    input.press('ArrowUp')
    fly(runtime, input, 3, 'keyboard', state => { alpha = Math.max(alpha, readFlight(state).alphaDeg) })
    expect(alpha).toBeLessThan(25)
  })

  it('flies the nose onto a mouse aim with its own rate limits, and settles', () => {
    const runtime = arcade(), input = new FlightInput({ ...defaultMouseSettings, aimLimit: 'limited' })
    let aim: Vector3 | null = null
    const errors: number[] = []
    fly(runtime, input, 6, 'mouse', (state, tick) => {
      if (tick === 2) {
        const q = new Quaternion().copy(state.orientation)
        const up = new Vector3(0, 1, 0).applyQuaternion(q), right = new Vector3(0, 0, 1).applyQuaternion(q)
        aim = forwardOf(state.orientation).applyAxisAngle(up, -40 * Math.PI / 180).applyAxisAngle(right, 10 * Math.PI / 180).normalize()
        input.mixer.aim.dir.copy(aim)
      }
      if (aim) errors.push(forwardOf(state.orientation).angleTo(aim) * 180 / Math.PI)
    })
    const last = errors.slice(-60)
    expect(Math.max(...last)).toBeLessThan(3)
    expect(Math.max(...last) - Math.min(...last)).toBeLessThan(1)
  })

  it('replays the same commands to the same flight, through snapshots', () => {
    const commands: ReturnType<typeof neutralCommand>[] = []
    const first = arcade(), input = new FlightInput()
    input.press('Space'); input.press('ArrowUp'); input.press('KeyD')
    fly(first, input, 1, 'keyboard', () => {})
    input.held.clear()
    for (let i = 0; i < 120; i++) first.advance(WORLD_STEP, (tick, id) => { const c = input.command(tick, id, 'keyboard'); commands.push(c); return c })
    const second = arcade(), again = new FlightInput()
    again.press('Space'); again.press('ArrowUp'); again.press('KeyD')
    fly(second, again, 1, 'keyboard', () => {})
    let i = 0
    for (let k = 0; k < 120; k++) second.advance(WORLD_STEP, () => commands[i++])
    const a = first.snapshot().aircraft[0], b = second.snapshot().aircraft[0]
    expect(b.position).toEqual(a.position)
    expect(b.orientation).toEqual(a.orientation)
    expect(structuredClone(b.arcadeFlight)).toEqual(b.arcadeFlight)
  })

  /** From `kmh` (airbrake from the 500 km/h Cobra preset), Space + the virtual stick held full up until the nose points back (forward · start under −0.97). */
  function turnaround(runtime: GameRuntime, input: FlightInput, kmh = 500) {
    const view = new PerspectiveCamera(62, 16 / 9, 0.5, 14000)
    view.position.set(-30, 1004, 0); view.lookAt(1000, 1000, 0); view.updateMatrixWorld()
    input.setView(view); input.setViewport(1600, 900)
    runtime.reset('cobra')
    let state = fly(runtime, input, 0.2, 'mouse')
    input.press('KeyX')
    while (speedOf(state) * 3.6 > kmh) state = fly(runtime, input, WORLD_STEP, 'mouse')
    input.held.delete('KeyX')
    state = fly(runtime, input, 0.1, 'mouse')
    const start = forwardOf(state.orientation)
    input.press('Space')
    fly(runtime, input, 1 / 60, 'mouse')
    input.move(0, -450)
    for (let t = 0; forwardOf(state.orientation).dot(start) > -0.97; t += WORLD_STEP) {
      expect(t).toBeLessThan(3)
      state = fly(runtime, input, WORLD_STEP, 'mouse')
    }
    input.held.delete('Space')
    return start
  }

  for (const id of ['f22', 'su57'] as const) for (const kmh of [500, 400]) for (const burner of [false, true]) {
    it(`a 180° PSM turnaround from ${kmh} km/h let go ${burner ? 'on afterburner' : 'dry'} hands the mouse back within a second, still reversed (${id})`, () => {
      const runtime = arcade(id), input = new FlightInput()
      const start = turnaround(runtime, input, kmh)
      if (burner) input.press('ShiftLeft')
      let back = Infinity, t = 0
      const after = fly(runtime, input, 3, 'mouse', state => {
        t += WORLD_STEP
        if (back === Infinity && state.arcadeFlight!.fcs.mode === 'NORMAL' && input.aim.share >= 1) back = t
      })
      // The example aligned dry only until σ was under 90° and then pointed the nose back down the
      // old motion: NORMAL after ~11 s on the old heading. On afterburner, mouse back after ~2.3 s.
      // From 400 km/h the swing ends under the 1 g stall speed, which RECOVERY used to wait out.
      expect(back).toBeLessThan(1.2)
      expect(after.alive).toBe(true)
      expect(forwardOf(after.orientation).dot(start)).toBeLessThan(-0.8)
      expect(readFlight(after).incidenceDeg).toBeLessThan(15)
      expect(speedOf(after) * 3.6).toBeGreaterThan(150)
    })
  }

  it('keeps the hand\'s aim through RECOVERY and flies to it once the mouse is back', () => {
    const runtime = arcade(), input = new FlightInput()
    turnaround(runtime, input)
    let state = fly(runtime, input, 0.1, 'mouse')
    expect(state.arcadeFlight!.fcs.mode).toBe('RECOVERY')
    // Mouse right during RECOVERY: the aim leaves the nose and stays where it was put.
    input.move(300, 0)
    state = fly(runtime, input, WORLD_STEP, 'mouse')
    const aim = input.aim.direction.clone()
    expect(aim.angleTo(forwardOf(state.orientation)) * 180 / Math.PI).toBeGreaterThan(10)
    state = fly(runtime, input, 0.3, 'mouse')
    expect(input.aim.direction.angleTo(aim)).toBeLessThan(1e-9)
    state = fly(runtime, input, 3, 'mouse')
    expect(state.arcadeFlight!.fcs.mode).toBe('NORMAL')
    expect(forwardOf(state.orientation).angleTo(aim) * 180 / Math.PI).toBeLessThan(5)
  })

  /** Level at `kmh`, Space + ↑ held for `seconds`. */
  function heldPull(id: 'f22' | 'su57', kmh: number, seconds: number) {
    const runtime = arcade(id), input = new FlightInput()
    const live = (runtime as unknown as { world: { aircraft: AircraftState[] } }).world.aircraft[0]
    const nose = forwardOf(live.orientation).multiplyScalar(kmh / 3.6)
    live.position.y = 2000; live.velocity = { x: nose.x, y: nose.y, z: nose.z }; live.arcadeFlight = undefined
    input.press('Space'); input.press('ArrowUp')
    let most = 0
    const state = fly(runtime, input, seconds, 'keyboard', s => { most = Math.max(most, readFlight(s).incidenceDeg) })
    return { runtime, input, state, most }
  }

  for (const id of ['f22', 'su57'] as const) {
    it(`a PSM pull begun too fast stays on the limit as it bleeds speed, and opens on a new pull (${id})`, () => {
      const { runtime, input, state, most } = heldPull(id, 828, 4)
      // Well inside the PSM speeds by now: the nose used to go over by itself about 2 s in.
      expect(speedOf(state) * 3.6).toBeLessThan(720)
      expect(most).toBeLessThan(25)
      expect(structuredClone(state.arcadeFlight)).toEqual(state.arcadeFlight)
      input.held.delete('ArrowUp')
      fly(runtime, input, 0.5)
      input.press('ArrowUp')
      let again = 0
      fly(runtime, input, 2, 'keyboard', s => { again = Math.max(again, readFlight(s).incidenceDeg) })
      expect(again).toBeGreaterThan(80)
    })

    it(`a pull begun inside the PSM speeds still opens all the way (${id})`, () => {
      expect(heldPull(id, 740, 2.5).most).toBeGreaterThan(80)
    })
  }

  it('feeds the FCS mode to the chase camera', () => {
    const runtime = arcade(), input = new FlightInput()
    input.press('Space'); input.press('ArrowUp')
    const state = fly(runtime, input, 1)
    const camera = new PerspectiveCamera(60, 16 / 9, 0.5, 14000), rig = new ArcadeCamera()
    rig.update(camera, state, { mode: 'aim', roll: 'horizon', horizonStyle: 'balanced' }, 1 / 60)
    expect(state.arcadeFlight!.fcs.mode).not.toBe('NORMAL')
    expect(Number.isFinite(camera.position.x)).toBe(true)
  })
})
