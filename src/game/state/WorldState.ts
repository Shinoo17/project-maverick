import type { ThrustVectoringState } from '../flight/thrustVectoring'
import type { PracticeState } from '../playground/practice'
import type { PlayerCare } from '../playground/playerStatus'
import type { ManeuverState } from '../flight/maneuvers'
import type { WeaponStore } from '../../content/weapons'
import type { AircraftId } from '../../content/schemas'
import type { SpeedLimits } from '../flight/speedLimits'
import type { StallState } from '../flight/stall'
import type { PilotIntent } from '../flight/intent'
import type { EngineState } from '../flight/engine'
import type { FlightForces } from '../flight/flightForces'
import type { GunState } from '../combat/gun'
import type { Projectile } from '../combat/projectiles'
import type { Missile } from '../combat/missiles'
import type { CountermeasureState, Decoy } from '../combat/countermeasures'
import type { DronePath } from '../playground/dronePath'
import type { TargetingState } from '../combat/targeting'
import type { BotState } from '../bot/botPilot'
import type { FlightCoreId } from '../flight/core'
import type { CoreFlightState } from '../flightCore/state'
import type { ArcadeFlightState } from '../arcadeCore/step'
import type { AirfieldSurface, LandingState } from '../arcadeCore/landing'
import type { Team } from '../match/config'
import type { MatchState } from '../match/match'

export type StopReason = 'weapon' | 'terrain' | 'water' | 'boundary'
export type Vec3 = { x: number; y: number; z: number }
export type Quat = Vec3 & { w: number }
export interface AircraftState {
  id: string
  aircraftId: AircraftId
  /** Who flies it. The target drone never reads a command: 'hold' keeps its pose, 'path' follows `path`.
   * 'bot' is flown by the combat bot (src/game/bot/botPilot.ts), through commands like a pilot's. */
  control: 'pilot' | 'hold' | 'path' | 'bot'
  /** Match aircraft only (src/game/combat/teams.ts). Absent = hostile to everyone. */
  team?: Team
  /** The moving target drone's path; set with control 'path'. */
  path?: DronePath
  /** The combat bot's own state; set with control 'bot'. */
  bot?: BotState
  /** Resolved session limits, in simulation m/s. */
  speedLimits: SpeedLimits
  /** Per-entity inventory for future combat. The gun never consumes it: gun ammo is unlimited and heat limits bursts. */
  stores: WeaponStore[]
  gun: GunState
  position: Vec3
  orientation: Quat
  velocity: Vec3
  /** m/s², the velocity change over the last tick. The gun solution leads a turning target with it. */
  acceleration: Vec3
  /** The gun's selected target (src/game/combat/targeting.ts). */
  targeting: TargetingState
  /** The first tick another missile may be launched on (missileRules.interval). */
  launchReadyTick: number
  /** Flares and chaff left, and the salvo under way (src/game/combat/countermeasures.ts). */
  countermeasures: CountermeasureState
  maneuver: ManeuverState
  stall: StallState
  speedDrive: number
  /** The set throttle, as the speed whose base drag it cancels (src/game/flight/speed.ts).
   * Unset until the first flight step, which takes the speed then. */
  throttleHoldMps?: number
  /** Actual power, normalized by the dry thrust limit; may exceed 1 with burner. */
  enginePower: number
  engine: EngineState
  intent: PilotIntent
  /** Continuous automatic permission. No manual override exists. */
  limiterOpen: number
  /** Smoothed explicit translational assistance permission. */
  pathAssistWeight: number
  thrustVectoring: ThrustVectoringState
  rates: { pitch: number; yaw: number; roll: number }
  /** Read-only diagnostics, populated after the first integrated flight substep. */
  flightForces?: FlightForces
  /** On a map without a horizontal edge (MapDefinition.world.boundless). Absent = the edge at
   * trainingMap.radius. */
  boundless?: boolean
  /** Altitude ceiling of a Playground flight, metres. Absent = trainingMap.radius, or the lower one of a Crimson match. */
  ceiling?: number
  /** Alpine Island: mountains, a lake, a base and a square flight area (content/maps/islandWorld.ts). */
  island?: true
  /** Saltwind shoreline and river. */
  canyon?: true
  crimson?: 'free' | 'match'
  /** Alps Valley: terrain, bridges and a square flight area (content/maps/alpsWorld.ts). */
  alps?: true
  /** Worldsend Falls: two levels of land, cliffs and rivers, and a square flight area (content/maps/fallsWorld.ts). */
  falls?: true
  /** The map's airfield (MapDefinition.world.airfield), on the arcade core: where the jet can land. */
  airfield?: AirfieldSurface
  /** Landing gear and ground roll (src/game/arcadeCore/landing.ts); set with `airfield`. */
  landing?: LandingState
  /** Seconds the player has been outside the flight zone (game/flight/flightEdge.ts); absent inside it. */
  outsideSeconds?: number
  /** Why the aircraft stopped: shot down, hit land or water, or stayed outside the zone. Set with `alive = false`. */
  stopReason?: StopReason
  /** Hit points, 0 to AIRCRAFT_HP (src/game/combat/damage.ts). */
  hp: number
  alive: boolean
  /** The flight core that flies it (src/game/flight/core.ts). Absent = the legacy core.
   * Everything outside the core reads its flight through readFlight (src/game/flight/readout.ts). */
  flightCore?: FlightCoreId
  /** The new core's own state (src/game/flightCore/state.ts); set on aircraft it flies. */
  coreFlight?: CoreFlightState
  /** The arcade core's own state (src/game/arcadeCore/step.ts); made on its first step. */
  arcadeFlight?: ArcadeFlightState
}
export interface WorldState {
  tick: number
  practice: PracticeState
  aircraft: AircraftState[]
  /** Gun rounds in flight. */
  projectiles: Projectile[]
  /** Missiles in flight (src/game/combat/missiles.ts). */
  missiles: Missile[]
  /** Flares and chaff in the air (src/game/combat/countermeasures.ts). */
  decoys: Decoy[]
  /** The next projectile, missile or decoy id; only goes up, so ids are never reused. */
  nextProjectileId: number
  /** Playground target drone shot down: the tick it comes back on. */
  droneRespawnTick?: number
  /** Playground player status: its timers (src/game/playground/playerStatus.ts). Absent while the status is ordinary. */
  playerCare?: PlayerCare
  /** Offline match sessions only (src/game/match/match.ts). */
  match?: MatchState
}
