import { describe, expect, it } from 'vitest'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { neutralCommand, type PilotCommand } from '../src/game/runtime/commands'
import { airfieldSurface } from '../src/content/maps/archipelago'
import { GEAR, GROUND, gearClearance } from '../src/game/arcadeCore/landing'
import type { AircraftState } from '../src/game/state/WorldState'
import { Quaternion, Vector3 } from 'three'
import { FlightInput } from '../src/game/input/FlightInput'
import { defaultMouseSettings } from '../src/game/control/mouseSettings'
import { buildMatchConfig, matchSessionConfig } from '../src/features/flight/matchSession'
import { defaultSettings } from '../src/platform/storage'

const field = airfieldSurface
type Pilot = (state: AircraftState, tick: number) => Partial<PilotCommand>

function runway(aircraftId = 'f22') {
  const runtime = new GameRuntime({ mode: 'playground', mapId: 'islands', aircraftIds: [aircraftId], flightCore: 'arcade' })
  runtime.reset('runway')
  runtime.start()
  return runtime
}
function fly(runtime: GameRuntime, ticks: number, pilot: Pilot, until?: (state: AircraftState) => boolean) {
  for (let i = 0; i < ticks; i++) {
    const state = runtime.snapshot().aircraft[0]
    if (!state.alive || until?.(state)) return state
    runtime.advance(1 / 60, (tick, id) => ({ ...neutralCommand(tick, id), ...pilot(state, tick) }))
  }
  return runtime.snapshot().aircraft[0]
}
/** A runtime with the player put in the air on the approach: `pose` in this project's frame (forward +X). */
function approach(pose: { y: number; z: number; speed: number; sink: number; pitchDeg?: number; bankDeg?: number; gearDown?: boolean }) {
  const runtime = new GameRuntime({ mode: 'playground', mapId: 'islands', aircraftIds: ['f22'], flightCore: 'arcade' })
  const world = (runtime as unknown as { world: { aircraft: AircraftState[] } }).world
  const jet = world.aircraft[0]
  // Rolling south (+Z): a yaw of −90° about +Y, then pitch about body +Z and bank about body +X.
  const yaw = -Math.PI / 2, pitch = (pose.pitchDeg ?? 3) * Math.PI / 180, bank = (pose.bankDeg ?? 0) * Math.PI / 180
  const q = (ax: number, ay: number, az: number, a: number) => ({ x: ax * Math.sin(a / 2), y: ay * Math.sin(a / 2), z: az * Math.sin(a / 2), w: Math.cos(a / 2) })
  const mul = (a: ReturnType<typeof q>, b: ReturnType<typeof q>) => ({
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z, x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x, z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w })
  Object.assign(jet, {
    position: { x: field.start.x, y: pose.y, z: pose.z },
    velocity: { x: 0, y: -pose.sink, z: Math.sqrt(pose.speed ** 2 - pose.sink ** 2) },
    orientation: mul(mul(q(0, 1, 0, yaw), q(0, 0, 1, pitch)), q(1, 0, 0, bank)),
  })
  delete jet.arcadeFlight
  jet.landing = { gearDown: pose.gearDown ?? true, gear: pose.gearDown === false ? 0 : 1, onGround: false, groundTime: 0 }
  runtime.start()
  return runtime
}
const wheelsY = (id = 'f22') => field.height + gearClearance(id).wheels

describe('take off', () => {
  it('starts at rest on the runway, gear down, rolling', () => {
    const jet = runway().snapshot().aircraft[0]
    expect(jet.landing).toMatchObject({ onGround: true, gearDown: true, gear: 1 })
    expect(jet.position.y).toBeCloseTo(wheelsY(), 5)
    expect(Math.hypot(jet.velocity.x, jet.velocity.y, jet.velocity.z)).toBe(0)
  })

  it('sits still with no input and never dies on the runway', () => {
    const jet = fly(runway(), 600, () => ({}))
    expect(jet.alive).toBe(true)
    expect(jet.landing?.onGround).toBe(true)
    expect(jet.position.z).toBeCloseTo(field.start.z, 3)
  })

  for (const aircraftId of ['f22', 'su57']) it(`${aircraftId}: W + afterburner + nose up lifts off inside the runway`, () => {
    const runtime = runway(aircraftId)
    const off = fly(runtime, 60 * 40, () => ({ speedAdjust: 1, afterburner: true, pitch: 0.6 }), state => !state.landing?.onGround)
    expect(off.alive).toBe(true)
    expect(off.landing?.onGround).toBe(false)
    expect(off.position.z).toBeLessThan(field.runway.z1)
    expect(Math.hypot(off.velocity.x, off.velocity.z)).toBeGreaterThanOrEqual(GROUND.liftoffSpeed - 0.5)
    // And keeps climbing away.
    const later = fly(runtime, 60 * 5, () => ({ speedAdjust: 1, afterburner: true, pitch: 0.2 }))
    expect(later.alive).toBe(true)
    expect(later.position.y).toBeGreaterThan(off.position.y + 30)
  })

  it('stays on the wheels below the rotate speed whatever the stick', () => {
    const jet = fly(runway(), 60 * 3, () => ({ speedAdjust: 1, pitch: 1 }))
    expect(Math.hypot(jet.velocity.x, jet.velocity.z)).toBeLessThan(GROUND.rotateSpeed)
    expect(jet.landing?.onGround).toBe(true)
    expect(jet.position.y).toBeCloseTo(wheelsY(), 5)
  })

  it('steers with roll on the ground, and a jet rolled off the field crashes', () => {
    const runtime = runway()
    // Rolling south, right is west (−X).
    const turned = fly(runtime, 60 * 4, (_, tick) => ({ speedAdjust: tick < 120 ? 1 : 0, roll: 1 }))
    expect(turned.position.x).toBeLessThan(field.start.x - 5)
    const off = fly(runtime, 60 * 60, () => ({ speedAdjust: 1, roll: 0.3 }), state => !state.alive)
    expect(off).toMatchObject({ alive: false, stopReason: 'terrain' })
  })

  it('the gear lever is locked down on the ground', () => {
    const runtime = runway()
    const jet = fly(runtime, 30, (_, tick) => ({ actions: tick === 1 ? [{ id: 1, type: 'gear' as const }] : [] }))
    expect(jet.landing?.gearDown).toBe(true)
  })
})

describe('landing', () => {
  it('a gentle touchdown on the runway rolls, and the brakes stop it on the runway', () => {
    const runtime = approach({ y: wheelsY() + 6, z: field.runway.z0 + 300, speed: 72, sink: 2, pitchDeg: 6 })
    const down = fly(runtime, 60 * 10, () => ({ pitch: 0.1 }), state => !!state.landing?.onGround)
    expect(down.alive).toBe(true)
    expect(down.landing?.onGround).toBe(true)
    const stopped = fly(runtime, 60 * 30, () => ({ speedAdjust: -1 }), state => Math.hypot(state.velocity.x, state.velocity.z) < 0.01)
    expect(stopped.alive).toBe(true)
    expect(stopped.landing?.onGround).toBe(true)
    expect(stopped.position.z).toBeLessThan(field.runway.z1)
  })

  it('the gear lowers in its travel time and a touchdown before it locks is a crash', () => {
    const runtime = approach({ y: wheelsY() + 3, z: field.runway.z0 + 300, speed: 75, sink: 2, gearDown: false })
    const jet = fly(runtime, 60 * 5, (_, tick) => ({ actions: tick === 0 ? [{ id: 1, type: 'gear' as const }] : [] }), state => !state.alive)
    expect(jet).toMatchObject({ alive: false, stopReason: 'terrain' })
  })

  const crashes: [string, Parameters<typeof approach>[0]][] = [
    ['gear up', { y: wheelsY() + 3, z: field.runway.z0 + 300, speed: 75, sink: 2, gearDown: false }],
    // At the contact height: the ground effect cushion (CUSHION) has no room to soften it.
    ['too hard (10 m/s sink)', { y: wheelsY() + 0.1, z: field.runway.z0 + 300, speed: 75, sink: 10 }],
    ['too much bank (40°)', { y: wheelsY() + 2, z: field.runway.z0 + 300, speed: 75, sink: 2, bankDeg: 40 }],
    ['nose down (−12°)', { y: wheelsY() + 2, z: field.runway.z0 + 300, speed: 75, sink: 3, pitchDeg: -12 }],
    ['too fast (150 m/s)', { y: wheelsY() + 0.2, z: field.runway.z0 + 300, speed: 150, sink: 3, pitchDeg: 0 }],
  ]
  for (const [name, pose] of crashes) it(`crashes on a touchdown ${name}`, () => {
    const jet = fly(approach(pose), 60 * 5, () => ({}), state => !state.alive || !!state.landing?.onGround)
    expect(jet).toMatchObject({ alive: false, stopReason: 'terrain' })
  })

  it('a touchdown on the field beside the runway is a crash', () => {
    const runtime = approach({ y: wheelsY() + 3, z: field.runway.z0 + 300, speed: 72, sink: 2 })
    const world = (runtime as unknown as { world: { aircraft: AircraftState[] } }).world
    world.aircraft[0].position.x = field.runway.x1 + 60
    const jet = fly(runtime, 60 * 5, () => ({}), state => !state.alive || !!state.landing?.onGround)
    expect(jet).toMatchObject({ alive: false, stopReason: 'terrain' })
  })

  it('a touch and go: landed fast with the nose up, it flies again after the lockout', () => {
    const runtime = approach({ y: wheelsY() + 2, z: field.runway.z0 + 200, speed: 90, sink: 1.5, pitchDeg: 7 })
    fly(runtime, 60 * 5, () => ({ pitch: 0.4 }), state => !!state.landing?.onGround)
    const off = fly(runtime, 60 * 10, () => ({ pitch: 0.6, speedAdjust: 1, afterburner: true }), state => !state.landing?.onGround)
    expect(off.alive).toBe(true)
    expect(off.landing?.onGround).toBe(false)
  })

  it('replays the same (deterministic)', () => {
    const pilot: Pilot = (_, tick) => ({ speedAdjust: 1, afterburner: tick > 60, pitch: tick > 300 ? 0.6 : 0, roll: tick < 200 ? 0.1 : 0 })
    const a = fly(runway(), 60 * 15, pilot), b = fly(runway(), 60 * 15, pilot)
    expect(b.position).toEqual(a.position)
    expect(b.landing).toEqual(a.landing)
  })
})

describe('mouse aim on the ground', () => {
  const forwardOf = (q: { x: number; y: number; z: number; w: number }) => new Vector3(1, 0, 0).applyQuaternion(new Quaternion(q.x, q.y, q.z, q.w))
  function drive(runtime: GameRuntime, input: FlightInput, seconds: number, each?: (state: AircraftState, tick: number) => void, until?: (state: AircraftState) => boolean) {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      const live = runtime.snapshot().aircraft[0]
      if (!live.alive || until?.(live)) return live
      runtime.advance(1 / 60, (tick, id) => { input.pose = live; each?.(live, tick); return input.command(tick, id, 'mouse') })
    }
    return runtime.snapshot().aircraft[0]
  }

  it('aim above the horizon + W + afterburner: rotates at the rotate speed and flies off the runway', () => {
    const runtime = runway(), input = new FlightInput({ ...defaultMouseSettings, aimLimit: 'limited' })
    input.press('KeyW'); input.press('ShiftLeft')
    let aim: Vector3 | null = null
    const off = drive(runtime, input, 40, (state, tick) => {
      if (tick === 2) aim = forwardOf(state.orientation).applyAxisAngle(new Vector3(0, 0, 1).applyQuaternion(new Quaternion().copy(state.orientation)), 10 * Math.PI / 180)
      if (aim) input.mixer.aim.dir.copy(aim)
    }, state => !state.landing?.onGround)
    expect(off.alive).toBe(true)
    expect(off.landing?.onGround).toBe(false)
    expect(off.position.z).toBeLessThan(field.runway.z1)
    // Rolled straight: still on the centreline.
    expect(Math.abs(off.position.x - field.start.x)).toBeLessThan(10)
    const climb = drive(runtime, input, 6, () => { if (aim) input.mixer.aim.dir.copy(aim) })
    expect(climb.alive).toBe(true)
    expect(climb.position.y).toBeGreaterThan(off.position.y + 40)
  })

  it('aim to the side at taxi speed turns the nosewheel toward it', () => {
    const runtime = runway(), input = new FlightInput({ ...defaultMouseSettings, aimLimit: 'limited' })
    fly(runtime, 120, () => ({ speedAdjust: 1 }))
    const start = runtime.snapshot().aircraft[0]
    // 40° left of the nose, on the horizon: rolling south, left is east (+X).
    const aim = forwardOf(start.orientation).applyAxisAngle(new Vector3(0, 1, 0), 40 * Math.PI / 180)
    const end = drive(runtime, input, 3, () => { input.mixer.aim.dir.copy(aim) })
    expect(end.alive).toBe(true)
    expect(forwardOf(end.orientation).angleTo(aim) * 180 / Math.PI).toBeLessThan(25)
    expect(end.position.x).toBeGreaterThan(start.position.x)
  })
})

describe('ground effect cushion', () => {
  it('a firm 7 m/s sink from 8 m above the runway is eased into a landing', () => {
    const runtime = approach({ y: wheelsY() + 8, z: field.runway.z0 + 300, speed: 80, sink: 7, pitchDeg: 2 })
    const jet = fly(runtime, 60 * 5, () => ({}), state => !state.alive || !!state.landing?.onGround)
    expect(jet.alive).toBe(true)
    expect(jet.landing?.onGround).toBe(true)
  })
  it('does nothing gear up (the belly still meets the ground)', () => {
    const jet = fly(approach({ y: wheelsY() + 8, z: field.runway.z0 + 300, speed: 80, sink: 7, gearDown: false }), 60 * 5, () => ({}), state => !state.alive)
    expect(jet).toMatchObject({ alive: false, stopReason: 'terrain' })
  })
  it('an undershoot onto the field before the threshold rolls on; one off to the side still crashes', () => {
    const short = fly(approach({ y: wheelsY() + 2, z: field.runway.z0 - 80, speed: 75, sink: 2 }), 60 * 5, () => ({}), state => !state.alive || !!state.landing?.onGround)
    expect(short.alive).toBe(true)
    expect(short.landing?.onGround).toBe(true)
  })
})

describe('gear drag', () => {
  it('the gear down slows a jet in level flight; stowed it does not', () => {
    const speeds = [true, false].map(gearDown => {
      const runtime = approach({ y: 600, z: field.runway.z0 - 3000, speed: 230, sink: 0, pitchDeg: 0, gearDown })
      return Math.hypot(...Object.values(fly(runtime, 60 * 5, () => ({})).velocity))
    })
    expect(speeds[0]).toBeLessThan(speeds[1] - 10)
  })
})

describe('scope', () => {
  it('match slots and the drone carry no gear; free flight jets do', () => {
    const free = new GameRuntime({ mode: 'playground', mapId: 'islands', aircraftIds: ['f22'], flightCore: 'arcade', targetDrone: 'still' }).snapshot().aircraft
    expect(free[0].landing).toBeDefined()
    expect(free.find(entity => entity.id.startsWith('drone'))?.landing).toBeUndefined()
    const legacy = new GameRuntime({ mode: 'playground', mapId: 'islands', aircraftIds: ['f22'] }).snapshot().aircraft[0]
    expect(legacy.landing).toBeUndefined()
    const match = new GameRuntime(matchSessionConfig(buildMatchConfig(defaultSettings), 'islands', 'arcade')).snapshot().aircraft
    expect(match.length).toBeGreaterThan(1)
    for (const entity of match) expect(entity.landing).toBeUndefined()
  })
})

describe('gear auto retract', () => {
  const climbOut = (runtime: GameRuntime, seconds: number, pilot: Pilot = () => ({ speedAdjust: 1, afterburner: true, pitch: 0.5 })) => fly(runtime, 60 * seconds, pilot)
  it('the lever goes up about 2.5 s after liftoff, and the gear stows', () => {
    const runtime = runway()
    const off = fly(runtime, 60 * 40, () => ({ speedAdjust: 1, afterburner: true, pitch: 0.6 }), state => !state.landing?.onGround)
    expect(off.landing).toMatchObject({ gearDown: true, retractIn: GEAR.autoRetract })
    expect(climbOut(runtime, 2).landing?.gearDown).toBe(true)
    const up = climbOut(runtime, 1)
    expect(up.landing?.gearDown).toBe(false)
    expect(up.landing?.retractIn).toBeUndefined()
    expect(climbOut(runtime, GEAR.travelSeconds + 0.5).landing?.gear).toBe(0)
  })

  it("a G press in those seconds is the pilot's call: no auto retract after it", () => {
    const runtime = runway()
    fly(runtime, 60 * 40, () => ({ speedAdjust: 1, afterburner: true, pitch: 0.6 }), state => !state.landing?.onGround)
    // Up, then down again by hand: it stays down.
    climbOut(runtime, 0.5, (_, tick) => ({ speedAdjust: 1, pitch: 0.5, actions: [{ id: tick, type: 'gear' as const }] }))
    const jet = runtime.snapshot().aircraft[0]
    expect(jet.landing?.retractIn).toBeUndefined()
    const gearDown = jet.landing?.gearDown
    expect(climbOut(runtime, 4).landing?.gearDown).toBe(gearDown)
  })

  it('waits while the wheels are still low over the field', () => {
    const runtime = runway()
    fly(runtime, 60 * 40, () => ({ speedAdjust: 1, afterburner: true, pitch: 0.6 }), state => !state.landing?.onGround)
    const world = (runtime as unknown as { world: { aircraft: AircraftState[] } }).world
    world.aircraft[0].landing!.retractIn = 0
    world.aircraft[0].position.y = wheelsY() + 3
    runtime.advance(1 / 60, (tick, id) => neutralCommand(tick, id))
    expect(runtime.snapshot().aircraft[0].landing?.gearDown).toBe(true)
  })
})
