/*
Arcade, second page: choose the map of the selected challenge. A small 3D map of the stage
(MissionMap) fills the window and everything else floats over it without panels: map names on the
left (up to about eight fit, more scroll), the mission on the right (MissionDetail) and one
graphic along the bottom (MissionStrip). Only the marks and the graphic differ per challenge.
No challenge can be flown yet, so START is off and says why; the 3D map is a stand-in too.
Shortcuts: ↑ ↓ choose a map, Esc goes back.
*/
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { updateArcadeSetup, useSessionSettings } from '../../app/sessionStore'
import { arcadeChartPicture, getArcadeMode, getArcadeStage } from '../../content/arcade/modes'
import { getStageChart } from '../../content/arcade/missions'
import { supportsWebGL2 } from '../../platform/webgl'
import { useCanvasDpr } from '../../render/useCanvasDpr'
import { SceneBoundary } from '../../ui/components/SceneBoundary'
import { useMenuHotkeys, usePageVisible, useReducedMotion, useUiScale } from '../menu/hooks'
import { BackLink, HotkeyHints, LaunchButton } from '../menu/parts'
import { MissionDetail, MissionStrip } from './MissionReadout'
import './mission.css'

const MissionMap = lazy(() => import('./MissionMap'))

export function ArcadeMapScreen() {
  const { t } = useTranslation()
  const { arcadeSetup, graphics, locale } = useSessionSettings()
  const reducedMotion = useReducedMotion(), pageVisible = usePageVisible(), uiScale = useUiScale(), dpr = useCanvasDpr(graphics)
  // Without WebGL 2, or when the 3D map fails, its picture is shown flat.
  const [threeD, setThreeD] = useState(supportsWebGL2)
  const mode = getArcadeMode(arcadeSetup.modeId), stage = getArcadeStage(mode, arcadeSetup.stageId)
  const chart = getStageChart(stage.id), index = mode.stages.indexOf(stage)
  const step = (by: number) => updateArcadeSetup({ stageId: mode.stages[Math.min(mode.stages.length - 1, Math.max(0, index + by))].id })
  useMenuHotkeys({ ArrowUp: () => step(-1), ArrowDown: () => step(1) })

  // With more maps than fit, the keys must not walk out of view.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { list.current?.children[index]?.scrollIntoView({ block: 'nearest' }) }, [index])
  const flat = <img className="mission-flat" src={arcadeChartPicture(stage)} alt="" />

  return <>
    {/* Outside the overlay, whose zoom (Interface › UI scale) would stretch the canvas. */}
    <div className="mission-map">
      {threeD ? <SceneBoundary fallback={flat} onError={() => setThreeD(false)}><Suspense fallback={null}>
        <MissionMap stage={stage} chart={chart} modeId={mode.id} still={reducedMotion} uiScale={uiScale} paused={!pageVisible} dpr={dpr} />
      </Suspense></SceneBoundary> : flat}
    </div>

    <div className="mission menu-overlay" data-still={reducedMotion || undefined}>
      <header className="menu-topbar">
        <BackLink to="arcade" label={t('modeArcade')} />
        <span className="menu-topbar-divider" aria-hidden="true" />
        <h1 className="menu-topbar-title">{mode.name[locale]}</h1>
      </header>

      <div className="mission-stages" ref={list} role="group" aria-label={t('arcadeMaps')}>
        {mode.stages.map(item => <button key={item.id} type="button" aria-pressed={item === stage} onClick={() => updateArcadeSetup({ stageId: item.id })}>{item.name[locale]}</button>)}
      </div>

      <MissionDetail stage={stage} chart={chart} modeId={mode.id} still={reducedMotion} />
      <MissionStrip key={stage.id} chart={chart} modeId={mode.id} still={reducedMotion} />

      <div className="mission-start">
        <p>{t('arcadeNotBuiltNote')}</p>
        <LaunchButton label={t('arcadeNotBuilt')} onClick={() => {}} disabled />
      </div>
      <HotkeyHints hints={[['↑ ↓', t('map')], ['ESC', t('hintBack')]]} />
    </div>
  </>
}
