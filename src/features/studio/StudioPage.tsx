/*
The Studio: the developer's page for looking at one system of the game at a time (docs/game-design/20-game-shell.md).
Its front page lists the systems; each system fills the window with the scene, and its controls float over it.
Not linked from the menus: open `#/studio`.
*/
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { CloudSun, Eye, EyeOff, Flame, Map as MapIcon, Maximize, Shapes } from 'lucide-react'
import { routes, type StudioRouteId } from '../../app/routes'
import { selectLocale, useSessionSettings } from '../../app/sessionStore'
import { flightMaps, maps } from '../../content/maps'
import { weatherKinds } from '../../game/weather/presets'
import { lookControls, weatherControls } from '../../game/weather/tuning'
import { Logo } from '../../ui/components/Logo'
import { useStudioText } from './controls'
import { maneuvers } from './maneuvers'
import type { StudioSystem } from './StudioFlight'
import { StudioSettings } from './StudioSettings'
import { typing } from './typing'
import '../menu/menu.css'
import './studio.css'

const StudioFlight = lazy(() => import('./StudioFlight').then(module => ({ default: module.StudioFlight })))
const ModelsStudio = lazy(() => import('./ModelsStudio').then(module => ({ default: module.ModelsStudio })))
const flightSystems: Partial<Record<StudioRouteId, StudioSystem>> = { studioMap: 'map', studioWeather: 'weather', studioEffects: 'effects' }
/** Taken in the Studio itself with the controls hidden. */
const picture = (name: string) => `${import.meta.env.BASE_URL}assets/studio/${name}.webp`

export function StudioPage({ route }: { route: StudioRouteId }) {
  const t = useStudioText(), { locale } = useSessionSettings()
  const [bar, setBar] = useState<HTMLElement | null>(null), [bare, setBare] = useState(false)
  const values = Object.keys(weatherControls).length + Object.keys(lookControls).length
  const systems: { route: StudioRouteId; icon: ReactNode; image: string; name: string; what: string; count: string }[] = [
    { route: 'studioMap', icon: <MapIcon />, image: 'map', name: t('Maps', 'แผนที่'), what: t('Fly the camera anywhere, warp from the minimap, take the jet from any point.', 'เลื่อนกล้องไปได้ทุกที่ วาปจากแผนที่ย่อ แล้วขึ้นบินจากจุดนั้น'), count: t(`${flightMaps.length} built, ${maps.length - flightMaps.length} planned`, `สร้างแล้ว ${flightMaps.length} วางแผนไว้ ${maps.length - flightMaps.length}`) },
    { route: 'studioWeather', icon: <CloudSun />, image: 'weather', name: t('Weather', 'สภาพอากาศ'), what: t('Slide through the day and set every value of the clouds, the air and the light.', 'เลื่อนเวลาได้ทั้งวัน และปรับทุกค่าของเมฆ อากาศ และแสง'), count: t(`${weatherKinds.length} presets, ${values} values`, `${weatherKinds.length} preset ${values} ค่า`) },
    { route: 'studioEffects', icon: <Flame />, image: 'effects', name: t('Exhaust and vapor', 'ไอพ่นและ Vapor'), what: t('Set the air and the engine by hand, or let the flight physics drive both.', 'ตั้งอากาศและเครื่องยนต์เอง หรือให้ฟิสิกส์การบินขับ effect'), count: t(`${maneuvers.length} maneuvers`, `${maneuvers.length} ท่าบิน`) },
    { route: 'studioModels', icon: <Shapes />, image: 'models', name: t('Models', 'โมเดล'), what: t('Aircraft, weapons, structures and terrain pieces, with their size and cost.', 'เครื่องบิน อาวุธ สิ่งปลูกสร้าง และชิ้นส่วนภูมิประเทศ พร้อมขนาดและภาระการวาด'), count: t('Every map’s own pieces', 'ชิ้นส่วนของทุกแผนที่') },
  ]
  useEffect(() => { document.title = route === 'studio' ? 'Studio · Maverick' : `${systems.find(system => system.route === route)?.name} · Studio`; })
  useEffect(() => { const title = 'Project Maverick'; return () => { document.title = title } }, [])
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      // While the keyboard flies the jet, every key is the pilot's.
      if (e.code !== 'KeyH' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector('.st-flight[data-flown="pilot"]')) return
      setBare(on => !on)
    }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  }, [])
  const flight = flightSystems[route], home = route === 'studio'
  return <main className="menu studio" data-route={route} data-bare={bare && !home || undefined}>
    <header className="st-top">
      <a className="st-brand" href={home ? routes.home : routes.studio} aria-label={home ? t('Maverick Studio. To the game', 'Maverick Studio ไปที่เกม') : t('Maverick Studio. To the front page', 'Maverick Studio ไปหน้าแรก')}><Logo height={34} /><strong>Maverick</strong><span>Studio</span></a>
      {!home && <nav aria-label={t('Systems', 'ระบบ')}>{systems.map(system => <a key={system.route} href={routes[system.route]} aria-current={system.route === route ? 'page' : undefined}>{system.icon}<span>{system.name}</span></a>)}</nav>}
      <div className="st-tools">
        <div className="st-bar-slot" ref={setBar} />
        <div className="st-lang" role="group" aria-label={t('Language', 'ภาษา')}>
          <button type="button" aria-pressed={locale === 'th'} onClick={() => selectLocale('th')}>TH</button><button type="button" aria-pressed={locale === 'en'} onClick={() => selectLocale('en')}>EN</button>
        </div>
        <button type="button" className="st-tool" title={t('Full screen', 'เต็มจอ')} aria-label={t('Full screen', 'เต็มจอ')} onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined)}><Maximize size={18} aria-hidden="true" /></button>
        <StudioSettings />
        {!home && <button type="button" className="st-tool is-eye" title={`${bare ? t('Show the controls', 'แสดงเครื่องมือ') : t('Hide the controls', 'ซ่อนเครื่องมือ')} (H)`} aria-label={t('Hide the controls', 'ซ่อนเครื่องมือ')} aria-pressed={bare} onClick={() => setBare(!bare)}>{bare ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button>}
      </div>
    </header>
    {home && <ul className="st-home" aria-label={t('Systems', 'ระบบ')}>{systems.map(system => <li key={system.route}><a href={routes[system.route]}>
      <img src={picture(system.image)} alt="" />
      <div>{system.icon}<h2>{system.name}</h2><p>{system.what}</p><small>{system.count}</small></div>
    </a></li>)}</ul>}
    <Suspense fallback={<p className="st-status" role="status">{t('Loading', 'กำลังโหลด')}…</p>}>
      {flight ? <StudioFlight system={flight} bar={bar} /> : route === 'studioModels' ? <ModelsStudio /> : null}
    </Suspense>
  </main>
}
