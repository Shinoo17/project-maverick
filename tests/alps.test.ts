import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { alps } from '../src/content/maps/alps'
import {
  alpsApproach, alpsDepth, alpsElevation, alpsHalfWidth, alpsSite, alpsWater, hitsAlps, installAlps, type AlpsWorld,
} from '../src/content/maps/alpsWorld'
import { flightEdge } from '../src/game/flight/flightEdge'
import { surfaceNormal, terrainEntry, traceTerrain } from '../src/game/flight/terrain'
import { waterDepth } from '../src/game/flight/seabed'
import { waterAt } from '../src/game/flight/water'
import { castSegment } from '../src/game/combat/collision'
import { sampleImpact, waterImpact } from '../src/render/water/impact'
import { createWreck, advanceWreck } from '../src/render/vfx/wreck'
import { neutralCommand } from '../src/game/runtime/commands'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { flightWarning } from '../src/features/flight/telemetry'
import type { SessionConfig } from '../src/content/schemas'

let world: AlpsWorld
beforeAll(async () => { world = await installAlps(new Uint8Array(await readFile('public/alps/terrain.bin'))) })
const map = { alps: true } as const
const fly = (config: Partial<SessionConfig> = {}) => {
  const runtime = new GameRuntime({ mode: 'playground', mapId: alps.id, aircraftIds: ['f22'], flightCore: 'arcade', ...config })
  runtime.start()
  return runtime
}
const advance = (runtime: GameRuntime, seconds: number, each: (tick: number) => void = () => {}) => {
  for (let i = 0; i < seconds * 60; i++) { runtime.advance(1 / 60, neutralCommand); each(i) }
  return runtime.snapshot()
}

describe('Alps Valley', () => {
  it('decodes the ground the map was authored with', () => {
    let low = Infinity, high = -Infinity
    for (const h of world.heights) { low = Math.min(low, h); high = Math.max(high, h) }
    expect([low, high]).toEqual([560, 4312.75])
    expect(world.course.length).toBe(93150)
    // The dam's own middle is inside the wall, between its two water levels.
    for (const gate of world.gates) if (gate.n !== 'dam') expect(Math.abs(alpsElevation(gate.x, gate.z) - gate.g)).toBeLessThan(1)
    for (const [x, z, y] of world.stations) expect(Math.abs(alpsElevation(x, z) - y)).toBeLessThan(4)
  })

  it('leaves every bridge and the rock arch open to fly under, and the dam closed', () => {
    for (const gate of world.gates) {
      // 300 m through the opening along the flight direction, at the height the map suggests.
      const at = (s: number, y: number) => ({ x: gate.x + gate.dx * s, y, z: gate.z + gate.dz * s })
      const through = (y: number) => traceTerrain(map, at(-150, y), at(150, y), 'flight')
      if (gate.n === 'dam') {
        expect(through(1000)).not.toBeNull()
        expect(through(1075)).toBeNull()
        continue
      }
      expect(through(gate.g + gate.pas), gate.n).toBeNull()
      expect(through(gate.g + gate.top - 1), gate.n).not.toBeNull()
    }
  })

  it('stops jets, wrecks and weapons at the drawn ground, high summits included', () => {
    let peak = 0
    for (let i = 1; i < world.heights.length; i++) if (world.heights[i] > world.heights[peak]) peak = i
    const x = (peak % 2048 - 1024) * 20, z = (Math.floor(peak / 2048) - 1024) * 20, top = alpsElevation(x, z)
    for (const mode of ['flight', 'wreck', 'weapon'] as const) {
      const from = { x, y: top + 60, z }, to = { x, y: top - 20, z }
      const t = terrainEntry(map, from, to, mode)!
      expect(from.y + (to.y - from.y) * t).toBeCloseTo(top + (mode === 'weapon' ? 0 : 3), 0)
    }
    const normal = surfaceNormal(map, { x, y: top + 3, z }, { x: 0, y: -50, z: 0 })
    expect(normal.y).toBeGreaterThan(.3)
    expect(hitsAlps(x, top + 200, z)).toBe(false)
  })

  // Open water in the middle of each lake.
  const lakes = [[-13800, 11580, 560], [-1410, 1590, 1050], [12530, -10590, 640]] as const

  it('holds three lakes, each at its own level over a real bed', () => {
    for (const [x, z, level] of lakes) {
      expect(alpsElevation(x, z)).toBe(level)
      expect(alpsWater(x, z)).toBe(level)
      expect(waterAt(map, x, z)).toBe('sea')
      expect(alpsDepth(x, z)).toBeGreaterThan(40)
      expect(waterDepth(map, x, z)).toBeGreaterThan(35)
    }
    // Two levels at the dam: the lake above it, a stream far below it, and the wall is not water.
    const dam = world.gates.find(gate => gate.n === 'dam')!
    const along = (s: number) => alpsWater(dam.x + dam.dx * s, dam.z + dam.dz * s)
    expect(along(250)).toBe(1050)
    expect(along(-600) ?? 0).toBeLessThan(960)
    expect(waterAt(map, dam.x, dam.z)).toBeNull()
    // A hillside is dry.
    expect(waterAt(map, 15118, 7427)).toBeNull()
  })

  it('has streams whose surface falls with the valley', () => {
    expect(waterAt(map, 3110, -7840)).toBe('shallow')
    expect(waterAt(map, 6340, 1620)).toBe('shallow')
    expect(alpsWater(3110, -7840)).toBeLessThan(alpsWater(6340, 1620)!)
    expect(waterDepth(map, 3110, -7840)).toBeGreaterThan(1)
  })

  it('splashes rounds and wrecks at the lake level', () => {
    for (const [x, z, level] of lakes) {
      const hit = castSegment({ x, y: level + 40, z }, { x: x + 5, y: level - 40, z }, { groundY: 0, map, targets: [] })
      expect(hit).toMatchObject({ kind: 'water', point: { y: level } })
      const pose = { ...map, position: { x, y: level + 60, z }, velocity: { x: 80, y: -20, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } }
      const wreck = createWreck(pose, 0, 0)
      expect(advanceWreck(wreck, 10)).toBe(true)
      expect(wreck.waterContact).toBe(true)
      expect(wreck.position.y).toBeCloseTo(level + 3, 5)
      // The sinking shot counts from its own surface, in deep water here.
      const shot = waterImpact(wreck.map, wreck, 0, false, true)!
      expect(shot).toMatchObject({ base: level, deep: true })
      expect(sampleImpact(shot, 0).position.y).toBeCloseTo(3, 1)
      expect(sampleImpact(shot, 8).position.y).toBeLessThan(-5)
    }
  })

  it('lets a jet skim every lake', () => {
    for (const [x, z, level] of lakes) {
      const runtime = fly(), jet = (runtime as unknown as { world: { aircraft: { position: object; velocity: object }[] } }).world.aircraft[0]
      Object.assign(jet.position, { x, y: level + 4, z })
      const state = advance(runtime, 2).aircraft[0]
      expect(state.alive).toBe(true)
      expect(state.position.y).toBeGreaterThan(level)
      expect(state.position.y).toBeLessThan(level + 6)
    }
  })

  it('keeps a level clearing free on the strike route, with room to fly it', () => {
    const { x, z, y, dx, dz, length, width } = alpsSite
    for (let a = -.45; a <= .451; a += .15) for (let b = -.45; b <= .451; b += .15) {
      const px = x + dx * a * length - dz * b * width, pz = z + dz * a * length + dx * b * width
      expect(Math.abs(alpsElevation(px, pz) - y)).toBeLessThan(4)
      expect(waterAt(map, px, pz)).toBeNull()
    }
    let nearest = Infinity
    for (const route of [world.course, world.strike]) for (let s = 0; s <= route.length; s += 50) {
      const p = route.at(s, { x: 0, z: 0 })
      expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeLessThan(alpsHalfWidth - 1000)
      if (route === world.strike) nearest = Math.min(nearest, Math.hypot(p.x - x, p.z - z))
    }
    expect(nearest).toBeLessThan(60)
  })

  it('starts the strike spawn on its route, facing the clearing', () => {
    const runtime = fly(); runtime.reset('strike')
    const { position: p, velocity: v } = runtime.snapshot().aircraft[0], away = Math.hypot(alpsSite.x - p.x, alpsSite.z - p.z)
    expect(away).toBeGreaterThan(4500)
    expect(away).toBeLessThan(6100)
    expect((v.x * (alpsSite.x - p.x) + v.z * (alpsSite.z - p.z)) / Math.hypot(v.x, v.z) / away).toBeGreaterThan(.5)
    expect(p.y - alpsElevation(p.x, p.z)).toBeGreaterThan(100)
  })

  it('starts low over the south lake, facing down the course', () => {
    const runtime = fly(), start = runtime.snapshot().aircraft[0]
    expect(start.position).toMatchObject({ x: alpsApproach.x, y: alpsApproach.y, z: alpsApproach.z })
    expect(start.position.y - alpsElevation(start.position.x, start.position.z)).toBe(150)
    const ahead = world.course.at(200, { x: 0, z: 0 }), v = start.velocity
    const speed = Math.hypot(v.x, v.z), run = Math.hypot(ahead.x - start.position.x, ahead.z - start.position.z)
    expect((v.x * (ahead.x - start.position.x) + v.z * (ahead.z - start.position.z)) / speed / run).toBeGreaterThan(.999)
    const later = advance(runtime, 6).aircraft[0]
    expect(later.alive).toBe(true)
    expect(later.position.x - start.position.x).toBeGreaterThan(900)
  })

  it('ends the flight on the lake surface, not at sea level', () => {
    const runtime = fly()
    let state = runtime.snapshot().aircraft[0]
    for (let i = 0; i < 60 * 20 && state.alive; i++) {
      runtime.advance(1 / 60, (tick, id) => ({ ...neutralCommand(tick, id), pitch: -.5 }))
      state = runtime.snapshot().aircraft[0]
    }
    expect(state).toMatchObject({ alive: false, stopReason: 'water' })
    expect(state.position.y).toBeGreaterThan(560)
  })

  it('has a square flight area with a warning before the edge', () => {
    const state = structuredClone(fly().snapshot().aircraft[0])
    expect(flightEdge(state, { x: 0, y: 15_000, z: 0 })).toBe(5000)
    expect(flightEdge(state, { x: 0, y: 3000, z: -alpsHalfWidth })).toBe(0)
    // The coarse far mountains start 2.5 km past it, out of a pilot's reach.
    expect(20480 - alpsHalfWidth).toBeGreaterThan(2000)
    state.position = { x: alpsHalfWidth - 1000, y: 5000, z: 0 }
    expect(flightWarning(state)).toBe('boundaryWarning')
  })

  it('keeps the drone and the bot out of the hillsides', () => {
    for (const targetDrone of ['circle', 'flares', 'bot'] as const) {
      const runtime = fly({ targetDrone })
      let clearance = Infinity
      const end = advance(runtime, 30, () => {
        const other = runtime.snapshot().aircraft[1]
        clearance = Math.min(clearance, other.position.y - alpsElevation(other.position.x, other.position.z))
      })
      expect(clearance, targetDrone).toBeGreaterThan(20)
      expect(end.aircraft[1].alive, targetDrone).toBe(true)
    }
  })
})
