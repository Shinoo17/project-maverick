/*
Builds a match from the saved PVE Setup (docs/game-design/23-match-loop.md, M1).

The player flies the Hangar's aircraft as the ally team's first slot; the enemy bots fly the
aircraft picked on the roster, at the chosen difficulty. Until M3 draws more than one other
aircraft, every match is 1v1 whatever team size a saved setup still holds.
*/
import { getPveMode } from '../../content/pve/modes'
import type { SessionConfig } from '../../content/schemas'
import type { MatchConfig, MatchSlot } from '../../game/match/config'
import type { Settings } from '../../platform/storage'

/** Aircraft per team this build can draw: the player and one bot (M3 lifts it). */
export const playableTeamSize = 1

export function buildMatchConfig(settings: Pick<Settings, 'aircraftId' | 'callsign' | 'pveSetup'>): MatchConfig {
  const setup = settings.pveSetup
  const teamSize = Math.min(setup.teamSize, playableTeamSize)
  const bot = (team: MatchSlot['team'], aircraftId: string, callsign: string): MatchSlot => ({ team, aircraftId, control: 'bot', callsign, difficulty: setup.difficulty })
  const roster: MatchSlot[] = [
    { team: 'ally', aircraftId: settings.aircraftId, control: 'pilot', callsign: settings.callsign },
    ...setup.allyAircraft.slice(0, teamSize - 1).map((id, index) => bot('ally', id, `ALLY-${index + 1}`)),
    ...setup.enemyAircraft.slice(0, teamSize).map((id, index) => bot('enemy', id, `BOT-${index + 1}`)),
  ]
  return {
    gameMode: 'tdm',
    timeLimitSeconds: getPveMode('tdm').timeLimitMinutes * 60,
    scoreLimit: setup.killsPerPilot * teamSize,
    weapons: setup.weapons,
    roster,
  }
}

/** The runtime session for a match on `mapId`, flown by `flightCore`. */
export function matchSessionConfig(match: MatchConfig, mapId: string, flightCore: SessionConfig['flightCore']): SessionConfig {
  return { mode: 'offline', mapId, aircraftIds: match.roster.map(slot => slot.aircraftId), flightCore, match }
}
