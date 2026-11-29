/*
What a match is set up with: the mode, its limits, the weapons rule and who flies in it.
Plain data with no imports from the simulation, so content schemas, validation and the menus
can read it without pulling in the runtime (docs/game-design/23-match-loop.md).

The roster's first slot is the player. Every slot becomes one aircraft with the id
`aircraft-<n>`, n counting from 1 in roster order, so the player is always `aircraft-1`.
*/
import type { BotDifficulty } from '../bot/botSetup'

export type Team = 'ally' | 'enemy'
export const teams: readonly Team[] = ['ally', 'enemy']

/** 'guns': every aircraft has only its gun (missile stations are empty). 'full': gun and missiles. */
export const matchWeapons = ['guns', 'full'] as const
export type MatchWeapons = typeof matchWeapons[number]

export interface MatchSlot {
  team: Team
  aircraftId: string
  control: 'pilot' | 'bot'
  callsign: string
  /** Bots only. Absent = normal. */
  difficulty?: BotDifficulty
}

export interface MatchConfig {
  gameMode: 'tdm'
  timeLimitSeconds: number
  /** Team kills that win the match. */
  scoreLimit: number
  weapons: MatchWeapons
  roster: MatchSlot[]
}

/** Match timing from docs/game-design/09-offline.md. All values are experimental. */
export const matchRules = {
  /** Before the clock starts; nobody can fire. */
  countdownSeconds: 3,
  /** From a death to the new aircraft. */
  respawnSeconds: 3,
  /** After each spawn: cannot fire and takes no damage. */
  protectionSeconds: 2,
  /** Pressing fire after this much protection ends it at once. */
  protectionMinSeconds: 0.5,
  /** A crash this soon after an enemy's hit is that enemy's kill. */
  creditSeconds: 8,
} as const

/** The player's aircraft is always the roster's first slot. */
export const slotId = (index: number) => `aircraft-${index + 1}`
