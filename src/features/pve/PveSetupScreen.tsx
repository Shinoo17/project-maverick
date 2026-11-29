/*
PVE Setup (mockup 3b, with the five team modes from docs 09 instead of
1v1/FFA). Every choice is saved at once, so Home can show and replay it.
Options the game cannot run yet stay visible with a reason:
- planned maps, and maps without objectives for the chosen mode, are disabled;
- team size stays at 1v1 until more than one bot can be drawn (doc 23, M3).
START opens the match (#/match, docs/game-design/23-match-loop.md) on a ready map.
*/
import { useTranslation } from 'react-i18next'
import { Minus, Plus } from 'lucide-react'
import { navigate, routes } from '../../app/routes'
import { updatePveSetup, useSessionSettings } from '../../app/sessionStore'
import { getAircraft } from '../../content/aircraft'
import { canPlayPve, getMap, pveMaps } from '../../content/maps'
import { difficulties, getPveMode, pveModes, teamSizeRange } from '../../content/pve/modes'
import { BackLink, HotkeyHints, LaunchButton, SectionHeading } from '../menu/parts'
import { canStartPve } from '../menu/playSelectedMode'
import { MapPreview } from './MapPreview'
import { playableTeamSize } from '../flight/matchSession'
import { matchWeapons } from '../../game/match/config'
import { killsPerPilotOptions } from '../../platform/storage'
import { TeamRoster } from './TeamRoster'
import './pve.css'

export function PveSetupScreen() {
  const { t } = useTranslation()
  const settings = useSessionSettings()
  const { pveSetup: setup, locale } = settings
  const mode = getPveMode(setup.modeId)
  const map = getMap(setup.mapId)
  const difficulty = difficulties.find(item => item.id === setup.difficulty)!
  const player = getAircraft(settings.aircraftId)
  const canStart = canStartPve(settings)
  // A saved 2v2 still plays 1v1 until M3 (matchSession.ts), so the screen says what will fly.
  const teamSize = Math.min(setup.teamSize, playableTeamSize)
  const matchLine = `${mode.name[locale]} · ${teamSize}v${teamSize}`

  return <div className="pve menu-overlay">
    <MapPreview map={map} modeId={setup.modeId} />

    <header className="menu-topbar">
      <BackLink to="mode" label={t('navMode')} />
      <span className="menu-topbar-divider" aria-hidden="true" />
      <p className="menu-topbar-title">PVE</p>
      <p className="pve-summary">{matchLine}</p>
      <HotkeyHints hints={[['ESC', t('hintBack')]]} />
    </header>

    <div className="pve-column is-left">
      <SectionHeading title={t('gameMode')} />
      <div className="pve-list">
        {pveModes.map(item => <button key={item.id} type="button" className="pve-row is-compact" aria-pressed={item.id === setup.modeId}
          onClick={() => updatePveSetup({ modeId: item.id })}>
          <strong>{item.name[locale]}</strong>
        </button>)}
      </div>
      <p className="pve-note">{mode.summary[locale]}</p>

      <SectionHeading title={t('map')} />
      <div className="pve-list">
        {pveMaps.map(item => {
          const reason = item.status === 'planned' ? t('statusPlanned')
            : !item.pveModes.includes(setup.modeId) ? t('pveModeUnsupported', { mode: mode.name[locale] }) : null
          return <button key={item.id} type="button" className="pve-row" aria-pressed={item.id === setup.mapId}
            disabled={!canPlayPve(item, setup.modeId)} onClick={() => updatePveSetup({ mapId: item.id })}>
            <strong>{item.name[locale]}<span className="pve-tag" data-ready={!reason || undefined}>{reason ?? t('pveReady')}</span></strong>
            <small>{item.info[locale]}</small>
          </button>
        })}
      </div>
    </div>

    <div className="pve-column is-right" data-dense={teamSize >= 3 || undefined}>
      <SectionHeading title={t('pveTeamSize')} aside={t('pveMaxAircraft', { count: teamSizeRange.max * 2 })} />
      <div className="pve-stepper">
        <button type="button" aria-label={t('pveSmaller')} disabled={teamSize <= teamSizeRange.min}
          onClick={() => updatePveSetup({ teamSize: teamSize - 1 })}><Minus size={16} aria-hidden="true" /></button>
        <output aria-live="polite">{teamSize}v{teamSize}</output>
        <button type="button" aria-label={t('pveLarger')} disabled={teamSize >= Math.min(teamSizeRange.max, playableTeamSize)}
          onClick={() => updatePveSetup({ teamSize: setup.teamSize + 1 })}><Plus size={16} aria-hidden="true" /></button>
      </div>

      <SectionHeading title={t('pveDifficulty')} />
      <div className="pve-difficulty">
        {difficulties.map(item => <button key={item.id} type="button" aria-pressed={item.id === setup.difficulty}
          onClick={() => updatePveSetup({ difficulty: item.id })}>
          <strong>{item.label[locale]}</strong><small>{item.reaction}</small>
        </button>)}
      </div>
      <p className="pve-note">{difficulty.note[locale]}</p>

      <TeamRoster setup={setup} player={player} callsign={settings.callsign} teamSize={teamSize} />

      <SectionHeading title={t('pveWeapons')} />
      <div className="pve-difficulty">
        {matchWeapons.map(id => <button key={id} type="button" aria-pressed={id === setup.weapons} onClick={() => updatePveSetup({ weapons: id })}>
          <strong>{t(`pveWeapons_${id}`)}</strong>
        </button>)}
      </div>

      <SectionHeading title={t('pveKillLimit')} />
      <div className="pve-difficulty">
        {killsPerPilotOptions.map(count => <button key={count} type="button" aria-pressed={count === setup.killsPerPilot} onClick={() => updatePveSetup({ killsPerPilot: count })}>
          <strong>{count * teamSize}</strong>{teamSize > 1 && <small>{t('pveKillsPerPilot', { count })}</small>}
        </button>)}
      </div>
      <p className="pve-note">{t('pveTimeLimit')} {t('pveMinutes', { count: mode.timeLimitMinutes })} · {setup.modeId === 'tdm' ? t('matchFirstTo', { count: setup.killsPerPilot * teamSize }) : mode.scoreLimit[locale]}</p>
    </div>

    <div className="pve-match">
      <span>{t('pveMatch')}</span>
      <strong>{matchLine} · {difficulty.label[locale]} · {map.name[locale]}</strong>
      <small>{canStart ? t('pveMatchReady') : t('pveNoReadyMap')}</small>
    </div>

    <div className="pve-launch">
      <div className="pve-player">
        <span>{t('pveYourAircraft')}</span>
        <strong>{player.designation} {player.name.toUpperCase()}</strong>
        <a className="menu-link" href={routes.hangar}>{t('homeChangeInHangar')} →</a>
      </div>
      <LaunchButton label={t('pveStart')} onClick={() => navigate('match')} disabled={!canStart} />
    </div>
  </div>
}
