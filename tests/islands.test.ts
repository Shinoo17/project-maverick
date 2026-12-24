import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { airfield, buildings, gridStep, hitsIsland, islandElevation, islandVertex, karsts } from '../src/content/maps/archipelago'
import { islands } from '../src/content/maps/islands'
import { outcrops, rockHeight, strait } from '../src/content/maps/karsts'
import { glassState } from '../src/features/flight/FlightInstruments'
import { flightWarning } from '../src/features/flight/telemetry'
import { buildMatchConfig, matchSessionConfig } from '../src/features/flight/matchSession'
import { flightCoreIds, type FlightCoreId } from '../src/game/flight/core'
import { flightEdge } from '../src/game/flight/flightEdge'
import { createArcadeFlight } from '../src/game/arcadeCore/step'
import { neutralCommand } from '../src/game/runtime/commands'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import type { WorldState } from '../src/game/state/WorldState'
import { defaultSettings } from '../src/platform/storage'

const passage = (x: number) => 2660 + 427 * Math.cos((x - 500) / 820)
const make = (flightCore: FlightCoreId = 'arcade') => new GameRuntime({
  mode: 'playground', mapId: 'islands', aircraftIds: ['f22'], flightCore,
})
describe('Sea & Islands', () => {
  it('leaves the full runway level and the approach clear', () => {
    for (let z = -2800; z <= 0; z += 20) for (const x of [-750, -720, -690]) {
      expect(islandElevation(x, z)).toBeCloseTo(airfield.height)
      expect(hitsIsland(x, 13, z)).toBe(false)
    }
    for (const b of buildings) {
      expect(islandElevation(b.x, b.z)).toBeCloseTo(b.y)
      expect(hitsIsland(b.x, b.y + b.h, b.z)).toBe(true)
      expect(hitsIsland(b.x, b.y + b.h + 5, b.z)).toBe(false)
    }
  })
  it('has a sea-level lagoon and two beaches, with a clear low-level S passage', () => {
    expect(islandElevation(-2750, -2940)).toBe(0)
    expect(islandElevation(-2750, -3640)).toBeGreaterThan(1)
    expect(islandElevation(-3650, -1530)).toBeGreaterThan(1)
    for (let x = -1500; x <= 4100; x += 20) {
      for (const offset of [-220, 0, 220]) {
        expect(islandElevation(x, passage(x)+offset), String(x)).toBe(0)
      }
    }
    for (let p = -10000; p <= 10000; p += 40) for (const side of [-5000, 5000]) {
      expect(islandElevation(p, side)).toBe(0)
      expect(islandElevation(side, p)).toBe(0)
    }
  })
  it('keeps the two high ridges separated by a deep saddle', () => {
    const summit = islandElevation(1880,-2020)
    expect(summit).toBeGreaterThan(1100)
    expect(islandElevation(3200,-2920)).toBeGreaterThan(800)
    expect(islandElevation(2800,-2500)).toBeLessThan(350)
    expect(hitsIsland(1880,summit+2,-2020)).toBe(true)
    expect(hitsIsland(1880,summit+4,-2020)).toBe(false)
  })
  it('keeps the island chains east and uses rotated proxy surfaces for every shape', () => {
    expect(new Set(outcrops.map(p => p.asset)).size).toBe(22)
    expect(karsts.filter(p => p.id.startsWith('S')).length).toBeGreaterThan(120)
    expect(karsts.filter(p => !p.id.startsWith('S')).length).toBeGreaterThan(35)
    expect(karsts.filter(p => p.z > 0).length).toBeGreaterThan(karsts.length * .8)
    expect(karsts.some(p => p.z < -4000)).toBe(true)
    for (const { x,z,dx,dz,asset } of outcrops) {
      expect(Math.max(Math.abs(x)+dx,Math.abs(z)+dz)).toBeLessThan(5000)
      let peak = 0
      for (let i = x-dx; i < x+dx; i += dx/10) for (let j = z-dz; j < z+dz; j += dz/10) {
        const h = rockHeight(i,j)
        if (h <= peak) continue
        peak = h
        expect(hitsIsland(i,h+2,j),asset).toBe(true)
      }
      expect(peak,asset).toBeGreaterThan(4)
    }
  })
  it('reports water under Moon Gate, a sill under High Eye and solid roofs over both', () => {
    const { x,z,scale } = strait
    for (const [north,east,altitude] of [[0,0,33],[1140,-18,89]]) {
      const state = make().snapshot().aircraft[0]
      const p = state.position = { x: x+north*scale, z: z+east*scale, y: altitude*scale }
      const roof = islandElevation(p.x,p.z)
      const floor = islandElevation(p.x,p.z,p.y)
      if (north) expect(floor).toBeGreaterThan(100)
      else expect(floor).toBe(0)
      expect(roof).toBeGreaterThan(p.y+100)
      expect(hitsIsland(p.x,p.y,p.z)).toBe(false)
      expect(hitsIsland(p.x,roof-5,p.z)).toBe(true)
      expect(hitsIsland(p.x,roof+4,p.z)).toBe(false)
      expect(glassState({ state, camera: new PerspectiveCamera(), ...state }).groundClearance).toBeCloseTo(p.y-floor)
      expect(flightWarning(state)).not.toBe('lowAltitude')
    }
  })
  it('flies Moon Gate, the paired S bends and High Eye at arcade cruise speed', () => {
    // Andaman Flight_Path.csv sampled every 100 m in the source scene.
    const guide = [[0,33],[7,33],[2,33],[-2,33],[10,33],[37,33],[-15,33],[-51,33],[-23,33],
      [33,33],[48,40],[3,56],[-34,73],[-23,86],[-17,89],[-23,89],[-25,89]]
    const { x,z,scale } = strait
    function target(north: number) {
      const t = Math.min(guide.length-1, ((north-x)/scale+280)/100)
      const i = Math.min(guide.length-2, Math.floor(t))
      const sample = (k: number) => scale*(guide[i][k] + (t-i)*(guide[i+1][k]-guide[i][k]))
      return new Vector3(north,sample(1),z+sample(0))
    }
    const game = make()
    const pilot = (game as unknown as { world: WorldState }).world.aircraft[0]
    pilot.position = target(x-280*scale)
    pilot.velocity = { x: 230, y: 0, z: 0 }
    pilot.orientation = { x: 0, y: 0, z: 0, w: 1 }
    pilot.arcadeFlight = createArcadeFlight(pilot)
    game.start()
    const clamp = (v: number) => Math.max(-1,Math.min(1,v))
    for (let frame = 0; frame < 60*30 && pilot.alive && pilot.position.x < x+1320*scale; frame++) {
      const p = pilot.position
      const local = target(p.x+380).sub(p).normalize().applyQuaternion(new Quaternion().copy(pilot.orientation).invert())
      game.advance(1/60, (tick,id) => ({
        ...neutralCommand(tick,id), yaw: clamp(local.z*6.25), pitch: clamp(local.y*2.3),
      }))
    }
    expect(pilot.alive).toBe(true)
    expect(pilot.position.x).toBeGreaterThanOrEqual(x+1320*scale)
  })
  it('flies the winding passage below the cliffs at arcade cruise speed', () => {
    const game = make()
    const pilot = (game as unknown as { world: WorldState }).world.aircraft[0]
    // Set an entry pose once. The rest of the route uses only flight commands.
    pilot.position = { x: -1500, y: 90, z: passage(-1500) }
    pilot.velocity = { x: 230, y: 0, z: 0 }
    pilot.orientation = { x: 0, y: 0, z: 0, w: 1 }
    pilot.arcadeFlight = createArcadeFlight(pilot)
    game.start()
    const clamp = (value: number) => Math.max(-1, Math.min(1, value))
    let deviation = 0
    for (let frame = 0; frame < 60 * 32 && pilot.alive && pilot.position.x < 4100; frame++) {
      const p = pilot.position
      const local = new Vector3(280, 90 - p.y, passage(p.x + 280) - p.z)
        .normalize().applyQuaternion(new Quaternion().copy(pilot.orientation).invert())
      game.advance(1 / 60, (tick, id) => ({
        ...neutralCommand(tick, id), yaw: clamp(local.z * 6.25), pitch: clamp(local.y * 2.3),
      }))
      deviation = Math.max(deviation, Math.abs(p.z - passage(p.x)), Math.abs(p.y - 90))
    }
    expect(pilot.alive).toBe(true)
    expect(pilot.position.x).toBeGreaterThanOrEqual(4100)
    expect(deviation).toBeLessThan(160)
  })
  it('samples the exact two rendered triangles for GND, collision and low clearance', () => {
    const h = (i: number, j: number) => islandVertex(1520 + gridStep*i, -1640 + gridStep*j).height
    expect(h(0,0)).toBeGreaterThan(350)
    for (const corner of [0, 1]) {
      const p = corner ? 15 : 5, x = 1520+p, z = -1640+p
      const floor = .5*h(corner,corner) + .25*(h(1,0)+h(0,1))
      const state = make().snapshot().aircraft[0]
      state.position = { x, y: floor+70, z }
      expect(glassState({ state, camera: new PerspectiveCamera(), ...state }).groundClearance).toBeCloseTo(70)
      expect(flightWarning(state)).toBe('lowAltitude')
      expect(hitsIsland(x,floor+2,z)).toBe(true)
      expect(hitsIsland(x,floor+4,z)).toBe(false)
    }
  })
  it.each(flightCoreIds)('flies east and observes square bounds and terrain on %s', core => {
    const world = make(core)
    world.start()
    const me = (world as unknown as { world: WorldState }).world.aircraft[0]
    const start = structuredClone(me.position)
    for (let i = 0; i < 120; i++) world.advance(1/60)
    expect(me.position.z).toBeGreaterThan(start.z + 200)
    expect(me.position.x).toBeCloseTo(airfield.x)
    me.position = { x: -8800, y: 400, z: 8900 }
    world.advance(1/60)
    expect(me.alive).toBe(true)
    expect(flightWarning(me)).toBe('boundaryWarning')
    expect(flightEdge(me)).toBeCloseTo(10000 - me.position.z)
    me.position.z = 9999.9
    world.advance(1/60)
    expect(flightEdge(me)).toBeLessThan(0)
    expect(me.alive).toBe(true)
    // The ten seconds outside are nearly up (tests/flightZone.test.ts counts them all).
    me.outsideSeconds = 9.99
    world.advance(1/60)
    expect(me.stopReason).toBe('boundary')
    world.reset(); world.start()
    const pilot = (world as unknown as { world: WorldState }).world.aircraft[0]
    expect(pilot.position).toEqual(start)
    pilot.position = { x: 1520, y: 225, z: -1640 }
    world.advance(1/60)
    expect(pilot.stopReason).toBe('terrain')
  })
  it('starts a match above terrain and keeps every spawn usable', () => {
    const game = new GameRuntime(matchSessionConfig(buildMatchConfig(defaultSettings), islands.id, 'arcade'))
    expect(game.snapshot().aircraft.every(a => a.islands)).toBe(true)
    for (const p of Object.values(islands.match!.spawns).flat()) expect(hitsIsland(p.x, p.y, p.z)).toBe(false)
  })
})
