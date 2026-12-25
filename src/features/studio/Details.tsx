/* The lower left of the scene: what is shown, the few numbers worth a glance, and the shots a click away. */
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Play } from 'lucide-react'
import { getAircraft } from '../../content/aircraft'
import { getMap } from '../../content/maps'
import { readFlight } from '../../game/flight/readout'
import { weatherPresets } from '../../game/weather/presets'
import { tunedWeather } from '../../game/weather/tuning'
import { flightVaporConditions } from '../../render/vapor/conditions'
import { labConditions } from '../../render/vapor/mistModel'
import { orbitShot } from '../../render/studio/studioView'
import { Readout, Segments, useStudioText } from './controls'
import { groundAt, overview, placesOf, terrainOf, visit } from './places'
import { weatherIcons, whole } from './SceneParts'
import { cloudAngle, cloudDeck, sunOf, type CloudAngle } from './sky'
import type { Studio, StudioSystem } from './StudioFlight'

export function Details({ studio, system, children }: { studio: Studio; system: StudioSystem; children?: ReactNode }) {
  const t = useStudioText(), { t: game } = useTranslation()
  const { session, view, mapId, kind, ready, aircraftId } = studio, map = terrainOf(mapId), effects = system === 'effects'
  const jet = getAircraft(aircraftId)
  return <section className="st-details" aria-label={t('On screen now', 'ที่แสดงอยู่')}>
    {children}
    <h1>{effects ? jet.designation : t(getMap(mapId).name)}</h1>
    <p>{weatherIcons[kind]}{game(`weather_${kind}`)}{effects && <span>{t(getMap(mapId).name)}</span>}</p>
    <Readout className="st-stats" every={effects ? 120 : 160} label={t('Readings', 'ค่าที่อ่านได้')} rows={() => {
      if (!ready) return []
      if (!effects) return [
        [t('Altitude', 'ความสูง'), `${whole(view.eye.y)} m`], [t('Above ground', 'เหนือพื้น'), `${whole(view.eye.y - groundAt(map, view.eye.x, view.eye.z, view.eye.y))} m`],
        [t('Heading', 'ทิศ'), `${String(Math.round(view.heading) % 360).padStart(3, '0')}°`], [t('Camera speed', 'ความเร็วกล้อง'), `${whole(view.speed)} m/s`],
      ]
      const lab = session.vaporLab, state = session.runtime?.snapshot().aircraft[0]
      if (!lab && !state) return []
      const c = lab ? labConditions(lab.inputs) : flightVaporConditions(state!, view.air ?? undefined)
      return [['Mach', c.mach.toFixed(2)], [t('Angle of attack', 'มุมปะทะ'), `${c.aoa.toFixed(0)}°`], ['Load', `${c.g.toFixed(1)} G`],
        [t('Altitude', 'ความสูง'), `${whole(lab ? lab.inputs.alt : state!.position.y)} m`], [t('Power', 'กำลัง'), `${Math.round((view.tunnel ? view.tunnel.throttle : state ? readFlight(state).power : 0) * 100)}%`]]
    }} />
  </section>
}

const orbitShots: [en: string, th: string, yaw: number, elevation: number, distance: number][] = [
  ['Quarter', 'เฉียง', .85, .35, 26], ['Rear', 'หลัง', 0, .12, 20], ['Nozzle', 'ปากท่อ', .35, .08, 12], ['Side', 'ข้าง', Math.PI / 2, .05, 26], ['Front', 'หน้า', Math.PI - .4, .1, 24], ['Top', 'บน', 0, 1.45, 28], ['Wide', 'ไกล', .85, .3, 90],
]
const cloudShots: [CloudAngle, string, string][] = [['ground', 'Ground', 'จากพื้น'], ['under', 'Under clouds', 'ใต้เมฆ'], ['inside', 'In cloud', 'ในเมฆ'], ['above', 'Above clouds', 'เหนือเมฆ'], ['high', '15 km', '15 กม.'], ['sun', 'To the sun', 'หาดวงอาทิตย์']]

export function Shots({ studio, system }: { studio: Studio; system: StudioSystem }) {
  const t = useStudioText(), { view, mapId, ready } = studio, map = terrainOf(mapId)
  const shots: [string, () => void][] = system === 'effects' ? orbitShots.map(([en, th, yaw, elevation, distance]) => [t(en, th), () => orbitShot(view, { yaw, elevation, distance })])
    : system === 'weather' ? cloudShots.map(([id, en, th]) => [t(en, th), () => cloudAngle(view, id, cloudDeck(mapId, tunedWeather(weatherPresets[studio.kind], studio.tuning)), groundAt(map, view.eye.x, view.eye.z), sunOf(studio))])
      : [[t('Whole map', 'ทั้งแผนที่'), () => overview(view, mapId)], [t('On the ground', 'ระดับพื้น'), () => { view.eye.y = groundAt(map, view.eye.x, view.eye.z) + 2; view.pitch = 0 }], [t('Straight down', 'มองลง'), () => { view.pitch = -89 }], ...placesOf(mapId).slice(0, 2).map((place): [string, () => void] => [t(place.name), () => visit(view, map, place)])]
  return <div className="st-shots">
    {system === 'effects' && <Segments label={t('Camera plane', 'ระนาบกล้อง')} value={studio.plane} onChange={studio.setPlane}
      options={[{ value: 'aircraft', name: t('Camera turns with jet', 'กล้องหมุนตามเครื่องบิน') }, { value: 'level', name: t('Camera stays level', 'กล้องไม่หมุน') }]} />}
    <div role="group" aria-label={t('Camera shots', 'มุมกล้อง')}>{shots.map(([name, go]) => <button key={name} type="button" disabled={!ready} onClick={go}>{name}</button>)}</div>
    {system !== 'effects' && <button type="button" className="st-button is-launch" disabled={!ready} onClick={() => studio.fly('camera')}><Play size={15} fill="currentColor" aria-hidden="true" />{t('Fly from here', 'บินจากตรงนี้')}</button>}
  </div>
}
