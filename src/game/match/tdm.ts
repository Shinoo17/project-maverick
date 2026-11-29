/*
Team Deathmatch rules (docs/game-design/09-offline.md):
- shooting down an enemy gives the shooter and the shooter's team +1;
- a crash or a range exit with no enemy to credit gives nobody a point and takes none away;
- the first team to the score limit wins; when time runs out the higher score wins and a tie is a draw.
Kills that land in the same tick are all counted before the result is decided, so two teams
reaching the limit together compare their final scores (equal = draw).
*/
import type { Team } from './config'
import type { MatchMode, MatchResult, MatchState } from './match'

function leader(match: MatchState): Team | null {
  const { ally, enemy } = match.score
  return ally === enemy ? null : ally > enemy ? 'ally' : 'enemy'
}

export const tdm: MatchMode = {
  kill(match, victimId, killerId) {
    if (killerId === null) return
    const killer = match.pilots[killerId]
    if (!killer || killer.team === match.pilots[victimId]?.team) return
    killer.kills++
    match.score[killer.team]++
  },
  result(match, tick, timeUp): MatchResult | null {
    const { ally, enemy } = match.score
    if (ally >= match.scoreLimit || enemy >= match.scoreLimit) return { winner: leader(match), reason: 'score', tick }
    if (timeUp) return { winner: leader(match), reason: 'time', tick }
    return null
  },
}
