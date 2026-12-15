/*
The match: its phase, clock, scores and every pilot's record (docs/game-design/23-match-loop.md).

The state is plain data inside WorldState, and GameRuntime steps it inside its own tick, so
pausing, replays and snapshots carry it with no extra work. The clock counts simulation ticks,
never wall time.

Phases:   countdown ──(3 s)──▶ playing ──(score limit or time)──▶ ended
- countdown: everyone flies, nobody can fire; the match clock has not started.
- playing:   weapons are hot; deaths wait `respawnSeconds`, then the slot flies again.
- ended:     nobody fires and nobody respawns; `result` says who won.

Each pilot keeps one slot id for the whole match; `life` counts its spawns. The mode's own
scoring (tdm.ts) is the only place that knows what a kill is worth.
*/
import type { StopReason } from '../state/WorldState'
import { WORLD_STEP } from '../runtime/clock'
import { matchRules, slotId, type MatchConfig, type Team } from './config'
import { tdm } from './tdm'

export type MatchPhase = 'countdown' | 'playing' | 'ended'

export interface PilotRecord {
  slotId: string
  team: Team
  callsign: string
  kills: number
  deaths: number
  /** 1 for the first aircraft, +1 for each respawn. */
  life: number
  /** The tick this life began. */
  spawnTick: number
  /** Protected (cannot fire, takes no damage) before this tick. */
  protectedUntil: number
  /** Shot down or crashed: the tick the slot flies again. */
  respawnTick?: number
  /** The last enemy hit on this life, for crediting a crash (matchRules.creditSeconds). */
  lastHit?: { sourceId: string; tick: number }
}

/** One scored death for the kill feed. `killerId` null: nobody is credited. `weaponId`: what shot
 * it down, null for a crash or a flight off the map (credited or not). */
export interface KillRecord { tick: number; victimId: string; killerId: string | null; weaponId: string | null; cause: MatchDeath['cause'] }

/** The kill feed keeps this many newest records. */
export const FEED_LENGTH = 5

/** `winner` null is a draw. */
export interface MatchResult { winner: Team | null; reason: 'score' | 'time'; tick: number }

export interface MatchState {
  gameMode: MatchConfig['gameMode']
  phase: MatchPhase
  /** The tick the countdown ends and weapons go hot. */
  startTick: number
  /** The tick time runs out. */
  endTick: number
  scoreLimit: number
  score: Record<Team, number>
  /** By slot id. */
  pilots: Record<string, PilotRecord>
  /** The newest scored deaths, oldest first, at most FEED_LENGTH. */
  feed: KillRecord[]
  result?: MatchResult
}

/** One mode's scoring. `killerId` is the credited enemy, or null for nobody. */
export interface MatchMode {
  kill(match: MatchState, victimId: string, killerId: string | null): void
  result(match: MatchState, tick: number, timeUp: boolean): MatchResult | null
}
const modes: Record<MatchConfig['gameMode'], MatchMode> = { tdm }

/** Who fired the round or missile that took an aircraft's last HP, and with what. */
export interface Killer { sourceId: string; weaponId: string }

/** One aircraft that stopped this tick, as GameRuntime reports it. `sourceId` and `weaponId` are
 * the killer's for a weapon death, null otherwise. */
export interface MatchDeath { entityId: string; sourceId: string | null; weaponId: string | null; cause: StopReason }

/** What changed in the match this tick, for GameRuntime to emit as events. */
export type MatchChange =
  | { type: 'match-phase'; phase: MatchPhase }
  | { type: 'match-kill'; victimId: string; killerId: string | null; weaponId: string | null; cause: MatchDeath['cause'] }
  | { type: 'match-ended'; winner: Team | null; reason: MatchResult['reason'] }

export const ticksOf = (seconds: number) => Math.round(seconds / WORLD_STEP)

export function createMatch(config: MatchConfig): MatchState {
  const startTick = ticksOf(matchRules.countdownSeconds)
  const pilots: Record<string, PilotRecord> = {}
  config.roster.forEach((slot, index) => {
    const id = slotId(index)
    pilots[id] = { slotId: id, team: slot.team, callsign: slot.callsign, kills: 0, deaths: 0, life: 1, spawnTick: 0, protectedUntil: 0 }
  })
  return {
    gameMode: config.gameMode, phase: 'countdown', startTick, endTick: startTick + ticksOf(config.timeLimitSeconds),
    scoreLimit: config.scoreLimit, score: { ally: 0, enemy: 0 }, pilots, feed: [],
  }
}

/** Start of a tick: the countdown ends, or time runs out. */
export function stepPhase(match: MatchState, tick: number): MatchChange[] {
  if (match.phase === 'countdown' && tick >= match.startTick) {
    match.phase = 'playing'
    return [{ type: 'match-phase', phase: 'playing' }]
  }
  if (match.phase === 'playing' && tick >= match.endTick) return end(match, modes[match.gameMode].result(match, tick, true))
  return []
}

/** Weapons are hot only while playing. */
export const weaponsHot = (match: MatchState) => match.phase === 'playing'

export const isProtected = (match: MatchState, id: string, tick: number) => tick < (match.pilots[id]?.protectedUntil ?? 0)

/**
 * Whether `id` may fire this tick. Under protection a fire press made at least
 * `protectionMinSeconds` into the life ends the protection at once and the shot goes;
 * an earlier press, or none, keeps it.
 */
export function mayFire(match: MatchState, id: string, tick: number, pressing: boolean) {
  if (!weaponsHot(match)) return false
  const pilot = match.pilots[id]
  if (!pilot || tick >= pilot.protectedUntil) return true
  if (!pressing || tick < pilot.spawnTick + ticksOf(matchRules.protectionMinSeconds)) return false
  pilot.protectedUntil = tick
  return true
}

/** Remembers the last enemy hit on each pilot, for crediting a crash soon after. */
export function recordHits(match: MatchState, damage: readonly { targetId: string; sourceId: string }[], tick: number) {
  for (const { targetId, sourceId } of damage) {
    const target = match.pilots[targetId], source = match.pilots[sourceId]
    if (target && source && source.team !== target.team) target.lastHit = { sourceId, tick }
  }
}

/** Counts this tick's deaths, scores them, and ends the match if the score limit is reached. */
export function recordDeaths(match: MatchState, deaths: readonly MatchDeath[], tick: number): MatchChange[] {
  if (match.phase === 'ended') return []
  const changes: MatchChange[] = []
  const mode = modes[match.gameMode]
  for (const death of deaths) {
    const pilot = match.pilots[death.entityId]
    if (!pilot) continue
    const hit = pilot.lastHit
    const killerId = death.cause === 'weapon' ? death.sourceId
      : hit && tick - hit.tick <= ticksOf(matchRules.creditSeconds) ? hit.sourceId : null
    pilot.deaths++
    delete pilot.lastHit
    pilot.respawnTick = tick + ticksOf(matchRules.respawnSeconds)
    mode.kill(match, death.entityId, killerId)
    const record: KillRecord = { tick, victimId: death.entityId, killerId, weaponId: death.cause === 'weapon' ? death.weaponId : null, cause: death.cause }
    match.feed = [...match.feed, record].slice(-FEED_LENGTH)
    changes.push({ type: 'match-kill', victimId: record.victimId, killerId, weaponId: record.weaponId, cause: death.cause })
  }
  if (deaths.length && match.phase === 'playing') changes.push(...end(match, mode.result(match, tick, false)))
  return changes
}

/** Slots whose respawn wait is over this tick. None once the match has ended. */
export function dueRespawns(match: MatchState, tick: number): string[] {
  if (match.phase === 'ended') return []
  return Object.values(match.pilots).filter(pilot => pilot.respawnTick !== undefined && tick >= pilot.respawnTick).map(pilot => pilot.slotId)
}

/** A slot flies again: a new life, protected for `protectionSeconds`. */
export function respawned(match: MatchState, id: string, tick: number) {
  const pilot = match.pilots[id]
  delete pilot.respawnTick
  pilot.life++
  pilot.spawnTick = tick
  pilot.protectedUntil = tick + ticksOf(matchRules.protectionSeconds)
}

/** Seconds of match time left: the full limit during the countdown, 0 once ended. */
export function secondsLeft(match: MatchState, tick: number) {
  if (match.phase === 'ended') return 0
  return (match.endTick - Math.max(tick, match.startTick)) * WORLD_STEP
}

function end(match: MatchState, result: MatchResult | null): MatchChange[] {
  if (!result) return []
  match.phase = 'ended'
  match.result = result
  return [{ type: 'match-phase', phase: 'ended' }, { type: 'match-ended', winner: result.winner, reason: result.reason }]
}
