/*
The Studio's three systems that need the real world: Maps, Weather, Exhaust and vapor. They share one
flight scene, the game's own, so what is seen here is what the player sees. Moving between them keeps
the map, the weather and the camera; only the panel, and what the aircraft does, changes.

The simulation stands still unless the jet is flown: by the pilot (Maps, Weather), or by a maneuver or
the keyboard (Exhaust and vapor). The camera and the sky run all the time (render/studio/studioView.ts).
*/
import { createRef, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useSessionSettings } from '../../app/sessionStore'
import { getAircraft, modelUrl, playgroundAircraft } from '../../content/aircraft'
import { defaultFlightMapId, flightMapIds, getMap, mapDayTime, weatherForFlight } from '../../content/maps'
import { defaultBotSetup } from '../../game/bot/botSetup'
import { FlightInput } from '../../game/input/FlightInput'
import type { PlayerStatus } from '../../game/playground/playerStatus'
import type { AircraftState, Vec3 } from '../../game/state/WorldState'
import type { DayTime } from '../../game/weather/daytime'
import type { WeatherKind } from '../../game/weather/presets'
import type { WeatherTuning } from '../../game/weather/tuning'
import { supportsWebGL2 } from '../../platform/webgl'
import { retryAircraftAsset } from '../../render/aircraft/assetLoader'
import type { GlassTuning } from '../../render/weather/glassWater'
import type { CloudQuality } from '../../render/graphicsSettings'
import { createStudioView, FASTEST, lookAtPlace, lookDirection, ORBIT_TOP, setOrbitPlane, SLOWEST, turnView, type StudioView } from '../../render/studio/studioView'
import { SceneBoundary } from '../../ui/components/SceneBoundary'
import { FlightInstruments, type HudDriver } from '../flight/FlightInstruments'
import { takePointer, useFlightControls } from '../flight/useFlightControls'
import { ZoneWarning, zoneGrey } from '../flight/ZoneWarning'
import type { FlightSession } from '../flight/session'
import { bindingNames } from '../settings/KeyPrompt'
import { useReducedMotion } from '../menu/hooks'
import { useStudioText, useTicking } from './controls'
import { DayDock } from './DayDock'
import { Details, Shots } from './Details'
import { EffectsPanel } from './EffectsPanel'
import { MapPanel } from './MapPanel'
import { MiniMap } from './MiniMap'
import { overview, placesOf, terrainOf, warp } from './places'
import { RouteDesk, useDesk } from './routes/desk'
import { createRide, shotAlong } from './routes/ride'
import { RouteDock } from './routes/RouteDock'
import { RouteMap } from './routes/RouteMap'
import { createRouteLines } from './routes/scene'
import { createSceneMarks } from './routes/sceneMarks'
import { whole } from './SceneParts'
import { isOwnLight } from './sky'
import { saveStudio, studioStore } from './store'
import { typing } from './typing'
import { WeatherPanel } from './WeatherPanel'
import '../flight/flight.css'

const FlightScene = lazy(() => import('../../render/FlightScene'))
export type StudioSystem = 'map' | 'weather' | 'effects'
/** Who flies: nobody (the simulation stands still), the pilot, or a maneuver. */
export type Flown = 'still' | 'pilot' | 'script'

/** What the panels need of the page. */
export interface Studio {
  session: FlightSession
  view: StudioView
  mapId: string
  chooseMap: (id: string) => void
  kind: WeatherKind
  /** `keepTuning`: the single values set on the last weather stay on this one. */
  chooseKind: (kind: WeatherKind, tuning?: WeatherTuning) => void
  tuning: WeatherTuning
  tune: (tuning: WeatherTuning) => void
  /** Edits of the water on the glass, and the water shown by hand (Weather, tab Glass). */
  glass: GlassTuning
  setGlass: (glass: GlassTuning) => void
  when: DayTime
  chooseWhen: (when: DayTime) => void
  /** Height of the snow line, metres; undefined = the map's own. */
  snowLine: number | undefined
  setSnowLine: (metres: number | undefined) => void
  eclipse: boolean
  setEclipse: (on: boolean) => void
  gradual: boolean
  setGradual: (on: boolean) => void
  clouds: CloudQuality
  setClouds: (quality: CloudQuality) => void
  aircraftId: string
  chooseAircraft: (id: string) => void
  status: PlayerStatus
  setStatus: (status: PlayerStatus) => void
  aircraftShown: boolean
  showAircraft: (on: boolean) => void
  /** Exhaust and vapor: the wind tunnel or a live flight. */
  way: EffectsWay
  setWay: (way: EffectsWay) => void
  /** Exhaust and vapor: whether the camera turns with the aircraft or keeps the horizon level. */
  plane: CameraPlane
  setPlane: (plane: CameraPlane) => void
  flown: Flown
  /** The jet has been flown on this map and is still whole. */
  canResume: boolean
  fly: (from: 'camera' | 'resume') => void
  /** Starts the simulation without the pilot's camera: a script's, or the keyboard's. */
  run: (as: 'pilot' | 'script') => void
  stop: () => void
  /** Puts a fresh aircraft in the air and clears the trails. */
  place: (position: Vec3, direction: Vec3, speed?: number) => void
  /** Stands the free camera somewhere, looking at a point. */
  lookFrom: (eye: Vec3, at: Vec3) => void
  /** The map's routes: what is shown, edited and flown. */
  desk: RouteDesk
  ready: boolean
}

export type EffectsWay = 'tunnel' | 'live'
export type CameraPlane = 'aircraft' | 'level'

/** The camera as it was left on a map, or over its south edge. */
function loadShot(view: StudioView, mapId: string) {
  const last = studioStore().shots[mapId]
  if (last) { view.eye.set(last.x, last.y, last.z); view.heading = last.heading; view.pitch = last.pitch } else overview(view, mapId)
}
/** Exhaust and vapor circles the aircraft, which is no place of its own on the map. */
function keepShot(view: StudioView, mapId: string) {
  if (view.camera === 'orbit') return
  const { x, y, z } = view.eye
  saveStudio({ speed: view.speed, shots: { ...studioStore().shots, [mapId]: { x, y, z, heading: view.heading, pitch: view.pitch } } })
}
const moveKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight']

/** `bar`: the place in the page's top bar for what the scene costs. */
export function StudioFlight({ system, bar }: { system: StudioSystem; bar: HTMLElement | null }) {
  const t = useStudioText(), { t: game } = useTranslation()
  const { controls, camera, cameraFov, keyboard, graphics: saved, audio } = useSessionSettings()
  const reducedMotion = useReducedMotion()
  const view = useMemo(() => { const fresh = createStudioView(); fresh.speed = studioStore().speed ?? fresh.speed; return fresh }, [])
  const [status, setStatus] = useState<PlayerStatus>({ immortal: true, unlimited: true, regen: { hp: false, gun: false, missiles: false, flares: true } })
  const session = useMemo<FlightSession>(() => ({ runtime: null, input: new FlightInput(controls, keyboard), preset: keyboard.preset, camera: { ...camera }, cameraFov, graphics: saved, running: false, targetDrone: null, bot: { ...defaultBotSetup }, course: null, playerStatus: status, flightCore: 'arcade', cameraRig: 'arcade', coreTuning: {}, cameraTrace: null, resetId: 0, timeScale: 1, reducedMotion, match: null, studio: view }), [])
  useEffect(() => { if (import.meta.env.DEV) (window as unknown as { __flight?: FlightSession }).__flight = session }, [session])

  const [mapId, setMapId] = useState(() => { const { mapId: last } = studioStore(); return last && flightMapIds.includes(last) ? last : defaultFlightMapId })
  const [aircraftId, setAircraftId] = useState(() => { const { aircraftId: last } = studioStore(); return playgroundAircraft.some(entry => entry.id === last) ? last! : playgroundAircraft[0].id })
  const mapKind = (id: string): WeatherKind => { const own = weatherForFlight({ mapId: id }); return typeof own === 'string' ? own : own.initial }
  const [kind, setKind] = useState<WeatherKind>(() => mapKind(mapId)), [tuning, setTuning] = useState<WeatherTuning>({})
  const [glass, setGlass] = useState<GlassTuning>(() => studioStore().glass ?? {})
  const [when, setWhen] = useState<DayTime>(() => mapDayTime(mapId)), [gradual, setGradual] = useState(false), [eclipse, setEclipse] = useState(false), [snowLine, setSnowLine] = useState<number>()
  // The Studio is for looking at clouds: with them off in Settings it still draws them, unless they are switched off here.
  const [clouds, setClouds] = useState<CloudQuality>(saved.clouds === 'off' ? 'medium' : saved.clouds)
  // Changed in Settings while the Studio is open, though, it is meant, off included.
  const savedClouds = useRef(saved.clouds)
  useEffect(() => { if (savedClouds.current !== saved.clouds) { savedClouds.current = saved.clouds; setClouds(saved.clouds) } }, [saved.clouds])
  const graphics = useMemo(() => ({ ...saved, clouds }), [saved, clouds])
  const [aircraftShown, setAircraftShown] = useState(false), [flown, setFlown] = useState<Flown>('still'), [canResume, setCanResume] = useState(false)
  // The tunnel starts with a level camera, or turning the aircraft would look like turning the world. Each way keeps its own choice.
  const [way, setWay] = useState<EffectsWay>('tunnel'), [planes, setPlanes] = useState<Record<EffectsWay, CameraPlane>>({ tunnel: 'level', live: 'aircraft' }), plane = planes[way]
  const setPlane = (next: CameraPlane) => setPlanes(last => ({ ...last, [way]: next }))
  const [ready, setReady] = useState(false), [failed, setFailed] = useState(false), [retry, setRetry] = useState(0), [pointerRefused, setPointerRefused] = useState(false)
  const [telemetry, setTelemetry] = useState<AircraftState | null>(null)
  const [webgl] = useState(supportsWebGL2)
  const indicators = useMemo(() => ({ stick: createRef<HTMLDivElement>(), hud: createRef<HudDriver>() }), [])
  const [desk] = useState(() => new RouteDesk()), ride = useRef<ReturnType<typeof createRide> | null>(null)
  if (desk.mapId !== mapId) desk.load(mapId)
  useDesk(desk)
  const surface = useRef<HTMLDivElement>(null), shown = useRef({ mapId, aircraftShown }); shown.current = { mapId, aircraftShown }

  // The session's copies of the saved settings, as on the flight page.
  useEffect(() => { session.input.mouse = { ...controls } }, [session, controls])
  useEffect(() => { session.input.keyboard = keyboard; session.preset = system === 'effects' ? 'keyboard' : keyboard.preset; session.input.clear() }, [session, keyboard, system])
  useEffect(() => { session.camera = { ...camera }; session.cameraFov = cameraFov; session.graphics = graphics; session.reducedMotion = reducedMotion; session.invalidate?.() }, [session, camera, cameraFov, graphics, reducedMotion])
  useEffect(() => { view.gradualSky = gradual }, [view, gradual])
  useEffect(() => { session.weatherTuning = tuning; session.invalidate?.() }, [session, tuning])

  // Water put on by hand belongs to the Weather page; the edited presets hold everywhere in the Studio.
  useEffect(() => { session.glassTuning = system === 'weather' ? glass : { ...glass, show: undefined }; session.invalidate?.() }, [session, glass, system])

  const stop = useCallback(() => {
    session.running = false; session.runtime?.pause(); session.input.clear(); setFlown('still')
    if (view.camera === 'game') {
      view.camera = 'free'; view.velocity.set(0, 0, 0); view.showAircraft = shown.current.aircraftShown
      setCanResume(session.runtime?.snapshot().aircraft[0].alive ?? false)
    }
    if (document.pointerLockElement) document.exitPointerLock()
    session.invalidate?.()
  }, [session, view])
  useFlightControls({ session, surface, pause: stop, fixedPreset: system === 'effects' })

  const place = useCallback((position: Vec3, direction: Vec3, speed?: number) => {
    session.runtime?.placePlayer(position, direction, speed); session.resetId++; session.invalidate?.()
  }, [session])
  const run = useCallback((as: 'pilot' | 'script') => {
    session.input.clear(); session.running = true; session.runtime?.resume(); setFlown(as)
    if (as === 'pilot') surface.current?.focus({ preventScroll: true })
  }, [session])
  const fly = useCallback(async (from: 'camera' | 'resume') => {
    setPointerRefused(false)
    try { if (session.preset === 'mouse') await takePointer(surface.current) } catch { setPointerRefused(true); return }
    // Out of a route's flight, the pilot takes the jet where it is.
    const route = ride.current?.start()
    desk.leave(); desk.setEdit('off'); view.ride = null
    if (from === 'camera') { if (route) place(route.position, route.direction, route.speed); else place({ ...view.eye }, lookDirection(view)) }
    view.command = null; view.camera = 'game'; view.showAircraft = true
    run('pilot')
    if (session.preset === 'mouse') session.input.engage()
  }, [session, view, place, run, desk])

  useEffect(() => { if (ready) setOrbitPlane(view, plane === 'aircraft') }, [ready, view, plane])
  // Each system starts from its own shot: Exhaust and vapor circles the aircraft, the others fly the free camera.
  useEffect(() => {
    if (!ready) return
    const effects = system === 'effects'
    // The routes belong to the Maps page.
    if (system !== 'map') { desk.leave(); desk.setEdit('off'); desk.setOpen(false); view.ride = null }
    if (effects) { keepShot(view, shown.current.mapId); view.camera = 'orbit'; view.showAircraft = true }
    else { view.camera = 'free'; view.showAircraft = shown.current.aircraftShown }
    return () => {
      stop()
      if (effects) { view.tunnel = null; view.command = null; view.exhaustStyle = null; view.vapor = null; session.vaporLab = undefined; session.timeScale = 1; setCanResume(false); session.runtime?.reset(); session.resetId++; loadShot(view, shown.current.mapId); view.camera = 'free' }
    }
  }, [ready, system, session, view, stop, desk])

  const onReady = useCallback(() => {
    loadShot(view, shown.current.mapId)
    setReady(true)
  }, [view])
  const onError = useCallback(() => { setFailed(true); stop() }, [stop])
  const onTelemetry = useCallback((state: AircraftState) => { if (session.running) setTelemetry(state) }, [session])

  const rebuild = () => { desk.leave(); view.ride = null; stop(); setReady(false); setFailed(false); setCanResume(false); setTelemetry(null); session.resetId++ }
  useEffect(() => {
    if (!ready) return
    // This map's: by the time of the last save the page may show another.
    const keep = () => keepShot(view, mapId), id = setInterval(keep, 1500)
    addEventListener('pagehide', keep)
    return () => { clearInterval(id); removeEventListener('pagehide', keep); keep() }
  }, [ready, view, mapId])

  const studio: Studio = {
    session, view, mapId, kind, tuning, glass, when, snowLine, setSnowLine, eclipse, setEclipse, gradual, setGradual, clouds, setClouds, aircraftId, status, aircraftShown, way, setWay, plane, setPlane, flown, canResume, stop, run, place, desk, ready,
    lookFrom: (eye, at) => { desk.leave(); view.camera = 'free'; view.eye.set(eye.x, eye.y, eye.z); lookAtPlace(view, at) },
    fly: from => void fly(from),
    chooseMap: id => { if (id === mapId) return; rebuild(); setMapId(id); setKind(mapKind(id)); setTuning(({ look }) => look ? { look } : {}); setWhen(mapDayTime(id)); setEclipse(false); setSnowLine(undefined); saveStudio({ mapId: id }) },
    chooseAircraft: id => { if (id === aircraftId) return; rebuild(); setAircraftId(id); saveStudio({ aircraftId: id }) },
    chooseKind: (next, patch) => { setKind(next); setTuning(last => patch ?? { ...last, weather: undefined }) },
    tune: setTuning,
    setGlass: next => { setGlass(next); saveStudio({ glass: { presets: next.presets, look: next.look } }) },
    chooseWhen: next => { setWhen(next); setTuning(last => ({ ...last, sun: undefined })) },
    setStatus: next => { setStatus(next); session.playerStatus = next; session.runtime?.setPlayerStatus(next) },
    showAircraft: on => { setAircraftShown(on); view.showAircraft = on || view.camera !== 'free' },
  }
  const marks = useRef<HTMLCanvasElement>(null), words = useRef({ ground: '' })
  words.current.ground = t('over ground', 'เหนือพื้น')
  useEffect(() => { desk.setReady(ready) }, [desk, ready, mapId])
  useEffect(() => {
    if (!surface.current || !marks.current) return
    const lines = createRouteLines(desk, view.overlay), over = createSceneMarks(desk, marks.current, surface.current, { free: () => view.camera !== 'game', words: () => words.current })
    const flight = ride.current = createRide(desk, view, () => { view.showAircraft = shown.current.aircraftShown || view.camera !== 'free' })
    view.onFrame = dt => {
      // A jet lost on this map would not be drawn: the route gets a fresh one.
      if (desk.ride.on && !view.ride && session.runtime && !session.runtime.snapshot().aircraft[0].alive) { place(flight.pose.position, { x: 1, y: 0, z: 0 }); setCanResume(false) }
      flight.step(dt); lines.update()
    }
    view.onPlaced = camera => over.draw(camera)
    return () => { view.onFrame = view.onPlaced = null; ride.current = null; view.ride = null; lines.dispose(); over.dispose() }
  }, [desk, view, session, place])
  useRouteKeys(desk, flown === 'pilot')
  useStudioCamera(surface, session, view, desk)
  const places = useMemo(() => placesOf(mapId), [mapId])
  const routing = system === 'map' && desk.active
  const piloting = flown === 'pilot' && system !== 'effects', grey = piloting ? zoneGrey(telemetry) : 0
  const Panel = system === 'map' ? MapPanel : system === 'weather' ? WeatherPanel : EffectsPanel

  return <div className="flight-root st-flight" data-piloting={piloting || undefined} data-flown={flown} data-grey={grey > 0 || undefined} data-edit={routing && desk.edit !== 'off' ? desk.edit : undefined} style={{ '--zone-grey': grey } as CSSProperties}>
    <div className="flight-scene" ref={surface} tabIndex={-1} aria-label={t(getMap(mapId).name)}>
      {webgl && !failed && <SceneBoundary key={`${aircraftId}-${retry}`} fallback={null} onError={onError}><Suspense fallback={null}>
        <FlightScene weather={kind} when={isOwnLight(mapId, when) ? undefined : when} eclipse={eclipse} snowLine={snowLine} indicators={indicators} aircraftId={getAircraft(aircraftId).id as never} mapId={mapId} flightCore="arcade" session={session} running={flown !== 'still'} targetDrone={false} graphics={graphics} audio={audio} onReady={onReady} onTelemetry={onTelemetry} onDown={stop} />
      </Suspense></SceneBoundary>}
    </div>
    <canvas className="st-marks" ref={marks} aria-hidden="true" />
    {piloting && <>
      <div className="flight-hud">
        <FlightInstruments driver={indicators.hud} />
        {keyboard.preset === 'mouse' && <div ref={indicators.stick} className="flight-stick" aria-hidden="true" hidden><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="36" pathLength="96" /><path d="M50 14V8M86 50H92M50 86V92M14 50H8" /></svg></div>}
        <p className="flight-controls">{game('controlsHint', bindingNames(keyboard.bindings))}</p>
      </div>
      <ZoneWarning state={telemetry} />
      <p className="st-leave"><kbd>Esc</kbd>{t('Back to the free camera, from here', 'กลับไปกล้องอิสระ ณ จุดนี้')}</p>
    </>}
    {!webgl || failed ? <div className="st-status" role="alert"><strong>{webgl ? t('The scene failed to load', 'โหลดฉากไม่สำเร็จ') : t('WebGL 2 is not available', 'ใช้ WebGL 2 ไม่ได้')}</strong>
      {webgl && <button type="button" className="st-button" onClick={() => { retryAircraftAsset(modelUrl(getAircraft(aircraftId))); setFailed(false); setReady(false); setRetry(n => n + 1) }}>{t('Try again', 'ลองใหม่')}</button>}</div>
      : !ready && <p className="st-status" role="status">{t('Building', 'กำลังสร้าง')} {t(getMap(mapId).name)}…</p>}
    {!piloting && <>
      {pointerRefused && <p className="st-alert" role="alert">{t('The browser refused the mouse. Wait a second, then try again.', 'Browser ไม่ให้ใช้เมาส์ รอ 1 วินาทีแล้วลองใหม่')}</p>}
      <div className="st-lower">
        <Details studio={studio} system={system}>
          {ready && system !== 'effects' && <MiniMap mapId={mapId} view={view} session={session} desk={desk} places={places} showAircraft={aircraftShown || canResume} onPick={(x, z) => warp(view, terrainOf(mapId), x, z)} />}
        </Details>
        <Shots studio={studio} system={system} />
        {routing ? <RouteDock desk={desk} places={places} onScrub={s => { const line = desk.line(); if (line) { const { eye, at } = shotAlong(line, s); studio.lookFrom(eye, at) } }} /> : <DayDock studio={studio} />}
      </div>
      {routing && desk.edit === 'top' && <RouteMap desk={desk} view={view} places={places} />}
      <Panel key={system} studio={studio} />
      {bar && createPortal(<FrameRate view={view} />, bar)}
    </>}
  </div>
}

function FrameRate({ view }: { view: StudioView }) {
  const t = useStudioText()
  useTicking(500)
  const { fps, calls } = view.cost
  return <p className="st-rate" data-slow={fps < 30 ? 'very' : fps < 55 ? 'some' : undefined}><b>{fps}</b> FPS<span>{whole(calls)} {t('draw calls', 'draw calls')}</span></p>
}

/** Space flies and stops; Delete, undo and Escape while a route is edited. */
function useRouteKeys(desk: RouteDesk, piloting: boolean) {
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (piloting || !desk.active || typing(e.target) || document.querySelector('dialog[open]')) return
      const editing = desk.edit !== 'off', command = e.ctrlKey || e.metaKey
      if (command && e.code === 'KeyZ' && editing) { if (e.shiftKey) desk.redo(); else desk.undo() }
      else if (command || e.altKey) return
      else if (e.code === 'Space' && !editing && !(e.target as HTMLElement | null)?.closest?.('button, a, summary')) { if (!e.repeat) desk.toggle() }
      else if ((e.code === 'Delete' || e.code === 'Backspace') && editing && desk.point !== null) desk.remove(desk.point)
      else if (e.code === 'Escape' && desk.point !== null) desk.pick(null)
      else if (e.code === 'Escape' && editing) desk.setEdit('off')
      else if (e.code === 'Escape' && desk.ride.on) desk.leave()
      else return
      e.preventDefault()
    }
    // A button pressed with the mouse gives its focus up, so that Space flies the route instead of pressing it again.
    const click = (e: MouseEvent) => { if (desk.active && e.detail) (e.target as HTMLElement | null)?.closest?.<HTMLElement>('button, summary')?.blur() }
    addEventListener('keydown', press); addEventListener('click', click)
    return () => { removeEventListener('keydown', press); removeEventListener('click', click) }
  }, [desk, piloting])
}

/** Drag to look or circle, wheel for distance, Alt and wheel for speed, WASD QE to move. Off while the pilot's camera is on. */
function useStudioCamera(surface: RefObject<HTMLDivElement | null>, session: FlightSession, view: StudioView, desk: RouteDesk) {
  useEffect(() => {
    const element = surface.current!, held = new Set<string>()
    const apply = () => {
      const axis = (plus: string, minus: string) => Number(held.has(plus)) - Number(held.has(minus))
      const free = view.camera === 'free'
      view.move = { right: free ? axis('KeyD', 'KeyA') : 0, up: free ? axis('KeyE', 'KeyQ') : 0, ahead: free ? axis('KeyW', 'KeyS') : 0, fast: held.has('ShiftLeft') || held.has('ShiftRight') }
    }
    const down = (e: KeyboardEvent) => {
      if (!moveKeys.includes(e.code) || view.camera !== 'free' || typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault(); held.add(e.code); apply()
    }
    const up = (e: KeyboardEvent) => { if (held.delete(e.code)) apply() }
    const drop = () => { held.clear(); apply() }
    let drag = false
    const press = (e: PointerEvent) => {
      if (view.camera === 'game' || e.button > 2) return
      drag = true; element.setPointerCapture(e.pointerId); (document.activeElement as HTMLElement | null)?.blur?.()
    }
    const move = (e: PointerEvent) => {
      if (!drag || view.camera === 'game') return
      if (view.camera === 'free') turnView(view, e.movementX, e.movementY)
      else if (view.camera === 'ride') { desk.ride.yaw -= e.movementX * .006; desk.ride.pitch = Math.max(-1.5, Math.min(1.5, desk.ride.pitch + e.movementY * .006)) }
      else {
        view.orbit.yaw -= e.movementX * .009
        view.orbit.elevation = Math.max(-ORBIT_TOP, Math.min(ORBIT_TOP, view.orbit.elevation + e.movementY * .009))
      }
    }
    const release = () => { drag = false }
    const wheel = (e: WheelEvent) => {
      if (view.camera === 'game') return
      e.preventDefault()
      const turn = Math.max(-120, Math.min(120, e.deltaY))
      if (view.camera === 'free') {
        // Only with Alt: a brush of a trackpad scrolls far enough to cut the speed to a tenth.
        if (e.altKey) view.speed = Math.min(FASTEST, Math.max(SLOWEST, view.speed * Math.exp(-turn * .002)))
      } else if (view.camera === 'ride') desk.ride.distance = Math.min(400, Math.max(12, desk.ride.distance * Math.exp(turn * .0015)))
      else view.orbit.distance = Math.min(400, Math.max(8, view.orbit.distance * Math.exp(turn * .0015)))
    }
    const menu = (e: Event) => { if (view.camera !== 'game') e.preventDefault() }
    addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('blur', drop)
    element.addEventListener('pointerdown', press); element.addEventListener('pointermove', move); element.addEventListener('pointerup', release); element.addEventListener('pointercancel', release)
    element.addEventListener('wheel', wheel, { passive: false }); element.addEventListener('contextmenu', menu)
    return () => {
      drop()
      removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('blur', drop)
      element.removeEventListener('pointerdown', press); element.removeEventListener('pointermove', move); element.removeEventListener('pointerup', release); element.removeEventListener('pointercancel', release)
      element.removeEventListener('wheel', wheel); element.removeEventListener('contextmenu', menu)
    }
  }, [surface, session, view, desk])
}
