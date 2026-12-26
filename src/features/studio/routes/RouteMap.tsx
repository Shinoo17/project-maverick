/*
The top view: the whole map under the pointer, for laying a route out roughly. Drag a waypoint to move it, click
on the line to put one there, click on open ground to carry the route on to it. Heights are set in the panel, on
the profile, or in the scene.
*/
import { useEffect, useMemo, useRef } from 'react'
import { Minus, Plus, SquareDashed } from 'lucide-react'
import type { StudioView } from '../../../render/studio/studioView'
import { useStudioText } from '../controls'
import { drawEye, drawJet, MapView } from '../mapView'
import { groundAt, type Place } from '../places'
import { useDesk, type RouteDesk } from './desk'
import { drawRoutes, FAINT } from './plan'

/** How near counts as on it, CSS pixels. */
const NEAR = 16, NEAR_LINE = 10

export function RouteMap({ desk, view, places }: { desk: RouteDesk; view: StudioView; places: readonly Place[] }) {
  const t = useStudioText(), canvas = useRef<HTMLCanvasElement>(null), readout = useRef<HTMLParagraphElement>(null)
  useDesk(desk)
  const map = useMemo(() => new MapView(desk.mapId, 1100, true), [desk, desk.mapId])
  const live = useRef({ places, t }); live.current = { places, t }

  useEffect(() => {
    const element = canvas.current!, context = element.getContext('2d')!, accent = getComputedStyle(element).getPropertyValue('--menu-accent').trim() || '#9ad7e8'
    let frame = 0, pointer: { x: number; y: number } | null = null
    let drag: { x: number; y: number; index: number; far: boolean } | null = null, slid = desk.ride.s
    const local = (e: { clientX: number; clientY: number }) => { const rect = element.getBoundingClientRect(); return { x: e.clientX - rect.left, y: e.clientY - rect.top } }
    const screen = (at: { x: number; z: number }) => ({ x: map.px(at.z) / map.unit, y: map.py(at.x) / map.unit })
    const markAt = (x: number, y: number) => {
      let best = -1, near = NEAR
      desk.waypoints().forEach((point, i) => { const at = screen(point), d = Math.hypot(at.x - x, at.y - y); if (d < near) { near = d; best = i } })
      return best
    }
    const lineAt = (x: number, y: number) => {
      const line = desk.line(), at = map.at(x, y)
      if (!line) return null
      const s = line.nearest(at.x, at.z), on = screen(line.at(s, { x: 0, y: 0, z: 0 }))
      return Math.hypot(on.x - x, on.y - y) < NEAR_LINE ? s : null
    }

    const draw = () => {
      frame = requestAnimationFrame(draw)
      if (!map.draw(element, context)) return
      const { unit } = map, close = map.window.half < map.full.half * .6, font = (weight: number, size: number) => { context.font = `${weight} ${size * unit}px "Barlow", "IBM Plex Sans Thai", sans-serif` }
      drawRoutes(context, map, desk, 1.6)
      context.textBaseline = 'middle'; context.textAlign = 'center'; context.lineJoin = 'round'
      font(500, 12)
      for (const place of live.current.places) {
        const x = map.px(place.z), y = map.py(place.x)
        context.fillStyle = '#dae2e6'; context.strokeStyle = 'rgba(6,10,14,.85)'; context.lineWidth = 2 * unit
        context.beginPath(); context.rect(x - 2.5 * unit, y - 2.5 * unit, 5 * unit, 5 * unit); context.stroke(); context.fill()
        if (!close) continue
        context.lineWidth = 3 * unit; const name = live.current.t(place.name)
        context.strokeText(name, x, y - 13 * unit); context.fillText(name, x, y - 13 * unit)
      }
      drawEye(context, map, view, accent)
      // Where the profile's slider is. The map follows it when it is closer than the whole.
      const line = desk.line(), { s } = desk.ride, here = line && line.at(s, { x: 0, y: 0, z: 0 })
      if (here && s !== slid) {
        slid = s
        const { x, y } = screen(here), room = 60
        if (!map.isWhole && (x < room || y < room || x > element.clientWidth - room || y > element.clientHeight - room)) map.show({ ...map.window, x: here.x, z: here.z })
      }
      const colour = desk.route()?.colour ?? accent
      font(600, 11)
      const points = desk.waypoints(), order = points.map((_, i) => i).sort((a, b) => Number(a === desk.point) - Number(b === desk.point) || Number(!!points[a].guide) - Number(!!points[b].guide))
      // A number that would lie on another is left out until the map is closer; the picked one always shows,
      // and what players see comes before the rest.
      const taken = desk.point === null || !points[desk.point] ? [] : [points[desk.point]]
      const numbered = new Set([...points].sort((a, b) => Number(!!b.guide) - Number(!!a.guide)).filter(point => {
        if (taken.includes(point)) return true
        if (taken.some(other => Math.hypot(other.x - point.x, other.z - point.z) * map.scale < 21 * unit)) return false
        taken.push(point)
        return true
      }))
      order.forEach(i => {
        const point = points[i], x = map.px(point.z), y = map.py(point.x), picked = i === desk.point, big = numbered.has(point), faint = !point.guide && !picked
        context.globalAlpha = faint ? FAINT.alpha : 1
        context.beginPath(); context.arc(x, y, (picked ? 13 : big ? 10 : 4.5) * (faint ? FAINT.size : 1) * unit, 0, 7)
        context.fillStyle = picked ? '#fff' : faint ? FAINT.colour(colour) : colour; context.fill()
        context.strokeStyle = picked ? colour : 'rgba(6,10,14,.85)'; context.lineWidth = (picked ? 3.5 : 1.5) * unit; context.stroke()
        context.globalAlpha = 1
        if (big) { context.fillStyle = '#10171d'; context.fillText(String(i + 1), x, y + .5 * unit) }
      })
      if (line && here) {
        const a = line.at(Math.max(0, s - 20), { x: 0, y: 0, z: 0 }), b = line.at(Math.min(line.length, s + 20), { x: 0, y: 0, z: 0 })
        drawJet(context, map, here, Math.atan2(b.z - a.z, b.x - a.x), '#fff')
      }
      if (pointer && !drag) {
        const mark = markAt(pointer.x, pointer.y), s = mark < 0 ? lineAt(pointer.x, pointer.y) : null
        element.style.cursor = mark >= 0 ? 'move' : s !== null ? 'copy' : 'crosshair'
        if (s !== null) {
          const on = screen(desk.line()!.at(s, { x: 0, y: 0, z: 0 }))
          context.beginPath(); context.arc(on.x * unit, on.y * unit, 6 * unit, 0, 7); context.fillStyle = '#fff'; context.fill(); context.strokeStyle = colour; context.lineWidth = 2.5 * unit; context.stroke()
        }
      }
      const text = live.current.t, at = pointer && map.at(pointer.x, pointer.y)
      const words = at ? `x ${Math.round(at.x)} · z ${Math.round(at.z)} · ${Math.round(groundAt(map.map, at.x, at.z))} m` : text('Drag a waypoint. Click the line to add one, open ground to go on to it.', 'ลากจุดเพื่อย้าย · คลิกบนเส้นเพื่อแทรก · คลิกที่ว่างเพื่อต่อท้าย')
      if (readout.current && readout.current.textContent !== words) readout.current.textContent = words
    }
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return
      const { x, y } = local(e), index = markAt(x, y)
      element.setPointerCapture(e.pointerId); (document.activeElement as HTMLElement | null)?.blur?.()
      drag = { x, y, index, far: false }
      if (index >= 0) desk.pick(index)
    }
    const move = (e: PointerEvent) => {
      const { x, y } = pointer = local(e)
      if (!drag) return
      if (!drag.far) { if (Math.hypot(x - drag.x, y - drag.y) < 4) return; drag.far = true; if (drag.index >= 0) desk.begin(); else element.style.cursor = 'grabbing' }
      if (drag.index >= 0) { const at = map.at(x, y); desk.move(drag.index, at.x, at.z, false) }
      else { map.drag(x - drag.x, y - drag.y); drag.x = x; drag.y = y }
    }
    const up = (e: PointerEvent) => {
      const from = drag; drag = null
      if (!from) return
      if (from.far) { if (from.index >= 0) desk.store(); return }
      if (from.index >= 0 || e.type === 'pointercancel') return
      const { x, y } = local(e), s = lineAt(x, y), at = map.at(x, y)
      if (s !== null) desk.insert(s)
      else if (at.x >= map.box.x0 && at.x <= map.box.x1 && at.z >= map.box.z0 && at.z <= map.box.z1) desk.append(at.x, at.z)
    }
    const leave = () => { pointer = null }, wheel = (e: WheelEvent) => { e.preventDefault(); const { x, y } = local(e); map.wheel(e.deltaY, x, y) }
    element.addEventListener('pointerdown', down); element.addEventListener('pointermove', move); element.addEventListener('pointerup', up); element.addEventListener('pointercancel', up)
    element.addEventListener('pointerleave', leave); element.addEventListener('wheel', wheel, { passive: false })
    draw()
    return () => {
      cancelAnimationFrame(frame)
      element.removeEventListener('pointerdown', down); element.removeEventListener('pointermove', move); element.removeEventListener('pointerup', up); element.removeEventListener('pointercancel', up)
      element.removeEventListener('pointerleave', leave); element.removeEventListener('wheel', wheel)
    }
  }, [desk, map, view])

  return <section className="st-plan" aria-label={t('Top view', 'มุมมองจากด้านบน')}>
    <canvas ref={canvas} />
    <span className="st-map-north" aria-hidden="true">N</span>
    <div className="st-map-tools">
      {([[t('Closer', 'ซูมเข้า'), <Plus />, () => map.zoom(1 / 1.6)], [t('Farther', 'ซูมออก'), <Minus />, () => map.zoom(1.6)], [t('Whole map', 'ทั้งแผนที่'), <SquareDashed />, () => map.show({ ...map.full }, true)]] as const).map(([name, icon, act]) => <button key={name} type="button" title={name} aria-label={name} onClick={act}>{icon}</button>)}
    </div>
    <p ref={readout} />
  </section>
}
