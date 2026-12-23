/*
Arcade, second page: choose the map of the selected challenge. The maps are picture bands in
a column on the left, which scrolls when there are many. The panel on the right is the mission
for the one chosen: a chart of the real terrain with the route or threat on it (MissionChart),
and below it a readout that differs per challenge (MissionReadout).
No challenge can be flown yet, so START is off and says why.
Shortcuts: ↑ ↓ choose a map, Esc goes back.
*/
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { updateArcadeSetup, useSessionSettings } from '../../app/sessionStore'
import { arcadeModePicture, arcadeStagePicture, getArcadeMode, getArcadeStage } from '../../content/arcade/modes'
import { getStageChart } from '../../content/arcade/missions'
import { getMap } from '../../content/maps'
import { useMenuHotkeys, useReducedMotion } from '../menu/hooks'
import { BackLink, HotkeyHints, LaunchButton } from '../menu/parts'
import { MissionChart } from './MissionChart'
import { MissionReadout } from './MissionReadout'
import './arcade.css'
import './mission.css'

export function ArcadeMapScreen() {
  const { t } = useTranslation()
  const { arcadeSetup, locale } = useSessionSettings()
  const reducedMotion = useReducedMotion()
  const mode = getArcadeMode(arcadeSetup.modeId), stage = getArcadeStage(mode, arcadeSetup.stageId)
  const chart = getStageChart(stage.id), index = mode.stages.indexOf(stage)
  const step = (by: number) => updateArcadeSetup({ stageId: mode.stages[Math.min(mode.stages.length - 1, Math.max(0, index + by))].id })
  useMenuHotkeys({ ArrowUp: () => step(-1), ArrowDown: () => step(1) })

  // With more maps than fit, the keys must not walk out of view.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { list.current?.children[index]?.scrollIntoView({ block: 'nearest' }) }, [index])

  return <div className="arcade menu-overlay" data-still={reducedMotion || undefined}>
    <div className="arcade-art menu-backdrop" aria-hidden="true"><img src={arcadeModePicture(mode.id)} alt="" /></div>

    <header className="menu-topbar">
      <BackLink to="arcade" label={t('modeArcade')} />
      <span className="menu-topbar-divider" aria-hidden="true" />
      <h1 className="menu-topbar-title">{mode.name[locale]}</h1>
      <HotkeyHints hints={[['↑ ↓', t('map')], ['ESC', t('hintBack')]]} />
    </header>

    <div className="arcade-cards">
      <div className="mission-maps" ref={list} role="group" aria-label={t('arcadeMaps')}>
        {mode.stages.map(item => <button key={item.id} type="button" className="mission-map" aria-pressed={item === stage} onClick={() => updateArcadeSetup({ stageId: item.id })}>
          <img src={arcadeStagePicture(item)} alt="" />
          <strong>{item.name[locale]}</strong>
          <small>{getMap(item.mapId).name[locale]}</small>
        </button>)}
      </div>
      {/* The key restarts the chart's and the readout's motion together. */}
      <section key={stage.id} className="mission-panel" aria-label={stage.name[locale]}>
        <MissionChart stage={stage} chart={chart} modeId={mode.id} still={reducedMotion} />
        <MissionReadout stage={stage} chart={chart} modeId={mode.id} still={reducedMotion} />
      </section>
    </div>

    <footer className="arcade-foot">
      <p className="arcade-note">{t('arcadeNotBuiltNote')}</p>
      <LaunchButton label={t('arcadeNotBuilt')} onClick={() => {}} disabled />
    </footer>
  </div>
}
