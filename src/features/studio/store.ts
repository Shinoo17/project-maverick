/*
What the Studio keeps in the browser: where the camera was on each map and how fast it flies, so a page reload while a map is
being built comes back to the same shot; marked views; saved weather; and the water on the glass. Written only by the Studio.
Anything unreadable is dropped without a word: it is a developer's scratch data.
*/
import { FASTEST, SLOWEST } from '../../render/studio/studioView'
import { parseGlass, type GlassTuning } from '../../render/weather/glassWater'
import type { WeatherTuning } from '../../game/weather/tuning'
import { weatherKinds, type WeatherKind } from '../../game/weather/presets'

export interface Shot { x: number; y: number; z: number; heading: number; pitch: number }
export interface Mark extends Shot { id: string; name: string }
export interface SavedWeather { id: string; name: string; kind: WeatherKind; tuning: WeatherTuning }
interface Stored { mapId?: string; aircraftId?: string; modelId?: string; /** The free camera's, m/s. */ speed?: number; /** Edits of the water on the glass. */ glass?: Pick<GlassTuning, 'presets' | 'look'>; shots: Record<string, Shot>; marks: Record<string, Mark[]>; weather: SavedWeather[] }

const KEY = 'maverick.studio.v1'
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
export const isShot = (value: unknown): value is Shot => isObject(value) && (['x', 'y', 'z', 'heading', 'pitch'] as const).every(key => Number.isFinite(value[key]))
const isMark = (value: unknown): value is Mark => isShot(value) && typeof (value as Mark).id === 'string' && typeof (value as Mark).name === 'string'
const isSaved = (value: unknown): value is SavedWeather => isObject(value) && typeof value.id === 'string' && typeof value.name === 'string' && weatherKinds.includes(value.kind as WeatherKind) && isObject(value.tuning)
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
  }
}

let stored: Stored | undefined
export function studioStore(): Stored {
  if (!stored) { try { stored = parseStore(localStorage.getItem(KEY)) } catch { stored = parseStore(null) } }
  return stored
}
export function saveStudio(patch: Partial<Stored>) {
  stored = { ...studioStore(), ...patch }
  try { localStorage.setItem(KEY, JSON.stringify(stored)) } catch { /* private window: kept for this visit only */ }
}
export const newId = () => Math.random().toString(36).slice(2, 10)
