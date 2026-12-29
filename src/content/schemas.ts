import type { TargetDroneMode } from '../game/playground/dronePath'
import type { FlightProfileId } from './flight-profiles'
import type { FlightSpeedOverride } from '../game/flight/profileTypes'
import type { Tuple3 } from './hitboxes'
import type { FlightCoreId } from '../game/flight/core'
import type { BotSetup } from '../game/bot/botSetup'
import type { SpeedFeel } from '../game/camera/speedFeel'
import type { CourseLevel } from '../game/playground/course'
import type { PlayerStatus } from '../game/playground/playerStatus'
import type { MatchConfig } from '../game/match/config'
export type AircraftId = string
export const presentationIds = ['f22', 'su57'] as const
export type Locale = 'th' | 'en'
export type LocalizedText = Record<Locale, string>

export interface AircraftDefinition {
  /** Development validation variants are selectable only in Playground. */
  playgroundOnly?: boolean
  id: AircraftId
  flightProfileId: FlightProfileId
  presentationId: typeof presentationIds[number]
  weaponStationProfileId: string
  /** Key into `hitboxes` (src/content/hitboxes.ts). */
  hitboxProfileId: string
  /** The search radar as the game models it (src/game/combat/radar.ts). Gameplay tuning, not the
   * real set's performance, which is not public (doc 05): never shown as a fact in the Hangar. */
  radar: RadarSpec
  /** Flares and chaff (src/game/combat/countermeasures.ts). Gameplay tuning, like `radar`. */
  countermeasures: CountermeasureSpec
  /** How fast it feels through the chase camera (src/game/camera/speedFeel.ts). Picture only: it does not change how it flies. */
  speedFeel: SpeedFeel
  designation: string
  name: string
  /* Role / signature trait shown under the airframe name on the stage. */
  role: LocalizedText
  modelFile: string
  rotation: [number, number, number]
  removeNodes: string[]
  description: LocalizedText
  /** Copy for the Hangar screen. */
  hangar: AircraftHangarInfo
}

export interface RadarSpec {
  /** Half-angle off the nose, in degrees, the radar sees and holds a lock in. */
  coneDeg: number
  /** Metres it sees out to. */
  rangeM: number
}

export interface CountermeasureSpec {
  /** Bursts carried per life. */
  bursts: number
  /** Dispensers, in the hitbox body frame (metres; +X forward, +Y up, −Z left), used in turn. */
  points: Tuple3[]
}

export interface AircraftHangarInfo {
  /** Game role tag, e.g. 'Air superiority'. */
  gameRole: LocalizedText
  /** How the aircraft wins, e.g. 'Energy fighter'. */
  playStyle: LocalizedText
  /** One or two sentences of advice for the player. */
  tip: LocalizedText
  /** Short history from checked facts. */
  history: LocalizedText
}

export interface SessionConfig {
  mode: 'playground' | 'offline'
  /** A map from `flightMaps` (src/content/maps). Absent = the flat training range. */
  mapId?: string
  aircraftIds: AircraftId[]
  /** Playground only: adds a target drone ahead of the spawn that holds still or flies a path
   * (src/game/playground/dronePath.ts). Absent or false = no drone; true = 'still' (older sessions). */
  targetDrone?: boolean | TargetDroneMode
  /** The combat bot (targetDrone 'bot'): its difficulty and what it may shoot. Absent = normal, fully armed. */
  bot?: BotSetup
  /** Playground only, on a map with `world.courses`: the ring course flown (src/game/playground/course.ts). Absent = none. */
  course?: CourseLevel
  /** Playground only: immortal, regeneration and unlimited ammo for the player (src/game/playground/playerStatus.ts). Absent = an ordinary flight. */
  playerStatus?: PlayerStatus
  /** Per aircraft type, in the same ARCADE km/h units as its profile. */
  flightOverrides?: Record<AircraftId, FlightSpeedOverride>
  /** Developer setting: which flight core flies every aircraft (src/game/flight/core.ts). Absent = 'legacy'. */
  flightCore?: FlightCoreId
  /** Offline only: a match (src/game/match). `aircraftIds` then lists the roster's aircraft in order. */
  match?: MatchConfig
}
