import { alpineIsland } from './alpineIsland'
import { alps } from './alps'
import { crimson } from './crimson'
import { falls } from './falls'
import type { DayTime } from '../../game/weather/daytime'
import type { WeatherConfig, WeatherKind } from '../../game/weather/WeatherSystem'
import type { PveModeId } from '../pve/modes'
import { flatRange } from './flatRange'
import { mountains } from './mountains'
import type { MapDefinition } from './types'

/** Default circular range, common altitude ceiling and free flight settings. */
export const trainingMap = { id: 'flat-range', radius: 8000, spawnAltitude: 400, spawnSpeed: 130 } as const
/** Altitude ceiling of a Playground flight, on every map. Matches keep trainingMap.radius, or Crimson's lower one. */
export const playgroundCeiling = 20_000

/*
Map catalog. Each flyable or PVE map has its own file in this folder (types.ts says how
to add one); every map that is not built yet is a placeholder ('planned') so the menus
can show it with a reason. A map is listed on PVE Setup when `pveModes` is not empty, and
in the flight page's map picker when it declares `flight`.
*/
export type { DevGridPalette, FlightSceneSpec, MapDefinition, MapStatus } from './types'

/** The weather over a map that names none. */
export const defaultWeather: WeatherKind = 'partly-cloudy'

export const maps: readonly MapDefinition[] = [
  // PVE maps (docs/game-design/20-game-shell.md, mockup 3b).
  flatRange, mountains, alpineIsland, crimson,
  // Playground only: the Arcade terrain runs will use it.
  alps, falls,
  // Campaign theatre maps (docs/game-design/21-campaign.md). Names are placeholders.
  { id: 'coastal-ridge', status: 'planned', pveModes: [], name: { en: 'Coastal Ridge', th: 'สันเขาริมฝั่ง' }, info: { en: 'Campaign map', th: 'แผนที่ Campaign' } },
  { id: 'frontier-valley', status: 'planned', pveModes: [], name: { en: 'Frontier Valley', th: 'หุบเขาชายแดน' }, info: { en: 'Campaign map', th: 'แผนที่ Campaign' } },
  { id: 'open-sea', status: 'planned', pveModes: [], name: { en: 'Open Sea', th: 'ทะเลเปิด' }, info: { en: 'Campaign map', th: 'แผนที่ Campaign' } },
  { id: 'main-base-plateau', status: 'planned', pveModes: [], name: { en: 'Main Base Plateau', th: 'ที่ราบสูงฐานหลัก' }, info: { en: 'Campaign map', th: 'แผนที่ Campaign' } },
  { id: 'capital-airspace', status: 'planned', pveModes: [], name: { en: 'Capital Airspace', th: 'น่านฟ้าเมืองหลวง' }, info: { en: 'Campaign map', th: 'แผนที่ Campaign' } },
]

/** Maps the flight page can fly, in picker order. */
export const flightMaps = maps.filter(map => map.flight !== undefined)
export const flightMapIds = flightMaps.map(map => map.id)
export const defaultFlightMapId = flatRange.id

export const pveMaps = maps.filter(map => map.pveModes.length > 0)

export function findMap(id: string): MapDefinition | undefined {
  return maps.find(map => map.id === id)
}

export function getMap(id: string): MapDefinition {
  const map = findMap(id)
  if (!map) throw new Error(`mapId: unknown id "${id}"`)
  return map
}

/** Accepts a mission definition or a training setup. An explicit forecast wins over the map. */
export function weatherForFlight({ mapId, weather }: { mapId: string; weather?: WeatherConfig }): WeatherConfig {
  return weather ?? getMap(mapId).weather ?? defaultWeather
}

/** The day and time a map's light was made in. A flight that names neither uses exactly that light. */
export function mapDayTime(mapId: string): DayTime {
  return getMap(mapId).daytime ?? { day: 'summer', time: 'morning' }
}

/** A PVE match can start only on a ready map that declares the chosen mode. */
export function canPlayPve(map: MapDefinition, modeId: PveModeId): boolean {
  return map.status === 'ready' && map.pveModes.includes(modeId)
}
