import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { falls } from '../src/content/maps/falls'
import {
  fallsApproach, fallsDepth, fallsEdge, fallsElevation, fallsHalfWidth, fallsMist, fallsRoutes, fallsSkyline, fallsWater, hitsFalls, installFalls, type FallsWorld,
} from '../src/content/maps/fallsWorld'
import { lowerWater, RIM } from '../src/content/maps/fallsTerrain'
import { flightEdge } from '../src/game/flight/flightEdge'
import { terrainEntry, traceTerrain } from '../src/game/flight/terrain'
import { waterAt } from '../src/game/flight/water'
import { castSegment } from '../src/game/combat/collision'
import { waterImpact } from '../src/render/water/impact'
import { advanceWreck, createWreck } from '../src/render/vfx/wreck'
import { neutralCommand } from '../src/game/runtime/commands'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { flightWarning } from '../src/features/flight/telemetry'
import type { SessionConfig } from '../src/content/schemas'

let world: FallsWorld
beforeAll(async () => { world = await installFalls(new Uint8Array(await readFile('public/falls/terrain.bin'))) })
const map = { falls: true } as const
const fly = (config: Partial<SessionConfig> = {}) => {
  const runtime = new GameRuntime({ mode: 'playground', mapId: falls.id, aircraftIds: ['f22'], flightCore: 'arcade', ...config })
  runtime.start()
  return runtime
}

describe('Worldsend Falls', () => {
  it('decodes two levels of land with every number finite', () => {
    for (const grid of [world.sd, world.low, world.bed, world.level, world.streamU, world.streamT, world.rims, world.walls, world.rocks, world.ribbons]) expect(grid.every(Number.isFinite)).toBe(true)
    let high = -Infinity
    for (const h of world.bed) high = Math.max(high, h)
    expect(high).toBeGreaterThan(3500)
    expect(high).toBeLessThan(fallsSkyline)
    expect(world.sheets.map(sheet => sheet.name)).toEqual(['Worldsend Falls', 'Shadowfall'])
    expect(world.sheets[0].length).toBeGreaterThan(9000)
    expect(world.loops.reduce((sum, loop) => sum + loop.columns, 0) * RIM.size).toBe(world.rims.length)
    // The stream of each falls ends at its own lip.
    expect(Math.max(...world.streamU)).toBeLessThan(21_600)
    expect(Math.min(...world.streamU)).toBeGreaterThan(-5600)
  })

  it('drops 1,800 m at both falls, from the river to the pool', () => {
    for (const sheet of world.sheets) {
      const c = Math.floor(sheet.columns * .3) * 7, [x, z, nx, nz] = sheet.lip.subarray(c)
      expect(fallsWater(x - nx * 200, z - nz * 200)).toBeGreaterThan(1890)
      expect(fallsElevation(x + nx * 300, z + nz * 300)).toBeLessThan(300)
      // A jet may fly through the curtain; behind it stands the rock.
      expect(hitsFalls(x + nx * 60, 1000, z + nz * 60)).toBe(false)
      expect(hitsFalls(x - nx * 130, 1000, z - nz * 130)).toBe(true)
    }
    expect(waterAt(map, 0, 9000)).toBe('sea')
    expect(fallsWater(0, 9000)).toBe(100)
  })

  it('has cliffs as solid as they are drawn', () => {
    // From open air into the wall, level with the middle of each column.
    let tested = 0
    for (let c = 40; c < world.rims.length / RIM.size; c += 97) {
      const o = c * RIM.size, [x, z, nx, nz] = world.rims.subarray(o), y = (world.rims[o + RIM.crown] + world.rims[o + RIM.bottom]) / 2 + 200
      if (Math.max(Math.abs(x), Math.abs(z)) > 19_000 || fallsElevation(x + nx * 260, z + nz * 260) > y - 100) continue
      const from = { x: x + nx * 260, y, z: z + nz * 260 }, to = { x: x - nx * 200, y, z: z - nz * 200 }
      const t = terrainEntry(map, from, to, 'weapon')
      if (t === null || t === 0) continue
      const reach = 260 - 460 * t, row = (world.rims[o + RIM.crown] - 2 - y) / (world.rims[o + RIM.crown] - 2 - world.rims[o + RIM.bottom]) * (world.wallRows - 1)
      expect(Math.abs(reach - world.walls[c * world.wallRows + Math.round(row)])).toBeLessThan(45)
      tested++
    }
    expect(tested).toBeGreaterThan(30)
  })

  it('keeps every planned route clear', () => {
    for (const [id, points] of Object.entries(fallsRoutes)) for (let i = 1; i < points.length; i++) {
      const [ax, ay, az] = points[i - 1], [bx, by, bz] = points[i]
      expect(traceTerrain(map, { x: ax, y: ay, z: az }, { x: bx, y: by, z: bz }, 'flight'), `${id} ${i}`).toBeNull()
      expect(Math.max(Math.abs(bx), Math.abs(bz))).toBeLessThan(fallsHalfWidth)
    }
    // The routes join at the split.
    const end = fallsRoutes.shared.at(-1)!
    for (const next of [fallsRoutes.gorge[0], fallsRoutes.valley[0]]) expect(Math.hypot(end[0] - next[0], end[2] - next[2])).toBeLessThan(80)
  })

  it('has an upper river that falls towards the lip, a lake above it, and dry islands', () => {
    const lake = fallsWater(-700, -14400)!, river = fallsWater(-2600, 2000)!, lip = fallsWater(-1500, 6000)!
    expect(lake).toBeCloseTo(2222, 0)
    expect(river).toBeGreaterThan(1940)
    expect(river).toBeLessThan(lake)
    expect(lip).toBeLessThan(river)
    expect(fallsDepth(-700, -14400)).toBeGreaterThan(40)
    // The three steps of rapids, and the island in mid-river.
    for (const [above, below] of [[-13600, -12800], [-12300, -11400], [-11000, -10000]]) {
      const level = (z: number) => Math.max(...Array.from({ length: 60 }, (_, i) => fallsWater(-2600 + i * 50, z) ?? 0))
      expect(level(above) - level(below)).toBeGreaterThan(55)
    }
    expect(fallsWater(600, 950)).toBeNull()
    expect(fallsElevation(600, 950)).toBeGreaterThan(2150)
    // Land north of the saddle lies lower than the lake, and is dry.
    expect(fallsWater(-700, -19500)).toBeNull()
  })

  it('wets the glass at the foot of the falls only', () => {
    const { lip, columns } = world.sheets[0], o = (columns >> 1) * (lip.length / columns), x = lip[o], z = lip[o + 1]
    const near = Math.max(...Array.from({ length: 24 }, (_, i) => fallsMist(x + 250 * Math.cos(i * Math.PI / 12), lowerWater + 60, z + 250 * Math.sin(i * Math.PI / 12))))
    expect(near).toBeGreaterThan(.6)
    expect(fallsMist(x, 2600, z)).toBe(0)
    expect(fallsMist(-8000, 300, 16_000)).toBe(0)
  })

  it('opens the narrow gorge onto the plain', () => {
    for (const [x, z] of [[10400, 14400], [9850, 14900], [8800, 15650], [7600, 16250], [6500, 16900]]) {
      expect(fallsEdge(x, z)).toBeGreaterThan(150)
      expect(fallsElevation(x, z)).toBeLessThan(420)
    }
  })

  it('starts a flight above the clouds, clear of the edge and the ground', () => {
    const state = fly().snapshot().aircraft[0]
    expect(state.falls).toBe(true)
    expect(state.position).toMatchObject({ x: fallsApproach.x, y: 2900, z: fallsApproach.z })
    expect(flightEdge(state)).toBeGreaterThan(1500)
    expect(flightWarning(state)).toBeNull()
    for (const preset of ['cobra', 'recovery'] as const) expect(fly({ practicePreset: preset } as Partial<SessionConfig>).snapshot().aircraft[0].alive).toBe(true)
    for (const targetDrone of ['still', 'circle', 'bot'] as const) {
      const runtime = fly({ targetDrone })
      for (let i = 0; i < 300; i++) runtime.advance(1 / 60, neutralCommand)
      expect(runtime.snapshot().aircraft.every(jet => jet.alive), targetDrone).toBe(true)
    }
  })

  it('splashes rounds and wrecks at the level of their own water', () => {
    for (const [x, z] of [[0, 9000], [-700, -14400]]) {
      const level = fallsWater(x, z)!
      expect(castSegment({ x, y: level + 40, z }, { x: x + 5, y: level - 40, z }, { groundY: 0, map, targets: [] })).toMatchObject({ kind: 'water', point: { y: expect.closeTo(level, 0) } })
      const wreck = createWreck({ ...map, position: { x, y: level + 60, z }, velocity: { x: 40, y: -20, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } }, 0, 0)
      expect(advanceWreck(wreck, 10)).toBe(true)
      expect(wreck.waterContact).toBe(true)
      expect(waterImpact(wreck.map, wreck, 0, false, true)).toMatchObject({ base: expect.closeTo(level, 0) })
    }
  })
})
