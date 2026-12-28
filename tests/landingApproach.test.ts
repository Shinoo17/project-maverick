import { beforeAll, describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { FlightInput, type InputPreset } from '../src/game/input/FlightInput'
import { defaultMouseSettings } from '../src/game/control/mouseSettings'
import { islandAirfield as field } from '../src/content/maps/islandLayout'
import type { AircraftState } from '../src/game/state/WorldState'
import { byRunway, down, groundIsland, onRunway } from './alpineIsland'

beforeAll(groundIsland)

/*
A pilot's approach, not a hand-built touchdown pose: the jet starts out on the runway line,
gear down, and is flown through FlightInput to the runway. Speed is held with W / S around
`target` m/s, as a player would. A ridge 2 km out closes the long, flat way in, so these start inside it,
and one comes over it. Saltwind's tests (saltwindLanding.test.ts) fly the 4 km approaches.
*/
const forwardOf = (q: AircraftState['orientation']) => new Vector3(1, 0, 0).applyQuaternion(new Quaternion(q.x, q.y, q.z, q.w))

function onApproach(aircraftId: string, distance: number, height: number, speed: number) {
  const runtime = new GameRuntime({ mode: 'playground', mapId: 'alpine-island', aircraftIds: [aircraftId], flightCore: 'arcade' })
  const world = (runtime as unknown as { world: { aircraft: AircraftState[] } }).world
  const jet = world.aircraft[0]
  // Along the runway: a yaw about +Y.
  Object.assign(jet, {
    position: { ...byRunway(-distance), y: field.height + height },
    velocity: { x: down.x * speed, y: 0, z: down.z * speed },
    orientation: { x: 0, y: Math.sin(down.yaw / 2), z: 0, w: Math.cos(down.yaw / 2) },
  })
  delete jet.arcadeFlight
  jet.landing = { gearDown: true, gear: 1, onGround: false, groundTime: 0 }
  runtime.start()
  return runtime
}

/** Flies until the wheels are down, the jet dies, or `seconds` pass. `steer` sets the input each tick. */
function flyIn(runtime: GameRuntime, input: FlightInput, preset: InputPreset, seconds: number, steer: (state: AircraftState) => void) {
  const peak = { sink: 0 }
  for (let i = 0; i < seconds * 60; i++) {
    const live = runtime.snapshot().aircraft[0]
    if (!live.alive || live.landing?.onGround) return { state: live, ...peak }
    peak.sink = Math.max(peak.sink, -live.velocity.y)
    runtime.advance(1 / 60, (tick, id) => { input.pose = live; steer(live); return input.command(tick, id, preset) })
  }
  return { state: runtime.snapshot().aircraft[0], ...peak }
}
function holdSpeed(input: FlightInput, state: AircraftState, target: number) {
  const v = Math.hypot(state.velocity.x, state.velocity.y, state.velocity.z)
  input.held.delete('KeyW'); input.held.delete('KeyS')
  if (v < target - 2) input.held.add('KeyW')
  else if (v > target + 2) input.held.add('KeyS')
}

const groundAt = (past: number) => { const { x, z } = byRunway(past); return new Vector3(x, field.height, z) }

describe('flown approach', () => {
  for (const aircraftId of ['f22', 'su57']) for (const [distance, height, speed, past] of [[1500, 100, 90, 300], [1500, 95, 80, 300], [1200, 75, 95, 300], [1500, 80, 100, 600]] as const) {
    it(`${aircraftId}: mouse aim held ${past} m past the threshold from ${distance} m out, ${height} m up, ${speed} m/s lands`, () => {
      const runtime = onApproach(aircraftId, distance, height, speed)
      const input = new FlightInput({ ...defaultMouseSettings, aimMode: 'world', aimLimit: 'limited' })
      const aimPoint = groundAt(past)
      const result = flyIn(runtime, input, 'mouse', 90, state => {
        input.mixer.aim.dir.copy(aimPoint).sub(new Vector3(state.position.x, state.position.y, state.position.z)).normalize()
        holdSpeed(input, state, speed)
      })
      expect(result.state.alive, `crashed: peak sink ${result.sink.toFixed(1)} m/s, nose ${(Math.asin(forwardOf(result.state.orientation).y) * 180 / Math.PI).toFixed(1)}°`).toBe(true)
      expect(result.state.landing?.onGround).toBe(true)
      if (process.env.DBG) console.log(aircraftId, distance, height, speed, past, 'peak sink', result.sink.toFixed(1), 'nose', (Math.asin(forwardOf(result.state.orientation).y) * 180 / Math.PI).toFixed(1), 'past', onRunway(result.state.position).past.toFixed(0))
    })
  }

  it('mouse: aim on the threshold, moved down the runway in the last 600 m (as a player keeps it ahead), lands', () => {
    const runtime = onApproach('f22', 1500, 100, 90)
    const input = new FlightInput({ ...defaultMouseSettings, aimMode: 'world', aimLimit: 'limited' })
    const result = flyIn(runtime, input, 'mouse', 90, state => {
      const aimPoint = groundAt(onRunway(state.position).past < -600 ? 20 : 800)
      input.mixer.aim.dir.copy(aimPoint).sub(new Vector3(state.position.x, state.position.y, state.position.z)).normalize()
      holdSpeed(input, state, 90)
    })
    expect(result.state.alive, `peak sink ${result.sink.toFixed(1)}`).toBe(true)
    expect(result.state.landing?.onGround).toBe(true)
  })

  it('mouse: over the ridge and down to the runway behind it, lands', () => {
    const runtime = onApproach('f22', 4600, 560, 90)
    const input = new FlightInput({ ...defaultMouseSettings, aimMode: 'world', aimLimit: 'limited' })
    const result = flyIn(runtime, input, 'mouse', 120, state => {
      const { past } = onRunway(state.position)
      // Clear the crest, then the runway, and at the end its far part.
      const aimPoint = past < -2000 ? groundAt(-1700).setY(field.height + 330) : groundAt(past < -100 ? 500 : 1500)
      input.mixer.aim.dir.copy(aimPoint).sub(new Vector3(state.position.x, state.position.y, state.position.z)).normalize()
      holdSpeed(input, state, 85)
    })
    expect(result.state.alive, `peak sink ${result.sink.toFixed(1)}, past ${onRunway(result.state.position).past.toFixed(0)}`).toBe(true)
    expect(result.state.landing?.onGround).toBe(true)
  })

  it('keyboard: arrows held for a steady sink, eased in the last metres, land', () => {
    const runtime = onApproach('f22', 1500, 95, 85)
    const input = new FlightInput()
    const result = flyIn(runtime, input, 'keyboard', 90, state => {
      holdSpeed(input, state, 85)
      // About a 3° path (4.5 m/s at 85 m/s), easing to 1.5 m/s with the wheels under 12 m.
      const wheels = state.position.y - field.height - 3.16, target = wheels > 12 ? -4.5 : -1.5
      // The way a player flies it: a nose attitude, trimmed by the sink. Keys held while the nose is off by over 1°.
      const nose = Math.asin(forwardOf(state.orientation).y) * 180 / Math.PI
      const want = 5 + Math.max(-5, Math.min(8, (target - state.velocity.y) * 1.5))
      input.held.delete('ArrowUp'); input.held.delete('ArrowDown')
      if (nose < want - 1) input.held.add('ArrowUp')
      else if (nose > want + 1) input.held.add('ArrowDown')
    })
    const p = result.state.position
    expect(result.state.alive, `peak sink ${result.sink.toFixed(1)}, at ${p.x.toFixed(0)} ${p.y.toFixed(1)} ${p.z.toFixed(0)} vy ${result.state.velocity.y.toFixed(1)} nose ${(Math.asin(forwardOf(result.state.orientation).y) * 180 / Math.PI).toFixed(1)}°`).toBe(true)
    expect(result.state.landing?.onGround, `at ${p.x.toFixed(0)} ${p.y.toFixed(1)} ${p.z.toFixed(0)} vy ${result.state.velocity.y.toFixed(1)}`).toBe(true)
  })
})
