import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import type { SessionConfig } from '../src/content/schemas'
import { flightMapIds, playgroundCeiling } from '../src/content/maps'
import { installAlps } from '../src/content/maps/alpsWorld'
import { installFalls } from '../src/content/maps/fallsWorld'
import { zoneCountdown, zoneGrey } from '../src/features/flight/ZoneWarning'
import { buildMatchConfig, matchSessionConfig } from '../src/features/flight/matchSession'
import { flightCoreIds } from '../src/game/flight/core'
import { flightEdge, leftBy, zoneRules } from '../src/game/flight/flightEdge'
import type { GameEvent } from '../src/game/runtime/events'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import type { WorldState } from '../src/game/state/WorldState'
import { defaultSettings } from '../src/platform/storage'
import { groundIsland } from './alpineIsland'

beforeAll(async () => {
  await groundIsland()
  await installAlps(new Uint8Array(await readFile('public/alps/terrain.bin')))
  await installFalls(new Uint8Array(await readFile('public/falls/terrain.bin')))
})

const base: SessionConfig = { mode: 'playground', mapId: 'alpine-island', aircraftIds: ['f22'], flightCore: 'arcade' }
const live = (runtime: GameRuntime) => (runtime as unknown as { world: WorldState }).world
function start(config: SessionConfig = base) { const runtime = new GameRuntime(config); runtime.start(); return runtime }
/** Flies straight and level out along +X from `position`. */
function send(runtime: GameRuntime, position: { x: number; y: number; z: number }, speed = 230, index = 0) {
  const jet = live(runtime).aircraft[index]
  jet.position = position; jet.orientation = { x: 0, y: 0, z: 0, w: 1 }; jet.velocity = { x: speed, y: 0, z: 0 }
  delete jet.arcadeFlight
  return jet
}
function fly(runtime: GameRuntime, seconds: number) {
  const events: GameEvent[] = []
  for (let tick = 0; tick < Math.round(seconds * 60); tick++) { runtime.advance(1 / 60); events.push(...runtime.drainEvents()) }
  return events
}

describe('flight zone', () => {
  it('gives the player ten seconds outside, then ends the flight once, on every core', () => {
    for (const flightCore of flightCoreIds) {
      const runtime = start({ ...base, flightCore }), jet = send(runtime, { x: 16_001, y: 3000, z: 0 })
      const early = fly(runtime, zoneRules.graceSeconds - 0.1)
      expect(jet, flightCore).toMatchObject({ alive: true })
      expect(early.filter(event => event.type === 'aircraft-destroyed'), flightCore).toEqual([])
      const late = fly(runtime, 1)
      expect(jet, flightCore).toMatchObject({ alive: false, stopReason: 'boundary' })
      expect(late.filter(event => event.type === 'aircraft-destroyed'), flightCore).toHaveLength(1)
    }
  })
  it('forgets the time outside as soon as the player is back in', () => {
    const runtime = start(), jet = send(runtime, { x: 16_001, y: 3000, z: 0 })
    fly(runtime, 8)
    expect(jet.outsideSeconds).toBeCloseTo(8, 1)
    send(runtime, { x: 15_000, y: 3000, z: 0 }, 200)
    fly(runtime, 1)
    expect(jet.outsideSeconds).toBeUndefined()
    send(runtime, { x: 16_001, y: 3000, z: 0 })
    fly(runtime, 8)
    expect(jet.alive).toBe(true)
  })
  it('counts 10 down to 1 while the picture goes grey, and shows neither inside', () => {
    const runtime = start(), jet = send(runtime, { x: 15_000, y: 3000, z: 0 })
    expect([zoneCountdown(jet), zoneGrey(jet), zoneCountdown(null), zoneGrey(null)]).toEqual([null, 0, null, 0])
    send(runtime, { x: 16_001, y: 3000, z: 0 })
    const shown: number[] = [], greys: number[] = []
    while (jet.alive) { fly(runtime, 1 / 60); const seconds = zoneCountdown(jet); if (seconds !== null && shown.at(-1) !== seconds) shown.push(seconds); greys.push(zoneGrey(jet)) }
    expect(shown).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1])
    expect(greys.every((grey, i) => i === 0 || grey >= greys[i - 1])).toBe(true)
    expect(greys[0]).toBeLessThan(0.01)
    // It stays grey behind the menu, with no countdown.
    expect([zoneGrey(jet), zoneCountdown(jet)]).toEqual([1, null])
    // Shot down out there, it is not the zone that ended the flight.
    expect(zoneGrey({ ...jet, stopReason: 'weapon' })).toBe(0)
  })
  it('tells a jet over the ceiling to descend, not to turn', () => {
    const jet = send(start(), { x: 0, y: playgroundCeiling + 100, z: 0 })
    expect([flightEdge(jet) < 0, leftBy(jet)]).toEqual([true, 'ceiling'])
    jet.position = { x: 16_100, y: 3000, z: 0 }
    expect(leftBy(jet)).toBe('side')
  })
  it('lets a Playground flight up to 20 km on every map, and keeps the lower ceilings of a match', () => {
    for (const mapId of flightMapIds) {
      const runtime = start({ ...base, mapId }), jet = send(runtime, { x: 0, y: 19_900, z: 0 })
      fly(runtime, zoneRules.graceSeconds + 1)
      expect(jet, mapId).toMatchObject({ alive: true, ceiling: 20_000 })
      expect(jet.outsideSeconds, mapId).toBeUndefined()
      jet.position.y = 20_001
      expect(leftBy(jet), mapId).toBe('ceiling')
    }
    for (const [mapId, ceiling] of [['alpine-island', 8000], ['crimson-canyon', 3000]] as const) {
      const runtime = start(matchSessionConfig(buildMatchConfig({ ...defaultSettings, pveSetup: { ...defaultSettings.pveSetup, mapId } }), mapId, 'arcade'))
      expect(flightEdge(live(runtime).aircraft[0], { x: 0, y: ceiling, z: 0 }), mapId).toBe(0)
    }
  })
  it('holds on every map with an edge, at full speed the whole way out', () => {
    for (const [mapId, edge] of [['mountains', 8000], ['alpine-island', 16_000], ['crimson-canyon', 5000], ['alps', 18_000], ['falls', 19_500]] as const) {
      const runtime = start({ ...base, mapId }), jet = send(runtime, { x: edge + 1, y: 6000, z: 0 }, 550)
      fly(runtime, 9.5)
      expect(jet.alive, mapId).toBe(true)
      expect(Object.values(jet.position).every(Number.isFinite), mapId).toBe(true)
      fly(runtime, 1)
      expect(jet.stopReason, mapId).toBe('boundary')
    }
  })
  it('in a match gives the player the same time, and a bot none', () => {
    const config = matchSessionConfig(buildMatchConfig({ ...defaultSettings, pveSetup: { ...defaultSettings.pveSetup, mapId: 'alpine-island' } }), 'alpine-island', 'arcade')
    const runtime = start(config)
    send(runtime, { x: 16_001, y: 3000, z: 0 }); send(runtime, { x: 16_001, y: 3000, z: 500 }, 230, 1)
    fly(runtime, 1)
    const [player, bot] = live(runtime).aircraft
    expect(player.alive).toBe(true)
    expect(bot).toMatchObject({ alive: false, stopReason: 'boundary' })
  })
})
