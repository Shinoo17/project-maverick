/*
Arcade, first page: choose a challenge. Six slanted picture cards across the window; the
selected one is wide and explains itself with one line and three example pictures.
The map is chosen on the next page (ArcadeMapScreen), opened by the button, Enter, or a
click on the selected card. The choice is saved at once, so Home can show it.
Shortcuts: 1–6 or ← → choose a challenge, Enter goes on, Esc goes back.
*/
import { useTranslation } from 'react-i18next'
import { ChevronRight } from 'lucide-react'
import { navigate } from '../../app/routes'
import { updateArcadeSetup, useSessionSettings } from '../../app/sessionStore'
import { arcadeExamplePicture, arcadeModePicture, arcadeModes, getArcadeMode, type ArcadeModeDefinition } from '../../content/arcade/modes'
import { useMenuHotkeys, useReducedMotion } from '../menu/hooks'
import { BackLink, HotkeyHints } from '../menu/parts'
import './arcade.css'

const chooseMap = () => navigate('arcadeMap')

export function ArcadeScreen() {
  const { t } = useTranslation()
  const { arcadeSetup, locale } = useSessionSettings()
  const reducedMotion = useReducedMotion()
  const mode = getArcadeMode(arcadeSetup.modeId), current = arcadeModes.indexOf(mode)

  // A stage id from another mode is replaced by the new mode's first stage (storage.ts).
  const pick = (index: number) => updateArcadeSetup({ modeId: arcadeModes[(index + arcadeModes.length) % arcadeModes.length].id })
  useMenuHotkeys({
    ...Object.fromEntries(arcadeModes.map((_, index) => [`Digit${index + 1}`, () => pick(index)])),
    ArrowLeft: () => pick(current - 1), ArrowRight: () => pick(current + 1), Enter: chooseMap,
  })

  return <div className="arcade menu-overlay" data-still={reducedMotion || undefined}>
    <div className="arcade-art menu-backdrop" aria-hidden="true"><img key={mode.id} src={arcadeModePicture(mode.id)} alt="" /></div>

    <header className="menu-topbar">
      <BackLink to="mode" label={t('navMode')} />
      <span className="menu-topbar-divider" aria-hidden="true" />
      <h1 className="menu-topbar-title">{t('modeArcade')}</h1>
      <HotkeyHints hints={[['1–6', t('modeHintChoose')], ['ESC', t('hintBack')]]} />
    </header>

    <div className="arcade-cards" role="group" aria-label={t('arcadeModes')}>
      {arcadeModes.map((item, index) => <ArcadeCard key={item.id} mode={item} index={index} selected={item === mode} onPick={() => item === mode ? chooseMap() : pick(index)} />)}
    </div>

    <footer className="arcade-foot">
      <p><strong>{t('arcadeMaps')}</strong>{mode.stages.map(stage => stage.name[locale]).join(', ')}</p>
      <button type="button" className="menu-confirm arcade-next" onClick={chooseMap}>
        {t('arcadeChooseMap')}<kbd className="mv-key" aria-hidden="true">ENTER</kbd><ChevronRight size={22} aria-hidden="true" />
      </button>
    </footer>
  </div>
}

/** One challenge. The whole card is one button; the examples over it only explain and let clicks through. */
function ArcadeCard({ mode, index, selected, onPick }: { mode: ArcadeModeDefinition; index: number; selected: boolean; onPick: () => void }) {
  const { t } = useTranslation()
  const { locale } = useSessionSettings()
  return <section className="arcade-card" data-selected={selected || undefined}>
    <img className="arcade-card-art" src={arcadeModePicture(mode.id)} alt="" />
    <button type="button" className="arcade-pick" aria-current={selected || undefined} onClick={onPick}>
      <kbd className="mv-key" aria-hidden="true">{index + 1}</kbd>
      <strong>{mode.name[locale]}</strong>
    </button>
    {selected && <div className="arcade-detail">
      <p>{mode.summary[locale]}</p>
      <ol className="arcade-examples" aria-label={t('arcadeExamples')}>
        {mode.examples.map((caption, step) => <li key={caption.en}><img src={arcadeExamplePicture(mode.id, step)} alt="" />{caption[locale]}</li>)}
      </ol>
    </div>}
  </section>
}
