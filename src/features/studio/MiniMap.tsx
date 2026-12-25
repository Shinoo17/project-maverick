/*
North-up map of the ground under the free camera. A click moves the camera there; dragging moves the
map, the wheel zooms about the pointer. The relief of the window on screen is drawn in slices (relief.ts)
once the map stops moving; the marks over it are drawn every frame from the live view.
*/
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Crosshair, Expand, Map as MapIcon, Shrink, SquareDashed } from 'lucide-react'
import type { FlightSession } from '../flight/session'
import type { StudioView } from '../../render/studio/studioView'
import { flightAttitude } from '../flight/telemetry'
import { drawRelief, type MapWindow, type Relief } from './relief'
import { groundAt, mapBox, terrainOf, type Place } from './places'
import { useStudioText } from './controls'

const PIXELS = 300
/** Closest zoom, metres from the centre to each side. */
const MIN_HALF = 300
/** Milliseconds of relief a frame. */
const SLICE = 5

/** Drawn pictures of whole maps, so coming back to one is instant. */
const whole = new Map<string, Relief>()

function paint(relief: Relief) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = relief.size
  canvas.getContext('2d')!.putImageData(new ImageData(relief.pixels, relief.size, relief.size), 0, 0)
  return { canvas, window: relief.window }
}

export function MiniMap({ mapId, view, session, places, showAircraft, onPick }: { mapId: string; view: StudioView; session: FlightSession; places: readonly Place[]; showAircraft: boolean; onPick: (x: number, z: number) => void }) {
  const t = useStudioText()
  const canvas = useRef<HTMLCanvasElement>(null), readout = useRef<HTMLParagraphElement>(null)
  const [large, setLarge] = useState(false), [open, setOpen] = useState(true)
  const box = mapBox(mapId), full: MapWindow = { x: (box.x0 + box.x1) / 2, z: (box.z0 + box.z1) / 2, half: Math.max(box.x1 - box.x0, box.z1 - box.z0) / 2 }
  const shown = useRef<MapWindow>({ ...full }), moved = useRef(0), pointer = useRef<{ px: number; py: number } | null>(null)
  const live = useRef({ places, showAircraft }); live.current = { places, showAircraft }

  useEffect(() => {
    if (!canvas.current) return
    const element = canvas.current, context = element.getContext('2d')!, map = terrainOf(mapId)
    const inside = (x: number, z: number) => x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1
    shown.current = { ...full }; moved.current = 0
    const kept = whole.get(mapId)
    let layers = kept ? [paint(kept)] : [], work: Generator<undefined, Relief> | null = null, wanted = kept ? 'done' : '', frame = 0
    const style = getComputedStyle(element), accent = style.getPropertyValue('--menu-accent').trim() || '#9ad7e8', amber = style.getPropertyValue('--menu-launch').trim() || '#ffb74a'
    const draw = () => {
      frame = requestAnimationFrame(draw)
      const now = performance.now(), window = shown.current, isWhole = window.half === full.half && window.x === full.x && window.z === full.z
      const size = Math.round(element.clientWidth * Math.min(2, devicePixelRatio))
      if (!size) return
      if (element.width !== size) element.width = element.height = size
      // The whole map comes first; then any closer window, a moment after the hand rests.
      const key = isWhole ? 'done' : `${window.x}/${window.z}/${window.half}`
      if (!work && wanted !== key && (!layers.length || !isWhole) && now - moved.current > 220) {
        work = drawRelief(map, layers.length ? { ...window } : full, PIXELS, inside)
        wanted = layers.length ? key : 'done'
      } else if (work && wanted !== key && wanted !== 'done') work = null
      for (const until = now + SLICE; work && performance.now() < until;) {
        const next = work.next()
        if (!next.done) continue
        if (wanted === 'done') whole.set(mapId, next.value)
        layers = [...layers.slice(0, 1), paint(next.value)]
        work = null
      }
      const scale = size / (2 * window.half), px = (z: number) => (z - window.z) * scale + size / 2, py = (x: number) => size / 2 - (x - window.x) * scale
      context.fillStyle = '#0c141b'; context.fillRect(0, 0, size, size)
      for (const { canvas: picture, window: at } of layers) {
        const side = 2 * at.half * scale
        context.drawImage(picture, px(at.z - at.half), py(at.x + at.half), side, side)
      }
      const unit = size / element.clientWidth
      context.lineWidth = unit; context.strokeStyle = 'rgba(174,201,211,.5)'
      context.strokeRect(px(box.z0), py(box.x1), (box.z1 - box.z0) * scale, (box.x1 - box.x0) * scale)
      context.fillStyle = '#dae2e6'
      for (const place of live.current.places) context.fillRect(px(place.z) - 1.5 * unit, py(place.x) - 1.5 * unit, 3 * unit, 3 * unit)
      const aircraft = live.current.showAircraft ? session.runtime?.snapshot().aircraft[0] : undefined
      if (aircraft) {
        const heading = (flightAttitude(aircraft.orientation).heading ?? 0) * Math.PI / 180
        context.save(); context.translate(px(aircraft.position.z), py(aircraft.position.x)); context.rotate(heading); context.scale(unit, unit)
        context.fillStyle = amber; context.beginPath(); context.moveTo(0, -8); context.lineTo(5, 6); context.lineTo(0, 3); context.lineTo(-5, 6); context.fill(); context.restore()
      }
      context.save(); context.translate(px(view.eye.z), py(view.eye.x)); context.rotate(view.heading * Math.PI / 180); context.scale(unit, unit)
      const spread = Math.min(1.3, view.fov * Math.PI / 360 * 1.5)
      context.fillStyle = 'rgba(154,215,232,.28)'; context.beginPath(); context.moveTo(0, 0); context.arc(0, 0, 46, -Math.PI / 2 - spread, -Math.PI / 2 + spread); context.fill()
      context.fillStyle = accent; context.strokeStyle = '#050709'; context.lineWidth = 1.5; context.beginPath(); context.arc(0, 0, 4.5, 0, 7); context.fill(); context.stroke(); context.restore()
      if (readout.current) {
        const at = pointer.current && { x: window.x + (element.clientHeight / 2 - pointer.current.py) * unit / scale, z: window.z + (pointer.current.px - element.clientWidth / 2) * unit / scale }
        const near = at && live.current.places.find(place => Math.hypot(place.x - at.x, place.z - at.z) * scale < 9 * unit)
        const line = at ? `${near ? `${t(near.name)} · ` : ''}x ${Math.round(at.x)} · z ${Math.round(at.z)} · ${Math.round(groundAt(map, at.x, at.z))} m` : t('Click to go there. Drag, wheel.', 'คลิกเพื่อไป · ลากเลื่อน · ล้อซูม')
        if (readout.current.textContent !== line) readout.current.textContent = line
      }
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [mapId, view, session, open, t('en', 'th')])

  useEffect(() => {
    if (!canvas.current) return
    const element = canvas.current
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const window = shown.current, rect = element.getBoundingClientRect(), u = (e.clientX - rect.left) / rect.width * 2 - 1, v = 1 - (e.clientY - rect.top) / rect.height * 2
      const half = Math.min(full.half, Math.max(MIN_HALF, window.half * Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * .006)))
      const x = window.x + v * (window.half - half), z = window.z + u * (window.half - half)
      shown.current = half === full.half ? { ...full } : { x, z, half }; moved.current = performance.now()
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [mapId, open])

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
        const scale = 2 * shown.current.half / canvas.current!.getBoundingClientRect().width
        shown.current = { ...shown.current, x: shown.current.x + (e.clientY - from.y) * scale, z: shown.current.z - (e.clientX - from.x) * scale }
        from.x = e.clientX; from.y = e.clientY; moved.current = performance.now()
      }}
      onPointerUp={e => {
        const from = drag.current; drag.current = null
        if (!from || from.far) return
        const { px, py } = at(e), window = shown.current, scale = 2 * window.half / canvas.current!.clientWidth
        onPick(window.x + (canvas.current!.clientHeight / 2 - py) * scale, window.z + (px - canvas.current!.clientWidth / 2) * scale)
      }}
      onPointerCancel={() => { drag.current = null }} onPointerLeave={() => { pointer.current = null }} />
    <span className="st-map-north" aria-hidden="true">N</span>
    <div className="st-map-tools">
      {([[t('Whole map', 'ทั้งแผนที่'), <SquareDashed />, () => { shown.current = { ...full }; moved.current = 0 }],
        [t('Around the camera', 'รอบกล้อง'), <Crosshair />, () => { shown.current = { x: view.eye.x, z: view.eye.z, half: Math.min(full.half, shown.current.half < full.half ? shown.current.half : full.half / 5) }; moved.current = 0 }],
        [large ? t('Smaller', 'ย่อ') : t('Larger', 'ขยาย'), large ? <Shrink /> : <Expand />, () => setLarge(!large)],
        [t('Close the minimap', 'ปิดแผนที่ย่อ'), <ChevronDown />, () => setOpen(false)]] as const).map(([name, icon, act]) => <button key={name} type="button" title={name} aria-label={name} onClick={act}>{icon}</button>)}
    </div>
    <p ref={readout} />
  </section>
}
