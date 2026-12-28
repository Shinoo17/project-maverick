import { Quaternion, Vector3 } from 'three'
import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { installAlps } from '../src/content/maps/alpsWorld'
import { installFalls } from '../src/content/maps/fallsWorld'
import { aimAtDrone } from './aim'
import { getAircraft } from '../src/content/aircraft'
import type { SessionConfig } from '../src/content/schemas'
import { validateSession } from '../src/content/validate'
import { missileStations } from '../src/content/weapons'
import { AIRCRAFT_HP } from '../src/game/combat/damage'
import { getMap, flightMapIds } from '../src/content/maps'
import { flightEdge } from '../src/game/flight/flightEdge'
import { copyPlayerStatus, defaultPlayerStatus, regenRules, type PlayerStatus } from '../src/game/playground/playerStatus'
import { runFlightReplay } from '../src/game/playground/replay'
import { neutralCommand, type PilotCommand } from '../src/game/runtime/commands'
import type { GameEvent } from '../src/game/runtime/events'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import type { WorldState } from '../src/game/state/WorldState'
import { groundIsland } from './alpineIsland'

beforeAll(async () => {
  await groundIsland()
  await installAlps(new Uint8Array(await readFile('public/alps/terrain.bin')))
  await installFalls(new Uint8Array(await readFile('public/falls/terrain.bin')))
})

const base: SessionConfig = { mode: 'playground', mapId: 'flat-range', aircraftIds: ['f22'] }
const status = (patch: Partial<Omit<PlayerStatus, 'regen'>> & { regen?: Partial<PlayerStatus['regen']> }): PlayerStatus =>
  ({ ...defaultPlayerStatus, ...patch, regen: { ...defaultPlayerStatus.regen, ...patch.regen } })
type Script = (tick: number, id: string) => PilotCommand
const live = (runtime: GameRuntime) => (runtime as unknown as { world: WorldState }).world
function start(config: Partial<SessionConfig> = {}) { const runtime = new GameRuntime({ ...base, ...config }); runtime.start(); return runtime }
function fly(runtime: GameRuntime, seconds: number, script: Script = neutralCommand) {
  const events: GameEvent[] = []
  for (let tick = 0; tick < Math.round(seconds * 60); tick++) { runtime.advance(1 / 60, script); events.push(...runtime.drainEvents()) }
  return events
}
const trigger: Script = (tick, id) => ({ ...neutralCommand(tick, id), gunHeld: true })
const stations = missileStations(getAircraft('f22')).map(row => row.station)
const countOf = (runtime: GameRuntime, stationId: string) => runtime.snapshot().aircraft[0].stores.find(store => store.stationId === stationId)!.count

describe('player status: session', () => {
  it('is Playground only, and an ordinary status leaves the session as it was', () => {
    expect(() => validateSession({ ...base, playerStatus: status({ immortal: true }) })).not.toThrow()
    expect(() => validateSession({ ...base, mode: 'offline', playerStatus: status({}) })).toThrow('session.playerStatus')
    expect(() => validateSession({ ...base, playerStatus: { immortal: true } as unknown as PlayerStatus })).toThrow('session.playerStatus')
    const plain = start(), ordinary = start({ playerStatus: copyPlayerStatus(defaultPlayerStatus) })
    fly(plain, 1, trigger); fly(ordinary, 1, trigger)
    expect(ordinary.snapshot()).toEqual(plain.snapshot())
    expect(ordinary.exportReplay().config).toEqual(plain.exportReplay().config)
  })
  it('changes in mid-flight without a restart, stays on through a reset, and can be cleared', () => {
    const runtime = start()
    fly(runtime, 1)
    runtime.setPlayerStatus(status({ immortal: true }))
    expect(runtime.snapshot().tick).toBe(60)
    runtime.reset()
    expect(runtime.exportReplay().config.playerStatus?.immortal).toBe(true)
    runtime.setPlayerStatus(status({}))
    expect(runtime.exportReplay().config.playerStatus).toBeUndefined()
    expect(runtime.snapshot().playerCare).toBeUndefined()
  })
  it('replays a flight flown on one status, and refuses one that changed it in mid-flight', () => {
    const runtime = start({ playerStatus: status({ unlimited: true, regen: { hp: true } }) })
    fly(runtime, 3, trigger)
    expect(runFlightReplay(runtime.exportReplay())).toEqual(runtime.snapshot())
    runtime.setPlayerStatus(status({}))
    expect(() => runFlightReplay(runtime.exportReplay())).toThrow('Unsupported')
  })
})

describe('player status: immortal', () => {
  // The bot shoots a player flying straight.
  const attacked = (playerStatus: PlayerStatus) => {
    const runtime = start({ targetDrone: 'bot', bot: { difficulty: 'hard', loadout: 'full' }, playerStatus })
    return { runtime, events: fly(runtime, 30) }
  }
  it('takes no damage from the bot that hurts an ordinary player', () => {
    const hurt = (events: GameEvent[]) => events.filter(event => event.type === 'damage-applied' && event.targetId === 'aircraft-1')
    expect(hurt(attacked(status({})).events).length).toBeGreaterThan(0)
    const immortal = attacked(status({ immortal: true }))
    expect(hurt(immortal.events)).toEqual([])
    expect(immortal.runtime.snapshot().aircraft[0]).toMatchObject({ hp: AIRCRAFT_HP, alive: true })
  })
  it('still shoots the drone down', () => {
    const gunner = start({ targetDrone: true, playerStatus: status({ immortal: true }) })
    expect(fly(gunner, 8, aimAtDrone(gunner)).some(event => event.type === 'aircraft-destroyed' && event.entityId === 'drone-1')).toBe(true)
  })
  const dive = (config: Partial<SessionConfig>, seconds = 3) => {
    const runtime = start(config)
    Object.assign(live(runtime).aircraft[0], { position: { x: 0, y: 40, z: 0 }, velocity: { x: 60, y: -150, z: 0 } })
    return { events: fly(runtime, seconds), player: runtime.snapshot().aircraft[0] }
  }
  it('slides along the ground where an ordinary player dies, on every flight core', () => {
    for (const flightCore of ['legacy', 'new', 'arcade'] as const) {
      expect(dive({ flightCore }).player.alive, flightCore).toBe(false)
      const { events, player } = dive({ flightCore, playerStatus: status({ immortal: true }) }, 1)
      expect(events.some(event => event.type === 'player-sliding'), flightCore).toBe(true)
      expect(events.some(event => event.type === 'aircraft-destroyed'), flightCore).toBe(false)
      expect(player, flightCore).toMatchObject({ alive: true, hp: AIRCRAFT_HP })
      expect(player.stopReason, flightCore).toBeUndefined()
    }
  })
  it('stays smooth on the surface: no bounce, no jump, the nose eased level, and a pull flies it away', () => {
    const runtime = start({ mapId: 'mountains', flightCore: 'arcade', playerStatus: status({ immortal: true }) })
    const player = live(runtime).aircraft[0], dive = -35 * Math.PI / 180
    player.position = { x: 0, y: 60, z: 0 }
    player.orientation = { x: 0, y: 0, z: Math.sin(dive / 2), w: Math.cos(dive / 2) }
    player.velocity = { x: 230 * Math.cos(dive), y: 230 * Math.sin(dive), z: 0 }
    delete player.arcadeFlight
    const pitch = () => { const { x, y, z, w } = player.orientation; return Math.asin(2 * (x * y + w * z)) * 180 / Math.PI }
    while (!fly(runtime, 1 / 60).some(event => event.type === 'player-sliding'));
    let last = pitch(), low = Infinity, high = -Infinity
    for (let tick = 0; tick < 180; tick++) {
      // Held nose-down the whole way, as a pilot still pushing into the ground.
      fly(runtime, 1 / 60, (at, id) => ({ ...neutralCommand(at, id), pitch: -0.5 }))
      expect(Math.abs(pitch() - last)).toBeLessThan(8)
      last = pitch(); low = Math.min(low, player.position.y); high = Math.max(high, player.position.y)
    }
    expect(high - low).toBeLessThan(0.5)
    expect(last).toBeGreaterThan(-8)
    expect(Math.hypot(player.velocity.x, player.velocity.z)).toBeGreaterThan(85)
    fly(runtime, 2, (at, id) => ({ ...neutralCommand(at, id), pitch: 1, speedAdjust: 1 }))
    expect(player.position.y).toBeGreaterThan(high + 20)
  })
  it('still ends the flight after too long outside the zone', () => {
    const runtime = start({ mapId: 'alpine-island', flightCore: 'arcade', playerStatus: status({ immortal: true }) })
    Object.assign(live(runtime).aircraft[0].position, { x: 15_990, y: 2_000, z: 0 })
    Object.assign(live(runtime).aircraft[0], { velocity: { x: 230, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } })
    delete live(runtime).aircraft[0].arcadeFlight
    fly(runtime, 11)
    expect(runtime.snapshot().aircraft[0].stopReason).toBe('boundary')
  })
  // Dives at every map from all over it, turned back into the ground every 2 s, so the jet strikes
  // slopes, walls, roofs and water again and again. It must live, stay finite and out of the ground, and never hang in one place.
  it.each(flightMapIds)('survives crash after crash on %s, and never gets stuck', mapId => {
    expect(getMap(mapId)).toBeDefined()
    let slides = 0
    for (let run = 0; run < 24; run++) {
      const runtime = start({ mapId, flightCore: 'arcade', playerStatus: status({ immortal: true }) })
      const angle = run * 2.399963, reach = 300 + run * 180, player = live(runtime).aircraft[0]
      Object.assign(player.position, { x: Math.cos(angle) * reach, y: mapId === 'alps' ? 4500 : mapId === 'falls' ? 3200 : 2400, z: Math.sin(angle) * reach })
      const point = (second: number) => {
        const turn = run * 1.7 + second * 0.9, dive = -(0.3 + (run + second) % 5 * 0.25)
        const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), dive))
        const v = new Vector3(260, 0, 0).applyQuaternion(q)
        player.orientation = { x: q.x, y: q.y, z: q.z, w: q.w }; player.velocity = { x: v.x, y: v.y, z: v.z }
        delete player.arcadeFlight
      }
      let last = { ...player.position }
      for (let second = 0; second < 30; second++) {
        if (second < 12 || second % 2 === 0) point(second < 12 ? 0 : second)
        slides += fly(runtime, 1, (tick, id) => ({ ...neutralCommand(tick, id), roll: Math.sin(run + second) * 0.4, speedAdjust: 1 })).filter(event => event.type === 'player-sliding').length
        const now = live(runtime).aircraft[0]
        if (now.stopReason === 'boundary' || flightEdge(now) < 300) break
        expect(now.alive, `run ${run}, second ${second}`).toBe(true)
        expect(Number.isFinite(now.position.x + now.position.y + now.position.z + now.velocity.x)).toBe(true)
        expect(now.position.y).toBeGreaterThan(-0.01)
        expect(Math.hypot(now.position.x - last.x, now.position.y - last.y, now.position.z - last.z), `run ${run}, second ${second}`).toBeGreaterThan(5)
        last = { ...now.position }
      }
    }
    expect(slides).toBeGreaterThan(100)
  })
})

describe('player status: refill', () => {
  it('fills only what was asked for, and marks the flight as not replayable', () => {
    const runtime = start()
    fly(runtime, 0.5)
    const spend = () => { const player = live(runtime).aircraft[0]; player.hp = 30; player.gun.heat = 1; player.gun.overheated = true; player.stores.forEach(store => { store.count = 0 }) }
    const read = () => { const player = runtime.snapshot().aircraft[0]; return [player.hp === AIRCRAFT_HP, player.gun.heat === 0 && !player.gun.overheated, stations.every(station => countOf(runtime, station.id) === station.capacity)] }
    spend(); runtime.refill('hp'); expect(read()).toEqual([true, false, false])
    spend(); runtime.refill('gun'); expect(read()).toEqual([false, true, false])
    spend(); runtime.refill('missiles'); expect(read()).toEqual([false, false, true])
    expect(() => runFlightReplay(runtime.exportReplay())).toThrow('Unsupported')
  })
  it('gives flares back one burst at a time, or all at once', () => {
    const full = getAircraft('f22').countermeasures.bursts
    const runtime = start({ playerStatus: status({ unlimited: true, regen: { flares: true } }) })
    live(runtime).aircraft[0].countermeasures.bursts = 0
    fly(runtime, regenRules.flareSeconds - 0.1)
    expect(runtime.snapshot().aircraft[0].countermeasures.bursts).toBe(0)
    fly(runtime, 0.2)
    expect(runtime.snapshot().aircraft[0].countermeasures.bursts).toBe(1)
    runtime.refill('flares')
    fly(runtime, regenRules.flareSeconds + 1)
    expect(runtime.snapshot().aircraft[0].countermeasures.bursts).toBe(full)
  })
  it('does nothing for a jet already lost', () => {
    const runtime = start()
    Object.assign(live(runtime).aircraft[0], { hp: 0, alive: false, stopReason: 'weapon' })
    runtime.refill('hp')
    expect(runtime.snapshot().aircraft[0]).toMatchObject({ hp: 0, alive: false })
  })
})

describe('player status: regeneration', () => {
  it('gives HP back after a quiet spell, up to full', () => {
    const runtime = start({ playerStatus: status({ regen: { hp: true } }) })
    live(runtime).aircraft[0].hp = 50
    fly(runtime, regenRules.hpDelay - 0.1)
    expect(runtime.snapshot().aircraft[0].hp).toBe(50)
    fly(runtime, 1.1)
    expect(runtime.snapshot().aircraft[0].hp).toBeCloseTo(50 + regenRules.hpPerSecond, 0)
    fly(runtime, 6)
    expect(runtime.snapshot().aircraft[0].hp).toBe(AIRCRAFT_HP)
  })
  it('cools the gun faster', () => {
    const heatAfter = (playerStatus: PlayerStatus) => {
      const runtime = start({ playerStatus })
      live(runtime).aircraft[0].gun.heat = 0.7
      fly(runtime, 0.2)
      return 0.7 - runtime.snapshot().aircraft[0].gun.heat
    }
    expect(heatAfter(status({ regen: { gun: true } }))).toBeCloseTo(heatAfter(status({})) * regenRules.gunCooling, 6)
  })
  it('reloads each missile station one at a time, never past its capacity', () => {
    const runtime = start({ playerStatus: status({ regen: { missiles: true } }) })
    const [first, second] = stations
    for (const store of live(runtime).aircraft[0].stores) if (store.stationId === first.id) store.count = first.capacity - 1; else if (store.stationId === second.id) store.count = 0
    fly(runtime, regenRules.missileSeconds - 0.1)
    expect([countOf(runtime, first.id), countOf(runtime, second.id)]).toEqual([first.capacity - 1, 0])
    fly(runtime, 0.2)
    expect([countOf(runtime, first.id), countOf(runtime, second.id)]).toEqual([first.capacity, 1])
    fly(runtime, regenRules.missileSeconds)
    expect([countOf(runtime, first.id), countOf(runtime, second.id)]).toEqual([first.capacity, 2])
  })
})

describe('player status: unlimited', () => {
  it('fires past the overheat, and clears heat already built up', () => {
    const normal = start(), unlimited = start({ playerStatus: status({ unlimited: true }) })
    live(unlimited).aircraft[0].gun.heat = 1; live(unlimited).aircraft[0].gun.overheated = true
    fly(normal, 5, trigger); fly(unlimited, 5, trigger)
    expect(normal.snapshot().aircraft[0].gun.overheated).toBe(true)
    expect(unlimited.snapshot().aircraft[0].gun).toMatchObject({ heat: 0, overheated: false })
    expect(unlimited.snapshot().aircraft[0].gun.shots).toBeGreaterThan(normal.snapshot().aircraft[0].gun.shots)
  })
  it('launches more missiles than the station holds, from each hardpoint in turn, and refills an empty one', () => {
    const runtime = start({ targetDrone: 'circle', playerStatus: status({ unlimited: true }) })
    live(runtime).aircraft[0].stores.forEach(store => { store.count = 0 })
    // The drone is held in front of the nose, so the seeker keeps its lock.
    let id = 1
    const launches: Extract<GameEvent, { type: 'missile-launched' }>[] = []
    for (let tick = 0; tick < 40 * 60 && launches.length <= stations[0].capacity; tick++) {
      const { aircraft: [player, drone] } = live(runtime)
      drone.hp = AIRCRAFT_HP; drone.control = 'hold'; delete drone.path
      drone.position = { x: player.position.x + 1000, y: player.position.y, z: player.position.z }
      drone.velocity = { ...player.velocity }
      for (const event of fly(runtime, 1 / 60, (at, entity) => ({ ...neutralCommand(at, entity), actions: [{ id: id++, type: 'fire-missile' }] })))
        if (event.type === 'missile-launched') launches.push(event)
    }
    expect(launches.length).toBeGreaterThan(stations[0].capacity)
    expect(countOf(runtime, stations[0].id)).toBe(stations[0].capacity)
    const points = new Set(launches.map(event => JSON.stringify(event.hardpoint)))
    expect(points.size).toBe(new Set(stations[0].launch!.points.map(point => JSON.stringify({ x: point[0], y: point[1], z: point[2] }))).size)
  })
})
