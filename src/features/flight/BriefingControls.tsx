/*
Controls for the flight briefing/pause menu (PauseMenu.tsx). They follow the menu
language in DESIGN.md: segmented plates, cyan marks the selection.

- BriefingChoice: a row of options as native radio buttons, so arrow keys move between
  them. Each option has a name and an optional detail line in mono (heights, speeds).
- BriefingToggles: a row of options that turn on and off on their own (native checkboxes).
- BriefingActions: a row of buttons, each doing one thing at once.
- BriefingRange: a number on a track, with a button back to its own value.
- BriefingStepper: one value stepped with arrows, for long lists (lessons).
A label's part after " · " ("resets flight") is drawn as a quiet note at the right.
*/
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useId, type CSSProperties } from 'react'

export interface ChoiceOption<T extends string> { value: T; name: string; detail?: string }

export function BriefingChoice<T extends string>({ label, hideLabel, stacked, columns, hint, options, value, disabled, onChange }:
  { label: string; hideLabel?: boolean; /** One option per line, for a narrow drawer. */ stacked?: boolean; /** Options per row; all in one row without it. */ columns?: number; hint?: string; options: readonly ChoiceOption<T>[]; value: T; disabled?: boolean; onChange: (value: T) => void }) {
  const name = useId()
  return <fieldset className="briefing-field" disabled={disabled} aria-label={hideLabel ? label : undefined}>
    {!hideLabel && <BriefingLabel text={label} as="legend" />}
    <div className="briefing-choice" style={{ '--choices': stacked ? 1 : columns ?? options.length } as CSSProperties}>
      {options.map(option => <label key={option.value} className="briefing-option">
        <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
        <span className="briefing-option-name">{option.name}</span>
        {option.detail && <span className="briefing-option-detail">{option.detail}</span>}
      </label>)}
    </div>
    {hint && <p className="briefing-hint">{hint}</p>}
  </fieldset>
}

export function BriefingToggles<T extends string>({ label, hint, options, onChange }:
  { label: string; hint?: string; options: readonly (ChoiceOption<T> & { on: boolean; disabled?: boolean })[]; onChange: (value: T, on: boolean) => void }) {
  return <fieldset className="briefing-field">
    <BriefingLabel text={label} as="legend" />
    <div className="briefing-choice" style={{ '--choices': options.length } as CSSProperties}>
      {options.map(option => <label key={option.value} className="briefing-option">
        <input type="checkbox" checked={option.on} disabled={option.disabled} onChange={event => onChange(option.value, event.target.checked)} />
        <span className="briefing-option-name">{option.name}</span>
        {option.detail && <span className="briefing-option-detail">{option.detail}</span>}
      </label>)}
    </div>
    {hint && <p className="briefing-hint">{hint}</p>}
  </fieldset>
}

export function BriefingActions<T extends string>({ label, options, onPress }:
  { label: string; options: readonly (ChoiceOption<T> & { disabled?: boolean })[]; onPress: (value: T) => void }) {
  const id = useId()
  return <div className="briefing-field" role="group" aria-labelledby={id}>
    <BriefingLabel text={label} id={id} />
    <div className="briefing-choice" style={{ '--choices': options.length } as CSSProperties}>
      {options.map(option => <button key={option.value} type="button" className="briefing-option" disabled={option.disabled} onClick={() => onPress(option.value)}>
        <span className="briefing-option-name">{option.name}</span>
        {option.detail && <span className="briefing-option-detail">{option.detail}</span>}
      </button>)}
    </div>
  </div>
}

export function BriefingRange({ label, hint, value, min, max, step, base, baseLabel, format, onChange }:
  { label: string; hint?: string; value: number; min: number; max: number; step: number; /** Where the button takes it back to. */ base: number; baseLabel: string; format: (value: number) => string; onChange: (value: number) => void }) {
  const id = useId(), share = (v: number) => `${(v - min) / (max - min) * 100}%`
  return <div className="briefing-field briefing-range">
    <label className="briefing-label" htmlFor={id}>{label}<output htmlFor={id}>{format(value)}</output></label>
    <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={format(value)} style={{ '--to': share(value) } as CSSProperties} onChange={event => onChange(Number(event.target.value))} />
    <div className="briefing-range-ends"><span>{format(min)}</span><button type="button" disabled={value === base} onClick={() => onChange(base)}>{baseLabel} · {format(base)}</button><span>{format(max)}</span></div>
    {hint && <p className="briefing-hint">{hint}</p>}
  </div>
}

export function BriefingStepper({ label, values, index, disabled, previousLabel, nextLabel, onChange }:
  { label: string; values: readonly string[]; index: number; disabled?: boolean; previousLabel: string; nextLabel: string; onChange: (index: number) => void }) {
  const id = useId()
  return <div className="briefing-field" role="group" aria-labelledby={id}>
    <BriefingLabel text={label} id={id} />
    <div className="briefing-stepper">
      <button type="button" disabled={disabled || index === 0} aria-label={previousLabel} onClick={() => onChange(index - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>
      <output aria-live="polite">{values[index]}</output>
      <button type="button" disabled={disabled || index === values.length - 1} aria-label={nextLabel} onClick={() => onChange(index + 1)}><ChevronRight size={18} aria-hidden="true" /></button>
    </div>
  </div>
}

/** A label, with the part after " · " (e.g. "resets flight") set apart as a quiet note. */
function BriefingLabel({ text, as: Tag = 'span', id }: { text: string; as?: 'span' | 'legend'; id?: string }) {
  const [main, ...note] = text.split(' · ')
  return <Tag className="briefing-label" id={id}><span>{main}</span>{note.length > 0 && <small>{note.join(' · ')}</small>}</Tag>
}
