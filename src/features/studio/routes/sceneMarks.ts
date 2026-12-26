/*
The waypoints over the scene, on a canvas of their own: a numbered mark for each on the selected route, a dot
for the others, and a stem down to the ground. One that players do not see is faint. In the scene editor they are held and dragged:

  mark           over the map, at its height; with Shift, up and down
  arrows         up and down
  line           a click puts a waypoint there
  double click   on the ground puts one after the last

Outside the editor a click on a mark or a line selects its route. Whatever is not caught here goes on to the
Studio's camera.
*/
import { Vector2, Vector3, type PerspectiveCamera } from 'three'
import { surfaceBelow } from '../../../game/flight/terrain'
import type { Vec3 } from '../../../game/state/WorldState'
import { groundAt } from '../places'
import type { RouteDesk, RouteEntry } from './desk'
import { STEP } from './line'
import { FAINT } from './plan'

interface Mark { route: RouteEntry; index: number; own: boolean; /** Players see it. */ guide: boolean; x: number; y: number; far: number; at: Vec3; footX: number; footY: number; hidden: boolean }
type Held = { index: number; way: 'over' | 'up'; moved: boolean; from: { x: number; y: number }; off: { x: number; z: number; y: number } }

/** How far over a picked mark its arrows sit, and how near counts as on it, CSS pixels. */
const ARROWS = 38, NEAR = 15, NEAR_LINE = 8
const LABEL = '600 11px "Barlow", "IBM Plex Sans Thai", sans-serif', TAG = '500 13px "Barlow", "IBM Plex Sans Thai", sans-serif'
const metres = (value: number) => `${Math.round(value).toLocaleString('en-US')} m`

export function createSceneMarks(desk: RouteDesk, canvas: HTMLCanvasElement, surface: HTMLElement, options: { free: () => boolean; words: () => { ground: string } }) {
  const context = canvas.getContext('2d')!, v = new Vector3(), w = new Vector3(), ray = new Vector3(), mouse = new Vector2()
  let marks: Mark[] = [], lens: PerspectiveCamera | null = null, held: Held | null = null, pressed: { x: number; y: number; s: number; route: string } | null = null, turn = 0, width = 1, height = 1
  /** Whether the ground hides a mark, looked up a few marks a frame. */
  const behind = new Map<string, boolean>()
  let pointer: { x: number; y: number; shift: boolean } | null = null

  const project = (at: Vec3, out: Vector3) => {
    out.set(at.x, at.y, at.z).applyMatrix4(lens!.matrixWorldInverse)
    if (out.z > -1) return false
    out.applyMatrix4(lens!.projectionMatrix)
    out.x = (out.x + 1) / 2 * width; out.y = (1 - out.y) / 2 * height
    return true
  }
  const sightless = (at: Vec3) => {
    const eye = lens!.position
    for (let i = 1; i < 40; i++) {
      const t = i / 40, x = eye.x + (at.x - eye.x) * t, y = eye.y + (at.y - eye.y) * t, z = eye.z + (at.z - eye.z) * t
      if (surfaceBelow(desk.map, x, y, z) > y + 4) return true
    }
    return false
  }

  const collect = () => {
    marks = []
    if (!desk.active || !desk.view.marks) return
    for (const route of desk.routes()) {
      const line = route.shown ? desk.line(route.id) : null
      if (!line) continue
      const own = route.id === desk.selected
      desk.waypoints(route.id).forEach(({ guide }, index) => {
        const at = desk.place(index, route.id)!
        if (!project(at, v) || v.x < -40 || v.x > width + 40 || v.y < -40 || v.y > height + 40) return
        const foot = project({ x: at.x, y: Math.min(at.y, line.groundAt(line.marks[index])), z: at.z }, w)
        marks.push({ route, index, own, guide: !!guide, x: v.x, y: v.y, far: lens!.position.distanceTo(at as Vector3), at, footX: foot ? w.x : v.x, footY: foot ? w.y : v.y, hidden: behind.get(`${route.id}/${index}`) ?? false })
      })
    }
    for (let k = 0; k < Math.min(8, marks.length); k++) { const mark = marks[turn++ % marks.length]; behind.set(`${mark.route.id}/${mark.index}`, sightless(mark.at)) }
  }
  const markAt = (x: number, y: number) => {
    let best: Mark | null = null, near = NEAR
    for (const mark of marks) {
      if (desk.edit === 'scene' && !mark.own) continue
      const d = Math.hypot(mark.x - x, mark.y - y) + (mark.hidden ? 4 : 0) + (mark.own ? 0 : 2)
      if (d < near) { near = d; best = mark }
    }
    return best
  }
  const picked = () => desk.edit === 'scene' && desk.point !== null ? marks.find(mark => mark.own && mark.index === desk.point) : undefined
  const onArrows = (x: number, y: number) => { const mark = picked(); return !!mark && Math.abs(x - mark.x) < 14 && Math.abs(y - (mark.y - ARROWS)) < 20 }
  /** The nearest line under the pointer, and how far along it. */
  const lineAt = (x: number, y: number) => {
    if (!desk.active || !desk.view.lines) return null
    let best: { route: string; s: number } | null = null, near = NEAR_LINE, depth = Infinity
    for (const route of desk.routes()) {
      if (!route.shown || desk.edit === 'scene' && route.id !== desk.selected) continue
      const line = desk.line(route.id)
      if (!line) continue
      let lastX = 0, lastY = 0, had = false
      for (let i = 0; i < line.ground.length; i += 2) {
        const ok = project({ x: line.points[i * 3], y: line.points[i * 3 + 1], z: line.points[i * 3 + 2] }, v)
        if (ok && had) {
          const dx = v.x - lastX, dy = v.y - lastY, t = Math.min(1, Math.max(0, ((x - lastX) * dx + (y - lastY) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(lastX + dx * t - x, lastY + dy * t - y)
          if (d < near - .5 || d < near + .5 && v.z < depth) { near = Math.min(near, d); depth = v.z; best = { route: route.id, s: (i - 2 + 2 * t) * STEP } }
        }
        had = ok; lastX = v.x; lastY = v.y
      }
    }
    return best
  }
  /** Which way the pointer looks into the world. */
  const aim = (x: number, y: number) => {
    mouse.set(x / width * 2 - 1, 1 - y / height * 2)
    return ray.set(mouse.x, mouse.y, .5).unproject(lens!).sub(lens!.position).normalize()
  }
  /** Where the pointer meets the level at a height. Null at the horizon and past it. */
  const onLevel = (x: number, y: number, level: number, at: Vec3) => {
    const eye = lens!.position, way = aim(x, y)
    // Nearly edge on, a pixel would be kilometres: the mark then only slides across the picture.
    if (Math.abs(level - eye.y) < .06 * Math.hypot(at.x - eye.x, at.z - eye.z)) {
      const nx = at.x - eye.x, nz = at.z - eye.z, t = (nx * nx + nz * nz) / (way.x * nx + way.z * nz)
      return t > 0 ? { x: eye.x + way.x * t, z: eye.z + way.z * t } : null
    }
    const t = (level - eye.y) / way.y
    return t > 0 && t < 60_000 ? { x: eye.x + way.x * t, z: eye.z + way.z * t } : null
  }
  /** The height the pointer points at over a waypoint. */
  const onPost = (x: number, y: number, at: Vec3) => {
    const eye = lens!.position, way = aim(x, y), nx = at.x - eye.x, nz = at.z - eye.z, along = way.x * nx + way.z * nz
    return along > 1e-3 ? eye.y + way.y * (nx * nx + nz * nz) / along : null
  }
  const onGround = (x: number, y: number) => {
    const eye = lens!.position, way = aim(x, y)
    for (let t = 20, step = 20; t < 40_000; t += step, step = Math.max(20, t * .01)) {
      const px = eye.x + way.x * t, py = eye.y + way.y * t, pz = eye.z + way.z * t
      if (py <= groundAt(desk.map, px, pz, py + 30)) return { x: px, z: pz }
    }
    return null
  }

  const local = (e: { clientX: number; clientY: number }) => { const rect = surface.getBoundingClientRect(); return { x: e.clientX - rect.left, y: e.clientY - rect.top } }
  const down = (e: PointerEvent) => {
    pressed = null
    if (e.button !== 0 || !lens || !desk.active || !options.free()) return
    const { x, y } = local(e), arrows = onArrows(x, y), mark = arrows ? picked() : markAt(x, y)
    if (!mark) { const line = lineAt(x, y); if (line) pressed = { x, y, ...line }; return }
    if (desk.edit !== 'scene') { pressed = { x, y, s: 0, route: mark.route.id }; return }
    e.stopPropagation()
    surface.setPointerCapture(e.pointerId); (document.activeElement as HTMLElement | null)?.blur?.()
    desk.pick(mark.index)
    const way = arrows || e.shiftKey ? 'up' : 'over', ground = onLevel(x, y, mark.at.y, mark.at), post = onPost(x, y, mark.at)
    held = { index: mark.index, way, moved: false, from: { x, y }, off: { x: ground ? mark.at.x - ground.x : 0, z: ground ? mark.at.z - ground.z : 0, y: post === null ? 0 : mark.at.y - post } }
  }
  const move = (e: PointerEvent) => {
    const { x, y } = local(e)
    pointer = { x, y, shift: e.shiftKey }
    if (!held) return
    e.stopPropagation()
    if (!held.moved) { if (Math.hypot(x - held.from.x, y - held.from.y) < 3) return; held.moved = true; desk.begin() }
    const at = desk.place(held.index)
    if (!at || !lens) return
    if (held.way === 'up') { const post = onPost(x, y, at); if (post !== null) desk.raise(held.index, post + held.off.y, false) }
    else { const ground = onLevel(x, y, at.y, at); if (ground) desk.move(held.index, ground.x + held.off.x, ground.z + held.off.z, false) }
  }
  const up = (e: PointerEvent) => {
    if (held) { e.stopPropagation(); if (held.moved) desk.store(); held = null; pressed = null; return }
    const { x, y } = local(e), from = pressed
    pressed = null
    if (!from || Math.hypot(x - from.x, y - from.y) > 4) return
    if (desk.edit === 'scene') desk.insert(from.s)
    else if (from.route !== desk.selected && !desk.ride.on) desk.select(from.route)
  }
  const leave = () => { pointer = null }
  const twice = (e: MouseEvent) => {
    const { x, y } = local(e)
    if (desk.edit !== 'scene' || !lens || markAt(x, y) || lineAt(x, y)) return
    const ground = onGround(x, y)
    if (ground) desk.append(ground.x, ground.z)
  }
  surface.addEventListener('pointerdown', down, true); surface.addEventListener('pointermove', move, true); surface.addEventListener('pointerup', up, true); surface.addEventListener('pointercancel', up, true)
  surface.addEventListener('pointerleave', leave); surface.addEventListener('dblclick', twice)

  const disc = (x: number, y: number, r: number) => { context.beginPath(); context.arc(x, y, r, 0, 7) }
  const tag = (text: string, x: number, y: number) => {
    context.font = TAG
    const wide = context.measureText(text).width + 16
    context.fillStyle = 'rgba(13,20,28,.86)'; context.beginPath(); context.roundRect(x, y - 13, wide, 26, 8); context.fill()
    context.fillStyle = '#dae2e6'; context.textAlign = 'left'; context.fillText(text, x + 8, y + .5)
  }
  /** What a player is led to: the next waypoint they see. */
  const drawNext = () => {
    const line = desk.line(), points = desk.waypoints(), index = line ? line.marks.findIndex((s, i) => !!points[i].guide && s > desk.ride.s + 25) : -1, at = index < 0 ? null : desk.place(index)
    if (!line || !at || !project(at, v)) return
    const far = lens!.position.distanceTo(at as Vector3), size = 9
    context.save(); context.translate(v.x, v.y); context.rotate(Math.PI / 4)
    context.lineWidth = 5; context.strokeStyle = 'rgba(6,10,14,.6)'; context.strokeRect(-size, -size, 2 * size, 2 * size)
    context.lineWidth = 2.5; context.strokeStyle = '#fff'; context.strokeRect(-size, -size, 2 * size, 2 * size)
    context.restore()
    tag(`${index + 1} · ${far < 1000 ? `${Math.round(far / 10) * 10} m` : `${(far / 1000).toFixed(1)} km`}`, v.x + 20, v.y)
  }

  return {
    /** Once a frame, with the camera of that frame in place. */
    draw(camera: PerspectiveCamera) {
      lens = camera; width = surface.clientWidth; height = surface.clientHeight
      const ratio = Math.min(2, devicePixelRatio), w2 = Math.round(width * ratio), h2 = Math.round(height * ratio)
      if (canvas.width !== w2 || canvas.height !== h2) { canvas.width = w2; canvas.height = h2 }
      context.setTransform(ratio, 0, 0, ratio, 0, 0); context.clearRect(0, 0, width, height)
      context.textBaseline = 'middle'
      if (desk.edit === 'top') marks = []; else collect()
      const editing = desk.edit === 'scene', chosen = picked()
      // Far ones first; a number that would lie on a nearer mark is left out.
      const near = [...marks].sort((a, b) => Number(a === chosen) - Number(b === chosen) || Number(a.own) - Number(b.own) || Number(a.guide) - Number(b.guide) || b.far - a.far)
      const numbered = new Set<Mark>(), taken: Mark[] = []
      for (let i = near.length - 1; i >= 0; i--) {
        const mark = near[i]
        if (!mark.own || mark.hidden && mark !== chosen || taken.some(other => Math.hypot(other.x - mark.x, other.y - mark.y) < 22)) continue
        taken.push(mark); numbered.add(mark)
      }
      // Where the profile's slider is, under the marks.
      const line = editing ? desk.line() : null
      if (line && project(line.at(desk.ride.s, { x: 0, y: 0, z: 0 }), v)) { disc(v.x, v.y, 6); context.fillStyle = '#fff'; context.fill(); context.strokeStyle = 'rgba(6,10,14,.8)'; context.lineWidth = 1.5; context.stroke() }
      for (const mark of near) {
        const { x, y, route } = mark, big = numbered.has(mark)
        const faint = !mark.guide && mark !== chosen, seen = mark.hidden && mark !== chosen ? .4 : 1
        context.globalAlpha = seen
        if (big && (editing || mark === chosen)) {
          context.strokeStyle = 'rgba(255,255,255,.5)'; context.lineWidth = 1; context.setLineDash([3, 4])
          context.beginPath(); context.moveTo(x, y); context.lineTo(mark.footX, mark.footY); context.stroke(); context.setLineDash([])
        }
        context.globalAlpha = seen * (faint ? FAINT.alpha : 1)
        disc(x, y, (big ? mark === chosen ? 13 : 10.5 : 4) * (faint ? FAINT.size : 1))
        context.fillStyle = mark === chosen ? '#fff' : faint ? FAINT.colour(route.colour) : route.colour; context.fill()
        context.strokeStyle = mark === chosen ? route.colour : 'rgba(6,10,14,.8)'; context.lineWidth = mark === chosen ? 3.5 : 1.5; context.stroke()
        context.globalAlpha = seen
        if (big) { context.fillStyle = '#10171d'; context.font = LABEL; context.textAlign = 'center'; context.fillText(String(mark.index + 1), x, y + .5) }
      }
      context.globalAlpha = 1
      if (chosen) {
        const { x } = chosen, y = chosen.y - ARROWS, hot = held?.way === 'up' || !held && !!pointer && onArrows(pointer.x, pointer.y)
        context.lineJoin = 'round'
        for (const way of [-1, 1]) {
          context.beginPath(); context.moveTo(x, y + way * 14); context.lineTo(x - 8, y + way * 4); context.lineTo(x + 8, y + way * 4); context.closePath()
          context.strokeStyle = 'rgba(6,10,14,.8)'; context.lineWidth = 4; context.stroke()
          context.fillStyle = hot ? chosen.route.colour : '#fff'; context.fill()
        }
        const ground = desk.line()!.groundAt(desk.line()!.marks[chosen.index])
        tag(`${metres(chosen.at.y)} · ${options.words().ground} ${metres(chosen.at.y - ground)}`, x + 22, y)
      }
      if (desk.ride.on && desk.view.marks) drawNext()
      if (!options.free()) { surface.style.cursor = ''; return }
      const over = pointer && !held && desk.active ? onArrows(pointer.x, pointer.y) ? 'ns-resize' : markAt(pointer.x, pointer.y) ? editing ? pointer.shift ? 'ns-resize' : 'move' : 'pointer' : lineAt(pointer.x, pointer.y) ? editing ? 'copy' : 'pointer' : '' : held ? held.way === 'up' ? 'ns-resize' : 'move' : ''
      if (surface.style.cursor !== over) surface.style.cursor = over
    },
    dispose() {
      surface.style.cursor = ''
      surface.removeEventListener('pointerdown', down, true); surface.removeEventListener('pointermove', move, true); surface.removeEventListener('pointerup', up, true); surface.removeEventListener('pointercancel', up, true)
      surface.removeEventListener('pointerleave', leave); surface.removeEventListener('dblclick', twice)
    },
  }
}
