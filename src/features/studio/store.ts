/*
What the Studio keeps in the browser: where the camera was on each map and how fast it flies, so a page reload while a map is
being built comes back to the same shot; marked views; saved weather; the water on the glass; and the edits of the maps' routes.
Written only by the Studio.
Anything unreadable is dropped without a word: it is a developer's scratch data.
*/
import { FASTEST, SLOWEST } from '../../render/studio/studioView'
import { parseGlass, type GlassTuning } from '../../render/weather/glassWater'
import type { WeatherTuning } from '../../game/weather/tuning'
import { weatherKinds, type WeatherKind } from '../../game/weather/presets'
import type { RouteView, SavedRoutes } from './routes/desk'
import type { Waypoint } from './routes/line'

export interface Shot { x: number; y: number; z: number; heading: number; pitch: number }
export interface Mark extends Shot { id: string; name: string }
export interface SavedWeather { id: string; name: string; kind: WeatherKind; tuning: WeatherTuning }
interface Stored { mapId?: string; aircraftId?: string; modelId?: string; /** The free camera's, m/s. */ speed?: number; /** Edits of the water on the glass. */ glass?: Pick<GlassTuning, 'presets' | 'look'>; shots: Record<string, Shot>; marks: Record<string, Mark[]>; weather: SavedWeather[]; /** By map. */ routes: Record<string, SavedRoutes>; routeView: Partial<RouteView> }

const KEY = 'maverick.studio.v1'
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
export const isShot = (value: unknown): value is Shot => isObject(value) && (['x', 'y', 'z', 'heading', 'pitch'] as const).every(key => Number.isFinite(value[key]))
const isMark = (value: unknown): value is Mark => isShot(value) && typeof (value as Mark).id === 'string' && typeof (value as Mark).name === 'string'
const isSaved = (value: unknown): value is SavedWeather => isObject(value) && typeof value.id === 'string' && typeof value.name === 'string' && weatherKinds.includes(value.kind as WeatherKind) && isObject(value.tuning)
/** A waypoint from outside: `{x, z}` with a height or none, or the short form `[x, z, metres over the ground]`.
 * `guide` is kept only when it is true: players see no waypoint that nobody chose to show. */
export function parseWaypoint(value: unknown): Waypoint | null {
  const [x, z, agl, y] = Array.isArray(value) ? value : isObject(value) ? [value.x, value.z, value.agl, value.y] : []
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null
  return { x: x as number, z: z as number, ...(Number.isFinite(y) ? { y: y as number } : Number.isFinite(agl) ? { agl: agl as number } : {}), ...(isObject(value) && value.guide === true ? { guide: true as const } : {}) }
}
/** A list with a waypoint that cannot be read is not a route. */
export function parseWaypoints(value: unknown): Waypoint[] | null {
  const list = Array.isArray(value) ? value.map(parseWaypoint) : []
  return list.length && list.every(point => point !== null) ? list : null
}
function parseRoutes(value: unknown): SavedRoutes {
  const from = isObject(value) ? value : {}
  const parts = Object.fromEntries(entries(from.parts).flatMap(([id, list]) => { const points = parseWaypoints(list); return points ? [[id, points]] : [] }))
  return {
    parts,
    clearance: Object.fromEntries(entries(from.clearance).filter((entry): entry is [string, number] => Number.isFinite(entry[1]))),
    own: Array.isArray(from.own) ? from.own.filter((route): route is SavedRoutes['own'][number] => isObject(route) && typeof route.id === 'string' && typeof route.name === 'string' && (parts[route.id]?.length ?? 0) > 1) : [],
    hidden: Array.isArray(from.hidden) ? from.hidden.filter((id): id is string => typeof id === 'string') : [],
  }
}
function parseRouteView(value: unknown): Partial<RouteView> {
  const { lines, marks, speed, camera } = isObject(value) ? value : {}
  return {
    ...(typeof lines === 'boolean' ? { lines } : {}), ...(typeof marks === 'boolean' ? { marks } : {}),
    ...(typeof speed === 'number' && speed >= 300 && speed <= 2400 ? { speed } : {}), ...(camera === 'chase' || camera === 'nose' ? { camera } : {}),
  }
}
const entries = (value: unknown) => isObject(value) ? Object.entries(value) : []

export function parseStore(text: string | null): Stored {
  let data: unknown = null
  try { data = JSON.parse(text ?? 'null') } catch { /* dropped */ }
  const from = isObject(data) ? data : {}
  return {
    ...(typeof from.mapId === 'string' ? { mapId: from.mapId } : {}),
    ...(typeof from.aircraftId === 'string' ? { aircraftId: from.aircraftId } : {}),
    ...(typeof from.modelId === 'string' ? { modelId: from.modelId } : {}),
    ...(typeof from.speed === 'number' && from.speed >= SLOWEST && from.speed <= FASTEST ? { speed: from.speed } : {}),
    ...(isObject(from.glass) ? { glass: parseGlass(from.glass) } : {}),
    shots: Object.fromEntries(entries(from.shots).filter((entry): entry is [string, Shot] => isShot(entry[1]))),
    marks: Object.fromEntries(entries(from.marks).map(([id, list]) => [id, Array.isArray(list) ? list.filter(isMark) : []])),
    weather: Array.isArray(from.weather) ? from.weather.filter(isSaved) : [],
    routes: Object.fromEntries(entries(from.routes).map(([id, saved]) => [id, parseRoutes(saved)])),
    routeView: parseRouteView(from.routeView),
  }
}

let stored: Stored | undefined, text: string | null = null
/** Read again when the kept text has changed: a second Studio window writes its camera all the time, and must not
 * put back what this one has edited since, nor the other way round. */
export function studioStore(): Stored {
  try {
    const kept = localStorage.getItem(KEY)
    if (!stored || kept !== null && kept !== text) { stored = parseStore(kept); text = kept }
  } catch { stored ??= parseStore(null) }
  return stored
}
export function saveStudio(patch: Partial<Stored>) {
  stored = { ...studioStore(), ...patch }
  const next = JSON.stringify(stored)
  try { localStorage.setItem(KEY, next); text = next } catch { /* private window: kept for this visit only */ }
}
export const newId = () => Math.random().toString(36).slice(2, 10)
