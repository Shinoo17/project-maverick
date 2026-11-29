/*
The last few match results on this device (localStorage `maverick.matchHistory.v1`), newest
first. Plain data only. A private window or blocked storage simply keeps none.
*/
import type { MatchConfig } from '../../game/match/config'
import type { MatchState } from '../../game/match/match'
import { WORLD_STEP } from '../../game/runtime/clock'

export const MATCH_HISTORY_KEY = 'maverick.matchHistory.v1'
export const MATCH_HISTORY_LIMIT = 20

export type MatchOutcome = 'win' | 'loss' | 'draw'
export interface MatchRecord {
  /** ISO time the match ended. */
  at: string
  gameMode: MatchConfig['gameMode']
  mapId: string
  aircraftId: string
  enemies: string[]
  difficulty: string
  weapons: MatchConfig['weapons']
  outcome: MatchOutcome
  reason: 'score' | 'time'
  score: { ally: number; enemy: number }
  kills: number
  deaths: number
  /** Match time played (s), countdown excluded. */
  seconds: number
}

/** The player's (`aircraft-1`) side of a finished match, or null while it is still on. */
export function matchRecord(match: MatchState, config: MatchConfig, mapId: string, at: Date): MatchRecord | null {
  const result = match.result
  const player = match.pilots['aircraft-1']
  if (!result || !player) return null
  return {
    at: at.toISOString(), gameMode: config.gameMode, mapId, aircraftId: config.roster[0].aircraftId,
    enemies: config.roster.filter(slot => slot.team !== player.team).map(slot => slot.aircraftId),
    difficulty: config.roster.find(slot => slot.control === 'bot')?.difficulty ?? 'normal', weapons: config.weapons,
    outcome: result.winner === null ? 'draw' : result.winner === player.team ? 'win' : 'loss', reason: result.reason,
    score: { ...match.score }, kills: player.kills, deaths: player.deaths,
    seconds: Math.max(0, result.tick - match.startTick) * WORLD_STEP,
  }
}

const isRecord = (value: unknown): value is MatchRecord => {
  if (!value || typeof value !== 'object') return false
  const entry = value as Record<string, unknown>
  return typeof entry.at === 'string' && (entry.outcome === 'win' || entry.outcome === 'loss' || entry.outcome === 'draw')
    && typeof entry.kills === 'number' && typeof entry.deaths === 'number' && !!entry.score && typeof entry.score === 'object'
}
/** Keeps the well-formed entries of a stored list; anything else reads as empty. */
export function parseMatchHistory(raw: string | null): MatchRecord[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(value) ? value.filter(isRecord).slice(0, MATCH_HISTORY_LIMIT) : []
  } catch { return [] }
}
export function readMatchHistory(): MatchRecord[] {
  try { return parseMatchHistory(localStorage.getItem(MATCH_HISTORY_KEY)) } catch { return [] }
}
/** Adds `record` at the front, keeping at most MATCH_HISTORY_LIMIT. */
export function saveMatchRecord(record: MatchRecord) {
  try { localStorage.setItem(MATCH_HISTORY_KEY, JSON.stringify([record, ...readMatchHistory()].slice(0, MATCH_HISTORY_LIMIT))) } catch { /* no storage: nothing kept */ }
}
