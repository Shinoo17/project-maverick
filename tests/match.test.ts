/*
Match loop M0 (docs/game-design/23-match-loop.md): the match core with no UI. Unit tests drive
match.ts directly; the runtime tests fly real matches on the flat range with the arcade core,
the player's slot flown by a combat bot so nothing needs a person.
*/
import { describe, expect, it } from 'vitest'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import type { SessionConfig } from '../src/content/schemas'
import type { GameEvent } from '../src/game/runtime/events'
import type { WorldState } from '../src/game/state/WorldState'
import { neutralCommand, type PilotCommand } from '../src/game/runtime/commands'
import { botCommand, createBotState, createBotSteering } from '../src/game/bot/botPilot'
import { matchRules, type MatchConfig, type MatchSlot } from '../src/game/match/config'
import { createMatch, FEED_LENGTH, dueRespawns, isProtected, mayFire, recordDeaths, recordHits, respawned, secondsLeft, stepPhase, ticksOf } from '../src/game/match/match'
import { flatRange } from '../src/content/maps/flatRange'
import { maps } from '../src/content/maps'
import { teamSizeRange } from '../src/content/pve/modes'
import { rwrPicture } from '../src/game/combat/rwr'
import { matchSpawn, respawnPose, type SpawnPose } from '../src/game/match/spawns'
import { createArcadeFlight } from '../src/game/arcadeCore/step'
import { Quaternion, Vector3 } from 'three'
import { buildMatchConfig, matchSessionConfig } from '../src/features/flight/matchSession'
import { defaultPveSetup, parsePveSetup } from '../src/platform/storage'
import { matchRecord, parseMatchHistory } from '../src/features/flight/matchHistory'

const pilot: MatchSlot = { team: 'ally', aircraftId: 'f22', control: 'pilot', callsign: 'VIPER 1-1' }
const bot = (team: MatchSlot['team'], aircraftId = 'su57', callsign = 'BOT-1'): MatchSlot => ({ team, aircraftId, control: 'bot', callsign, difficulty: 'hard' })
function matchConfig(patch: Partial<MatchConfig> = {}): MatchConfig {
  return { gameMode: 'tdm', timeLimitSeconds: 300, scoreLimit: 10, weapons: 'full', roster: [pilot, bot('enemy')], ...patch }
}
function session(match: MatchConfig = matchConfig()): SessionConfig {
  return { mode: 'offline', mapId: 'flat-range', flightCore: 'arcade', aircraftIds: match.roster.map(slot => slot.aircraftId), match }
}
/** Reaches into the runtime's live world, to set up a moment the test needs. */
const live = (runtime: GameRuntime) => (runtime as unknown as { world: WorldState }).world

type Pilot = (world: WorldState, tick: number, id: string) => PilotCommand
/** The player's slot flown by a combat bot. */
function asBot(seed = 7): Pilot {
  const mind = createBotState(seed, 'hard', 'full'), steering = createBotSteering()
  return (world, tick) => botCommand(mind, steering, world.aircraft[0], world.aircraft, tick, 0, world.missiles)
}
/** Runs `ticks` world ticks, collecting events. */
function fly(runtime: GameRuntime, ticks: number, pilotFn: Pilot = (_, tick, id) => neutralCommand(tick, id)) {
  const events: GameEvent[] = []
  for (let i = 0; i < ticks; i++) {
    const world = live(runtime)
    runtime.advance(1 / 60, (tick, id) => pilotFn(world, tick, id))
    events.push(...runtime.drainEvents())
  }
  return events
}

describe('match rules (match.ts)', () => {
  it('counts down 3 s, then plays; time left holds during the countdown', () => {
    const match = createMatch(matchConfig({ timeLimitSeconds: 60 }))
    expect(match.phase).toBe('countdown')
    expect(secondsLeft(match, 0)).toBeCloseTo(60)
    expect(stepPhase(match, ticksOf(matchRules.countdownSeconds) - 1)).toEqual([])
    expect(stepPhase(match, ticksOf(matchRules.countdownSeconds))).toEqual([{ type: 'match-phase', phase: 'playing' }])
    expect(secondsLeft(match, match.startTick + 60)).toBeCloseTo(59)
  })

  it('ends at the score limit; two kills in one tick both count, and equal final scores are a draw', () => {
    const match = createMatch(matchConfig({ scoreLimit: 1 }))
    match.phase = 'playing'
    const changes = recordDeaths(match, [
      { entityId: 'aircraft-1', sourceId: 'aircraft-2', weaponId: 'm61a2', cause: 'weapon' },
      { entityId: 'aircraft-2', sourceId: 'aircraft-1', weaponId: 'm61a2', cause: 'weapon' },
    ], 500)
    expect(match.score).toEqual({ ally: 1, enemy: 1 })
    expect(match.pilots['aircraft-1']).toMatchObject({ kills: 1, deaths: 1 })
    expect(match.result).toEqual({ winner: null, reason: 'score', tick: 500 })
    expect(changes.at(-1)).toEqual({ type: 'match-ended', winner: null, reason: 'score' })
  })

  it('a crash within 8 s of an enemy hit is that enemy\'s kill; later, or with no hit, nobody scores', () => {
    const match = createMatch(matchConfig())
    match.phase = 'playing'
    recordHits(match, [{ targetId: 'aircraft-1', sourceId: 'aircraft-2' }], 1000)
    recordDeaths(match, [{ entityId: 'aircraft-1', sourceId: null, weaponId: null, cause: 'terrain' }], 1000 + ticksOf(8))
    expect(match.score.enemy).toBe(1)
    recordHits(match, [{ targetId: 'aircraft-1', sourceId: 'aircraft-2' }], 2000)
    recordDeaths(match, [{ entityId: 'aircraft-1', sourceId: null, weaponId: null, cause: 'terrain' }], 2001 + ticksOf(8))
    recordDeaths(match, [{ entityId: 'aircraft-2', sourceId: null, weaponId: null, cause: 'boundary' }], 3000)
    expect(match.score).toEqual({ ally: 0, enemy: 1 })
    expect(match.pilots['aircraft-1'].deaths).toBe(2)
    expect(match.pilots['aircraft-2'].deaths).toBe(1)
  })

  it('keeps a kill feed of the newest scored deaths: the weapon for a shoot-down, none for a crash', () => {
    const match = createMatch(matchConfig({ scoreLimit: 99 }))
    match.phase = 'playing'
    recordHits(match, [{ targetId: 'aircraft-1', sourceId: 'aircraft-2' }], 10)
    recordDeaths(match, [{ entityId: 'aircraft-1', sourceId: null, weaponId: null, cause: 'terrain' }], 20)
    expect(match.feed).toEqual([{ tick: 20, victimId: 'aircraft-1', killerId: 'aircraft-2', weaponId: null, cause: 'terrain' }])
    for (let tick = 30; tick < 30 + FEED_LENGTH; tick++) recordDeaths(match, [{ entityId: 'aircraft-2', sourceId: 'aircraft-1', weaponId: 'aim9', cause: 'weapon' }], tick)
    expect(match.feed).toHaveLength(FEED_LENGTH)
    expect(match.feed[0]).toEqual({ tick: 30, victimId: 'aircraft-2', killerId: 'aircraft-1', weaponId: 'aim9', cause: 'weapon' })
  })

  it('time up: higher score wins, equal is a draw; a limit reached the same tick reads as score', () => {
    const tied = createMatch(matchConfig({ timeLimitSeconds: 10 }))
    tied.phase = 'playing'
    expect(stepPhase(tied, tied.endTick)).toContainEqual({ type: 'match-ended', winner: null, reason: 'time' })
    const ahead = createMatch(matchConfig({ timeLimitSeconds: 10 }))
    ahead.phase = 'playing'; ahead.score.enemy = 2
    stepPhase(ahead, ahead.endTick)
    expect(ahead.result).toMatchObject({ winner: 'enemy', reason: 'time' })
    const lastTick = createMatch(matchConfig({ timeLimitSeconds: 10, scoreLimit: 1 }))
    lastTick.phase = 'playing'
    recordDeaths(lastTick, [{ entityId: 'aircraft-2', sourceId: 'aircraft-1', weaponId: 'm61a2', cause: 'weapon' }], lastTick.endTick - 1)
    expect(lastTick.result).toMatchObject({ winner: 'ally', reason: 'score' })
    expect(stepPhase(lastTick, lastTick.endTick)).toEqual([])
  })

  it('respawns 6 s after a death with 2 s protection; a fire press ends it only after 0.5 s; none after the end', () => {
    const match = createMatch(matchConfig())
    match.phase = 'playing'
    recordDeaths(match, [{ entityId: 'aircraft-1', sourceId: 'aircraft-2', weaponId: 'm61a2', cause: 'weapon' }], 100)
    expect(dueRespawns(match, 100 + ticksOf(6) - 1)).toEqual([])
    expect(dueRespawns(match, 100 + ticksOf(6))).toEqual(['aircraft-1'])
    const at = 100 + ticksOf(6)
    respawned(match, 'aircraft-1', at)
    expect(match.pilots['aircraft-1'].life).toBe(2)
    expect(isProtected(match, 'aircraft-1', at + ticksOf(2) - 1)).toBe(true)
    expect(isProtected(match, 'aircraft-1', at + ticksOf(2))).toBe(false)
    expect(mayFire(match, 'aircraft-1', at + 10, true)).toBe(false)
    expect(isProtected(match, 'aircraft-1', at + 11)).toBe(true)
    expect(mayFire(match, 'aircraft-1', at + ticksOf(0.5), false)).toBe(false)
    expect(mayFire(match, 'aircraft-1', at + ticksOf(0.5), true)).toBe(true)
    expect(isProtected(match, 'aircraft-1', at + ticksOf(0.5) + 1)).toBe(false)
    recordDeaths(match, [{ entityId: 'aircraft-2', sourceId: null, weaponId: null, cause: 'terrain' }], 900)
    match.phase = 'ended'
    expect(dueRespawns(match, 2000)).toEqual([])
    expect(mayFire(match, 'aircraft-1', 2000, true)).toBe(false)
  })
})

describe('match session (GameRuntime)', () => {
  it('validates: Offline only, player first, both teams, aircraftIds match the roster', () => {
    expect(() => new GameRuntime(session())).not.toThrow()
    expect(() => new GameRuntime({ ...session(), mode: 'playground' })).toThrow(/Offline only/)
    expect(() => new GameRuntime(session(matchConfig({ roster: [bot('enemy'), pilot] })))).toThrow(/first slot/)
    expect(() => new GameRuntime(session(matchConfig({ roster: [pilot, bot('ally')] })))).toThrow(/both teams/)
    expect(() => new GameRuntime({ ...session(), aircraftIds: ['f22', 'f22'] })).toThrow(/in order/)
    expect(() => new GameRuntime({ ...session(), targetDrone: 'bot' })).toThrow()
  })

  it('places each team on its spawn points facing the centre; guns-only empties missile stations', () => {
    const world = new GameRuntime(session(matchConfig({ weapons: 'guns', roster: [pilot, bot('ally', 'su57', 'ALLY-1'), bot('enemy'), bot('enemy', 'f22', 'BOT-2')] }))).snapshot()
    expect(world.aircraft.map(entity => [entity.id, entity.team, entity.control])).toEqual([
      ['aircraft-1', 'ally', 'pilot'], ['aircraft-2', 'ally', 'bot'], ['aircraft-3', 'enemy', 'bot'], ['aircraft-4', 'enemy', 'bot'],
    ])
    const spawns = flatRange.match!.spawns
    expect(world.aircraft[0].position).toEqual(spawns.ally[0])
    expect(world.aircraft[1].position).toEqual(spawns.ally[1])
    expect(world.aircraft[3].position).toEqual(spawns.enemy[1])
    // The enemy at z = +3 km faces -z, toward the centre.
    expect(world.aircraft[2].velocity.z).toBeLessThan(0)
    expect(Math.abs(world.aircraft[2].velocity.x)).toBeLessThan(1e-6)
    expect(world.aircraft[2].bot?.loadout).toBe('gun')
    for (const entity of world.aircraft) expect(entity.stores.filter(store => store.weaponId !== entity.gun.weaponId && store.count > 0)).toEqual([])
    expect(world.match).toMatchObject({ phase: 'countdown', score: { ally: 0, enemy: 0 } })
    expect(world.practice.course).toBeNull()
  })

  it('holds fire through the countdown and opens it when play starts', () => {
    const runtime = new GameRuntime(session())
    runtime.start()
    const trigger: Pilot = (_, tick, id) => ({ ...neutralCommand(tick, id), gunHeld: true })
    const events = fly(runtime, ticksOf(matchRules.countdownSeconds), trigger)
    expect(live(runtime).aircraft[0].gun.shots).toBe(0)
    expect(events.filter(event => event.type === 'weapon-fired')).toEqual([])
    const next = fly(runtime, 2, trigger)
    expect(next).toContainEqual(expect.objectContaining({ type: 'match-phase', phase: 'playing' }))
    expect(live(runtime).aircraft[0].gun.shots).toBeGreaterThan(0)
  })

  it('does no damage to a teammate its rounds hit', () => {
    const runtime = new GameRuntime(session(matchConfig({ roster: [pilot, bot('ally', 'su57', 'ALLY-1'), bot('enemy')] })))
    runtime.start()
    fly(runtime, ticksOf(matchRules.countdownSeconds) + 1)
    const world = live(runtime)
    // Hold the teammate still 300 m dead ahead of the player, along its flight path.
    const [player, ally] = world.aircraft
    ally.control = 'hold'
    ally.orientation = { ...player.orientation }
    const nose = { ...player.velocity }, speed = Math.hypot(nose.x, nose.y, nose.z)
    ally.position = { x: player.position.x + nose.x / speed * 300, y: player.position.y + nose.y / speed * 300, z: player.position.z + nose.z / speed * 300 }
    runtime.drainHits()
    const events = fly(runtime, 90, (_, tick, id) => ({ ...neutralCommand(tick, id), gunHeld: true }))
    expect(runtime.drainHits().filter(hit => hit.hit.kind === 'aircraft' && hit.hit.entityId === 'aircraft-2').length).toBeGreaterThan(0)
    expect(events.filter(event => event.type === 'damage-applied' && event.targetId === 'aircraft-2')).toEqual([])
    expect(live(runtime).aircraft[1].hp).toBe(100)
  })

  it('an enemy under spawn protection, or any aircraft after the end, takes hits but no damage', () => {
    const runtime = new GameRuntime(session())
    runtime.start()
    fly(runtime, ticksOf(matchRules.countdownSeconds) + 1)
    const world = live(runtime)
    const enemy = world.aircraft[1]
    enemy.control = 'hold'
    /** Holds the enemy still on the player's gun line, 200 m out (the gun points 0.5° above the nose). */
    const parkAhead = () => {
      const player = world.aircraft[0], o = player.orientation
      const nose = new Vector3(1, 0, 0).applyQuaternion(new Quaternion(o.x, o.y, o.z, o.w))
      enemy.orientation = { ...o }
      enemy.position = { x: player.position.x + nose.x * 200, y: player.position.y + nose.y * 200 + 1.7, z: player.position.z + nose.z * 200 }
    }
    const trigger: Pilot = (_, tick, id) => ({ ...neutralCommand(tick, id), gunHeld: true })
    const burst = () => {
      parkAhead(); runtime.drainHits()
      const events = fly(runtime, 30, trigger)
      const hits = runtime.drainHits().filter(hit => hit.hit.kind === 'aircraft' && hit.hit.entityId === 'aircraft-2').length
      return { hits, damage: events.filter(event => event.type === 'damage-applied' && event.targetId === 'aircraft-2').length }
    }
    // Freshly spawned and protected: hit, unharmed.
    Object.assign(world.match!.pilots['aircraft-2'], { spawnTick: world.tick, protectedUntil: world.tick + ticksOf(matchRules.protectionSeconds) })
    const shielded = burst()
    expect(shielded.hits).toBeGreaterThan(0)
    expect(shielded.damage).toBe(0)
    // Protection over: the same stream now hurts.
    world.match!.pilots['aircraft-2'].protectedUntil = world.tick
    expect(burst().damage).toBeGreaterThan(0)
    // After the end nothing hurts, rounds already in the air included: fire 8 ticks while playing
    // (a round needs about 12 to fly 200 m), then end the match while they are still on the way.
    world.match!.phase = 'playing'
    world.aircraft[1].hp = 100
    parkAhead(); runtime.drainHits()
    fly(runtime, 8, trigger)
    world.match!.phase = 'ended'
    const late = fly(runtime, 30, trigger)
    expect(runtime.drainHits().filter(hit => hit.hit.kind === 'aircraft' && hit.hit.entityId === 'aircraft-2').length).toBeGreaterThan(0)
    expect(late.filter(event => event.type === 'damage-applied')).toEqual([])
    expect(live(runtime).aircraft[1].alive).toBe(true)
  })

  it('two teammates respawning in the same tick take different points', () => {
    const runtime = new GameRuntime(session(matchConfig({ roster: [pilot, bot('ally', 'su57', 'ALLY-1'), bot('enemy')] })))
    runtime.start()
    fly(runtime, ticksOf(matchRules.countdownSeconds) + 1)
    const world = live(runtime)
    for (const index of [0, 1]) {
      const entity = world.aircraft[index]
      entity.position.y = 3.5; entity.velocity.y = -80
      entity.arcadeFlight = createArcadeFlight(entity)
    }
    const events = fly(runtime, ticksOf(matchRules.respawnSeconds) + 5)
    expect(events.filter(event => event.type === 'pilot-respawned')).toHaveLength(2)
    const [a, b] = live(runtime).aircraft
    expect(Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z)).toBeGreaterThan(1000)
  })

  it('a respawn keeps the nearest enemy off the nose, and avoids a point an enemy nose covers', () => {
    const runtime = new GameRuntime(session())
    const world = live(runtime)
    const enemy = world.aircraft[1]
    const map = flatRange.match!
    const nose = (pose: SpawnPose) => new Vector3(1, 0, 0).applyQuaternion(new Quaternion(pose.orientation.x, pose.orientation.y, pose.orientation.z, pose.orientation.w))
    const offNose = (pose: SpawnPose) => nose(pose).angleTo(new Vector3(enemy.position.x - pose.position.x, 0, enemy.position.z - pose.position.z)) * 180 / Math.PI
    // The enemy at the centre, nose pointing away (north-east, at nothing): every ally point faces it head-on.
    Object.assign(enemy.position, { x: map.centre.x, y: 1500, z: map.centre.z })
    enemy.orientation = { x: 0, y: Math.sin(-Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) }
    const away = respawnPose(map, 'ally', world.aircraft)
    expect(offNose(away)).toBeCloseTo(matchSpawn.offNoseDeg, 0)
    expect(nose(away).y).toBeCloseTo(0)
    // Out east on the ally line: from the farthest point the centre heading already keeps it off the nose, and stands.
    Object.assign(enemy.position, { x: map.centre.x + 6000, z: -3000 })
    const point = respawnPose(map, 'ally', world.aircraft)
    expect(offNose(point)).toBeGreaterThan(matchSpawn.offNoseDeg)
    const toCentre = new Vector3(map.centre.x - point.position.x, 0, map.centre.z - point.position.z).normalize()
    expect(nose(point).angleTo(toCentre)).toBeCloseTo(0)
    // An enemy 3.9 km from the farthest point (the east one), nose on it: the next point is taken instead.
    const east = map.spawns.ally[2]
    Object.assign(enemy.position, { x: -1700, y: 1500, z: 500 })
    const yaw = Math.atan2(-(east.z - enemy.position.z), east.x - enemy.position.x)
    enemy.orientation = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }
    const range = (p: { x: number; y: number; z: number }) => Math.hypot(p.x - enemy.position.x, p.y - enemy.position.y, p.z - enemy.position.z)
    expect(map.spawns.ally.every(p => range(p) <= range(east))).toBe(true)
    expect(respawnPose(map, 'ally', world.aircraft).position).not.toEqual(east)
    enemy.orientation = { x: 0, y: 0, z: 0, w: 1 } // nose along +x, off every point
    expect(respawnPose(map, 'ally', world.aircraft).position).toEqual(east)
  })

  it.each(['terrain', 'water'] as const)('a %s crash credits a recent enemy hit and respawns at the safest point after 6 s', cause => {
    const runtime = new GameRuntime(session())
    runtime.start()
    fly(runtime, ticksOf(matchRules.countdownSeconds) + 10)
    const world = live(runtime)
    world.match!.pilots['aircraft-1'].lastHit = { sourceId: 'aircraft-2', tick: world.tick - 60 }
    // Explicit dry land and offshore positions, independent of the changing spawn route.
    const player = world.aircraft[0]
    player.position = { x: cause === 'terrain' ? 0 : -30000, y: 4, z: 0 }; player.velocity.y = -50
    player.arcadeFlight = createArcadeFlight(player)
    const crash = fly(runtime, 3)
    expect(crash).toContainEqual(expect.objectContaining({ type: 'match-kill', victimId: 'aircraft-1', killerId: 'aircraft-2', cause }))
    expect(live(runtime).match!.score).toEqual({ ally: 0, enemy: 1 })
    const deadTick = crash.find(event => event.type === 'match-kill')!.tick
    const flown = live(runtime).tick - 1 - deadTick
    const wait = fly(runtime, ticksOf(matchRules.respawnSeconds) - 1 - flown)
    expect(wait.filter(event => event.type === 'pilot-respawned')).toEqual([])
    const back = fly(runtime, 1)
    expect(back).toContainEqual(expect.objectContaining({ type: 'pilot-respawned', entityId: 'aircraft-1', life: 2 }))
    expect(back[0].tick - deadTick).toBe(ticksOf(matchRules.respawnSeconds))
    const after = live(runtime)
    const fresh = after.aircraft[0], enemy = after.aircraft[1]
    expect(fresh).toMatchObject({ id: 'aircraft-1', alive: true, hp: 100, team: 'ally' })
    expect(fresh.gun.heat).toBe(0)
    expect(fresh.targeting.targetId === null || fresh.targeting.targetId === 'aircraft-2').toBe(true)
    // It came back at the ally point farthest from the enemy (it has flown one tick since).
    const range = (point: { x: number; y: number; z: number }) => Math.hypot(point.x - enemy.position.x, point.y - enemy.position.y, point.z - enemy.position.z)
    const safest = flatRange.match!.spawns.ally.reduce((best, point) => range(point) > range(best) ? point : best)
    expect(Math.hypot(fresh.position.x - safest.x, fresh.position.y - safest.y, fresh.position.z - safest.z)).toBeLessThan(10)
    expect(isProtected(after.match!, 'aircraft-1', after.tick)).toBe(true)
  })

  it('bot against bot plays to a result, and the same match replays to the same result', () => {
    const run = () => {
      const runtime = new GameRuntime(session(matchConfig({ timeLimitSeconds: 150, scoreLimit: 2 })))
      runtime.start()
      const events = fly(runtime, ticksOf(matchRules.countdownSeconds + 151), asBot())
      return { events, match: runtime.snapshot().match! }
    }
    const first = run()
    expect(first.match.phase).toBe('ended')
    const kills = first.events.filter(event => event.type === 'match-kill')
    const ended = first.events.filter(event => event.type === 'match-ended')
    expect(ended).toHaveLength(1)
    const { ally, enemy } = first.match.score
    expect(first.match.result!.winner).toBe(ally === enemy ? null : ally > enemy ? 'ally' : 'enemy')
    expect(first.match.pilots['aircraft-1'].deaths + first.match.pilots['aircraft-2'].deaths).toBe(kills.length)
    // Every death before the end flew again 6 s later.
    const respawns = first.events.filter(event => event.type === 'pilot-respawned')
    for (const event of respawns) {
      const death = kills.filter(kill => kill.type === 'match-kill' && kill.victimId === (event as { entityId: string }).entityId && kill.tick < event.tick).at(-1)!
      expect(event.tick - death.tick).toBe(ticksOf(matchRules.respawnSeconds))
    }
    // Each weapon kill names the weapon in its event and in the feed; the feed keeps the newest.
    for (const kill of kills) if (kill.type === 'match-kill') expect(kill.weaponId === null).toBe(kill.cause !== 'weapon')
    expect(first.match.feed.map(record => record.tick)).toEqual(kills.slice(-FEED_LENGTH).map(kill => kill.tick))
    const second = run()
    expect(second.match).toEqual(first.match)
    expect(second.events.map(event => [event.tick, event.type])).toEqual(first.events.map(event => [event.tick, event.type]))
    const causes = kills.map(kill => kill.type === 'match-kill' ? kill.cause : '').join(', ')
    console.info(`bot vs bot: ${first.match.result!.reason} ${ally}-${enemy} at ${(first.match.result!.tick / 60).toFixed(1)} s, deaths: ${causes}`)
  }, 120_000)

  it('2v2: nobody damages or locks a teammate', () => {
    const runtime = new GameRuntime(session(matchConfig({ timeLimitSeconds: 90, scoreLimit: 20, roster: [pilot, bot('ally', 'su57', 'ALLY-1'), bot('enemy'), bot('enemy', 'f22', 'BOT-2')] })))
    runtime.start()
    const teamOf = (id: string) => live(runtime).aircraft.find(entity => entity.id === id)!.team
    const pilotFn = asBot(11)
    let teammateLocks = 0
    const events: GameEvent[] = []
    for (let tick = 0; tick < ticksOf(90); tick++) {
      events.push(...fly(runtime, 1, pilotFn))
      for (const entity of live(runtime).aircraft) {
        const target = entity.targeting.targetId
        if (target && teamOf(target) === entity.team) teammateLocks++
      }
    }
    const damage = events.filter((event): event is Extract<GameEvent, { type: 'damage-applied' }> => event.type === 'damage-applied')
    expect(damage.length).toBeGreaterThan(0)
    expect(damage.filter(event => teamOf(event.targetId) === teamOf(event.sourceId!))).toEqual([])
    expect(teammateLocks).toBe(0)
    // No warning from a teammate's radar or missiles, for anyone.
    for (const entity of live(runtime).aircraft) {
      for (const threat of rwrPicture(entity, live(runtime))) {
        const source = threat.kind === 'aircraft' ? threat.sourceId : live(runtime).missiles.find(missile => `missile-${missile.id}` === threat.sourceId)?.ownerId
        if (source) expect(teamOf(source)).not.toBe(entity.team)
      }
    }
    const causes = events.filter(event => event.type === 'aircraft-destroyed').map(event => event.type === 'aircraft-destroyed' ? event.cause : '')
    console.info(`2v2: ${damage.length} hits, score ${JSON.stringify(live(runtime).match!.score)}, deaths: ${causes.join(', ')}`)
  }, 120_000)

  it('2v2 bots spread over both enemies rather than all chasing one, and the match replays the same', () => {
    const run = () => {
      const runtime = new GameRuntime(session(matchConfig({ timeLimitSeconds: 60, scoreLimit: 20, roster: [pilot, bot('ally', 'f22', 'ALLY-1'), bot('enemy'), bot('enemy', 'su57', 'BOT-2')] })))
      runtime.start()
      const pilotFn = asBot(5)
      let both = 0, seen = 0
      const events: GameEvent[] = []
      for (let tick = 0; tick < ticksOf(64); tick++) {
        events.push(...fly(runtime, 1, pilotFn))
        const [, , a, b] = live(runtime).aircraft
        if (a.alive && b.alive && a.bot?.contact && b.bot?.contact) { seen++; if (a.bot.contact.id === b.bot.contact.id) both++ }
      }
      return { match: runtime.snapshot().match!, events: events.map(event => [event.tick, event.type]), share: both / Math.max(1, seen) }
    }
    const first = run()
    expect(first.match.phase).toBe('ended')
    expect(first.share).toBeLessThan(0.7)
    const second = run()
    expect(second.match).toEqual(first.match)
    expect(second.events).toEqual(first.events)
    console.info(`2v2 spread: enemies on one target ${(first.share * 100).toFixed(0)}% of the time, score ${JSON.stringify(first.match.score)}`)
  }, 120_000)

  it('every match map has a spawn point per aircraft of the largest team, none within 500 m of another', () => {
    for (const map of maps.filter(entry => entry.match)) {
      for (const team of ['ally', 'enemy'] as const) {
        const points = map.match!.spawns[team]
        expect(points.length, `${map.id} ${team}`).toBeGreaterThanOrEqual(teamSizeRange.max)
        for (const a of points) for (const b of points) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(500)
      }
    }
  })

  it('5v5: ten aircraft on ten points, and a bot match plays to a result', () => {
    const roster = [pilot, ...[1, 2, 3, 4].map(n => bot('ally', 'f22', `ALLY-${n}`)), ...[1, 2, 3, 4, 5].map(n => bot('enemy', 'su57', `BOT-${n}`))]
    const runtime = new GameRuntime(session(matchConfig({ timeLimitSeconds: 60, scoreLimit: 50, roster })))
    runtime.start()
    const start = live(runtime).aircraft.map(entity => `${entity.position.x},${entity.position.z}`)
    expect(new Set(start).size).toBe(10)
    const events = fly(runtime, ticksOf(64), asBot(3))
    expect(live(runtime).match!.phase).toBe('ended')
    const damage = events.filter((event): event is Extract<GameEvent, { type: 'damage-applied' }> => event.type === 'damage-applied')
    const teamOf = (id: string) => live(runtime).aircraft.find(entity => entity.id === id)!.team
    expect(damage.filter(event => teamOf(event.targetId) === teamOf(event.sourceId!))).toEqual([])
    console.info(`5v5: score ${JSON.stringify(live(runtime).match!.score)}, kills ${events.filter(event => event.type === 'match-kill').length}`)
  }, 120_000)

  it('Playground sessions carry no match and no teams', () => {
    const world = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: ['f22'], targetDrone: 'bot' }).snapshot()
    expect(world.match).toBeUndefined()
    expect(world.aircraft.every(entity => entity.team === undefined)).toBe(true)
  })
})

describe('match from PVE Setup (matchSession.ts, storage, history)', () => {
  const settings = { aircraftId: 'f22', callsign: 'VIPER 1-1', pveSetup: { ...defaultPveSetup, teamSize: 2, difficulty: 'easy' as const, enemyAircraft: ['f22', 'su57'], allyAircraft: ['su57'], weapons: 'guns' as const, killsPerPilot: 5 as const } }

  it('builds the saved team size: player first, an ally bot in 2v2, the enemy aircraft in order, kills × team size', () => {
    const config = buildMatchConfig(settings)
    expect(config.roster).toEqual([
      { team: 'ally', aircraftId: 'f22', control: 'pilot', callsign: 'VIPER 1-1' },
      { team: 'ally', aircraftId: 'su57', control: 'bot', callsign: 'ALLY-1', difficulty: 'easy' },
      { team: 'enemy', aircraftId: 'f22', control: 'bot', callsign: 'BOT-1', difficulty: 'easy' },
      { team: 'enemy', aircraftId: 'su57', control: 'bot', callsign: 'BOT-2', difficulty: 'easy' },
    ])
    expect(config).toMatchObject({ gameMode: 'tdm', timeLimitSeconds: 300, scoreLimit: 10, weapons: 'guns' })
    expect(() => new GameRuntime(matchSessionConfig(config, 'flat-range', 'arcade'))).not.toThrow()
    const single = buildMatchConfig({ ...settings, pveSetup: { ...settings.pveSetup, teamSize: 1 } })
    expect(single.roster.map(slot => slot.callsign)).toEqual(['VIPER 1-1', 'BOT-1'])
    expect(single.scoreLimit).toBe(5)
  })

  it('reads the new PVE Setup fields, and falls back on bad ones', () => {
    expect(parsePveSetup({ ...defaultPveSetup, weapons: 'guns', killsPerPilot: 3 })).toMatchObject({ weapons: 'guns', killsPerPilot: 3 })
    expect(parsePveSetup({ ...defaultPveSetup, weapons: 'lasers', killsPerPilot: 7 })).toMatchObject({ weapons: 'full', killsPerPilot: 10 })
    expect(parsePveSetup({ modeId: 'tdm' })).toMatchObject({ weapons: 'full', killsPerPilot: 10 })
  })

  it('records the player\'s side of a finished match, and keeps only well-formed history', () => {
    const config = buildMatchConfig(settings)
    const match = createMatch(config)
    expect(matchRecord(match, config, 'flat-range', new Date(0))).toBeNull()
    match.phase = 'playing'
    recordDeaths(match, [{ entityId: 'aircraft-3', sourceId: 'aircraft-1', weaponId: 'm61a2', cause: 'weapon' }], match.startTick + 600)
    recordDeaths(match, [{ entityId: 'aircraft-1', sourceId: null, weaponId: null, cause: 'terrain' }], match.startTick + 900)
    stepPhase(match, match.endTick)
    const record = matchRecord(match, config, 'flat-range', new Date(0))!
    expect(record).toMatchObject({ outcome: 'win', reason: 'time', score: { ally: 1, enemy: 0 }, kills: 1, deaths: 1, enemies: ['f22', 'su57'], difficulty: 'easy', weapons: 'guns', seconds: 300 })
    expect(parseMatchHistory(JSON.stringify([record, { outcome: 'maybe' }, 3]))).toEqual([record])
    expect(parseMatchHistory('not json')).toEqual([])
  })
})
