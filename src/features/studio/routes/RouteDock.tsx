/*
The profile along the bottom: the selected route unrolled, with the ground under it, the valley walls behind,
water, places and waypoints. It is also the slider of the flight. While the route is edited it slides the camera
along the route instead, and a waypoint can be dragged up and down here: the way a drag starts tells which.
*/
import { useEffect, useMemo, useRef } from 'react'
import { Pause, Play, X } from 'lucide-react'
import { waterAt } from '../../../game/flight/water'
import { useStudioText } from '../controls'
import type { Place } from '../places'
import { whole } from '../SceneParts'
import { useDesk, type RouteDesk } from './desk'
import { inspect, loadAt, ridge, STEP, type RouteLine } from './line'
import { BLOCKED, FAINT } from './plan'

/** Tighter than this no aircraft of the game follows, G. */
export const HARDEST = 9
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

/** What the profile shows of a line and is worth keeping: the walls, the water and the places beside it. */
function survey(desk: RouteDesk, line: RouteLine, places: readonly Place[]) {
  const wet: number[] = [], at = { x: 0, y: 0, z: 0 }
  for (let s = 0; s < line.length; s += 200) { line.at(s, at); if (waterAt(desk.map, at.x, at.z)) wet.push(s) }
  const names = places.flatMap(place => { const s = line.nearest(place.x, place.z); line.at(s, at); return Math.hypot(at.x - place.x, at.z - place.z) < 700 ? [{ s, name: place.name }] : [] }).sort((a, b) => a.s - b.s)
  return { walls: ridge(line, desk.map), wet, names }
}

/** `onScrub`: the hand moved to a place on the route while it is edited. */
export function RouteDock({ desk, places, onScrub }: { desk: RouteDesk; places: readonly Place[]; onScrub: (s: number) => void }) {
  const t = useStudioText(), canvas = useRef<HTMLCanvasElement>(null), slider = useRef<HTMLInputElement>(null), numbers = useRef<HTMLDListElement>(null)
  useDesk(desk)
  const route = desk.route(), line = desk.line(), { playing, on } = desk.ride, words = useRef(t), scrub = useRef(onScrub); words.current = t; scrub.current = onScrub
  const report = useMemo(() => line && inspect(line, desk.view.speed / 3.6), [line, desk.view.speed])

  useEffect(() => {
    const element = canvas.current, box = element?.parentElement
    if (!element || !box) return
    const context = element.getContext('2d')!, base = document.createElement('canvas'), ground = base.getContext('2d')!
    let frame = 0, drawn: unknown[] = [], surveyed: { line: RouteLine; at: number; found: ReturnType<typeof survey> } | null = null, held: { /** The waypoint under the hand, or -1. */ index: number; way: 'none' | 'height' | 'along'; x: number; y: number; from: number } | null = null
    let width = 1, height = 1, low = 0, high = 1, floor = 1
    const X = (s: number) => 12 + s / (desk.line()?.length || 1) * (width - 24), Y = (y: number) => floor - (y - low) / (high - low) * (floor - 14)
    const area = (n: number, value: (i: number) => number, at: (i: number) => number, colour: string) => {
      ground.beginPath(); ground.moveTo(X(at(0)), floor)
      for (let i = 0; i < n; i++) ground.lineTo(X(at(i)), Y(value(i)))
      ground.lineTo(X(at(n - 1)), floor); ground.closePath(); ground.fillStyle = colour; ground.fill()
    }
    const paint = (now: RouteLine, ratio: number) => {
      const route = desk.route()!, n = now.ground.length, points = desk.waypoints(), speed = desk.view.speed / 3.6
      // While a hand drags, the walls stay as they were and follow a moment later.
      if (!surveyed || surveyed.line !== now && performance.now() - surveyed.at > (held?.way === 'height' ? 400 : 60)) surveyed = { line: now, at: performance.now(), found: survey(desk, now, places) }
      const { walls, wet, names } = surveyed.found
      if (held?.way !== 'height') {
        low = Infinity; high = -Infinity
        for (let i = 0; i < n; i++) { low = Math.min(low, now.ground[i]); high = Math.max(high, now.points[i * 3 + 1]) }
        const top = Math.max(...walls); high = Math.max(high + 60, Math.min(top, high + (high - low) * .6), low + 400); low -= (high - low) * .06
      }
      base.width = element.width; base.height = element.height
      ground.setTransform(ratio, 0, 0, ratio, 0, 0)
      floor = height - 20
      ground.save(); ground.beginPath(); ground.rect(0, 0, width, floor); ground.clip()
      area(walls.length, i => walls[i], i => Math.min(now.length, i * 8 * STEP), 'rgba(196,216,226,.13)')
      area(n, i => now.ground[i], i => i * STEP, 'rgba(196,216,226,.34)')
      ground.fillStyle = '#58b9d6'
      for (const s of wet) if (s < now.length) ground.fillRect(X(s), Y(now.groundAt(s)) - 1, X(200) - X(0) + 1, 2.5)
      const pen = (only?: (i: number) => boolean) => {
        ground.beginPath()
        for (let i = 0, down = false; i < n; i++) { if (only && !only(i)) { down = false; continue } if (down) ground.lineTo(X(i * STEP), Y(now.points[i * 3 + 1])); else ground.moveTo(X(i * STEP), Y(now.points[i * 3 + 1])); down = true }
      }
      ground.lineJoin = 'round'
      pen(); ground.strokeStyle = 'rgba(6,10,14,.7)'; ground.lineWidth = 4.5; ground.stroke(); ground.strokeStyle = route.colour; ground.lineWidth = 2; ground.stroke()
      pen(i => !!now.blocked[i]); ground.strokeStyle = BLOCKED; ground.lineWidth = 4; ground.stroke()
      ground.restore()
      // Turns too tight at this speed, along the foot.
      ground.fillStyle = BLOCKED
      for (let i = 0; i < n; i += 4) if (loadAt(now, i * STEP, speed) > HARDEST) ground.fillRect(X(i * STEP), floor, X(5 * STEP) - X(0) + .5, 3)
      ground.font = '500 12px "Barlow", "IBM Plex Sans Thai", sans-serif'; ground.textBaseline = 'middle'; ground.textAlign = 'left'
      let free = 0
      for (const { s, name } of names) {
        const x = X(s), text = words.current(name), wide = ground.measureText(text).width
        ground.fillStyle = 'rgba(218,226,230,.4)'; ground.fillRect(x, floor, 1, 6)
        const from = Math.min(width - wide - 4, Math.max(4, x - wide / 2))
        if (from < free) continue
        ground.fillStyle = '#b4c1c9'; ground.fillText(text, from, height - 6); free = from + wide + 12
      }
      if (!desk.view.marks) return
      ground.textAlign = 'center'; ground.font = '600 10px "Barlow", sans-serif'
      const editing = desk.edit !== 'off', room = (width - 24) / Math.max(1, points.length) > 22
      points.forEach((point, i) => {
        const x = X(now.marks[i]), y = Y(now.at(now.marks[i], { x: 0, y: 0, z: 0 }).y), picked = i === desk.point, big = picked || editing && room, faint = !point.guide && !picked
        ground.globalAlpha = faint ? FAINT.alpha : 1
        ground.beginPath(); ground.arc(x, y, (picked ? 10 : big ? 8 : editing ? 4.5 : 3) * (faint ? FAINT.size : 1), 0, 7)
        ground.fillStyle = picked ? '#fff' : faint ? FAINT.colour(route.colour) : route.colour; ground.fill(); ground.strokeStyle = picked ? route.colour : 'rgba(6,10,14,.8)'; ground.lineWidth = picked ? 3 : 1.2; ground.stroke()
        ground.globalAlpha = 1
        if (big) { ground.fillStyle = '#10171d'; ground.fillText(String(i + 1), x, y + .5) }
      })
    }
    const draw = () => {
      frame = requestAnimationFrame(draw)
      const now = desk.line(), ratio = Math.min(2, devicePixelRatio), w2 = Math.round(element.clientWidth * ratio), h2 = Math.round(element.clientHeight * ratio)
      if (!now || !w2 || !h2) return
      width = element.clientWidth; height = element.clientHeight
      const key = [now, w2, h2, desk.version, words.current('en', 'th'), surveyed?.line === now]
      if (element.width !== w2 || element.height !== h2) { element.width = w2; element.height = h2 }
      if (key.some((value, i) => value !== drawn[i])) { paint(now, ratio); drawn = key }
      const { s } = desk.ride, at = now.at(s, { x: 0, y: 0, z: 0 })
      context.setTransform(1, 0, 0, 1, 0, 0); context.clearRect(0, 0, w2, h2); context.drawImage(base, 0, 0)
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.fillStyle = '#fff'; context.fillRect(X(s) - 1, 4, 2, floor - 4)
      // While editing, a knob over the line leaves the waypoints in the clear.
      const knob = desk.edit === 'off' ? Y(at.y) : 6
      context.beginPath(); context.arc(X(s), knob, 6, 0, 7); context.fill(); context.strokeStyle = 'rgba(6,10,14,.8)'; context.lineWidth = 1.5; context.stroke()
      const input = slider.current
      if (input && document.activeElement !== input) input.value = String(s)
      const list = numbers.current?.querySelectorAll('dd')
      if (list?.length) {
        const speed = desk.view.speed / 3.6, share = s / now.length
        const values = [`${(s / 1000).toFixed(1)} / ${(now.length / 1000).toFixed(1)} km`, clock(now.flown * (1 - share) / speed), `${whole(at.y)} m`, `${whole(at.y - now.groundAt(s))} m`, `${loadAt(now, s, speed).toFixed(1)} G`]
        values.forEach((value, i) => { if (list[i] && list[i].textContent !== value) list[i].textContent = value })
      }
    }
    const local = (e: PointerEvent) => { const rect = element.getBoundingClientRect(); return { x: e.clientX - rect.left, y: e.clientY - rect.top } }
    const markAt = (x: number, y: number) => {
      const now = desk.line()
      let best = -1, near = 14
      if (now && desk.edit !== 'off') now.marks.forEach((s, i) => { const d = Math.hypot(X(s) - x, Y(now.at(s, { x: 0, y: 0, z: 0 }).y) - y); if (d < near) { near = d; best = i } })
      return best
    }
    const slide = (x: number) => { desk.seek((x - 12) / (width - 24) * (desk.line()?.length ?? 0)); scrub.current(desk.ride.s) }
    // Before the slider that lies over the profile, which has everything else.
    const down = (e: PointerEvent) => {
      if (desk.edit === 'off' || e.button !== 0) return
      e.preventDefault(); e.stopPropagation()
      const { x, y } = local(e), index = markAt(x, y)
      box.setPointerCapture(e.pointerId); (document.activeElement as HTMLElement | null)?.blur?.()
      held = { index, way: index < 0 ? 'along' : 'none', x, y, from: index < 0 ? 0 : desk.place(index)!.y }
      if (index < 0) slide(x)
    }
    const move = (e: PointerEvent) => {
      const { x, y } = local(e)
      if (!held) { box.style.cursor = desk.edit === 'off' ? '' : markAt(x, y) >= 0 ? 'ns-resize' : 'ew-resize'; return }
      if (held.way === 'none') {
        const across = Math.abs(x - held.x), up = Math.abs(y - held.y)
        if (Math.max(across, up) < 4) return
        held.way = up >= across ? 'height' : 'along'
        if (held.way === 'height') { desk.pick(held.index); desk.begin() }
        box.style.cursor = held.way === 'height' ? 'ns-resize' : 'ew-resize'
      }
      if (held.way === 'along') return slide(x)
      desk.raise(held.index, held.from + (held.y - y) / (floor - 14) * (high - low), false)
    }
    const up = (e: PointerEvent) => {
      if (!held) return
      if (held.way === 'height') desk.store()
      else if (held.way === 'none' && e.type === 'pointerup') desk.pick(held.index)
      held = null; drawn = []
    }
    box.addEventListener('pointerdown', down, true); box.addEventListener('pointermove', move, true); box.addEventListener('pointerup', up, true); box.addEventListener('pointercancel', up, true)
    draw()
    return () => { cancelAnimationFrame(frame); box.removeEventListener('pointerdown', down, true); box.removeEventListener('pointermove', move, true); box.removeEventListener('pointerup', up, true); box.removeEventListener('pointercancel', up, true) }
  }, [desk, places, !!line])

  if (!route || !line || !report) return <section className="st-dock st-route" data-empty aria-label={t('Route profile', 'ภาพตัดเส้นทาง')}>
    <p className="st-hint">{t('This map has no route yet. Draw the first one from the Waypoint group on the right.', 'แผนที่นี้ยังไม่มีเส้นทาง สร้างเส้นแรกได้จากหมวด Waypoint ทางขวา')}</p>
  </section>
  return <section className="st-dock st-route" aria-label={t('Route profile', 'ภาพตัดเส้นทาง')}>
    <button type="button" className="st-play" aria-label={playing ? t('Pause the flight', 'หยุดการบิน') : t('Fly the route', 'บินตามเส้นทาง')} title={`${playing ? t('Pause', 'หยุด') : t('Fly the route', 'บินตามเส้นทาง')} (Space)`} onClick={() => desk.toggle()}>{playing ? <Pause size={22} fill="currentColor" aria-hidden="true" /> : <Play size={22} fill="currentColor" aria-hidden="true" />}</button>
    <div className="st-route-head">
      <h2><i style={{ background: route.colour }} />{t(route.name)}</h2>
      <dl ref={numbers}>{[t('Distance', 'ระยะทาง'), t('Time left', 'เหลือเวลา'), t('Altitude', 'ความสูง'), t('Above ground', 'เหนือพื้น'), t('Load', 'แรง G')].map(name => <div key={name}><dt>{name}</dt><dd /></div>)}</dl>
      {on && <button type="button" className="st-chip" onClick={() => desk.leave()}><X size={15} aria-hidden="true" />{t('Leave the flight', 'ออกจากการบิน')}</button>}
    </div>
    <div className="st-profile" data-editing={desk.edit !== 'off' || undefined}>
      <canvas ref={canvas} aria-hidden="true" />
      <input ref={slider} type="range" min={0} max={line.length} step={STEP} defaultValue={desk.ride.s} aria-label={t('Place on the route', 'ตำแหน่งบนเส้นทาง')} onChange={e => { desk.seek(Number(e.target.value)); if (desk.edit !== 'off') onScrub(desk.ride.s) }} onPointerUp={e => e.currentTarget.blur()} />
    </div>
  </section>
}
