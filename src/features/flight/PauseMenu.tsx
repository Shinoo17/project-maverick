/*
The flight briefing / pause menu, drawn inside FlightPage's modal dialog over the
blurred, paused flight. Little on screen at rest; detail only when asked for.

  left      aircraft / map, the flight state as one large title, then four actions:
            the amber launch button (start / resume / respawn / retry), Restart,
            Settings, Exit
  bottom    the sortie strip: one cell per subject showing what is set now
            (AIRCRAFT · MAP · WEATHER · COURSE · OPPONENT · STATUS · SPAWN, and LAB for developer tools;
            COURSE only on a map with ring courses)
  right     the drawer, only while a cell is open: that subject's choices

Aircraft and Map open a grid of cards that wraps and scrolls, with a search field once
the list is long, so the roster and the map list can grow without a new layout. Picking
a card applies it and closes the drawer. Opponent, Status and Spawn keep the drawer open.
Esc closes the drawer. Weather and Status change in place. Other setup choices restart the flight.
In a match (`match`) the setup is fixed: no strip, no drawers, no LAB; a line names the match
under the title, and Restart restarts the whole match.
The drone and the bot share one opponent slot: FlightPage turns one off when the other
is chosen.
*/
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronUp, LogOut, Play, RotateCcw, Search, Settings, X } from 'lucide-react'
import { useSessionSettings } from '../../app/sessionStore'
import { aircraft as roster } from '../../content/aircraft'
import { flightMaps, type MapDefinition } from '../../content/maps'
import { difficulties } from '../../content/pve/modes'
import { botDifficulties, botLoadouts, type BotDifficulty, type BotLoadout } from '../../game/bot/botSetup'
import { dronePaths } from '../../game/playground/dronePath'
import { clockText, dayPresets, halfDay, hourOf, sunAt, timePresets, type DayTime } from '../../game/weather/daytime'
import { CHANGE_SECONDS } from '../../game/weather/transition'
import { PLAYGROUND_ECLIPSE_SECONDS } from '../../game/weather/eclipse'
import { weatherKinds, type WeatherKind } from '../../game/weather/WeatherSystem'
import { courseLevels, courses, type CourseLevel } from '../../game/playground/course'
import { regenKinds, regenRules, type PlayerStatus, type RegenKind } from '../../game/playground/playerStatus'
import { MenuTile } from '../menu/parts'
import { altitudeIn, altitudeLabels } from '../../platform/units'
import { BriefingActions, BriefingChoice, BriefingRange, BriefingToggles, type ChoiceOption } from './BriefingControls'

export type DroneChoice = 'off' | 'circle' | 'flares'
export type BotChoice = 'off' | BotDifficulty
export type WeatherChoice = WeatherKind | 'clearing' | 'map'
type PanelId = 'weather' | 'aircraft' | 'map' | 'course' | 'opponent' | 'status' | 'spawn' | 'lab'
/** The search field appears once a list is longer than this. */
const SEARCH_FROM = 9

interface Props {
  /** Tone of the title: a stopped or failed flight reads as failure. */
  state: 'ready' | 'paused' | 'stopped'
  title: string
  /** Shown under the title only when there is something to explain (no WebGL, a failed load). */
  lede?: string
  /** The scene is loaded: setup choices may be changed. */
  ready: boolean
  pointerError: boolean
  launch: { label: string; disabled: boolean; retry: boolean; onClick: () => void; ref: Ref<HTMLButtonElement> }
  onRestart: () => void
  onSettings: () => void
  leaveHref: string
  onLeave: () => void
  aircraftId: string
  onAircraft: (id: string) => void
  mapId: string
  onMap: (id: string) => void
  weather: WeatherChoice
  onWeather: (value: WeatherChoice) => void
  when: DayTime
  onWhen: (value: DayTime) => void
  /** Height of the snow line, metres; on maps that have one. */
  snowLine: number
  onSnowLine: (metres: number) => void
  eclipse: boolean
  onEclipse: (value: boolean) => void
  /** The ring course (null for none); offered only where the map has courses. */
  course: CourseLevel | null
  onCourse: (value: CourseLevel | null) => void
  courseAvailable: boolean
  drone: DroneChoice
  onDrone: (value: DroneChoice) => void
  bot: BotChoice
  onBot: (value: BotChoice) => void
  loadout: BotLoadout
  onLoadout: (value: BotLoadout) => void
  /** The player's own practice status; it changes in mid-flight. */
  status: PlayerStatus
  onStatus: (value: PlayerStatus) => void
  /** What the player has now, for the refill buttons; `full` = nothing to refill. */
  stock: Record<RegenKind, { text: string; full: boolean }>
  onRefill: (kind: RegenKind) => void
  spawn: string
  spawnOptions: readonly ChoiceOption<string>[]
  onSpawn: (value: string) => void
  /** Developer tools (Flight Lab), shown in the LAB drawer. */
  children?: ReactNode
  /** A PVE match: its one-line description; hides every setup choice. */
  match?: { line: string }
}

export function PauseMenu(props: Props) {
  const { t } = useTranslation()
  const { locale, display: { altitudeUnit } } = useSessionSettings()
  const { state, ready, launch } = props
  const [panel, setPanel] = useState<PanelId | null>(null)
  const toggle = (id: PanelId) => setPanel(open => open === id ? null : id)
  // A validation variant picked in Flight Lab is not in the roster; the strip still names it.
  const flown = roster.find(entry => entry.id === props.aircraftId)
  const map = flightMaps.find(entry => entry.id === props.mapId) ?? flightMaps[0]
  const reaction = (id: BotDifficulty) => difficulties.find(item => item.id === id)?.reaction
  const opponent = props.bot !== 'off' ? { value: `${t('combatBot')} · ${t(`botLevel_${props.bot}`)}`, sub: t(`botLoadout_${props.loadout}`) }
    : props.drone !== 'off' ? { value: t('targetDrone'), sub: t(`drone_${props.drone}`) } : { value: t('drone_off'), sub: t('pauseOpponentNone') }
  const { status } = props
  const statusNotes = [status.unlimited && t('statusUnlimited'), regenKinds.some(kind => status.regen[kind]) && t('statusRegen')].filter(Boolean).join(' · ')
  const spawn = props.spawnOptions.find(option => option.value === props.spawn)

  // Esc closes the drawer. The dialog itself ignores Esc (FlightPage), so nothing else hears it.
  useEffect(() => {
    if (!panel) return
    const onKeyDown = (event: KeyboardEvent) => { if (event.code === 'Escape') { event.preventDefault(); setPanel(null) } }
    addEventListener('keydown', onKeyDown, true)
    return () => removeEventListener('keydown', onKeyDown, true)
  }, [panel])

  const titles: Record<PanelId, string> = { aircraft: t('pauseAircraft'), map: t('pauseMap'), weather: t('weatherDrawer'), course: t('courseTitle'), opponent: t('pauseOpponent'), status: t('statusTitle'), spawn: t('pauseSpawn'), lab: t('flightLab') }
  return <div className="settings-scope pause" data-state={state} data-panel={panel ?? undefined}>
    <div className="pause-side">
      <p className="pause-eyebrow"><span aria-hidden="true" />{flown ? `${flown.designation} ${flown.name}` : props.aircraftId}<i aria-hidden="true">/</i>{map.name[locale]}</p>
      <h1 id="flight-menu-title">{props.title}</h1>
      {props.lede && <p className="pause-lede">{props.lede}</p>}
      {props.match && <p className="pause-lede">{props.match.line}</p>}

      <nav className="pause-actions" aria-label={t('pauseActions')}>
        {props.pointerError && <p className="pause-alert" role="alert">{t('pointerError')}</p>}
        <button ref={launch.ref} type="button" className="menu-launch" disabled={launch.disabled} onClick={launch.onClick}>
          <span>{launch.label}</span>
          {!launch.disabled && <kbd className="mv-key" aria-hidden="true">ENTER</kbd>}
          {!launch.disabled && (launch.retry ? <RotateCcw size={24} aria-hidden="true" /> : <Play size={24} fill="currentColor" aria-hidden="true" />)}
        </button>
        {ready && <MenuTile onClick={props.onRestart} icon={<RotateCcw size={20} aria-hidden="true" />} title={props.match ? t('matchRestart') : t('resetFlight')} />}
        <MenuTile onClick={props.onSettings} icon={<Settings size={20} aria-hidden="true" />} title={t('homeSettings')} />
        <MenuTile href={props.leaveHref} onClick={props.onLeave} icon={<LogOut size={20} aria-hidden="true" />} title={t('leaveFlight')} />
      </nav>
    </div>

    {panel && !props.match && <section className="pause-drawer mv-panel" aria-label={titles[panel]} key={panel}>
      <header className="pause-drawer-top">
        <h2>{titles[panel]}</h2>
        {panel !== 'lab' && <small>{panel === 'weather' && props.state === 'paused' ? t('weatherGradual', { seconds: CHANGE_SECONDS }) : t(panel === 'weather' || panel === 'status' ? 'weatherLive' : 'pauseRestarts')}</small>}
        <button type="button" className="pause-close" aria-label={t('pauseClose')} onClick={() => setPanel(null)}><kbd className="mv-key" aria-hidden="true">ESC</kbd><X size={18} aria-hidden="true" /></button>
      </header>
      <div className="pause-drawer-body">
        {panel === 'aircraft' && <CardGrid label={titles.aircraft} value={props.aircraftId} onChange={id => { props.onAircraft(id); setPanel(null) }}
          options={roster.map(entry => ({ value: entry.id, title: entry.designation, subtitle: entry.name, tag: entry.hangar.playStyle[locale], search: `${entry.designation} ${entry.name} ${entry.hangar.playStyle.en} ${entry.hangar.gameRole.en}` }))} />}
        {panel === 'map' && <CardGrid label={titles.map} value={props.mapId} onChange={id => { props.onMap(id); setPanel(null) }}
          options={flightMaps.map(entry => ({ value: entry.id, title: entry.name[locale], subtitle: entry.info[locale], swatch: mapSwatch(entry), tag: entry.flight?.scene === 'dev-grid' ? 'DEV GRID' : undefined, search: `${entry.name.en} ${entry.name.th} ${entry.id}` }))} />}
        {panel === 'weather' && <>
          {map.snow && <BriefingRange label={t('snowLine')} hint={t('snowLineHint')} value={props.snowLine} min={map.snow.min} max={map.snow.max} step={map.snow.step} base={map.snow.line} baseLabel={t('snowLineOwn')}
            format={metres => `${(Math.round(altitudeIn(altitudeUnit, metres) / 25) * 25).toLocaleString('en-US')} ${altitudeLabels[altitudeUnit]}`} onChange={props.onSnowLine} />}
          <BriefingChoice label={t('dayOfYear')} value={props.when.day} onChange={day => props.onWhen({ ...props.when, day })}
            options={dayPresets.map(day => ({ value: day, name: t(`day_${day}`), detail: t('dayLength', { hours: (2 * halfDay(day)).toFixed(1) }) }))} />
          <BriefingChoice label={t('timeOfDay')} columns={4} value={props.when.time} onChange={time => props.onWhen({ ...props.when, time })}
            options={timePresets.map(time => ({ value: time, name: t(`time_${time}`), detail: clockText(hourOf({ day: props.when.day, time })) }))} />
          <BriefingChoice<WeatherChoice> label={t('weather')} columns={3} value={props.weather} onChange={props.onWeather}
          hint={props.weather === 'clearing' ? t('weatherClearingDetail') : undefined}
          options={[
            ...(typeof map.weather === 'object' ? [{ value: 'map' as const, name: t('weather_map') }] : []),
            ...weatherKinds.map(value => ({ value, name: t(`weather_${value}`) })),
            { value: 'clearing', name: t('weather_clearing') },
          ]} />
          <BriefingToggles label={t('skyEvent')} onChange={(_, on) => props.onEclipse(on)}
            hint={props.eclipse && sunAt(props.when).elevation < 0 ? t('eclipseNight') : undefined}
            options={[{ value: 'eclipse', name: t('eclipse'), detail: t('eclipseDetail', { seconds: PLAYGROUND_ECLIPSE_SECONDS }), on: props.eclipse }]} />
        </>}
        {panel === 'course' && <BriefingChoice label={t('courseTitle')} hideLabel stacked value={props.course ?? 'off'} onChange={value => props.onCourse(value === 'off' ? null : value as CourseLevel)}
          hint={props.course ? t(`courseHint_${props.course}`) : t('courseHint')}
          options={[{ value: 'off', name: t('drone_off'), detail: t('courseOffDetail') },
            ...courseLevels.map(id => ({ value: id, name: t(`course_${id}`), detail: t('courseDetail', { count: courses[id].length, radius: courses[id][0].radius }) }))]} />}
        {panel === 'opponent' && <>
          <BriefingChoice label={t('targetDrone')} value={props.drone} onChange={props.onDrone}
            hint={props.drone === 'off' ? undefined : t(props.drone === 'flares' ? 'droneFlaresHint' : 'targetDroneHint')}
            options={[
              { value: 'off', name: t('drone_off') },
              { value: 'circle', name: t('drone_circle'), detail: `${dronePaths.speed} m/s · r ${dronePaths.circleRadius / 1000} km` },
              { value: 'flares', name: t('drone_flares'), detail: t('droneFlaresDetail') },
            ]} />
          <BriefingChoice label={t('combatBot')} value={props.bot} onChange={props.onBot}
            hint={props.bot === 'off' ? undefined : t(`botLevelHint_${props.bot}`)}
            options={[{ value: 'off' as BotChoice, name: t('drone_off') }, ...botDifficulties.map(id => ({ value: id as BotChoice, name: t(`botLevel_${id}`), detail: reaction(id) }))]} />
          {props.bot !== 'off' && <BriefingChoice label={t('botLoadout')} value={props.loadout} onChange={props.onLoadout}
            options={botLoadouts.map(id => ({ value: id, name: t(`botLoadout_${id}`), detail: t(`botLoadoutDetail_${id}`) }))} />}
        </>}
        {panel === 'status' && <>
          <BriefingChoice label={t('statusMode')} value={status.immortal ? 'immortal' : 'normal'} onChange={value => props.onStatus({ ...status, immortal: value === 'immortal' })}
            hint={status.immortal ? t('statusImmortalHint') : undefined}
            options={[{ value: 'normal', name: t('statusNormal'), detail: t('statusNormalDetail') }, { value: 'immortal', name: t('statusImmortal'), detail: t('statusImmortalDetail') }]} />
          <BriefingChoice label={t('statusAmmo')} value={status.unlimited ? 'unlimited' : 'normal'} onChange={value => props.onStatus({ ...status, unlimited: value === 'unlimited' })}
            options={[{ value: 'normal', name: t('statusNormal'), detail: t('statusAmmoNormalDetail') }, { value: 'unlimited', name: t('statusUnlimited'), detail: t('statusUnlimitedDetail') }]} />
          <BriefingToggles label={t('statusRegen')} onChange={(kind, on) => props.onStatus({ ...status, regen: { ...status.regen, [kind]: on } })}
            hint={status.unlimited ? t('statusRegenUnlimitedHint') : undefined}
            options={regenKinds.map(kind => ({ value: kind, name: t(`regen_${kind}`), on: status.regen[kind], disabled: status.unlimited && (kind === 'gun' || kind === 'missiles'),
              detail: t(`regenDetail_${kind}`, { rate: regenRules.hpPerSecond, times: regenRules.gunCooling, seconds: kind === 'flares' ? regenRules.flareSeconds : regenRules.missileSeconds }) }))} />
          <BriefingActions label={t('statusRefill')} onPress={props.onRefill}
            options={regenKinds.map(kind => ({ value: kind, name: t(`regen_${kind}`), detail: props.stock[kind].text, disabled: props.stock[kind].full }))} />
        </>}
        {panel === 'spawn' && <BriefingChoice label={t('pauseSpawn')} hideLabel stacked value={props.spawn} onChange={props.onSpawn} options={props.spawnOptions} />}
        {panel === 'lab' && <div className="flight-lab-settings">{props.children}</div>}
      </div>
    </section>}

    {!props.match && <div className="pause-strip" role="group" aria-label={t('pauseSetup')} style={{ '--cells': 6 + Number(props.courseAvailable) } as CSSProperties}>
      <StripCell label={t('pauseAircraft')} value={flown?.designation ?? props.aircraftId} sub={flown?.name} open={panel === 'aircraft'} disabled={!ready} onClick={() => toggle('aircraft')} />
      <StripCell label={t('pauseMap')} value={map.name[locale]} sub={map.flight?.scene === 'dev-grid' ? 'DEV GRID' : undefined} swatch={mapSwatch(map)} open={panel === 'map'} disabled={!ready} onClick={() => toggle('map')} />
      <StripCell label={t('weather')} value={t(`weather_${props.weather}`)} sub={`${t(`time_${props.when.time}`)} · ${t(props.eclipse ? 'eclipse' : `day_${props.when.day}`)}`} open={panel === 'weather'} disabled={!ready} onClick={() => toggle('weather')} />
      {props.courseAvailable && <StripCell label={t('courseTitle')} value={props.course ? t(`course_${props.course}`) : t('drone_off')} sub={props.course ? t('courseDetail', { count: courses[props.course].length, radius: courses[props.course][0].radius }) : t('courseOffDetail')} open={panel === 'course'} disabled={!ready} onClick={() => toggle('course')} />}
      <StripCell label={t('pauseOpponent')} value={opponent.value} sub={opponent.sub} open={panel === 'opponent'} disabled={!ready} onClick={() => toggle('opponent')} />
      <StripCell label={t('statusTitle')} value={t(status.immortal ? 'statusImmortal' : 'statusNormal')} sub={statusNotes || undefined} open={panel === 'status'} disabled={!ready} onClick={() => toggle('status')} />
      <StripCell label={t('pauseSpawn')} value={spawn?.name ?? props.spawn} sub={spawn?.detail} open={panel === 'spawn'} disabled={!ready} onClick={() => toggle('spawn')} />
      {props.children && <button type="button" className="pause-cell is-lab" aria-expanded={panel === 'lab'} onClick={() => toggle('lab')}><small>DEV</small><strong>LAB</strong></button>}
    </div>}
  </div>
}

/** One cell of the sortie strip: what is set now; opens its drawer. */
function StripCell({ label, value, sub, swatch, open, disabled, onClick }: { label: string; value: string; sub?: string; swatch?: string; open: boolean; disabled: boolean; onClick: () => void }) {
  return <button type="button" className="pause-cell" aria-expanded={open} disabled={disabled} onClick={onClick}>
    {swatch && <span className="pause-cell-swatch" style={{ background: swatch }} aria-hidden="true" />}
    <small>{label}</small>
    <strong>{value}</strong>
    {sub && <span>{sub}</span>}
    <ChevronUp size={18} aria-hidden="true" />
  </button>
}

interface CardOption<T extends string> { value: T; title: string; subtitle?: string; tag?: string; swatch?: string; search: string }

/** A wrapping, scrolling grid of large radio cards (arrow keys move between them), with a search
 * field once the list is long. It needs no new layout however long the list grows. */
function CardGrid<T extends string>({ label, options, value, onChange }: { label: string; options: readonly CardOption<T>[]; value: T; onChange: (value: T) => void }) {
  const { t } = useTranslation()
  const name = useId()
  const [query, setQuery] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const searchable = options.length >= SEARCH_FROM
  useEffect(() => { field.current?.focus() }, [])
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = options.filter(option => words.every(word => `${option.title} ${option.subtitle ?? ''} ${option.search}`.toLowerCase().includes(word)))
  return <>
    {searchable && <label className="pick-search"><Search size={16} aria-hidden="true" />
      <input ref={field} type="search" value={query} placeholder={t('pauseSearch')} aria-label={t('pauseSearch')} onChange={event => setQuery(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && shown.length === 1) onChange(shown[0].value) }} />
      <span>{shown.length} / {options.length}</span></label>}
    <fieldset className="pick-grid" aria-label={label}>
      {shown.map(option => <label key={option.value} className="pick">
        {/* onClick as well as onChange: clicking the card already selected closes the drawer too. */}
        <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} onClick={() => { if (value === option.value) onChange(option.value) }} />
        {option.swatch && <span className="pick-swatch" style={{ background: option.swatch }} aria-hidden="true" />}
        <span className="pick-title">{option.title}</span>
        {option.subtitle && <span className="pick-sub">{option.subtitle}</span>}
        {option.tag && <span className="pick-tag">{option.tag}</span>}
      </label>)}
    </fieldset>
    {shown.length === 0 && <p className="pick-empty">{t('pauseSearchNone')}</p>}
  </>
}

const gridLines = 'linear-gradient(90deg, rgba(0, 0, 0, 0.32) 1px, transparent 1px) 0 0 / 14px 14px, linear-gradient(rgba(0, 0, 0, 0.32) 1px, transparent 1px) 0 0 / 14px 14px'
/** A map's swatch: its ground colours under a survey grid. */
function mapSwatch(map: MapDefinition) {
  if (map.flight?.scene === 'crimson') return 'linear-gradient(138deg, #4d2020, #c0502b 32%, #ffba79 44%, #186569 46%, #56bbb6 51%, #bc542c 54%, #6c2b28 74%, #eb9a55)'
  if (map.flight?.scene === 'falls') return 'linear-gradient(168deg, #b9d3e2, #5f8a5a 24%, #2f7f76 38%, #eef6f7 44%, #cfe2e4 66%, #2c5f55 74%, #1f3a24)'
  if (map.flight?.scene === 'alps') return 'linear-gradient(142deg, #e9f0f6, #a9b7c6 18%, #6d7175 34%, #4d6236 52%, #263d25 68%, #2b7f86 71%, #14566a)'
  if (map.flight?.scene === 'island') return 'linear-gradient(150deg, #eef3f8, #b9c4d0 20%, #6b6e72 38%, #55703a 52%, #2c4427 64%, #cdb98d 70%, #2d8f98 74%, #0a3557)'
  if (map.flight?.scene !== 'dev-grid') return `linear-gradient(128deg, #24647b, #52aba6 32%, #e4d8b2 35%, #78895b 43%, #a99a72 66%, #984e37 76%, #d28958)`
  const [low, mid, high, peak] = map.flight.palette.bands
  return `${gridLines}, linear-gradient(120deg, ${low} 0 46%, ${mid} 46% 60%, ${high} 60% 84%, ${peak} 84%)`
}
