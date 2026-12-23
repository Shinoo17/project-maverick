/*
Select Mode. One full-window picture belongs to the mode being pointed at, and the four
mode names stand along a heading tape at the bottom. Only that mode shows its line of text
and its action; the others are just names. At rest the picture is the saved mode's.
Choosing a mode saves it and opens its own screen; it never starts a flight by itself,
except Training, which has no setup.
Shortcuts: 1–4 choose a mode, Esc goes back.
*/
import { useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight } from 'lucide-react'
import { launchFlight, navigate } from '../../app/routes'
import { selectMode, useSessionSettings } from '../../app/sessionStore'
import { selectedModes, type SelectedMode } from '../../platform/storage'
import { useMenuHotkeys, useReducedMotion } from '../menu/hooks'
import { BackLink, HotkeyHints } from '../menu/parts'
import './mode.css'

/** Text keys per mode. The picture is public/assets/menu/mode-<mode>.webp. */
const copy = {
  campaign: { title: 'modeCampaign', text: 'modeCampaignText', action: 'modeOpenMap' },
  pve: { title: 'modePve', text: 'modePveText', action: 'modeSetUpMatch' },
  arcade: { title: 'modeArcade', text: 'modeArcadeText', action: 'modeOpenArcade' },
  training: { title: 'modeTraining', text: 'modeTrainingText', action: 'modeOpenTraining' },
} as const satisfies Record<SelectedMode, object>

function choose(mode: SelectedMode) {
  selectMode(mode)
  if (mode === 'training') launchFlight('mode')
  else navigate(mode)
}

export function ModeSelectScreen() {
  const { t } = useTranslation()
  const { selectedMode } = useSessionSettings()
  const reducedMotion = useReducedMotion()
  // The mode under the pointer or keyboard focus. null = show the saved one.
  const [pointed, setPointed] = useState<SelectedMode | null>(null)
  const shown = pointed ?? selectedMode
  useMenuHotkeys(Object.fromEntries(selectedModes.map((mode, index) => [`Digit${index + 1}`, () => choose(mode)])))

  return <div className="mode menu-overlay" data-still={reducedMotion || undefined}>
    <div className="mode-art menu-backdrop" aria-hidden="true">
      {selectedModes.map(mode => <img key={mode} src={`/assets/menu/mode-${mode}.webp`} alt="" data-shown={mode === shown || undefined} />)}
    </div>

    <header className="menu-topbar">
      <BackLink to="home" label={t('navHome')} />
      <span className="menu-topbar-divider" aria-hidden="true" />
      <h1 className="menu-topbar-title">{t('modeTitle')}</h1>
      <HotkeyHints hints={[['1–4', t('modeHintChoose')], ['ESC', t('hintBack')]]} />
    </header>

    <div className="mode-choices" style={{ '--shown': selectedModes.indexOf(shown) } as CSSProperties} onPointerLeave={() => setPointed(null)}>
      <span className="mode-tape" aria-hidden="true" />
      {selectedModes.map((mode, index) => <button key={mode} type="button" className="mode-choice"
        data-shown={mode === shown || undefined} aria-current={mode === selectedMode || undefined}
        onPointerEnter={() => setPointed(mode)} onFocus={() => setPointed(mode)} onBlur={() => setPointed(null)} onClick={() => choose(mode)}>
        <span className="mode-choice-key"><kbd className="mv-key" aria-hidden="true">{index + 1}</kbd>{mode === selectedMode && t('modeCurrent')}</span>
        <strong>{t(copy[mode].title)}</strong>
        <span className="mode-choice-more">
          <span>{t(copy[mode].text)}</span>
          <span className="mode-choice-action">{t(copy[mode].action)}<ChevronRight size={20} aria-hidden="true" /></span>
        </span>
      </button>)}
    </div>
  </div>
}
