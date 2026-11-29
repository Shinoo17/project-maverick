/*
Match Results (docs/game-design/23-match-loop.md, M1), drawn in FlightPage's dialog over the
paused flight once a match has ended: the outcome as the title, why it ended, both team
scores, and every pilot's kills and deaths. Rematch restarts the same match at once; Setup
goes back to PVE Setup; Home leaves.
*/
import { useTranslation } from 'react-i18next'
import { Home, Play, SlidersHorizontal } from 'lucide-react'
import { getAircraft } from '../../content/aircraft'
import { getPveMode } from '../../content/pve/modes'
import type { MatchConfig } from '../../game/match/config'
import type { MatchState } from '../../game/match/match'
import { MenuTile } from '../menu/parts'
import { matchClock } from './MatchHud'
import { matchRecord } from './matchHistory'
import type { Locale } from '../../content/schemas'
import type { Ref } from 'react'

interface Props {
  match: MatchState
  config: MatchConfig
  mapName: string
  locale: Locale
  rematchRef: Ref<HTMLButtonElement>
  onRematch: () => void
  setupHref: string
  homeHref: string
}

export function MatchResults({ match, config, mapName, locale, rematchRef, onRematch, setupHref, homeHref }: Props) {
  const { t } = useTranslation()
  const record = matchRecord(match, config, '', new Date(0))
  if (!record) return null
  const mine = match.pilots['aircraft-1'].team, theirs = mine === 'ally' ? 'enemy' : 'ally'
  const pilots = config.roster.map((slot, index) => ({ slot, record: match.pilots[`aircraft-${index + 1}`] }))
  const team = (side: 'ally' | 'enemy') => pilots.filter(entry => entry.record.team === side)
  return <div className="settings-scope pause match-results" data-outcome={record.outcome}>
    <div className="pause-side">
      <p className="pause-eyebrow"><span aria-hidden="true" />{getPveMode(config.gameMode).name[locale]}<i aria-hidden="true">/</i>{mapName}</p>
      <h1 id="flight-menu-title">{t(`matchOutcome_${record.outcome}`)}</h1>
      <p className="pause-lede">{t(`matchReason_${record.reason}`)} · {matchClock(record.seconds)}</p>
      <nav className="pause-actions" aria-label={t('pauseActions')}>
        <button ref={rematchRef} type="button" className="menu-launch" onClick={onRematch}>
          <span>{t('matchRematch')}</span><kbd className="mv-key" aria-hidden="true">ENTER</kbd><Play size={24} fill="currentColor" aria-hidden="true" />
        </button>
        <MenuTile href={setupHref} icon={<SlidersHorizontal size={20} aria-hidden="true" />} title={t('matchSetup')} />
        <MenuTile href={homeHref} icon={<Home size={20} aria-hidden="true" />} title={t('navHome')} />
      </nav>
    </div>
    <section className="match-board mv-panel" aria-label={t('matchScore')}>
      <p className="match-board-score"><strong className="is-ally">{match.score[mine]}</strong><span>:</span><strong className="is-enemy">{match.score[theirs]}</strong></p>
      {([mine, theirs] as const).map(side => <table key={side} className="match-board-team" data-team={side === mine ? 'ally' : 'enemy'}>
        <caption>{t(side === mine ? 'matchYourTeam' : 'matchEnemyTeam')}</caption>
        <thead><tr><th scope="col">{t('matchPilot')}</th><th scope="col">{t('matchAircraft')}</th><th scope="col">{t('matchKills')}</th><th scope="col">{t('matchDeaths')}</th></tr></thead>
        <tbody>{team(side).map(({ slot, record: pilot }) => <tr key={pilot.slotId} data-you={pilot.slotId === 'aircraft-1' || undefined}>
          <th scope="row">{slot.callsign}{pilot.slotId === 'aircraft-1' && <small>{t('pveYou')}</small>}</th>
          <td>{getAircraft(slot.aircraftId).designation}</td><td>{pilot.kills}</td><td>{pilot.deaths}</td>
        </tr>)}</tbody>
      </table>)}
    </section>
  </div>
}
