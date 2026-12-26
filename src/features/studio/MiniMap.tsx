/*
North-up map of the ground under the free camera (mapView.ts). A click moves the camera there; dragging moves
the map, the wheel zooms about the pointer. The marks over it are drawn every frame from the live view, and the
routes with them while the Waypoint group is open.
*/
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Crosshair, Expand, Map as MapIcon, Shrink, SquareDashed } from 'lucide-react'
import type { FlightSession } from '../flight/session'
import type { StudioView } from '../../render/studio/studioView'
import { flightAttitude } from '../flight/telemetry'
import { drawEye, drawJet, MapView } from './mapView'
import { groundAt, type Place } from './places'
import type { RouteDesk } from './routes/desk'
import { drawRoutes } from './routes/plan'
import { useStudioText } from './controls'

export function MiniMap({ mapId, view, session, desk, places, showAircraft, onPick }: { mapId: string; view: StudioView; session: FlightSession; desk: RouteDesk; places: readonly Place[]; showAircraft: boolean; onPick: (x: number, z: number) => void }) {
  const t = useStudioText()
  const canvas = useRef<HTMLCanvasElement>(null), readout = useRef<HTMLParagraphElement>(null)
  const [large, setLarge] = useState(false), [open, setOpen] = useState(true)
  const shown = useMemo(() => new MapView(mapId), [mapId]), pointer = useRef<{ px: number; py: number } | null>(null)
  const live = useRef({ places, showAircraft }); live.current = { places, showAircraft }

  useEffect(() => {
    if (!canvas.current) return
    const element = canvas.current, context = element.getContext('2d')!
    let frame = 0
    const style = getComputedStyle(element), accent = style.getPropertyValue('--menu-accent').trim() || '#9ad7e8', amber = style.getPropertyValue('--menu-launch').trim() || '#ffb74a'
    const draw = () => {
      frame = requestAnimationFrame(draw)
      if (!shown.draw(element, context)) return
      const { unit, scale } = shown
      context.fillStyle = '#dae2e6'
      for (const place of live.current.places) context.fillRect(shown.px(place.z) - 1.5 * unit, shown.py(place.x) - 1.5 * unit, 3 * unit, 3 * unit)
      if (desk.active && desk.view.lines) drawRoutes(context, shown, desk, 1)
      const aircraft = live.current.showAircraft && !view.ride ? session.runtime?.snapshot().aircraft[0] : undefined
      if (aircraft) drawJet(context, shown, aircraft.position, (flightAttitude(aircraft.orientation).heading ?? 0) * Math.PI / 180, amber)
      if (view.ride) drawJet(context, shown, view.ride.position, view.heading * Math.PI / 180, '#fff')
      else drawEye(context, shown, view, accent)
      if (readout.current) {
        const at = pointer.current && shown.at(pointer.current.px, pointer.current.py)
        const near = at && live.current.places.find(place => Math.hypot(place.x - at.x, place.z - at.z) * scale < 9 * unit)
        const line = at ? `${near ? `${t(near.name)} · ` : ''}x ${Math.round(at.x)} · z ${Math.round(at.z)} · ${Math.round(groundAt(shown.map, at.x, at.z))} m` : t('Click to go there. Drag, wheel.', 'คลิกเพื่อไป · ลากเลื่อน · ล้อซูม')
        if (readout.current.textContent !== line) readout.current.textContent = line
      }
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [shown, view, session, desk, open, t('en', 'th')])

  useEffect(() => {
    if (!canvas.current) return
    const element = canvas.current
    const wheel = (e: WheelEvent) => { e.preventDefault(); const { px, py } = at(e); shown.wheel(e.deltaY, px, py) }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [shown, open])

  const drag = useRef<{ x: number; y: number; far: boolean } | null>(null)
  const at = (e: { clientX: number; clientY: number }) => { const rect = canvas.current!.getBoundingClientRect(); return { px: (e.clientX - rect.left) * canvas.current!.clientWidth / rect.width, py: (e.clientY - rect.top) * canvas.current!.clientHeight / rect.height } }
  if (!open) return <button type="button" className="st-chip is-glass" onClick={() => setOpen(true)}><MapIcon size={16} aria-hidden="true" />{t('Minimap', 'แผนที่ย่อ')}</button>
  return <section className="st-map" data-large={large || undefined} aria-label={t('Minimap', 'แผนที่ย่อ')}>
    <canvas ref={canvas}
      onPointerDown={e => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, far: false } } }}
      onPointerMove={e => {
        pointer.current = at(e)
        const from = drag.current
        if (!from) return
        if (!from.far && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 5) return
        from.far = true
        shown.drag(e.clientX - from.x, e.clientY - from.y)
        from.x = e.clientX; from.y = e.clientY
      }}
      onPointerUp={e => {
        const from = drag.current; drag.current = null
        if (!from || from.far) return
        const { px, py } = at(e), { x, z } = shown.at(px, py)
        onPick(x, z)
      }}
      onPointerCancel={() => { drag.current = null }} onPointerLeave={() => { pointer.current = null }} />
    <span className="st-map-north" aria-hidden="true">N</span>
    <div className="st-map-tools">
      {([[t('Whole map', 'ทั้งแผนที่'), <SquareDashed />, () => shown.show({ ...shown.full }, true)],
        [t('Around the camera', 'รอบกล้อง'), <Crosshair />, () => shown.show({ x: view.eye.x, z: view.eye.z, half: shown.window.half < shown.full.half ? shown.window.half : shown.full.half / 5 }, true)],
        [large ? t('Smaller', 'ย่อ') : t('Larger', 'ขยาย'), large ? <Shrink /> : <Expand />, () => setLarge(!large)],
        [t('Close the minimap', 'ปิดแผนที่ย่อ'), <ChevronDown />, () => setOpen(false)]] as const).map(([name, icon, act]) => <button key={name} type="button" title={name} aria-label={name} onClick={act}>{icon}</button>)}
    </div>
    <p ref={readout} />
  </section>
}
