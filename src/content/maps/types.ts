import type { DayTime } from '../../game/weather/daytime'
import type { WeatherConfig } from '../../game/weather/WeatherSystem'
import type { LocalizedText } from '../schemas'
import type { PveModeId } from '../pve/modes'
import type { Team } from '../../game/match/config'
import type { AirfieldSurface } from '../../game/arcadeCore/landing'

/*
One map = one file in this folder, listed in index.ts.

A map the flight page can fly declares `flight`:
- 'range'     the Saltwind range (src/render/range/TrainingRange.tsx)
- 'crimson'     Crimson Canyon (src/render/maps/CrimsonCanyon.tsx)
- 'island'    Alpine Island (src/render/maps/island/AlpineIsland.tsx)
- 'alps'      Alps Valley (src/render/maps/alps/AlpsValley.tsx)
- 'falls'     Worldsend Falls (src/render/maps/falls/WorldsendFalls.tsx)
- 'dev-grid'  a flat placeholder: a coloured survey grid drawn from `palette`
              (src/render/maps/DevGridMap.tsx). No terrain height and no collision
              beyond the flat ground, until the real map is built.
A new scene kind gets its component in src/render/maps/ and a case in MapEnvironment.tsx.
*/
export type MapStatus = 'ready' | 'planned'

/** Colours of a dev-grid map, low ground to high, as CSS hex. `levels` are the three
 * noise heights (0..1) where one band gives way to the next; `scale` is the size of a
 * land feature in metres. */
export interface DevGridPalette {
  bands: readonly [low: string, mid: string, high: string, peak: string]
  levels: readonly [number, number, number]
  scale: number
  line: string
}

export type FlightSceneSpec = { scene: 'range' } | { scene: 'island' } | { scene: 'crimson' } | { scene: 'alps' } | { scene: 'falls' } | { scene: 'dev-grid'; palette: DevGridPalette }

export interface MapDefinition {
  id: string
  name: LocalizedText
  info: LocalizedText
  /** PVE and Campaign readiness (objectives, spawns). Free flight reads `flight` instead. */
  status: MapStatus
  /** PVE modes whose objectives this map declares. Empty = Campaign only. */
  pveModes: PveModeId[]
  /** Present when the flight page can fly this map. */
  flight?: FlightSceneSpec
  /** The weather here unless the player or a mission picks another; `defaultWeather` without it. */
  weather?: WeatherConfig
  /** The day and time the map's light was made in; a summer morning without it (`mapDayTime`). */
  daytime?: DayTime
  /** What the simulation adds to a flyable map. `boundless`: no horizontal edge (the altitude
   * ceiling stays). `island`: Alpine Island's terrain, buildings and dish are solid (islandWorld.ts, loaded before the flight). `canyon`: Saltwind terrain and structures are solid. `courses`: the ring
   * courses (src/game/playground/course.ts) can be flown here. `alps`: Alps Valley's terrain and bridges are
   * solid (alpsWorld.ts, loaded before the flight). `falls`: the same for Worldsend Falls (fallsWorld.ts). */
  world?: { crimson?: true; alps?: true; falls?: true; island?: true; boundless?: boolean; canyon?: boolean; courses?: boolean
    /** Where the arcade core can take off and land (src/game/arcadeCore/landing.ts). */
    airfield?: AirfieldSurface }
  /** The snow line, metres of altitude, and the range a player may move it in. Only a map whose land takes it
   * (render/maps/mountainArt.ts) declares one. */
  snow?: { line: number; min: number; max: number; step: number }
  /** Where match aircraft spawn (src/game/match/spawns.ts): each team's points, every one
   * facing `centre` (ground x, z). Needed for any PVE mode; keep points clear of terrain. */
  match?: { centre: { x: number; z: number }; spawns: Record<Team, readonly { x: number; y: number; z: number }[]> }
}
