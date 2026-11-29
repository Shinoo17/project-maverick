/*
The match's own HUD (docs/game-design/23-match-loop.md, M1), drawn from the 10 Hz telemetry:

  top centre   ally score · time left · enemy score, and the score limit under them
  centre       the countdown (3, 2, 1, FIGHT), the respawn wait after a death, and the
               result banner (VICTORY / DEFEAT / DRAW) in the moment before Results
  under the ×  SPAWN SHIELD while the player's spawn protection holds

Everything reads the simulation clock, so a pause freezes it.
*/
import { useTranslation } from 'react-i18next'
import { WORLD_STEP } from '../../game/runtime/clock'
import { secondsLeft, type MatchState } from '../../game/match/match'
import type { AircraftState } from '../../game/state/WorldState'

/** m:ss, rounded up so 0:00 shows only when time is out. */
export function matchClock(seconds: number) {
  const whole = Math.max(0, Math.ceil(seconds - 1e-9))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** How long FIGHT stays on screen after the countdown (s). */
const FIGHT_SECONDS = 1

export function MatchHud({ match, state, tick }: { match: MatchState | null; state: AircraftState | null; tick: number | undefined }) {
  const { t } = useTranslation()
  if (!match || !state || tick === undefined) return null
  const pilot = match.pilots[state.id]
  const mine = pilot?.team ?? 'ally', theirs = mine === 'ally' ? 'enemy' : 'ally'
  const untilStart = (match.startTick - tick) * WORLD_STEP
  const sinceStart = -untilStart
  let centre: { text: string; sub?: string; tone: string } | null = null
  if (match.phase === 'ended' && match.result) {
    const outcome = match.result.winner === null ? 'draw' : match.result.winner === mine ? 'win' : 'loss'
    centre = { text: t(`matchOutcome_${outcome}`), sub: t(`matchReason_${match.result.reason}`), tone: outcome }
  } else if (match.phase === 'countdown') centre = { text: String(Math.max(1, Math.ceil(untilStart))), tone: 'count' }
  else if (sinceStart < FIGHT_SECONDS) centre = { text: t('matchFight'), tone: 'fight' }
  else if (!state.alive && pilot?.respawnTick !== undefined) {
    centre = { text: t(state.stopReason === 'weapon' ? 'shotDown' : 'crashed'), sub: t('matchRespawnIn', { seconds: Math.max(0, (pilot.respawnTick - tick) * WORLD_STEP).toFixed(1) }), tone: 'down' }
  }
  const shielded = state.alive && pilot && tick < pilot.protectedUntil
  return <>
    <section className="match-score" aria-label={t('matchScore')}>
      <strong className="is-ally" aria-label={t('matchYourTeam')}>{match.score[mine]}</strong>
      <span role="timer">{matchClock(secondsLeft(match, tick))}</span>
      <strong className="is-enemy" aria-label={t('matchEnemyTeam')}>{match.score[theirs]}</strong>
      <small>{t('matchFirstTo', { count: match.scoreLimit })}</small>
    </section>
    {centre && <p className="match-centre" data-tone={centre.tone} role="status">
      <strong>{centre.text}</strong>{centre.sub && <span>{centre.sub}</span>}
    </p>}
    {shielded && <p className="match-shield" role="status">{t('matchShield')}</p>}
  </>
}
