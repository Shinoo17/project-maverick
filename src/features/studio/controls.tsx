/*
The Studio's own controls: a titled group, a slider with its number beside it, a switch, a row of choices,
a readout that refreshes itself, and the tabbed panel that holds them. Text is written in both languages
where it is used, `t('English', 'ไทย')`: this is a developer's page, so its strings stay out of the game's locales.
*/
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronDown, RotateCcw } from 'lucide-react'
import { useSessionSettings } from '../../app/sessionStore'
import type { LocalizedText } from '../../content/schemas'

export function useStudioText() {
  const { locale } = useSessionSettings()
  return (en: string | LocalizedText, th?: string) => typeof en === 'string' ? locale === 'th' && th ? th : en : en[locale]
}

export interface PanelTab {
  id: string
  icon: ReactNode
  name: string
  /** A dot on the tab: something in it is not as it came. */
  changed?: boolean
  body: ReactNode
}
/** The tab each system was left on; null = the panel is closed. */
const lastTab = new Map<string, string | null>()
export function openTab(system: string, id: string) { lastTab.set(system, id) }

/** One group of controls at a time, so nothing is further than a click. The open tab closes the panel. */
export function TabPanel({ system, tabs, head, foot, onTab }: { system: string; tabs: readonly PanelTab[]; head?: ReactNode; foot?: ReactNode; /** Told the open tab, and null when the panel is closed. */ onTab?: (id: string | null) => void }) {
  const t = useStudioText(), [, refresh] = useState(0)
  const wanted = lastTab.has(system) ? lastTab.get(system) : tabs[0].id
  const open = wanted === null ? undefined : tabs.find(tab => tab.id === wanted) ?? tabs[0], id = open?.id ?? null
  useEffect(() => { onTab?.(id) }, [id])
  return <aside className="st-panel" data-open={open ? true : undefined} aria-label={t('Settings', 'การตั้งค่า')}>
    {open && <div className="st-sheet">
      {head && <div className="st-head">{head}</div>}
      <div className="st-body" key={open.id}><h2>{open.name}</h2>{open.body}</div>
      {foot && <footer className="st-foot">{foot}</footer>}
    </div>}
    <nav className="st-rail" aria-label={t('Groups of settings', 'หมวดการตั้งค่า')}>
      {tabs.map(tab => <button key={tab.id} type="button" aria-expanded={tab === open} data-changed={tab.changed || undefined} onClick={() => { lastTab.set(system, tab === open ? null : tab.id); refresh(n => n + 1) }}>{tab.icon}<span>{tab.name}</span></button>)}
    </nav>
  </aside>
}

export function Group({ title, note, children }: { title?: string; note?: ReactNode; children: ReactNode }) {
  return <section className="st-group">{title && <h3>{title}{note !== undefined && <span>{note}</span>}</h3>}{children}</section>
}
/** What is seldom needed. */
export function Fold({ title, children }: { title: string; children: ReactNode }) {
  return <details className="st-fold"><summary>{title}<ChevronDown size={16} aria-hidden="true" /></summary><div>{children}</div></details>
}

const tidy = (value: number, step: number) => Number(value.toFixed(Math.max(0, Math.min(6, Math.ceil(-Math.log10(step))))))

/** `base`: the value a reset goes back to; while the value differs the slider is marked and shows the reset.
`stops`: the bar runs by ratio instead, in this many equal steps, for values from a few to thousands. */
export function Slider({ label, value, min, max, step = 1, unit = '', base, stops, onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; base?: number; stops?: number; onChange: (value: number) => void }) {
  const id = useId(), t = useStudioText(), [typed, setTyped] = useState<string | null>(null)
  const changed = base !== undefined && Math.abs(value - base) > step / 2
  const along = (at: number) => stops ? Math.log(at / min) / Math.log(max / min) : (at - min) / (max - min)
  const share = (at: number) => `${Math.min(100, Math.max(0, along(at) * 100))}%`
  const commit = () => {
    const next = typed === null || typed.trim() === '' ? NaN : Number(typed)
    setTyped(null)
    if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)))
  }
  // Values on both sides of zero fill from zero.
  return <div className="st-slider" data-changed={changed || undefined} style={{ '--from': share(Math.min(Math.max(min, 0), value)), '--to': share(Math.max(Math.max(min, 0), value)), '--at': share(value) } as CSSProperties}>
    <label htmlFor={id}>{label}</label>
    {changed && <button type="button" onClick={() => onChange(base)} aria-label={`${t('Reset', 'คืนค่า')} ${label}`} title={`${tidy(base, step)} ${unit}`}><RotateCcw size={13} aria-hidden="true" /></button>}
    <span><input type="text" inputMode="decimal" aria-label={`${label} (${unit || t('value', 'ค่า')})`} value={typed ?? tidy(value, step)} onChange={e => setTyped(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') { commit(); e.currentTarget.blur() } else if (e.key === 'Escape') setTyped(null) }} />{unit && <i>{unit}</i>}</span>
    {stops
      ? <input id={id} type="range" min={0} max={stops} value={Math.round(along(value) * stops)} aria-valuetext={`${tidy(value, step)} ${unit}`} onChange={e => onChange(Number((min * (max / min) ** (Number(e.target.value) / stops)).toPrecision(2)))} />
      : <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} />}
  </div>
}

export function Toggle({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return <label className="st-toggle"><span>{label}</span><input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} /></label>
}

export function Segments<T extends string | number>({ label, value, options, onChange }: { label: string; value: T | null; options: readonly { value: T; name: string; disabled?: boolean }[]; onChange: (value: T) => void }) {
  return <div className="st-segments" role="group" aria-label={label}>
    {options.map(option => <button key={option.value} type="button" aria-pressed={option.value === value} disabled={option.disabled} onClick={() => onChange(option.value)}>{option.name}</button>)}
  </div>
}

export function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; name: string; disabled?: boolean }[]; onChange: (value: T) => void }) {
  return <label className="st-pick"><span>{label}</span><select value={value} onChange={e => onChange(e.target.value as T)}>{options.map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.name}</option>)}</select></label>
}

/** Draws again a few times a second, for values that live outside React. */
export function useTicking(every: number) {
  const [, refresh] = useState(0)
  useEffect(() => { const id = setInterval(() => refresh(n => n + 1), every); return () => clearInterval(id) }, [every])
}
export function Readout({ rows, every = 200, label, className = 'st-readout' }: { rows: () => readonly (readonly [string, string])[]; every?: number; label: string; className?: string }) {
  useTicking(every)
  return <dl className={className} aria-label={label}>{rows().map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
}

/** Copies text and says so on the button for a moment. */
export function CopyButton({ text, children }: { text: () => string; children: ReactNode }) {
  const t = useStudioText(), [state, setState] = useState<'done' | 'failed' | null>(null)
  useEffect(() => { if (!state) return; const id = setTimeout(() => setState(null), 1400); return () => clearTimeout(id) }, [state])
  return <button type="button" className="st-button" onClick={() => {
    void Promise.resolve().then(() => navigator.clipboard.writeText(text())).then(() => setState('done'), () => setState('failed'))
  }}><span role="status">{state === 'done' ? t('Copied', 'คัดลอกแล้ว') : state === 'failed' ? t('Copy refused', 'คัดลอกไม่ได้') : children}</span></button>
}
