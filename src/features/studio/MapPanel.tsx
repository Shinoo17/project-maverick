/* Maps: which one, places to go, the routes and their waypoints, the free camera, the aircraft, and what a frame costs. */
import { useState } from 'react'
import { Camera, Gauge, Map as MapIcon, MapPin, Plane, ArrowUpRight, Waypoints, X } from 'lucide-react'
import { playgroundAircraft } from '../../content/aircraft'
import { maps } from '../../content/maps'
import { FASTEST, lookDirection, SLOWEST } from '../../render/studio/studioView'
import { CopyButton, Group, Pick, Segments, Slider, TabPanel, Toggle, useStudioText, useTicking } from './controls'
import { mapBox, placesOf, terrainOf, visit, warp } from './places'
import { RoutesTab } from './routes/RoutesTab'
import { CloudQualityPick, FrameCost, SnowLine, WeatherGrid } from './SceneParts'
import { newId, saveStudio, studioStore, type Mark } from './store'
import type { Studio } from './StudioFlight'

export function MapPanel({ studio }: { studio: Studio }) {
  const t = useStudioText()
  const { view, mapId, ready, status } = studio, map = terrainOf(mapId), box = mapBox(mapId)
  const [marks, setMarks] = useState<Mark[]>(() => studioStore().marks[mapId] ?? []), [marksOf, setMarksOf] = useState(mapId)
  if (marksOf !== mapId) { setMarksOf(mapId); setMarks(studioStore().marks[mapId] ?? []) }
  const [goto, setGoto] = useState({ x: '', z: '', y: '' }), [fov, setFov] = useState(view.fov)
  const keep = (next: Mark[]) => { setMarks(next); saveStudio({ marks: { ...studioStore().marks, [mapId]: next } }) }
  const shot = () => ({ x: Math.round(view.eye.x), y: Math.round(view.eye.y), z: Math.round(view.eye.z), heading: Math.round(view.heading), pitch: Math.round(view.pitch) })
  const number = (text: string) => text.trim() === '' ? null : Number.isFinite(Number(text)) ? Number(text) : null
  const go = () => {
    const x = number(goto.x), z = number(goto.z), y = number(goto.y)
    warp(view, map, Math.min(box.x1 * 1.5, Math.max(box.x0 * 1.5, x ?? view.eye.x)), Math.min(box.z1 * 1.5, Math.max(box.z0 * 1.5, z ?? view.eye.z)))
    if (y !== null) view.eye.y = y
  }
  // Closing the panel to see more keeps the routes; another group puts them away.
  return <TabPanel system="map" onTab={id => { if (id !== null) studio.desk.setOpen(id === 'waypoints') }} tabs={[
    { id: 'map', icon: <MapIcon />, name: t('Map', 'แผนที่'), body: <>
      <Group>
        <div className="st-rows" role="group" aria-label={t('Maps', 'แผนที่')}>{maps.map(entry => <button key={entry.id} type="button" disabled={!entry.flight} aria-pressed={entry.id === mapId} onClick={() => studio.chooseMap(entry.id)}>{t(entry.name)}{!entry.flight && <small>{t('not built', 'ยังไม่สร้าง')}</small>}</button>)}</div>
      </Group>
      <Group title={t('Weather', 'สภาพอากาศ')}><WeatherGrid studio={studio} /><SnowLine studio={studio} /><CloudQualityPick studio={studio} /></Group>
    </> },
    { id: 'places', icon: <MapPin />, name: t('Places', 'สถานที่'), body: <>
      <Group><div className="st-rows is-two">{placesOf(mapId).map(place => <button key={place.id} type="button" disabled={!ready} onClick={() => visit(view, map, place)}>{t(place.name)}</button>)}</div></Group>
      <Group title={t('Marked views', 'มุมที่บันทึก')}>
        {marks.map(mark => <div className="st-mark" key={mark.id}>
          <button type="button" disabled={!ready} aria-label={`${t('Go to', 'ไปที่')} ${mark.name}`} onClick={() => { view.eye.set(mark.x, mark.y, mark.z); view.heading = mark.heading; view.pitch = mark.pitch }}><ArrowUpRight size={17} aria-hidden="true" /></button>
          <input type="text" value={mark.name} aria-label={t('Name of the view', 'ชื่อมุม')} onChange={e => keep(marks.map(entry => entry.id === mark.id ? { ...entry, name: e.target.value } : entry))} />
          <button type="button" aria-label={`${t('Remove', 'ลบ')} ${mark.name}`} onClick={() => keep(marks.filter(entry => entry.id !== mark.id))}><X size={16} aria-hidden="true" /></button>
        </div>)}
        <button type="button" className="st-button" disabled={!ready} onClick={() => keep([...marks, { ...shot(), id: newId(), name: `${t('View', 'มุม')} ${marks.length + 1}` }])}>{t('Mark this view', 'บันทึกมุมนี้')}</button>
      </Group>
    </> },
    { id: 'waypoints', icon: <Waypoints />, name: 'Waypoint', body: <RoutesTab studio={studio} /> },
    { id: 'camera', icon: <Camera />, name: t('Camera', 'กล้อง'), body: <>
      <Group>
        <Slider label={t('Field of view', 'มุมกว้าง')} value={fov} min={20} max={100} unit="°" base={60} onChange={value => { view.fov = value; setFov(value) }} />
        <CameraSpeed studio={studio} />
      </Group>
      <Group title={t('Go to a point', 'ไปที่พิกัด')}>
        <form className="st-goto" onSubmit={e => { e.preventDefault(); if (ready) go() }}>
          {(['x', 'z', 'y'] as const).map(axis => <label key={axis}><span>{axis === 'y' ? t('Altitude', 'ความสูง') : axis.toUpperCase()}</span><input type="text" inputMode="numeric" value={goto[axis]} onChange={e => setGoto({ ...goto, [axis]: e.target.value })} /></label>)}
          <button type="submit" className="st-button" disabled={!ready}>{t('Go', 'ไป')}</button>
        </form>
        <CopyButton text={() => JSON.stringify(shot())}>{t('Copy camera position', 'คัดลอกตำแหน่งกล้อง')}</CopyButton>
      </Group>
      <Group title={t('Keys', 'ปุ่ม')}><dl className="st-readout">{([[t('Look', 'หัน'), t('Drag', 'ลากเมาส์')], [t('Move', 'เคลื่อนที่'), 'W A S D'], [t('Down, up', 'ลง ขึ้น'), 'Q E'], [t('Six times faster', 'เร็วขึ้น 6 เท่า'), 'Shift'], [t('Change speed', 'ปรับความเร็ว'), t('Alt / Option + wheel', 'Alt / Option + ล้อเมาส์')], [t('Hide the controls', 'ซ่อนเครื่องมือ'), 'H']]).map(([name, key]) => <div key={name}><dt>{name}</dt><dd>{key}</dd></div>)}</dl></Group>
    </> },
    { id: 'aircraft', icon: <Plane />, name: t('Aircraft', 'เครื่องบิน'), body: <>
      <Group>
        <Pick label={t('Type', 'รุ่น')} value={studio.aircraftId} onChange={studio.chooseAircraft} options={playgroundAircraft.map(entry => ({ value: entry.id, name: `${entry.designation} ${entry.name}` }))} />
        <div className="st-row">
          <button type="button" className="st-button is-launch" disabled={!ready} onClick={() => studio.fly('camera')}>{t('Fly from here', 'บินจากตรงนี้')}</button>
          <button type="button" className="st-button" disabled={!ready || !studio.canResume} onClick={() => studio.fly('resume')}>{t('Resume flight', 'บินต่อ')}</button>
        </div>
        <Toggle label={t('Cannot crash or be lost', 'อมตะ')} checked={status.immortal} onChange={immortal => studio.setStatus({ ...status, immortal })} />
      </Group>
      <Group title={t('In the free camera', 'ในกล้องอิสระ')}>
        <Toggle label={t('Show the aircraft', 'แสดงเครื่องบิน')} checked={studio.aircraftShown} onChange={studio.showAircraft} />
        <button type="button" className="st-button" disabled={!ready} onClick={() => {
          // A length to judge the ground by: the jet hangs 45 m ahead, side on.
          const ahead = lookDirection(view), h = view.heading * Math.PI / 180
          studio.place({ x: view.eye.x + ahead.x * 45, y: view.eye.y + ahead.y * 45, z: view.eye.z + ahead.z * 45 }, { x: -Math.sin(h), y: 0, z: Math.cos(h) })
          studio.showAircraft(true)
        }}>{t('Put it in front, for scale', 'วางไว้หน้ากล้อง เพื่อเทียบขนาด')}</button>
      </Group>
    </> },
    { id: 'cost', icon: <Gauge />, name: t('Cost', 'ภาระ'), body: <Group><FrameCost studio={studio} /></Group> },
  ]} />
}

function CameraSpeed({ studio: { view } }: { studio: Studio }) {
  const t = useStudioText(), [, refresh] = useState(0)
  // The wheel changes it too.
  useTicking(250)
  const set = (value: number) => { view.speed = value; refresh(n => n + 1) }
  return <div>
    <Slider label={t('Speed', 'ความเร็ว')} unit="m/s" min={SLOWEST} max={FASTEST} stops={60} value={view.speed} onChange={set} />
    <Segments label={t('Camera speed', 'ความเร็วกล้อง')} value={Math.round(view.speed)} onChange={set} options={[10, 50, 250, 1000, 5000].map(value => ({ value, name: value.toLocaleString('en-US') }))} />
  </div>
}
