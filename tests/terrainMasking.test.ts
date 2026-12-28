import { beforeAll, describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { islandGrid, islandPeak } from '../src/content/maps/islandLayout'
import { hitsIsland, islandElevation, islandSightClear, islandSkyline as skyline } from '../src/content/maps/islandWorld'
import { radarContacts } from '../src/game/combat/radar'
import { stepTargeting, targetingRules } from '../src/game/combat/targeting'
import { stepSeeker } from '../src/game/combat/seeker'
import { rwrPicture } from '../src/game/combat/rwr'
import { WORLD_STEP } from '../src/game/runtime/clock'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import type { AircraftState, Vec3 } from '../src/game/state/WorldState'
import { groundIsland } from './alpineIsland'
import { flyMissile } from './missileFlight'

let heights: Float32Array
beforeAll(async () => { ({ heights } = await groundIsland()) })

/** Height flown behind the summit ridge, m. */
const LOW = 2600

// A point under the summit ridge at `y`, with open air `side` metres either way along Z.
function behindRidge(y: number, side: number) {
  for (let north = -1500; north < 2500; north += 20) for (let east = -600; east <= 600; east += 20) {
    const p = { x: islandPeak.x + north, z: islandPeak.z + east }, top = islandElevation(p.x, p.z)
    if (top < y + 60 || top > y + 200) continue
    if (hitsIsland(p.x, y, p.z - side) || hitsIsland(p.x, y, p.z + side)) continue
    return p
  }
  throw new Error('No ridge found')
}
const facing = (from: Vec3, to: Vec3) => {
  const q = new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), new Vector3(to.x - from.x, to.y - from.y, to.z - from.z).normalize())
  return { x: q.x, y: q.y, z: q.z, w: q.w }
}
/** An F-22 and an Su-57 on Alpine Island, each pointing at the other. */
function duel(a: Vec3, b: Vec3) {
  const world = new GameRuntime({ mode: 'playground', mapId: 'alpine-island', aircraftIds: ['f22', 'su57'] }).snapshot()
  const [me, them] = world.aircraft
  me.position = { ...a }; them.position = { ...b }
  me.orientation = facing(a, b); them.orientation = facing(b, a)
  me.velocity = { x: 0, y: 0, z: 0 }; them.velocity = { x: 0, y: 0, z: 0 }
  them.team = 'enemy'; me.team = 'ally'
  return { me, them, aircraft: [me, them] as AircraftState[] }
}

describe('terrain masking on Alpine Island', () => {
  it('keeps every summit and the dish under the skyline', () => {
    expect(heights.reduce((top, height) => Math.max(top, height), 0)).toBeLessThan(skyline)
    for (let x = -islandGrid.half; x <= islandGrid.half; x += 96) for (let z = -islandGrid.half; z <= islandGrid.half; z += 96) if (hitsIsland(x, skyline, z)) throw new Error(`${x}, ${z} stands over the skyline`)
  })
  it('sees across open sea and over the mountains, but not through them', () => {
    expect(islandSightClear(-14000, 50, -9000, -14000, 50, 9000)).toBe(true)
    expect(islandSightClear(islandPeak.x, 3300, islandPeak.z - 6000, islandPeak.x, 3200, islandPeak.z + 6000)).toBe(true)
    const p = behindRidge(LOW, 1200)
    expect(islandSightClear(p.x, LOW, p.z - 1200, p.x, LOW, p.z + 1200)).toBe(false)
    expect(islandSightClear(p.x, LOW, p.z - 1200, p.x, skyline, p.z + 1200)).toBe(true)
    // From one shore to the other the whole range is in the way, whichever end looks.
    expect(islandSightClear(-1000, 200, -10000, -1000, 200, 10000)).toBe(false)
    expect(islandSightClear(-1000, 200, 10000, -1000, 200, -10000)).toBe(false)
  })
  it('agrees with a slow look along the line', () => {
    let seed = 7, blocked = 0
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
    for (let i = 0; i < 400; i++) {
      const at = () => { const x = (random() - .5) * 20000, z = (random() - .5) * 20000; return [x, islandElevation(x, z) + 30 + random() * 900, z] as const }
      const [ax, ay, az] = at(), [bx, by, bz] = at(), steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 6)
      let deepest = 0
      for (let s = 0; s <= steps; s++) { const t = s / steps; deepest = Math.max(deepest, islandElevation(ax + (bx - ax) * t, az + (bz - az) * t) - (ay + (by - ay) * t)) }
      const clear = islandSightClear(ax, ay, az, bx, by, bz)
      // A line that only brushes a crest may go either way.
      if (deepest > 8) { expect(clear, `line ${i}, ${deepest.toFixed(0)} m deep`).toBe(false); blocked++ } else if (deepest === 0) expect(clear, `line ${i}`).toBe(true)
    }
    expect(blocked).toBeGreaterThan(100)
  })
  it('hides a jet behind a ridge from radar, the eye, the lock and the warning receiver', () => {
    const p = behindRidge(LOW, 1200)
    const { me, them, aircraft } = duel({ x: p.x, y: LOW, z: p.z - 1200 }, { x: p.x, y: LOW, z: p.z + 1200 })
    expect(radarContacts(me, aircraft, null)).toEqual([])
    for (let i = 0; i < 30; i++) { stepTargeting(me, aircraft, false, WORLD_STEP); stepSeeker(me, aircraft, null, WORLD_STEP) }
    expect(me.targeting.targetId).toBeNull()
    expect(rwrPicture(them, { aircraft, missiles: [] })).toEqual([])
    // Climb out of the ridge's shadow: painted, locked and seen on the warning receiver.
    them.position = { ...them.position, y: skyline }
    me.orientation = facing(me.position, them.position)
    expect(radarContacts(me, aircraft, null)[0]?.painted).toBe(true)
    stepTargeting(me, aircraft, false, WORLD_STEP)
    expect(me.targeting.targetId).toBe(them.id)
    // Duck back behind the ridge: the lock survives the grace time only.
    them.position = { ...them.position, y: LOW }
    me.orientation = facing(me.position, them.position)
    for (let i = 0; i < Math.round(1 / WORLD_STEP); i++) { stepTargeting(me, aircraft, false, WORLD_STEP); stepSeeker(me, aircraft, null, WORLD_STEP) }
    expect(me.targeting.targetId).toBe(them.id)
    expect(me.targeting.seeker.tracking).toBe(false)
    expect(me.targeting.seeker.progress).toBe(0)
    for (let i = 0; i < Math.round(targetingRules.lockGraceSeconds / WORLD_STEP); i++) stepTargeting(me, aircraft, false, WORLD_STEP)
    expect(me.targeting.targetId).toBeNull()
  })
  it('stops a missile on the ridge between it and its target', () => {
    const p = behindRidge(LOW, 1200)
    const shooter = { position: { x: p.x, y: LOW, z: p.z - 1500 }, velocity: { x: 0, y: 0, z: 250 } }
    const target = { position: { x: p.x, y: LOW, z: p.z + 1200 }, velocity: { x: 0, y: 0, z: 0.001 } }
    const masked = flyMissile('aim9', shooter, target, { map: { island: true }, mount: 'pylon' })
    expect(masked.burst?.cause).toBe('ground')
    expect(Math.abs(masked.burst!.point.z - p.z)).toBeLessThan(400)
    // The same shot over open water (no terrain) reaches the target.
    const open = flyMissile('aim9', shooter, target, { mount: 'pylon' })
    expect(open.burst?.entityId).toBe(open.target.id)
  })
  it('costs little with five a side flying low over the island', () => {
    const world = new GameRuntime({ mode: 'playground', mapId: 'alpine-island', aircraftIds: Array(10).fill('f22') }).snapshot()
    world.aircraft.forEach((entity, i) => {
      entity.position = { x: -2000 + 900 * i, y: 900 + 60 * i, z: i % 2 ? 4500 : -500 }
      entity.team = i % 2 ? 'enemy' : 'ally'
    })
    const start = performance.now()
    for (let tick = 0; tick < 60; tick++) for (const entity of world.aircraft) radarContacts(entity, world.aircraft)
    // A second of every pairing, on top of a 16.7 ms tick budget; generous for a slow CI machine.
    const perTick = (performance.now() - start) / 60
    expect(perTick).toBeLessThan(4)
  })
})
