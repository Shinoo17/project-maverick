import { beforeAll, describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { neutralCommand, type PilotCommand } from '../src/game/runtime/commands'
import { airfieldSurface as field, rangeElevation } from '../src/content/maps/saltwind'
import { GROUND, gearClearance } from '../src/game/arcadeCore/landing'
import { FlightInput } from '../src/game/input/FlightInput'
import { defaultMouseSettings } from '../src/game/control/mouseSettings'
import { createGlidePath, GLIDE } from '../src/render/glidePath'
import type { AircraftState } from '../src/game/state/WorldState'
import { groundIsland } from './alpineIsland'

beforeAll(groundIsland)

/*
Saltwind's runway (docs/game-design/24-takeoff-landing.md, TL-D7): along X at ground level, where
the sea-level floor (y ≤ 3) and the range's ground test would both kill a jet on its wheels. Every
case runs the whole GameRuntime, with both aircraft: the Su-57 sits 2.91 m up on its wheels.
*/
const AIRCRAFT = ['f22', 'su57']
type Pilot = (state: AircraftState, tick: number) => Partial<PilotCommand>
const speedOf = (s: AircraftState) => Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z)

function runway(aircraftId: string) {
  const runtime = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: [aircraftId], flightCore: 'arcade' })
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
/** In the air on the runway line, `distance` m out from the `east` or west end, heading for it, gear down. */
function onApproach(aircraftId: string, east: boolean, distance: number, height: number, speed: number, z = 0) {
  const runtime = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: [aircraftId], flightCore: 'arcade' })
  const jet = (runtime as unknown as { world: { aircraft: AircraftState[] } }).world.aircraft[0]
  const dir = east ? -1 : 1
  Object.assign(jet, {
    position: { x: east ? field.runway.x1 + distance : field.runway.x0 - distance, y: field.height + height, z },
    velocity: { x: dir * speed, y: 0, z: 0 },
    // Forward +X; heading west is a half turn about +Y.
    orientation: east ? { x: 0, y: 1, z: 0, w: 0 } : { x: 0, y: 0, z: 0, w: 1 },
  })
  delete jet.arcadeFlight
  jet.landing = { gearDown: true, gear: 1, onGround: false, groundTime: 0 }
  runtime.start()
  return runtime
}
/** Mouse aim on `aim` (world point), W / S around `target` m/s, until down, dead or `seconds` pass. */
function flyIn(runtime: GameRuntime, seconds: number, aim: (state: AircraftState) => Vector3, target: number) {
  const input = new FlightInput({ ...defaultMouseSettings, aimMode: 'world', aimLimit: 'limited' })
  for (let i = 0; i < seconds * 60; i++) {
    const live = runtime.snapshot().aircraft[0]
    if (!live.alive || live.landing?.onGround) return live
    runtime.advance(1 / 60, (tick, id) => {
      input.pose = live
      input.mixer.aim.dir.copy(aim(live)).sub(new Vector3(live.position.x, live.position.y, live.position.z)).normalize()
      input.held.delete('KeyW'); input.held.delete('KeyS')
      const v = speedOf(live)
      if (v < target - 2) input.held.add('KeyW')
      else if (v > target + 2) input.held.add('KeyS')
      return input.command(tick, id, 'mouse')
    })
  }
  return runtime.snapshot().aircraft[0]
}

describe('Saltwind runway', () => {
  it('the runway is flat at the field height, inside the field, and the start is on it', () => {
    for (let x = field.field.x0; x <= field.field.x1; x += 50) for (let z = field.field.z0; z <= field.field.z1; z += 24) {
      expect(rangeElevation(x, 0, z)).toBe(field.height)
    }
    expect(field.start.x).toBeGreaterThan(field.runway.x0)
    expect(field.start.z).toBeGreaterThan(field.runway.z0)
    expect(field.start.z).toBeLessThan(field.runway.z1)
  })

  for (const aircraftId of AIRCRAFT) {
    it(`${aircraftId}: spawns at rest on its wheels, heading east, and sits there for 20 s`, () => {
      const runtime = runway(aircraftId)
      const start = runtime.snapshot().aircraft[0]
      expect(start.landing).toMatchObject({ onGround: true, gearDown: true, gear: 1 })
      expect(start.position.y).toBeCloseTo(field.height + gearClearance(aircraftId).wheels, 5)
      const jet = fly(runtime, 60 * 20, () => ({}))
      expect(jet.alive).toBe(true)
      expect(jet.position.x).toBeCloseTo(field.start.x, 3)
    })

    for (const afterburner of [false, true]) it(`${aircraftId}: takes off ${afterburner ? 'on afterburner' : 'dry'} inside the runway and climbs away`, () => {
      const runtime = runway(aircraftId)
      const off = fly(runtime, 60 * 40, () => ({ speedAdjust: 1, afterburner, pitch: 0.6 }), state => !state.landing?.onGround)
      expect(off.alive).toBe(true)
      expect(off.landing?.onGround).toBe(false)
      expect(off.position.x).toBeLessThan(field.runway.x1)
      expect(Math.hypot(off.velocity.x, off.velocity.z)).toBeGreaterThanOrEqual(GROUND.liftoffSpeed - 0.5)
      // Low over the field just after liftoff (under the old 3 m floor's reach for the Su-57): still flying.
      const later = fly(runtime, 60 * 10, () => ({ speedAdjust: 1, afterburner, pitch: 0.25 }))
      expect(later.alive).toBe(true)
      expect(later.position.y).toBeGreaterThan(100)
      expect(later.landing?.gearDown).toBe(false)
    })

    for (const east of [false, true]) it(`${aircraftId}: a mouse-flown approach from the ${east ? 'east' : 'west'} lands, and the brakes stop it on the field`, () => {
      const runtime = onApproach(aircraftId, east, 3000, 160, 85)
      const touch = new Vector3(east ? field.runway.x1 - 300 : field.runway.x0 + 300, field.height, 0)
      const down = flyIn(runtime, 90, () => touch, 85)
      expect(down.alive).toBe(true)
      expect(down.landing?.onGround).toBe(true)
      expect(Math.abs(down.position.z)).toBeLessThan(field.runway.z1 + 10)
      const stopped = fly(runtime, 60 * 40, () => ({ speedAdjust: -1 }), state => Math.hypot(state.velocity.x, state.velocity.z) < 0.01)
      expect(stopped.alive).toBe(true)
      expect(stopped.landing?.onGround).toBe(true)
      expect(stopped.position.x).toBeGreaterThan(field.field.x0)
      expect(stopped.position.x).toBeLessThan(field.field.x1)
    })

    it(`${aircraftId}: the same approach flown 80 m beside the runway (toward the hangars) crashes`, () => {
      const runtime = onApproach(aircraftId, false, 3000, 160, 85, 80)
      const jet = flyIn(runtime, 90, () => new Vector3(field.runway.x0 + 300, field.height, 80), 85)
      expect(jet).toMatchObject({ alive: false, stopReason: 'terrain' })
    })

    it(`${aircraftId}: gear up over the field the belly meets the ground`, () => {
      const runtime = onApproach(aircraftId, false, 1500, 80, 85)
      const jet = (runtime as unknown as { world: { aircraft: AircraftState[] } }).world.aircraft[0]
      jet.landing = { gearDown: false, gear: 0, onGround: false, groundTime: 0 }
      const end = flyIn(runtime, 60, () => new Vector3(field.runway.x0 + 300, field.height, 0), 85)
      expect(end).toMatchObject({ alive: false, stopReason: 'terrain' })
    })
  }

  for (const mapId of ['flat-range', 'alpine-island']) for (const targetDrone of ['bot', 'still'] as const) it(`${mapId}: a ${targetDrone} opponent beside the runway spawn starts well up, and lives`, () => {
    const runtime = new GameRuntime({ mode: 'playground', mapId, aircraftIds: ['su57'], flightCore: 'arcade', targetDrone })
    runtime.reset('runway')
    runtime.start()
    for (let i = 0; i < 120; i++) runtime.advance(1 / 60, (tick, id) => neutralCommand(tick, id))
    const [player, opponent] = runtime.snapshot().aircraft
    expect(player.landing?.onGround).toBe(true)
    expect(opponent.alive).toBe(true)
    expect(opponent.position.y).toBeGreaterThan(100)
  })

  it('the hangars still stand on the field', () => {
    const runtime = runway('f22')
    // Taxi north-east off the runway toward the hangar row (x 550, z ≈ 178).
    const jet = fly(runtime, 60 * 60, state => ({
      speedAdjust: Math.hypot(state.velocity.x, state.velocity.z) < 15 ? 0.4 : 0,
      roll: Math.atan2(178 - state.position.z, 550 - state.position.x) - Math.atan2(state.velocity.z, state.velocity.x || 1e-6) > 0 ? 1 : -1,
    }), state => !state.alive)
    expect(jet).toMatchObject({ alive: false, stopReason: 'terrain' })
  })

  it('the glide path runs along X to the nearer end, and stops short of the canyon rim', () => {
    const guide = createGlidePath((x, z, y) => rangeElevation(x, y, z))
    const jetAt = (x: number) => ({
      id: 'aircraft-1', aircraftId: 'f22', alive: true, airfield: field, position: { x, y: 200, z: 0 },
      landing: { gearDown: true, gear: 1, onGround: false, groundTime: 0 },
    }) as unknown as AircraftState
    const p = guide.mesh.geometry.attributes.position
    guide.update(jetAt(field.runway.x0 - 3000))
    expect(guide.mesh.visible).toBe(true)
    expect(p.getX(0)).toBeCloseTo(field.runway.x0 + GLIDE.aimPoint - GLIDE.firstGate, 3)
    // Each frame stands across the runway: its corners share an X, and span Z either side of the centre line.
    for (let k = 0; k < 8; k++) expect(p.getX(k)).toBeCloseTo(p.getX(0), 6)
    expect(Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map(k => p.getZ(k)))).toBeCloseTo(GLIDE.width / 2, 6)
    expect(guide.mesh.geometry.drawRange.count / 8).toBe(Math.floor((GLIDE.length - GLIDE.firstGate) / GLIDE.spacing) + 1)
    guide.update(jetAt(field.runway.x1 + 3000))
    expect(p.getX(0)).toBeCloseTo(field.runway.x1 - GLIDE.aimPoint + GLIDE.firstGate, 3)
    const drawn = guide.mesh.geometry.drawRange.count / 8
    for (let gate = 0; gate < drawn; gate++) {
      const x = p.getX(gate * 8), bottom = Math.min(...[0, 1, 2, 3, 4, 5, 6, 7].map(k => p.getY(gate * 8 + k)))
      for (const z of [-GLIDE.width / 2, 0, GLIDE.width / 2]) {
        const ground = rangeElevation(x, bottom, z)
        if (ground > field.height + 1) expect(bottom - ground).toBeGreaterThan(GLIDE.terrainClearance)
      }
    }
  })
})
