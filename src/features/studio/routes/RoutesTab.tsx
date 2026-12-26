/* The Waypoint group of the Maps panel: what is shown, which route, the flight along it, and its editing. */
import { useMemo, useState } from 'react'
import { Box, Eye, EyeOff, Map as MapIcon, Plus, Redo2, Trash2, Undo2 } from 'lucide-react'
import { CopyButton, Fold, Group, Segments, Slider, Toggle, useStudioText } from '../controls'
import { lookDirection } from '../../../render/studio/studioView'
import { whole } from '../SceneParts'
import { parseWaypoints } from '../store'
import type { Studio } from '../StudioFlight'
import { HEIGHTS, SPEEDS, useDesk, type RouteDesk } from './desk'
import { heightMode, inspect } from './line'
import { shotAlong } from './ride'
import { HARDEST } from './RouteDock'

const kilometres = (metres: number) => `${(metres / 1000).toFixed(1)} km`
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

export function RoutesTab({ studio }: { studio: Studio }) {
  const t = useStudioText(), desk = useDesk(studio.desk), { view, ready } = studio, routes = desk.routes(), route = desk.route()
  const add = () => {
    const { eye } = view, ahead = lookDirection({ heading: view.heading, pitch: 0 })
    desk.add(`${t('Route', 'เส้นทาง')} ${routes.length + 1}`, { x: eye.x + ahead.x * 500, z: eye.z + ahead.z * 500 }, { x: eye.x + ahead.x * 3000, z: eye.z + ahead.z * 3000 })
    desk.setEdit('top')
  }
  return <>
    <Group>
      <Toggle label={t('Lines', 'เส้นทาง')} checked={desk.view.lines} onChange={lines => desk.show({ lines })} />
      <Toggle label={t('Waypoints', 'Waypoint')} checked={desk.view.marks} onChange={marks => desk.show({ marks })} />
    </Group>
    <Group title={t('Routes', 'เส้นทางทั้งหมด')}>
      <div className="st-routes" role="group" aria-label={t('Routes', 'เส้นทางทั้งหมด')}>
        {routes.map(entry => {
          const line = desk.line(entry.id), name = t(entry.name)
          return <div key={entry.id} data-hidden={!entry.shown || undefined}>
            <button type="button" aria-pressed={entry.id === desk.selected} onClick={() => desk.select(entry.id)}><i style={{ background: entry.colour }} /><span>{name}{entry.edited && <em title={t('Edited in the Studio', 'แก้ไขใน Studio')}> *</em>}</span><small>{line ? kilometres(line.length) : ''}</small></button>
            <button type="button" aria-label={`${entry.shown ? t('Hide', 'ซ่อน') : t('Show', 'แสดง')} ${name}`} aria-pressed={entry.shown} onClick={() => desk.showRoute(entry.id, !entry.shown)}>{entry.shown ? <Eye size={17} aria-hidden="true" /> : <EyeOff size={17} aria-hidden="true" />}</button>
          </div>
        })}
      </div>
      <button type="button" className="st-button st-with-icon" disabled={!ready} onClick={add}><Plus size={16} aria-hidden="true" />{t('New route from the camera', 'สร้างเส้นทางใหม่จากกล้อง')}</button>
    </Group>
    {route && <>
      <Group title={t('Fly the route', 'จำลองการบิน')}>
        <Segments label={t('Camera', 'กล้อง')} value={desk.view.camera} onChange={camera => desk.show({ camera })} options={[{ value: 'chase', name: t('Behind the jet', 'ตามหลังเครื่อง') }, { value: 'nose', name: t('From the nose', 'จากหัวเครื่อง') }]} />
        <Slider label={t('Speed', 'ความเร็ว')} unit="km/h" min={SPEEDS[0]} max={SPEEDS[1]} step={10} base={900} value={desk.view.speed} onChange={speed => desk.show({ speed })} />
        <button type="button" className="st-button is-launch" disabled={!ready} onClick={() => desk.toggle()}>{desk.ride.playing ? t('Pause', 'หยุด') : desk.ride.on ? t('Go on', 'บินต่อ') : t('Fly this route', 'บินเส้นทางนี้')}</button>
      </Group>
      <Group title={t('Edit', 'แก้ไข')}>
        <div className="st-kinds is-two" role="group" aria-label={t('Edit', 'แก้ไข')}>
          <button type="button" disabled={!ready} aria-pressed={desk.edit === 'top'} onClick={() => desk.setEdit(desk.edit === 'top' ? 'off' : 'top')}><MapIcon aria-hidden="true" />{t('Top view', 'แผนที่ 2D')}</button>
          <button type="button" disabled={!ready} aria-pressed={desk.edit === 'scene'} onClick={() => desk.setEdit(desk.edit === 'scene' ? 'off' : 'scene')}><Box aria-hidden="true" />{t('In the scene', 'ในฉาก 3D')}</button>
        </div>
        {desk.edit === 'off' ? null : <Editor desk={desk} studio={studio} />}
      </Group>
      <Report desk={desk} />
      <RouteFile key={`${desk.mapId}-${route.id}`} desk={desk} />
    </>}
  </>
}

function Editor({ desk, studio }: { desk: RouteDesk; studio: Studio }) {
  const t = useStudioText(), points = desk.waypoints(), { point: index } = desk, point = index === null ? undefined : points[index], at = index === null ? null : desk.place(index)
  const route = desk.route()!, shared = index === null ? [] : desk.sharedWith(index), mode = point && heightMode(point)
  /** One undo step for a whole drag of a slider. */
  const [grip, setGrip] = useState('')
  const once = (what: string) => { if (grip !== what) { desk.begin(); setGrip(what) } }
  const look = () => {
    if (!at || index === null) return
    const line = desk.line()!, shot = shotAlong(line, line.marks[index])
    desk.setEdit('scene'); desk.seek(line.marks[index])
    studio.lookFrom(shot.eye, shot.at)
  }
  return <div className="st-edit" onPointerUp={() => setGrip('')} onKeyUp={() => setGrip('')}>
    <div className="st-row">
      <button type="button" className="st-button st-with-icon" disabled={!desk.canUndo} title="Ctrl / ⌘ Z" onClick={() => desk.undo()}><Undo2 size={16} aria-hidden="true" />{t('Undo', 'ย้อนกลับ')}</button>
      <button type="button" className="st-button st-with-icon" disabled={!desk.canRedo} title="Ctrl / ⌘ Shift Z" onClick={() => desk.redo()}><Redo2 size={16} aria-hidden="true" />{t('Redo', 'ทำซ้ำ')}</button>
    </div>
    {point && at && index !== null ? <div className="st-point">
      <h3>Waypoint {index + 1}<span>{whole(at.y)} m · {t('over ground', 'เหนือพื้น')} {whole(at.y - desk.line()!.groundAt(desk.line()!.marks[index]))} m</span></h3>
      <Segments label={t('Height', 'ความสูง')} value={mode!} onChange={next => desk.setMode(index, next)} options={[{ value: 'auto', name: t('Auto', 'อัตโนมัติ') }, { value: 'ground', name: t('Over ground', 'จากพื้น') }, { value: 'altitude', name: t('Altitude', 'ระดับ') }]} />
      {mode === 'auto' ? <p className="st-hint">{t(`Follows the ground at the route’s clearance, ${route.clearance} m.`, `สูงตามพื้น ใช้ระยะห่างของเส้นทาง ${route.clearance} m`)}</p>
        : mode === 'ground' ? <Slider label={t('Over the ground', 'สูงจากพื้น')} unit="m" min={HEIGHTS[0]} max={HEIGHTS[1]} step={5} value={point.agl!} onChange={value => { once(`agl${index}`); desk.setValue(index, value) }} />
          : <Slider label={t('Altitude', 'ระดับความสูง')} unit="m" min={0} max={Math.max(5000, Math.ceil(point.y! / 1000) * 1000)} step={5} value={point.y!} onChange={value => { once(`y${index}`); desk.setValue(index, value) }} />}
      <Toggle label={t('Players see this waypoint', 'ผู้เล่นเห็นจุดนี้')} checked={!!point.guide} onChange={guide => desk.setGuide(index, guide)} />
      {shared.length > 0 && <p className="st-hint">{t('Shared with', 'ใช้ร่วมกับ')} {shared.map(entry => t(entry.name)).join(', ')}</p>}
      <div className="st-row">
        <button type="button" className="st-button" onClick={look}>{t('Look at it', 'ไปดูจุดนี้')}</button>
        <button type="button" className="st-button st-with-icon" disabled={!desk.canRemove(index)} title="Delete" onClick={() => desk.remove(index)}><Trash2 size={15} aria-hidden="true" />{t('Remove', 'ลบจุด')}</button>
      </div>
    </div> : <p className="st-hint">{desk.edit === 'top' ? t('Drag a waypoint to move it. Click the line to add one, or open ground to carry the route on.', 'ลากจุดเพื่อย้าย คลิกบนเส้นเพื่อแทรกจุด คลิกที่ว่างเพื่อต่อปลายเส้น')
      : t('Drag a waypoint over the map, or its arrows for height. Click the line to add one, double click the ground to carry the route on.', 'ลากจุดเพื่อย้าย ลากลูกศรเพื่อปรับความสูง คลิกบนเส้นเพื่อแทรกจุด ดับเบิลคลิกที่พื้นเพื่อต่อปลายเส้น')}</p>}
    <Slider label={t('Clearance of the route', 'ระยะห่างจากพื้นของเส้นทาง')} unit="m" min={30} max={1000} step={5} value={route.clearance} onChange={value => { once('clearance'); desk.setClearance(value) }} />
    {route.own ? <>
      <label className="st-field"><span>{t('Name', 'ชื่อเส้นทาง')}</span><input type="text" value={t(route.name)} onChange={e => desk.rename(e.target.value)} /></label>
      <button type="button" className="st-button" onClick={() => desk.removeRoute()}>{t('Remove this route', 'ลบเส้นทางนี้')}</button>
    </> : <button type="button" className="st-button" disabled={!route.edited} onClick={() => desk.reset()}>{t('Back to the map’s own route', 'คืนค่าเส้นทางเดิมของแผนที่')}</button>}
  </div>
}

/** What the line asks of a jet at the speed set above. */
function Report({ desk }: { desk: RouteDesk }) {
  const t = useStudioText(), line = desk.line(), points = desk.waypoints(), speed = desk.view.speed / 3.6
  const report = useMemo(() => line && inspect(line, speed), [line, speed])
  if (!line || !report) return null
  const at = (s: number) => `${t('km', 'กม.')} ${(s / 1000).toFixed(1)}`, tight = report.load > HARDEST
  return <Group title={t('Check', 'ผลตรวจเส้น')} note={`${points.length} ${t('waypoints', 'จุด')}`}>
    <dl className="st-readout">
      <div><dt>{t('Players see', 'ผู้เล่นเห็น')}</dt><dd>{points.filter(point => point.guide).length} / {points.length} {t('waypoints', 'จุด')}</dd></div>
      <div><dt>{t('Length, time', 'ระยะทาง เวลา')}</dt><dd>{kilometres(line.length)}, {clock(line.flown / speed)}</dd></div>
      <div><dt>{t('Hardest turn', 'แรง G สูงสุด')}</dt><dd data-bad={tight || undefined}>{report.load.toFixed(1)} G, {at(report.loadAt)}</dd></div>
      <div><dt>{t('Lowest over ground', 'ต่ำสุดเหนือพื้น')}</dt><dd>{whole(report.lowest)} m, {at(report.lowestAt)}</dd></div>
    </dl>
    {tight && <p className="st-warn">{t(`Over ${HARDEST} G at this speed. Widen the turn or fly slower.`, `เกิน ${HARDEST} G ที่ความเร็วนี้ ขยายโค้งหรือลดความเร็ว`)}</p>}
    {report.hits.length > 0 && <p className="st-warn">{t('Runs into the ground or a structure at', 'เส้นชนพื้นหรือสิ่งปลูกสร้างที่')} {report.hits.slice(0, 4).map(at).join(', ')}{report.hits.length > 4 && ` +${report.hits.length - 4}`}</p>}
  </Group>
}

function RouteFile({ desk }: { desk: RouteDesk }) {
  const t = useStudioText(), [text, setText] = useState(''), [wrong, setWrong] = useState(false)
  const json = () => `[\n${desk.waypoints().map(point => `  ${JSON.stringify(point)}`).join(',\n')}\n]`
  const use = () => {
    let list = null
    try { list = parseWaypoints(JSON.parse(text)) } catch { /* said below */ }
    if (list && desk.replace(list)) { setText(''); setWrong(false) } else setWrong(true)
  }
  return <div className="st-group st-file"><Fold title="JSON">
    <CopyButton text={json}>{t('Copy the waypoints', 'คัดลอก Waypoint')}</CopyButton>
    <textarea rows={4} spellCheck={false} value={text} placeholder='[{"x": 0, "z": 0, "agl": 150}, …]' aria-label={t('Waypoints as JSON', 'Waypoint แบบ JSON')} onChange={e => { setText(e.target.value); setWrong(false) }} />
    {wrong && <p className="st-warn" role="alert">{t('Not a list of at least two waypoints {x, z}.', 'อ่านไม่ได้ ต้องเป็นรายการ {x, z} อย่างน้อย 2 จุด')}</p>}
    <button type="button" className="st-button" disabled={!text.trim()} onClick={use}>{t('Use these waypoints', 'ใช้ Waypoint นี้')}</button>
  </Fold></div>
}
