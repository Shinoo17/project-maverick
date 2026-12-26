/*
The route desk: the routes of the map on screen, which of them are shown, what is being edited, and the
flight along one of them. The panel, the scene, the top view and the profile all read it and change it
here, so they never disagree. It lives outside React: `subscribe` tells when something other than the
flight's own progress changed, and the frame-by-frame readers just look.

Edits stay in this browser (store.ts) as whole lists of waypoints. Undo steps are the lists before.
*/
import { useSyncExternalStore } from 'react'
import type { LocalizedText } from '../../../content/schemas'
import type { TerrainMap } from '../../../game/flight/terrain'
import type { Vec3 } from '../../../game/state/WorldState'
import { groundAt, mapBox, terrainOf } from '../places'
import { newId, saveStudio, studioStore } from '../store'
import { CLEARANCE, routeColours, routesOf } from './catalog'
import { buildLine, heightMode, type HeightMode, type RouteLine, type Waypoint } from './line'

/** A map's edits as they are kept. A part or clearance that is not here is the map's own. */
export interface SavedRoutes {
  parts: Record<string, Waypoint[]>
  clearance: Record<string, number>
  /** Routes drawn in the Studio. Each has one part, of the same name. */
  own: { id: string; name: string }[]
  hidden: string[]
}
export interface RouteView { lines: boolean; marks: boolean; /** km/h. */ speed: number; camera: RideCamera }
export type RideCamera = 'chase' | 'nose'
/** `top` edits on the map from above, `scene` in the world itself. */
export type RouteEdit = 'off' | 'top' | 'scene'

export interface RouteEntry { id: string; name: string | LocalizedText; parts: readonly string[]; clearance: number; colour: string; own: boolean; edited: boolean; shown: boolean }
export interface Ride { on: boolean; playing: boolean; s: number; /** Radians the camera is turned from its place, by hand. */ yaw: number; pitch: number; /** Metres behind the aircraft. */ distance: number }

export const SPEEDS = [300, 2400] as const
export const HEIGHTS = [10, 2000] as const
/** Metres a height set by hand keeps over the ground. */
const LOWEST = 5
/** Metres over the ground a waypoint is lifted to when it is moved into a hill. */
const LIFT = 40
const STEPS = 100
const empty: SavedRoutes = { parts: {}, clearance: {}, own: [], hidden: [] }
const rideAtRest = { yaw: 0, pitch: 0, distance: 34 }

export class RouteDesk {
  mapId = ''
  map: TerrainMap = {}
  /** The ground can be read: the map is in. */
  ready = false
  /** The Waypoint group of the panel is open. */
  open = false
  edit: RouteEdit = 'off'
  selected = ''
  /** The waypoint picked on the selected route, by its place in the whole route. */
  point: number | null = null
  view: RouteView = { lines: true, marks: true, speed: 900, camera: 'chase' }
  ride: Ride = { on: false, playing: false, s: 0, ...rideAtRest }
  private saved: SavedRoutes = empty
  private undone: SavedRoutes[] = []
  private done: SavedRoutes[] = []
  private readonly lines = new Map<string, { parts: readonly (readonly Waypoint[])[]; clearance: number; list: Waypoint[]; line: RouteLine | null }>()
  private readonly listeners = new Set<() => void>()
  version = 0

  readonly subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private tell() { this.version++; this.listeners.forEach(listener => listener()) }

  /** Called while the page renders, so nobody is told: everything that reads the desk is drawn again with the page. */
  load(mapId: string) {
    if (mapId === this.mapId) return
    this.mapId = mapId; this.map = terrainOf(mapId); this.ready = false
    this.saved = studioStore().routes[mapId] ?? empty
    this.view = { ...this.view, ...studioStore().routeView }
    this.done = []; this.undone = []; this.lines.clear()
    this.edit = 'off'; this.point = null; this.ride = { ...this.ride, on: false, playing: false, s: 0 }
    this.selected = this.routes()[0]?.id ?? ''
    this.version++
  }
  setReady(ready: boolean) { if (this.ready !== ready) { this.ready = ready; this.lines.clear(); this.tell() } }
  setOpen(open: boolean) { if (this.open !== open) { this.open = open; this.tell() } }
  /** The desk has the bottom of the window, and its lines are in the scene. */
  get active() { return this.ready && (this.open || this.edit !== 'off' || this.ride.on) }

  // --- Reading ---
  routes(): RouteEntry[] {
    const { routes, parts } = routesOf(this.mapId), { saved } = this
    const all = [...routes.map(route => ({ ...route, own: false })), ...saved.own.map(({ id, name }) => ({ id, name, parts: [id], clearance: CLEARANCE, own: true }))]
    return all.map((route, i) => ({
      ...route, clearance: saved.clearance[route.id] ?? route.clearance, colour: routeColours[i % routeColours.length], shown: !saved.hidden.includes(route.id),
      edited: !route.own && (route.id in saved.clearance || route.parts.some(part => part in saved.parts && saved.parts[part] !== parts[part])),
    }))
  }
  route(id = this.selected) { return this.routes().find(route => route.id === id) }
  private part(id: string): readonly Waypoint[] { return this.saved.parts[id] ?? routesOf(this.mapId).parts[id] ?? [] }
  private entry(id: string) {
    const route = this.route(id)
    if (!route) return null
    const parts = route.parts.map(part => this.part(part)), kept = this.lines.get(id)
    if (kept && kept.clearance === route.clearance && kept.parts.length === parts.length && kept.parts.every((part, i) => part === parts[i])) return kept
    const list = parts.flat(), fresh = { parts, clearance: route.clearance, list, line: this.ready && list.length > 1 ? buildLine(list, this.map, route.clearance, routesOf(this.mapId).passages) : null }
    this.lines.set(id, fresh)
    return fresh
  }
  waypoints(id = this.selected): readonly Waypoint[] { return this.entry(id)?.list ?? [] }
  line(id = this.selected): RouteLine | null { return this.entry(id)?.line ?? null }
  /** Where a waypoint hangs. */
  place(index: number, id = this.selected): Vec3 | null {
    const line = this.line(id), point = this.waypoints(id)[index]
    return line && point ? { x: point.x, y: line.at(line.marks[index], { x: 0, y: 0, z: 0 }).y, z: point.z } : null
  }
  /** Metres over the smoothed ground at a waypoint: what `agl` counts from. */
  over(index: number) {
    const line = this.line(), at = this.place(index)
    if (!line || !at) return 0
    const f = Math.min(line.floor.length - 1, line.marks[index] / 25), i = Math.floor(f)
    return at.y - (line.floor[i] + ((line.floor[i + 1] ?? line.floor[i]) - line.floor[i]) * (f - i))
  }
  private locate(index: number) {
    let left = index
    const parts = this.route()?.parts ?? []
    for (const part of parts) { const { length } = this.part(part); if (left < length) return { part, at: left }; left -= length }
    return null
  }
  /** Whether other routes move with this waypoint. */
  sharedWith(index: number) { const found = this.locate(index); return found ? this.routes().filter(route => route.id !== this.selected && route.parts.includes(found.part)) : [] }

  // --- What is shown ---
  show(patch: Partial<RouteView>) { this.view = { ...this.view, ...patch }; saveStudio({ routeView: this.view }); this.tell() }
  showRoute(id: string, shown: boolean) {
    const { hidden } = this.saved
    this.keep({ ...this.saved, hidden: shown ? hidden.filter(entry => entry !== id) : [...hidden, id] })
  }
  select(id: string, point: number | null = null) {
    if (id !== this.selected) { this.selected = id; this.ride = { ...this.ride, s: 0 } }
    this.point = point
    if (id && !this.route(id)?.shown) this.showRoute(id, true)
    this.tell()
  }
  pick(point: number | null) { if (point !== this.point) { this.point = point; this.tell() } }
  setEdit(edit: RouteEdit) {
    if (edit !== 'off' && !this.route()) return
    if (edit !== 'off') { this.leave(); if (!this.view.marks || !this.view.lines) this.show({ marks: true, lines: true }); this.select(this.selected, this.point) }
    this.edit = edit
    if (edit === 'off') this.point = null
    this.tell()
  }

  // --- Editing. A drag calls `begin` once, then changes as often as it likes. ---
  private keep(saved: SavedRoutes, store = true) {
    this.saved = saved
    if (store) this.store()
    this.tell()
  }
  /** Writes what a drag has done so far. */
  store() { saveStudio({ routes: { ...studioStore().routes, [this.mapId]: this.saved } }) }
  begin() {
    this.done.push(this.saved); this.undone = []
    if (this.done.length > STEPS) this.done.shift()
  }
  /** Forgets the last `begin` when nothing came of it. */
  cancel() { if (this.done.at(-1) === this.saved) this.done.pop() }
  get canUndo() { return this.done.length > 0 }
  get canRedo() { return this.undone.length > 0 }
  private step(from: SavedRoutes[], to: SavedRoutes[]) {
    const next = from.pop()
    if (!next) return
    to.push(this.saved); this.saved = next
    if (!this.route()) { this.selected = this.routes()[0]?.id ?? ''; this.edit = 'off'; this.leave() }
    if (this.point !== null && this.point >= this.waypoints().length) this.point = null
    this.ride.s = Math.min(this.ride.s, this.line()?.length ?? 0)
    this.keep(this.saved)
  }
  undo() { this.step(this.done, this.undone) }
  redo() { this.step(this.undone, this.done) }

  private setPart(id: string, list: Waypoint[], store = true) { this.keep({ ...this.saved, parts: { ...this.saved.parts, [id]: list } }, store) }
  private inside(x: number, z: number) {
    const box = mapBox(this.mapId)
    return { x: Math.round(Math.min(box.x1, Math.max(box.x0, x))), z: Math.round(Math.min(box.z1, Math.max(box.z0, z))) }
  }
  /** `store` false while a hand is still dragging. A waypoint at an altitude of its own is lifted over higher
   * ground, and comes back to that altitude past it. */
  move(index: number, x: number, z: number, store = true) {
    const found = this.locate(index)
    if (!found) return
    const list = this.part(found.part), at = this.inside(x, z), before = this.done.at(-1)
    const rest = ((before ? before.parts[found.part] ?? routesOf(this.mapId).parts[found.part] : list)?.[found.at] ?? list[found.at]).y
    const point: Waypoint = rest === undefined ? { ...list[found.at], ...at } : { ...list[found.at], ...at, y: Math.max(rest, Math.round(groundAt(this.map, at.x, at.z, rest) + LIFT)) }
    this.setPart(found.part, list.map((old, i) => i === found.at ? point : old), store)
  }
  private setHeight(index: number, height: Pick<Waypoint, 'agl' | 'y'>, store = true) {
    const found = this.locate(index)
    if (found) this.setPart(found.part, this.part(found.part).map((point, i) => i === found.at ? { x: point.x, z: point.z, ...height, ...(point.guide ? { guide: true as const } : {}) } : point), store)
  }
  /** Changes how a waypoint names its height. The line stays where it is. */
  setMode(index: number, mode: HeightMode) {
    const at = this.place(index)
    if (!at) return
    this.begin()
    this.setHeight(index, mode === 'auto' ? {} : mode === 'altitude' ? { y: Math.round(at.y) } : { agl: Math.max(LOWEST, Math.round(this.over(index))) })
  }
  /** Hangs a waypoint at an altitude, in its own terms: over the ground unless it names an altitude. */
  raise(index: number, altitude: number, store = true) {
    const point = this.waypoints()[index], at = this.place(index)
    if (!point || !at) return
    if (heightMode(point) === 'altitude') this.setHeight(index, { y: Math.round(altitude) }, store)
    else this.setHeight(index, { agl: Math.max(LOWEST, Math.round(this.over(index) + altitude - at.y)) }, store)
  }
  setValue(index: number, value: number) { this.setHeight(index, this.waypoints()[index]?.y !== undefined ? { y: value } : { agl: value }) }
  /** Whether players see a waypoint. The line does not change. */
  setGuide(index: number, guide: boolean) {
    const found = this.locate(index)
    if (!found) return
    this.begin()
    this.setPart(found.part, this.part(found.part).map((point, i) => { if (i !== found.at) return point; const { guide: _, ...rest } = point; return guide ? { ...rest, guide } : rest }))
  }
  setClearance(clearance: number) { if (this.route()) this.keep({ ...this.saved, clearance: { ...this.saved.clearance, [this.selected]: clearance } }) }
  /** A new waypoint on the line, `s` metres along. The line keeps its shape there as far as it can. */
  insert(s: number) {
    const line = this.line()
    if (!line) return
    let before = 0
    while (before < line.marks.length - 2 && line.marks[before + 1] <= s) before++
    const next = this.locate(before + 1), at = line.at(s, { x: 0, y: 0, z: 0 }), points = this.waypoints()
    if (!next) return
    this.begin()
    const list = [...this.part(next.part)], fixed = points[before].y !== undefined && points[before + 1].y !== undefined
    list.splice(next.at, 0, { ...this.inside(at.x, at.z), ...(fixed ? { y: Math.round(at.y) } : {}) })
    this.setPart(next.part, list)
    this.pick(before + 1)
  }
  /** A new waypoint after the last. */
  append(x: number, z: number) {
    const route = this.route()
    if (!route) return
    this.begin()
    const part = route.parts[route.parts.length - 1], list = this.part(part), last = this.waypoints().at(-1)
    this.setPart(part, [...list, { ...this.inside(x, z), ...(last?.y !== undefined ? { y: last.y } : {}) }])
    this.pick(this.waypoints().length - 1)
  }
  canRemove(index: number) { const found = this.locate(index); return !!found && this.part(found.part).length > 1 && this.waypoints().length > 2 }
  remove(index: number) {
    const found = this.locate(index)
    if (!found || !this.canRemove(index)) return
    this.begin()
    this.setPart(found.part, this.part(found.part).filter((_, i) => i !== found.at))
    this.pick(Math.min(index, this.waypoints().length - 1))
  }
  /** Back to the map's own waypoints and clearance, for every part of the route. */
  reset() {
    const route = this.route()
    if (!route || route.own) return
    this.begin()
    const parts = { ...this.saved.parts }, clearance = { ...this.saved.clearance }
    for (const part of route.parts) delete parts[part]
    delete clearance[route.id]
    this.point = null
    this.keep({ ...this.saved, parts, clearance })
  }
  /** Takes a whole route's waypoints from outside. A shared start is cut where it ends now. */
  replace(list: readonly Waypoint[]) {
    const route = this.route()
    if (!route || list.length < Math.max(2, route.parts.length)) return false
    this.begin()
    const parts = { ...this.saved.parts }, points = list.map(point => ({ ...point, ...this.inside(point.x, point.z) }))
    let from = 0
    route.parts.forEach((part, i) => {
      if (i === route.parts.length - 1) { parts[part] = points.slice(from); return }
      const end = this.part(part).at(-1)!, left = route.parts.length - 1 - i
      let cut = from
      for (let k = from; k < points.length - left; k++) if (Math.hypot(points[k].x - end.x, points[k].z - end.z) < Math.hypot(points[cut].x - end.x, points[cut].z - end.z)) cut = k
      parts[part] = points.slice(from, cut + 1); from = cut + 1
    })
    this.point = null
    this.keep({ ...this.saved, parts })
    return true
  }
  /** A new route, from one place to another. */
  add(name: string, from: { x: number; z: number }, to: { x: number; z: number }) {
    this.begin()
    const id = `own-${newId()}`
    this.keep({ ...this.saved, own: [...this.saved.own, { id, name }], parts: { ...this.saved.parts, [id]: [this.inside(from.x, from.z), this.inside(to.x, to.z)] } })
    this.select(id)
  }
  rename(name: string) { this.keep({ ...this.saved, own: this.saved.own.map(route => route.id === this.selected ? { ...route, name } : route) }) }
  removeRoute() {
    const route = this.route()
    if (!route?.own) return
    this.begin(); this.leave(); this.edit = 'off'; this.point = null
    const parts = { ...this.saved.parts }, clearance = { ...this.saved.clearance }
    delete parts[route.id]; delete clearance[route.id]
    this.saved = { ...this.saved, parts, clearance, own: this.saved.own.filter(entry => entry.id !== route.id), hidden: this.saved.hidden.filter(id => id !== route.id) }
    this.selected = this.routes()[0]?.id ?? ''
    this.keep(this.saved)
  }

  // --- The flight along the selected route ---
  play() {
    const line = this.line()
    if (!line) return
    if (this.ride.s >= line.length - 1) this.ride.s = 0
    this.ride = { ...this.ride, ...(this.ride.on ? {} : rideAtRest), on: true, playing: true }
    this.edit = 'off'; this.point = null
    this.tell()
  }
  pause() { if (this.ride.playing) { this.ride = { ...this.ride, playing: false }; this.tell() } }
  toggle() { if (this.ride.playing) this.pause(); else this.play() }
  /** Puts the flight at a place on the route, playing or not. */
  seek(s: number) {
    const line = this.line()
    if (!line) return
    const on = this.ride.on
    this.ride.s = Math.min(line.length, Math.max(0, s))
    if (on || this.edit !== 'off') return
    this.ride = { ...this.ride, ...rideAtRest, on: true, playing: false }
    this.tell()
  }
  leave() { if (this.ride.on) { this.ride = { ...this.ride, on: false, playing: false }; this.tell() } }
}

export function useDesk(desk: RouteDesk) { useSyncExternalStore(desk.subscribe, () => desk.version); return desk }
