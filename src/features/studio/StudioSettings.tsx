/*
The game's settings, opened from the gear in the Studio's top bar: the same panel as #/settings and the flight's
pause menu (settings/SettingsPanel.tsx), so a new row there shows here too. Only its look is the Studio's
(studio.css, Settings). It lies at the right without dimming the scene, so a change is seen as it is made.
*/
import { useEffect, useRef, useState } from 'react'
import { Settings } from 'lucide-react'
import { SettingsPanel } from '../settings/SettingsPanel'
import { useStudioText } from './controls'

export function StudioSettings() {
  const t = useStudioText(), dialog = useRef<HTMLDialogElement>(null), [open, setOpen] = useState(false)
  useEffect(() => {
    const element = dialog.current!
    // The panel hears its keys first, in the capture phase. They end here: Q and E would move the camera, H hide the page, Esc end a flight.
    const keep = (e: KeyboardEvent) => e.stopPropagation()
    element.addEventListener('keydown', keep)
    return () => element.removeEventListener('keydown', keep)
  }, [])
  useEffect(() => { if (open) dialog.current?.showModal(); else dialog.current?.close() }, [open])
  const name = t('Settings', 'ตั้งค่า')
  return <>
    <button type="button" className="st-tool is-settings" title={name} aria-label={name} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}><Settings size={18} aria-hidden="true" /></button>
    {/* Focusable, so a click on bare glass keeps the keys in here. A press outside closes it. */}
    <dialog ref={dialog} className="st-settings" tabIndex={-1} aria-labelledby="settings-title" onClose={() => setOpen(false)}
      onPointerDown={e => {
        const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect()
        if (e.target === e.currentTarget && (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom)) setOpen(false)
      }}>
      {open && <SettingsPanel backLabel="Studio" onBack={() => setOpen(false)} />}
    </dialog>
  </>
}
