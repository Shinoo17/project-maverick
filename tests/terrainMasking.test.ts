import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { hitsIsland, islandElevation, islandVertex, shoreLimit, gridStep } from '../src/content/maps/archipelago'
import { islandSightClear, skyline } from '../src/content/maps/islandSight'
import { outcrops, strait } from '../src/content/maps/karsts'
import shapes from '../src/content/maps/andaman.json'
import { radarContacts } from '../src/game/combat/radar'
import { stepTargeting, targetingRules } from '../src/game/combat/targeting'
import { stepSeeker } from '../src/game/combat/seeker'
import { rwrPicture } from '../src/game/combat/rwr'
import { WORLD_STEP } from '../src/game/runtime/clock'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import type { AircraftState, Vec3 } from '../src/game/state/WorldState'
import { flyMissile } from './missileFlight'

// A point inside solid karst at `y`, with open air `side` metres either way along Z.
function behindRock(y: number, side: number) {
  const { x, z, scale } = strait
  for (let north = 0; north < 1300 * scale; north += 10) for (let east = -60 * scale; east <= 60 * scale; east += 10) {
    const p = { x: x + north, z: z + east }
    if (islandElevation(p.x, p.z, y) < y + 60) continue
    if (hitsIsland(p.x, y, p.z - side) || hitsIsland(p.x, y, p.z + side)) continue
    return p
  }
  throw new Error('No karst column found')
}
const facing = (from: Vec3, to: Vec3) => {
  const q = new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), new Vector3(to.x - from.x, to.y - from.y, to.z - from.z).normalize())
  return { x: q.x, y: q.y, z: q.z, w: q.w }
}
/** An F-22 and an Su-57 on Sea & Islands, each pointing at the other. */
function duel(a: Vec3, b: Vec3) {
  const world = new GameRuntime({ mode: 'playground', mapId: 'islands', aircraftIds: ['f22', 'su57'] }).snapshot()
  const [me, them] = world.aircraft
  me.position = { ...a }; them.position = { ...b }
  me.orientation = facing(a, b); them.orientation = facing(b, a)
  me.velocity = { x: 0, y: 0, z: 0 }; them.velocity = { x: 0, y: 0, z: 0 }
  them.team = 'enemy'; me.team = 'ally'
  return { me, them, aircraft: [me, them] as AircraftState[] }
}

describe('terrain masking on Sea & Islands', () => {
  it('keeps every summit and karst top under the skyline', () => {
    let top = 0
    for (let x = -shoreLimit; x <= shoreLimit; x += gridStep) for (let z = -shoreLimit; z <= shoreLimit; z += gridStep) top = Math.max(top, islandVertex(x, z).height)
    for (const rock of outcrops) top = Math.max(top, shapes[rock.id].height * rock.scale)
    expect(top).toBeLessThan(skyline)
  })
  it('sees across open sea and over the karsts, but not through them', () => {
    expect(islandSightClear(-8000, 50, 0, -8000, 50, 9000)).toBe(true)
    expect(islandSightClear(strait.x - 3000, 1400, strait.z, strait.x + 5000, 1300, strait.z)).toBe(true)
    const p = behindRock(200, 1200)
    expect(islandSightClear(p.x, 200, p.z - 1200, p.x, 200, p.z + 1200)).toBe(false)
    expect(islandSightClear(p.x, 200, p.z - 1200, p.x, skyline, p.z + 1200)).toBe(true)
    // Through Moon Gate's arch, along the strait, the opening is clear; its roof is not.
    const { x, z, scale } = strait
    expect(islandSightClear(x - 600, 33 * scale, z, x + 600, 33 * scale, z)).toBe(true)
    const roof = islandElevation(x, z)
    expect(islandSightClear(x - 600, roof - 20, z, x + 600, roof - 20, z)).toBe(false)
  })
  it('hides a jet behind a karst from radar, the eye, the lock and the warning receiver', () => {
    const p = behindRock(200, 1200)
    const { me, them, aircraft } = duel({ x: p.x, y: 200, z: p.z - 1200 }, { x: p.x, y: 200, z: p.z + 1200 })
    expect(radarContacts(me, aircraft, null)).toEqual([])
    for (let i = 0; i < 30; i++) { stepTargeting(me, aircraft, false, WORLD_STEP); stepSeeker(me, aircraft, null, WORLD_STEP) }
    expect(me.targeting.targetId).toBeNull()
    expect(rwrPicture(them, { aircraft, missiles: [] })).toEqual([])
    // Climb out of the karst's shadow: painted, locked and seen on the warning receiver.
    them.position = { ...them.position, y: skyline }
    me.orientation = facing(me.position, them.position)
    expect(radarContacts(me, aircraft, null)[0]?.painted).toBe(true)
    stepTargeting(me, aircraft, false, WORLD_STEP)
    expect(me.targeting.targetId).toBe(them.id)
    // Duck back behind the rock: the lock survives the grace time only.
    them.position = { ...them.position, y: 200 }
    me.orientation = facing(me.position, them.position)
    for (let i = 0; i < Math.round(1 / WORLD_STEP); i++) { stepTargeting(me, aircraft, false, WORLD_STEP); stepSeeker(me, aircraft, null, WORLD_STEP) }
    expect(me.targeting.targetId).toBe(them.id)
    expect(me.targeting.seeker.tracking).toBe(false)
    expect(me.targeting.seeker.progress).toBe(0)
    for (let i = 0; i < Math.round(targetingRules.lockGraceSeconds / WORLD_STEP); i++) stepTargeting(me, aircraft, false, WORLD_STEP)
    expect(me.targeting.targetId).toBeNull()
  })
  it('stops a missile on the karst between it and its target', () => {
    const p = behindRock(200, 1200)
    const shooter = { position: { x: p.x, y: 200, z: p.z - 1500 }, velocity: { x: 0, y: 0, z: 250 } }
    const target = { position: { x: p.x, y: 200, z: p.z + 1200 }, velocity: { x: 0, y: 0, z: 0.001 } }
    const masked = flyMissile('aim9', shooter, target, { map: { islands: true }, mount: 'pylon' })
    expect(masked.burst?.cause).toBe('ground')
    expect(Math.abs(masked.burst!.point.z - p.z)).toBeLessThan(400)
    // The same shot over open water (no terrain) reaches the target.
    const open = flyMissile('aim9', shooter, target, { mount: 'pylon' })
    expect(open.burst?.entityId).toBe(open.target.id)
  })
  it('costs little with five a side flying low through the karsts', () => {
    const { x, z } = strait
    const world = new GameRuntime({ mode: 'playground', mapId: 'islands', aircraftIds: Array(10).fill('f22') }).snapshot()
    world.aircraft.forEach((entity, i) => {
      entity.position = { x: x + 400 * i, y: 120 + 15 * i, z: z + (i % 2 ? 1800 : -1800) }
      entity.team = i % 2 ? 'enemy' : 'ally'
    })
    const start = performance.now()
    for (let tick = 0; tick < 60; tick++) for (const entity of world.aircraft) radarContacts(entity, world.aircraft)
    // A second of every pairing, on top of a 16.7 ms tick budget; generous for a slow CI machine.
    const perTick = (performance.now() - start) / 60
    expect(perTick).toBeLessThan(4)
  })
})
