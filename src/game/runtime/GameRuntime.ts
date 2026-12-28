import { alpsApproach, alpsCrest, alpsElevation, alpsStrikeRun } from '../../content/maps/alpsWorld'
import { fallsApproach, fallsCrest } from '../../content/maps/fallsWorld'
import { crimsonApproach } from '../../content/maps/crimson'
import type { SessionConfig } from '../../content/schemas'
import { validateSession } from '../../content/validate'
import type { WorldState } from '../state/WorldState'
import { FixedClock, FLIGHT_STEP, WORLD_STEP } from './clock'
import { commandSchemaVersion, neutralCommand, type PilotCommand } from './commands'
import { getFlightCore, type FlightCore } from '../flight/core'
import { createCoreFlight } from '../flightCore/step'
import { arcadeSpawnSpeed, arcadeSpawnSpeeds, createArcadeFlight, repathArcadeFlight } from '../arcadeCore/step'
import { coreAssistOf, coreProfileOf, validateCoreAssist, validateCoreProfile, type CoreTuning } from '../flightCore/profile'
import { botSpawnPose, combatBot, createPracticeState, droneRespawnPose, facing, practiceSpawns, stepPractice, targetDrone, type PracticePreset } from '../playground/practice'
import { circleFrom, dronePaths, droneFlares, dronePose, racetrackFrom, type TargetDroneMode } from '../playground/dronePath'
import { defaultBotSetup, type BotSetup } from '../bot/botSetup'
import { createThrustVectoringState } from '../flight/thrustVectoring'
import { createPilotIntent } from '../flight/intent'
import { createManeuverState } from '../flight/maneuvers'
import { createStallState } from '../flight/stall'
import { fullArmament, getWeapon, gunStation } from '../../content/weapons'
import { hitboxes } from '../../content/hitboxes'
import { createGunState, stepGun } from '../combat/gun'
import { spawnRound, stepRound, type CombatBody, type Projectile, type ProjectileHit } from '../combat/projectiles'
import { boundingRadius } from '../combat/collision'
import { AIRCRAFT_HP, applyHits, type DamageApplied } from '../combat/damage'
import { createTargetingState, stepTargeting } from '../combat/targeting'
import { selectedMissile, stepSeeker } from '../combat/seeker'
import { hardpointOf, launchMissile, missileRules, stepMissile } from '../combat/missiles'
import { createCountermeasureState, releaseDecoys, startBurst, stepDecoy } from '../combat/countermeasures'
import type { GameEvent } from './events'
import { botCommand, createBotState, createBotSteering, engagementsOf } from '../bot/botPilot'
import type { MouseAim } from '../input/mouseAim'
import { getAircraft } from '../../content/aircraft'
import { getFlightProfile, flightProfileVersion } from '../flight/profile'
import { resolveSpeedLimits } from '../flight/speedLimits'
import { dryThrustLimit } from '../flight/speed'
import type { AircraftState, Vec3 } from '../state/WorldState'
import { defaultFlightMapId, getMap, playgroundCeiling } from '../../content/maps'
import { islandApproach, islandCrest, turnIslandDish } from '../../content/maps/islandWorld'
import { createLandingState, groundStart, toggleGear } from '../arcadeCore/landing'
import { traceTerrain } from '../flight/terrain'
import { stepCourse, type CourseLevel } from '../playground/course'
import { copyPlayerStatus, createPlayerCare, isDefaultStatus, PLAYER_ID, playerGun, refillPlayer, stepPlayerStatus, type PlayerStatus, type RegenKind } from '../playground/playerStatus'
import { slide } from '../playground/slide'
import { isHostile } from '../combat/teams'
import { slotId, type MatchSlot } from '../match/config'
import { createMatch, dueRespawns, isProtected, mayFire, recordDeaths, recordHits, respawned, stepPhase, weaponsHot, type Killer, type MatchChange, type MatchDeath } from '../match/match'
import { firstSpawn, matchSpawn, respawnPose, type SpawnPose } from '../match/spawns'
import type { MapDefinition } from '../../content/maps/types'

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

const gunOf = (aircraftId: string) => gunStation(getAircraft(aircraftId))
const radii = new Map<string, number>()
function combatBody(entity: AircraftState, from: CombatBody['from'], to: CombatBody['to']): CombatBody {
  const profileId = getAircraft(entity.aircraftId).hitboxProfileId
  const shapes = hitboxes[profileId]
  if (!radii.has(profileId)) radii.set(profileId, boundingRadius(shapes))
  return { id: entity.id, shapes, radius: radii.get(profileId)!, from, to }
}
/** Flown through commands: the player, or a bot. */
const flown = (entity: AircraftState) => entity.control === 'pilot' || entity.control === 'bot'
const poseOf = (entity: AircraftState): CombatBody['from'] =>
  ({ position: { ...entity.position }, orientation: { ...entity.orientation }, velocity: { ...entity.velocity } })

// No RAF, timers, DOM or renderer: the future scene/session host owns the sole driver.
// Flight is integrated twice per world tick; presentation never drives an entity separately.
export class GameRuntime {
  readonly clock = new FixedClock()
  private status: 'idle' | 'running' | 'paused' | 'disposed' = 'idle'
  private preset: PracticePreset = 'free'
  private track: PilotCommand[] = []
  private world: WorldState
  private config: SessionConfig
  // Gun hits since the last drainHits(), for hit effects. Damage is already applied in the tick.
  private hits: ProjectileHit[] = []
  // Game events since the last drainEvents(). Ids count up per session, so a replay gives the same ids.
  private events: GameEvent[] = []
  private nextEventId = 1
  // Each bot's instructor memory (mouseAim.ts), by entity id. Not world state: it holds three.js
  // vectors, and it is rebuilt from nothing on every life and every reset, so a replay matches.
  private steering = new Map<string, MouseAim>()
  // The session's flight core (SessionConfig.flightCore); every flown aircraft steps through it.
  private core: FlightCore
  // The Flight Lab's patch on the new core's profiles (FR1 tuning panel). Not world state: it is
  // a session setting, exported with the replay. `tunedTick` is the last tick it changed on.
  private coreTuning: CoreTuning = {}
  private tunedTick = 0
  // The last tick the player status changed on, or a refill was taken; 0 = the whole flight ran on the config's status.
  private statusTick = 0
  // What the map adds to the simulation (MapDefinition.world): limits, terrain and courses.
  private mapWorld: NonNullable<MapDefinition['world']>
  // The map's match spawns (MapDefinition.match); read only by match sessions.
  private matchMap: MapDefinition['match']

  constructor(config: SessionConfig) {
    validateSession(config)
    // Keep only supported session fields, including when reading older replays.
    this.config = { mode: config.mode, aircraftIds: [...config.aircraftIds],
      ...(config.mapId === undefined ? {} : { mapId: config.mapId }),
      // `true` from older sessions is the still drone.
      ...(config.targetDrone ? { targetDrone: config.targetDrone === true ? 'still' as const : config.targetDrone } : {}),
      ...(config.bot === undefined ? {} : { bot: { ...config.bot } }),
      ...(config.course === undefined ? {} : { course: config.course }),
      ...(config.playerStatus === undefined || isDefaultStatus(config.playerStatus) ? {} : { playerStatus: copyPlayerStatus(config.playerStatus) }),
      ...(config.match === undefined ? {} : { match: structuredClone(config.match) }),
      ...(config.flightOverrides === undefined ? {} : { flightOverrides: structuredClone(config.flightOverrides) }),
      // Absent and 'legacy' are the same core; only another one is kept, so older sessions and replays read unchanged.
      ...(config.flightCore === undefined || config.flightCore === 'legacy' ? {} : { flightCore: config.flightCore }) }
    this.core = getFlightCore(this.config.flightCore)
    const map = getMap(this.config.mapId ?? defaultFlightMapId)
    this.mapWorld = map.world ?? {}
    this.matchMap = map.match
    this.world = this.createWorld()
  }

  private createWorld(): WorldState {
    if (this.config.match) return this.createMatchWorld()
    const spawn = practiceSpawns[this.preset]
    // The runway start needs the arcade core and an airfield; elsewhere it is the free flight spawn.
    const field = this.config.flightCore === 'arcade' ? this.mapWorld.airfield : undefined
    const onRunway = this.preset === 'runway' && field !== undefined
    // Alps Valley starts low over its south lake, or on the strike route before the clearing.
    // Worldsend Falls starts above the clouds; its other presets start lower on the same line.
    // Alpine Island starts out at sea, with the whole island ahead.
    const valley = this.mapWorld.island ? this.preset === 'free' ? islandApproach : { ...islandApproach, y: islandCrest(islandApproach.x, islandApproach.z, 1500) + spawn.altitude }
      : this.mapWorld.falls ? this.preset === 'free' ? fallsApproach : { ...fallsApproach, y: fallsCrest(fallsApproach.x, fallsApproach.z, 1500) + spawn.altitude }
      : !this.mapWorld.alps ? null : this.preset === 'strike' ? alpsStrikeRun(6000, spawn.altitude)
      : this.preset === 'free' ? alpsApproach : { ...alpsApproach, y: alpsElevation(alpsApproach.x, alpsApproach.z) + spawn.altitude }
    const aircraft = this.config.aircraftIds.map((aircraftId, index) => {
      if (onRunway && index === 0) {
        const entity = this.createAircraft(`aircraft-${index + 1}`, aircraftId, { x: 0, y: 0, z: 0 }, 0)
        groundStart(entity, field)
        entity.landing = createLandingState(true)
        entity.arcadeFlight = createArcadeFlight(entity)
        return entity
      }
      const position = this.mapWorld.crimson
        ? { x: crimsonApproach.x, y: this.preset === 'free' ? crimsonApproach.y : spawn.altitude, z: crimsonApproach.z + index * 40 }
        : valley
          ? { x: valley.x, y: valley.y, z: valley.z + index * 40 }
          : { x: index * 40, y: spawn.altitude, z: 0 }
      const entity = this.createAircraft(`aircraft-${index + 1}`, aircraftId, position)
      if (this.mapWorld.crimson) {
        // Arrive from the west looking towards the first arch (+Z).
        entity.orientation = { x: 0, y: -Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }
        entity.velocity = { x: 0, y: 0, z: entity.velocity.x }
        if (entity.arcadeFlight) entity.arcadeFlight = createArcadeFlight(entity)
      }
      if (valley) {
        const { x, z } = valley.heading, speed = entity.velocity.x
        entity.orientation = facing(x, z)
        entity.velocity = { x: x * speed, y: 0, z: z * speed }
        if (entity.arcadeFlight) entity.arcadeFlight = createArcadeFlight(entity)
      }
      return entity
    })
    // The drone is not in aircraftIds: those are the flown aircraft, and ids aircraft-1..n stay theirs.
    if (this.config.targetDrone === 'bot') {
      const { position, heading, orientation } = botSpawnPose(aircraft[0])
      aircraft.push(this.createDrone(position, heading, orientation, 0))
    } else if (this.config.targetDrone) {
      const { position, heading, orientation } = droneRespawnPose(aircraft[0])
      aircraft.push(this.createDrone(position, heading, orientation, 0))
    }
    return { tick: 0, practice: createPracticeState(this.config.course), aircraft, projectiles: [], missiles: [], decoys: [], nextProjectileId: 1, ...(this.config.playerStatus ? { playerCare: createPlayerCare() } : {}) }
  }
  /** A match: one aircraft per roster slot, each team on its own spawn points, and the match state. */
  private createMatchWorld(): WorldState {
    const match = this.config.match!
    const placed = { ally: 0, enemy: 0 }
    const aircraft = match.roster.map((slot, index) => this.createMatchAircraft(index, slot, firstSpawn(this.matchMap!, slot.team, placed[slot.team]++), 0))
    return { tick: 0, practice: createPracticeState(), aircraft, projectiles: [], missiles: [], decoys: [], nextProjectileId: 1, match: createMatch(match) }
  }
  /** A fresh aircraft for roster slot `index` at `pose`: full HP, gun cool, flares full, and
   * missiles only under the 'full' weapons rule. A bot gets a new mind and steering. */
  private createMatchAircraft(index: number, slot: MatchSlot, pose: SpawnPose, tick: number): AircraftState {
    const weapons = this.config.match!.weapons
    const speed = this.spawnSpeed(matchSpawn.speed)
    const entity = this.createAircraft(slotId(index), slot.aircraftId, pose.position, speed)
    entity.team = slot.team
    entity.orientation = pose.orientation
    entity.velocity = { x: pose.heading.x * speed, y: pose.heading.y * speed, z: pose.heading.z * speed }
    if (weapons === 'guns') for (const store of entity.stores) if (getWeapon(store.weaponId).kind !== 'gun') store.count = 0
    if (slot.control === 'bot') {
      // A seed per slot and per life, so every life flies differently and a replay flies the same.
      entity.control = 'bot'
      entity.bot = createBotState(0x5eed ^ (index * 7919) ^ tick, slot.difficulty ?? 'normal', weapons === 'guns' ? 'gun' : 'full')
      this.steering.set(entity.id, createBotSteering())
    }
    // Made again on the aircraft's own pose, now that it has one.
    if (this.config.flightCore === 'arcade') entity.arcadeFlight = createArcadeFlight(entity)
    return entity
  }
  /** A match slot flies again once its respawn wait is over: a new life at its team's safest
   * spawn point. Nothing may still point at the old life: missiles aimed at it go dumb, and no
   * aircraft keeps it as a target or a bot's contact. */
  private respawnMatchSlots() {
    const world = this.world, match = world.match
    if (!match) return
    for (const id of dueRespawns(match, world.tick)) {
      const index = world.aircraft.findIndex(entity => entity.id === id)
      const slot = this.config.match!.roster[index]
      world.aircraft[index] = this.createMatchAircraft(index, slot, respawnPose(this.matchMap!, slot.team, world.aircraft), world.tick)
      for (const missile of world.missiles) if (missile.targetId === id) missile.targetId = ''
      for (const other of world.aircraft) {
        if (other.id === id) continue
        if (other.targeting.targetId === id || other.targeting.seeker.targetId === id) other.targeting = createTargetingState(other.targeting.seeker.slot)
        if (other.bot?.contact?.id === id) other.bot.contact = null
      }
      respawned(match, id, world.tick)
      this.emit({ type: 'pilot-respawned', entityId: id, life: match.pilots[id].life })
    }
  }
  private emitMatch(changes: MatchChange[]) { for (const change of changes) this.emit(change) }
  /** A still drone keeps `orientation`; a moving one starts its path at `position`, heading `heading`, on `tick`. */
  private createDrone(position: Vec3, heading: Vec3, orientation: AircraftState['orientation'], tick: number) {
    const mode = this.config.targetDrone as TargetDroneMode
    // Not inside a hillside.
    const crest = this.mapWorld.alps ? alpsCrest : this.mapWorld.falls ? fallsCrest : this.mapWorld.island ? islandCrest : null
    if (crest) position = { ...position, y: Math.max(position.y, crest(position.x, position.z, 800) + 300) }
    const drone = this.createAircraft('drone-1', targetDrone.aircraftId, position, mode === 'bot' ? this.spawnSpeed(combatBot.speed) : undefined)
    drone.control = 'hold'; drone.velocity = { x: 0, y: 0, z: 0 }; drone.orientation = orientation
    if (mode === 'bot') {
      // Its own speed whatever the practice preset (Low energy spawns below the stall), with the engine trimmed for it.
      const speed = this.spawnSpeed(combatBot.speed)
      const setup = this.config.bot ?? defaultBotSetup
      drone.control = 'bot'; drone.bot = createBotState(0x5eed ^ tick, setup.difficulty, setup.loadout)
      drone.velocity = { x: heading.x * speed, y: heading.y * speed, z: heading.z * speed }
      this.steering.set(drone.id, createBotSteering())
    } else if (mode !== 'still') {
      drone.control = 'path'
      drone.path = mode === 'racetrack' ? racetrackFrom(position, heading, tick)
        : crest ? this.circleOver(position, crest, tick) : circleFrom(position, position.y, tick)
      Object.assign(drone, dronePose(drone.path, 0))
      if (mode === 'flares') drone.countermeasures.bursts = droneFlares.bursts
    }
    // Made again on the drone's own pose, now that it has one.
    if (this.config.flightCore === 'arcade') drone.arcadeFlight = createArcadeFlight(drone)
    return drone
  }
  /** The other maps' circle runs around the map centre. This one runs around the place ahead of the player, above the ridges it crosses. */
  private circleOver(centre: Vec3, crest: (x: number, z: number, radius: number) => number, tick: number) {
    const path = circleFrom({ x: 0, y: 0, z: 0 }, crest(centre.x, centre.z, dronePaths.circleRadius + 100) + 150, tick)
    path.start.x += centre.x; path.start.z += centre.z
    return path
  }
  /** Brings a shot-down drone back, fresh, in front of the player once its wait is over. */
  private respawnDrone() {
    const world = this.world
    if (world.droneRespawnTick === undefined || world.tick < world.droneRespawnTick) return
    delete world.droneRespawnTick
    const index = world.aircraft.findIndex(entity => entity.id === 'drone-1')
    const { position, heading, orientation } = (this.config.targetDrone === 'bot' ? botSpawnPose : droneRespawnPose)(world.aircraft[0])
    if (index >= 0) world.aircraft[index] = this.createDrone(position, heading, orientation, world.tick)
  }

  /** The arcade core flies the example's speeds (cruise 230 m/s), so its spawns scale up from this world's. */
  private spawnSpeed(speed: number) { return this.config.flightCore === 'arcade' ? arcadeSpawnSpeed(speed) : speed }

  private createAircraft(id: string, aircraftId: string, position: AircraftState['position'], speed: number = this.config.flightCore === 'arcade' ? arcadeSpawnSpeeds[this.preset] : practiceSpawns[this.preset].speed): AircraftState {
    const flight = getFlightProfile(aircraftId).flight
    const speedLimits = resolveSpeedLimits(flight, this.config.flightOverrides?.[aircraftId])
    const aircraft: AircraftState = {
      id, aircraftId, control: 'pilot', speedLimits,
      ...(this.mapWorld.crimson ? { crimson: this.config.match ? 'match' as const : 'free' as const } : {}),
      ...(this.mapWorld.alps ? { alps: true as const } : {}),
      ...(this.mapWorld.falls ? { falls: true as const } : {}),
      ...(this.mapWorld.canyon ? { canyon: true as const } : {}),
      ...(this.mapWorld.island ? { island: true as const } : {}),
      // Take off and landing (doc 24): the flown jets of a free flight only; match slots, bots and the drone never land.
      ...(this.mapWorld.airfield && this.config.flightCore === 'arcade' && !this.config.match && id.startsWith('aircraft-') ? { airfield: structuredClone(this.mapWorld.airfield), landing: createLandingState(false) } : {}),
      ...(this.mapWorld.boundless ? { boundless: true } : {}),
      ...(this.config.mode === 'playground' && !this.config.match ? { ceiling: playgroundCeiling } : {}),
      stores: fullArmament(getAircraft(aircraftId)), gun: createGunState(gunOf(aircraftId).weapon.id),
      position,
      orientation: { x: 0, y: 0, z: 0, w: 1 },
      velocity: { x: speed, y: 0, z: 0 }, acceleration: { x: 0, y: 0, z: 0 }, targeting: createTargetingState(), launchReadyTick: 0, countermeasures: createCountermeasureState(aircraftId), hp: AIRCRAFT_HP, alive: true,
      maneuver: createManeuverState(), stall: createStallState(), thrustVectoring: createThrustVectoringState(),
      speedDrive: 0, intent: createPilotIntent(), limiterOpen: 0, pathAssistWeight: 1,
      engine: { requestedPower: flight.drag * speed ** 2 / dryThrustLimit(flight, speedLimits), actualThrust: flight.drag * speed ** 2 },
      enginePower: flight.drag * speed ** 2 / dryThrustLimit(flight, speedLimits),
      rates: { pitch: 0, yaw: 0, roll: 0 },
      ...(this.config.flightCore ? { flightCore: this.config.flightCore } : {}),
      ...(this.config.flightCore === 'new' ? { coreFlight: createCoreFlight(aircraftId, speed, this.coreTuning) } : {}),
    }
    // From the first tick the controls and the camera read the arcade FCS, not a stand-in.
    if (this.config.flightCore === 'arcade') aircraft.arcadeFlight = createArcadeFlight(aircraft)
    return aircraft
  }

  start() { if (this.status === 'idle') this.status = 'running' }
  pause() { if (this.status === 'running') { this.status = 'paused'; this.clock.reset() } }
  resume() { if (this.status === 'paused') { this.clock.reset(); this.status = 'running' } }
  advance(delta: number, commandAtTick?: (tick: number, entityId: string) => PilotCommand) {
    if (this.status !== 'running') return 0
    return this.clock.advance(delta, () => {
      // Before the tick's poses are taken, so rounds see the new drone from its first tick.
      this.respawnDrone()
      if (this.mapWorld.island) turnIslandDish(this.world.tick * WORLD_STEP)
      const match = this.world.match
      if (match) { this.emitMatch(stepPhase(match, this.world.tick)); this.respawnMatchSlots() }
      const before = this.world.aircraft.map(poseOf)
      const wasAlive = this.world.aircraft.map(entity => entity.alive)
      const triggers = new Map<string, boolean>()
      const nextTarget = new Set<string>()
      // The missile slot each pilot picked this tick (the last pick wins), and who pressed launch.
      const selects = new Map<string, number>()
      const launches = new Set<string>()
      const dispenses = new Set<string>()
      // Every bot decides from the world as the tick began, before anything moves, so the order
      // aircraft are stepped in never changes what a bot does.
      const botCommands = new Map<string, PilotCommand>()
      const engagements = engagementsOf(this.world.aircraft)
      this.world.aircraft.forEach((entity, index) => {
        if (entity.control === 'bot' && entity.bot) botCommands.set(entity.id, botCommand(entity.bot, this.steering.get(entity.id)!, entity, this.world.aircraft, this.world.tick, index, this.world.missiles, engagements))
      })
      for (const entity of this.world.aircraft) {
        // The drone has no pilot: it is never asked for a command, so player input is read once per tick.
        // A moving one is put where its path is at the end of this tick.
        if (!flown(entity)) {
          if (entity.path && entity.alive) Object.assign(entity, dronePose(entity.path, (this.world.tick + 1 - entity.path.startTick) * WORLD_STEP))
          // The 'flares' drone answers a missile coming for it; the burst rules pace it.
          if (this.config.targetDrone === 'flares' && entity.alive && this.missileInbound(entity)) dispenses.add(entity.id)
          continue
        }
        const command = botCommands.get(entity.id) ?? commandAtTick?.(this.world.tick, entity.id) ?? neutralCommand(this.world.tick, entity.id)
        const safe = { ...command }
        for (const key of ['pitch', 'roll', 'yaw', 'speedAdjust'] as const) safe[key] = Number.isFinite(command[key]) ? Math.max(-1, Math.min(1, command[key])) : 0
        safe.gunHeld = command.gunHeld === true
        safe.psm = command.psm === true
        triggers.set(entity.id, safe.gunHeld)
        safe.actions = Array.isArray(command.actions) ? command.actions.filter(action => action?.type === 'next-target' || action?.type === 'fire-missile' || action?.type === 'countermeasure' || action?.type === 'gear' || action?.type === 'select-secondary' && Number.isInteger(action.slot)) : []
        for (const action of safe.actions) {
          if (action.type === 'next-target') nextTarget.add(entity.id)
          else if (action.type === 'select-secondary') selects.set(entity.id, action.slot)
          else if (action.type === 'fire-missile') launches.add(entity.id)
          else if (action.type === 'countermeasure') dispenses.add(entity.id)
          else if (action.type === 'gear' && entity.landing) toggleGear(entity.landing)
        }
        // A match holds fire in the countdown, after the end and under spawn protection; a fire
        // press late enough in the protection ends it (match.ts mayFire). The command track keeps
        // what the pilot asked for, so a replay asks the same and the gate answers the same.
        if (match && !mayFire(match, entity.id, this.world.tick, safe.gunHeld || launches.has(entity.id))) {
          triggers.set(entity.id, false); launches.delete(entity.id)
        }
        if (match && !weaponsHot(match)) dispenses.delete(entity.id)
        if (entity.id === 'aircraft-1' && this.track.length < 3600) this.track.push(structuredClone(safe))
        // The surface an immortal player slid along this tick, if any.
        let surface: Vec3 | null = null
        for (let substep = 0; substep < 2; substep++) {
          const previous = { ...entity.position }
          if (!entity.alive) break
          this.core.step(entity, safe, FLIGHT_STEP, this.coreTuning)
          // Preserve the first contact for the wreck, including a building
          // reached on the runway. The flight cores judge touchdown and water.
          let contact: Vec3 | null = null
          const wanted = { ...entity.position }
          if (entity.alive || entity.stopReason === 'terrain') {
            const hit = traceTerrain(entity, previous, entity.position, 'flight')
            if (hit) {
              contact = hit
              entity.position = { x: hit.x, y: hit.y, z: hit.z }
              entity.alive = false
              entity.stopReason = 'terrain'
            }
          }
          if (entity.id === PLAYER_ID && this.config.playerStatus?.immortal && (entity.stopReason === 'terrain' || entity.stopReason === 'water')) {
            surface = slide(entity, contact, wanted, FLIGHT_STEP)
            repathArcadeFlight(entity)
          }
          if (entity.id !== 'aircraft-1' || match) continue
          stepPractice(this.world.practice, entity, safe, previous.x, FLIGHT_STEP)
          if (entity.alive && this.world.practice.course) stepCourse(this.world.practice.course, previous, entity.position, FLIGHT_STEP)
        }
        if (surface) this.emit({ type: 'player-sliding', entityId: entity.id, normal: surface })
      }
      // After every aircraft has moved, and before missiles fly, so seekers see this tick's decoys.
      this.stepDecoys(dispenses)
      // After every aircraft has moved, so rounds see each one at the start and end of the same tick.
      const { killers, damage } = this.stepGuns(before, triggers, launches)
      const deaths = this.reportDeaths(wasAlive, killers)
      const { playerStatus } = this.config, { playerCare } = this.world
      if (playerStatus && playerCare) stepPlayerStatus(playerStatus, playerCare, this.world.aircraft[0], damage.some(hit => hit.targetId === PLAYER_ID), WORLD_STEP)
      if (match) { recordHits(match, damage, this.world.tick); this.emitMatch(recordDeaths(match, deaths, this.world.tick)) }
      // After deaths, so a target shot down this tick is never still selected.
      this.world.aircraft.forEach((entity, index) => {
        const v = entity.velocity, w = before[index].velocity
        entity.acceleration = { x: (v.x - w.x) / WORLD_STEP, y: (v.y - w.y) / WORLD_STEP, z: (v.z - w.z) / WORLD_STEP }
        // Bots lock and launch through the same radar target and seeker as the player.
        if (!flown(entity)) return
        if (entity.alive) {
          stepTargeting(entity, this.world.aircraft, nextTarget.has(entity.id), WORLD_STEP)
          stepSeeker(entity, this.world.aircraft, selects.get(entity.id) ?? null, WORLD_STEP)
        } else entity.targeting = createTargetingState(entity.targeting.seeker.slot)
      })
      this.world.tick++
    })
  }
  /** A missile launched at `entity` is within the flare drone's range. */
  private missileInbound(entity: AircraftState) {
    const p = entity.position
    return this.world.missiles.some(missile => missile.targetId === entity.id
      && Math.hypot(missile.position.x - p.x, missile.position.y - p.y, missile.position.z - p.z) < droneFlares.range)
  }
  /** Moves flares and chaff in the air, starts the bursts asked for this tick, and releases the decoys due. */
  private stepDecoys(dispenses: Set<string>) {
    const world = this.world
    world.decoys = world.decoys.filter(decoy => stepDecoy(decoy, WORLD_STEP))
    for (const entity of world.aircraft) {
      if (dispenses.has(entity.id) && entity.alive && (flown(entity) || entity.control === 'path') && startBurst(entity.countermeasures, world.tick, WORLD_STEP))
        this.emit({ type: 'countermeasure-dispensed', entityId: entity.id, bursts: entity.countermeasures.bursts })
      world.decoys.push(...releaseDecoys(entity, world.tick, WORLD_STEP, () => world.nextProjectileId++))
    }
  }
  /** Moves rounds and missiles in flight, then fires this tick's new rounds and launches its missiles. */
  private stepGuns(before: CombatBody['from'][], triggers: Map<string, boolean>, launches: Set<string>): { killers: Map<string, Killer>; damage: DamageApplied[] } {
    const world = this.world
    const bodies = new Map<string, CombatBody>()
    world.aircraft.forEach((entity, index) => { if (entity.alive) bodies.set(entity.id, combatBody(entity, before[index], poseOf(entity))) })
    const live = [...bodies.values()]
    const hits: ProjectileHit[] = []
    const fly = (round: Projectile, offset: number) => {
      const { hit, done } = stepRound(round, getWeapon(round.weaponId).gun!, offset, WORLD_STEP, live, world.aircraft[0])
      if (hit) hits.push({ tick: world.tick, projectileId: round.id, ownerId: round.ownerId, weaponId: round.weaponId, hit })
      return !done
    }
    world.projectiles = world.projectiles.filter(round => fly(round, 0))
    for (const entity of world.aircraft) {
      const shooter = bodies.get(entity.id)
      if (!shooter || !flown(entity)) continue
      const gun = gunOf(entity.aircraftId)
      const firstShot = entity.gun.shots
      // Spread follows the heat the gun had when the tick began.
      const heat = entity.gun.heat
      const profile = this.config.playerStatus && entity.id === PLAYER_ID ? playerGun(this.config.playerStatus, entity.gun, gun.profile) : gun.profile
      stepGun(entity.gun, profile, triggers.get(entity.id) ?? false, WORLD_STEP).forEach((birth, index) => {
        const round = spawnRound(world.nextProjectileId++, world.tick, shooter, birth / WORLD_STEP, gun.muzzle, gun.weapon.id, gun.profile, heat, firstShot + index, gun.elevationDeg)
        if (fly(round, birth)) world.projectiles.push(round)
      })
    }
    const bursts = this.stepMissiles(live, launches)
    // One batch after every round and missile has moved: an aircraft alive at the start of the tick
    // takes all its hits, so two aircraft can shoot each other down in the same tick.
    // Returns who fired the killing round or missile, by the aircraft it destroyed.
    const killers = new Map<string, Killer>()
    // Friendly fire is off. In a match nothing takes damage under spawn protection, or after the
    // end (rounds and missiles still in the air then do nothing).
    const match = world.match
    const canHurt = (target: AircraftState, sourceId: string) => {
      if (this.config.playerStatus?.immortal && target.id === PLAYER_ID) return false
      const source = world.aircraft.find(entity => entity.id === sourceId)
      return (!source || isHostile(source, target)) && !(match && (match.phase === 'ended' || isProtected(match, target.id, world.tick)))
    }
    const applied = applyHits(world.aircraft, [...hits, ...bursts], canHurt)
    for (const { killed, weaponId, ...damage } of applied) {
      this.emit({ type: 'damage-applied', ...damage })
      if (killed) killers.set(damage.targetId, { sourceId: damage.sourceId, weaponId })
    }
    this.hits.push(...hits)
    return { killers, damage: applied }
  }
  /** Moves missiles in flight and launches new ones. Returns the bursts on aircraft as hits for the
   * damage batch; every burst is also reported as `missile-detonated` (they are not gun hits, so
   * they never reach drainHits). */
  private stepMissiles(live: CombatBody[], launches: Set<string>): ProjectileHit[] {
    const world = this.world
    const hits: ProjectileHit[] = []
    world.missiles = world.missiles.filter(missile => {
      const weapon = getWeapon(missile.weaponId)
      const followed = missile.seeker.decoyId
      const burst = stepMissile(missile, weapon.missile!, weapon.kind === 'radar', world.aircraft, live, WORLD_STEP, world.decoys, world.aircraft[0])
      // A seeker that lost its track entirely is not decoyed back onto its target.
      if (missile.seeker.decoyId !== followed && (missile.seeker.decoyId !== null || missile.seeker.tracking)) this.emit({ type: 'missile-decoyed', missileId: missile.id, ownerId: missile.ownerId, targetId: missile.targetId, decoyId: missile.seeker.decoyId })
      if (!burst) return true
      this.emit({ type: 'missile-detonated', missileId: missile.id, ownerId: missile.ownerId, weaponId: missile.weaponId, position: burst.point, cause: burst.cause, targetId: burst.entityId })
      // A dud breaks up on the airframe it struck and does no damage.
      if (burst.entityId && burst.cause !== 'dud') hits.push({ tick: world.tick, projectileId: missile.id, ownerId: missile.ownerId, weaponId: missile.weaponId, hit: { kind: 'aircraft', entityId: burst.entityId, t: 0, point: burst.point } })
      return false
    })
    // Fire immediately if locked: one missile per press from the selected station, never faster than the interval.
    for (const entity of world.aircraft) {
      if (!launches.has(entity.id) || !entity.alive || !flown(entity) || world.tick < entity.launchReadyTick) continue
      const seeker = entity.targeting.seeker
      const target = world.aircraft.find(other => other.id === seeker.targetId && other.alive)
      const missile = selectedMissile(entity.aircraftId, seeker.slot)
      const store = missile && entity.stores.find(entry => entry.stationId === missile.station.id && entry.count > 0)
      if (!seeker.locked || !target || !missile || !store) continue
      // Unlimited ammo takes nothing from the station, and still leaves each hardpoint in turn.
      const launched = this.config.playerStatus?.unlimited && entity.id === PLAYER_ID ? world.playerCare?.launched : undefined
      const spent = launched?.[missile.station.id] ?? 0
      const point = hardpointOf(missile.station, launched ? missile.station.capacity - spent % missile.station.capacity : store.count)
      if (launched) launched[missile.station.id] = spent + 1
      else store.count--
      entity.launchReadyTick = world.tick + Math.round(missileRules.interval / WORLD_STEP)
      const fired = launchMissile(world.nextProjectileId++, world.tick, entity, missile.weapon.id, target,
        { stationId: missile.station.id, mount: missile.station.launch!.kind, point }, missile.weapon.kind === 'radar')
      world.missiles.push(fired)
      this.emit({ type: 'missile-launched', entityId: entity.id, weaponId: missile.weapon.id, missileId: fired.id, targetId: target.id, stationId: missile.station.id, hardpoint: fired.hardpoint })
    }
    return hits
  }
  /** The single place deaths are reported, whatever the cause, so each aircraft is reported once. */
  private reportDeaths(wasAlive: boolean[], killers: Map<string, Killer>): MatchDeath[] {
    const deaths: MatchDeath[] = []
    this.world.aircraft.forEach((entity, index) => {
      if (!wasAlive[index] || entity.alive) return
      // Terrain and boundary deaths have no source.
      const killer = killers.get(entity.id)
      const death: MatchDeath = { entityId: entity.id, sourceId: killer?.sourceId ?? null, weaponId: killer?.weaponId ?? null, cause: entity.stopReason ?? 'terrain' }
      deaths.push(death)
      this.emit({ type: 'aircraft-destroyed', entityId: death.entityId, sourceId: death.sourceId, cause: death.cause })
      if (entity.id === 'drone-1') this.world.droneRespawnTick = this.world.tick + Math.round(targetDrone.respawnSeconds / WORLD_STEP)
    })
    return deaths
  }
  private emit(event: DistributiveOmit<GameEvent, 'id' | 'tick'>) {
    this.events.push({ ...event, id: `event-${this.nextEventId++}`, tick: this.world.tick } as GameEvent)
  }
  /** Gun hits recorded since the last call, oldest first. */
  drainHits(): ProjectileHit[] { const hits = this.hits; this.hits = []; return hits }
  /** Game events (damage, deaths) since the last call, oldest first. */
  drainEvents(): GameEvent[] { const events = this.events; this.events = []; return events }
  singleStep(command?: PilotCommand) {
    if (this.status !== 'paused') return
    this.status = 'running'
    this.advance(1 / 60, (tick, id) => command ?? neutralCommand(tick, id))
    this.status = 'paused'; this.clock.reset()
  }
  exportReplay() {
    // A tuning changed mid-flight cannot be replayed from one patch: `coreTunedTick` marks it.
    const tuned = Object.keys(this.coreTuning).length ? { coreTuning: structuredClone(this.coreTuning), ...(this.tunedTick > 0 ? { coreTunedTick: this.tunedTick } : {}) } : {}
    return { schemaVersion: commandSchemaVersion, profileVersion: flightProfileVersion, config: structuredClone(this.config), preset: this.preset, hz: 60, durationTicks: this.track.length, truncated: this.world.tick > this.track.length, commands: structuredClone(this.track), ...tuned, ...(this.statusTick > 0 ? { statusChangedTick: this.statusTick } : {}) } as {
      schemaVersion: number; profileVersion: string; config: SessionConfig; preset: PracticePreset; hz: number; durationTicks: number; truncated: boolean; commands: PilotCommand[]
      coreTuning?: CoreTuning; coreTunedTick?: number
      /** The player status changed, or a refill was taken, in mid-flight, so one config cannot replay this flight. */
      statusChangedTick?: number
    }
  }
  /** Flight Lab: the new core's profile patch, applied from the next step without a reset.
   * Every patched profile must still validate. */
  tuneCore(tuning: CoreTuning) {
    for (const id of Object.keys(tuning.profiles ?? {})) validateCoreProfile(coreProfileOf(id, tuning), `coreTuning.${id}`)
    validateCoreAssist(coreAssistOf(tuning), 'coreTuning.assist')
    this.coreTuning = structuredClone(tuning)
    this.tunedTick = this.world.tick
  }
  get tuning(): CoreTuning { return structuredClone(this.coreTuning) }
  /** Playground modifier: sets the target drone (null removes it) and, for the combat bot, its setup, then restarts the flight like reset(). */
  setTargetDrone(mode: TargetDroneMode | null, bot?: BotSetup) {
    if (this.status === 'disposed') return
    const { targetDrone: _, bot: __, ...rest } = this.config
    const next = mode ? { ...rest, targetDrone: mode, ...(mode === 'bot' && bot ? { bot: { ...bot } } : {}) } : rest
    validateSession(next)
    this.config = next
    this.reset()
  }
  /** Training: sets the ring course (null for none), then restarts the flight like reset(). */
  setCourse(level: CourseLevel | null) {
    if (this.status === 'disposed') return
    const { course: _, ...rest } = this.config
    const next = level ? { ...rest, course: level } : rest
    validateSession(next)
    this.config = next
    this.reset()
  }
  /** Playground modifier: the player's status, from the next tick and without a restart. A match never has one. */
  setPlayerStatus(status: PlayerStatus) {
    if (this.status === 'disposed' || this.config.match) return
    const { playerStatus: _, ...rest } = this.config
    const next: SessionConfig = isDefaultStatus(status) ? rest : { ...rest, playerStatus: copyPlayerStatus(status) }
    validateSession(next)
    this.config = next
    if (next.playerStatus) this.world.playerCare ??= createPlayerCare()
    else delete this.world.playerCare
    this.statusTick = this.world.tick
  }
  /** Playground: fills the player's HP, cools the gun, or reloads the missiles or flares, once and at once. */
  refill(kind: RegenKind) {
    const player = this.world.aircraft[0]
    if (this.status === 'disposed' || this.config.match || !player.alive) return
    refillPlayer(player, kind)
    // Not a pilot command, so a replay cannot repeat it.
    this.statusTick = this.world.tick
  }
  /** Studio: a fresh player aircraft in the air at `position`, flying along `direction` (any length). Works
   * on a lost aircraft too. The rest of the world carries on. Not a pilot command, so a replay cannot repeat it. */
  placePlayer(position: Vec3, direction: Vec3, speed: number = this.config.flightCore === 'arcade' ? arcadeSpawnSpeeds.free : practiceSpawns.free.speed) {
    if (this.status === 'disposed' || this.config.match) return
    const player = this.createAircraft(PLAYER_ID, this.config.aircraftIds[0], { ...position }, speed)
    const flat = Math.hypot(direction.x, direction.z), length = Math.hypot(flat, direction.y) || 1
    const yaw = facing(flat > 1e-6 ? direction.x : 1, flat > 1e-6 ? direction.z : 0), climb = Math.atan2(direction.y, flat) / 2
    // The heading, then the climb about the wing (body +Z).
    player.orientation = { x: yaw.y * Math.sin(climb), y: yaw.y * Math.cos(climb), z: yaw.w * Math.sin(climb), w: yaw.w * Math.cos(climb) }
    player.velocity = { x: direction.x / length * speed, y: direction.y / length * speed, z: direction.z / length * speed }
    if (player.arcadeFlight) player.arcadeFlight = createArcadeFlight(player)
    this.world.aircraft[0] = player
    if (this.world.playerCare) this.world.playerCare = createPlayerCare()
    this.statusTick = this.world.tick
  }
  reset(preset: PracticePreset = this.preset) {
    if (this.status === 'disposed') return
    this.preset = preset; this.track = []; this.tunedTick = 0; this.statusTick = 0; this.hits = []; this.events = []; this.nextEventId = 1; this.steering.clear()
    this.world = this.createWorld()
    this.clock.reset()
    this.clock.droppedSeconds = 0
  }
  snapshot(): WorldState { return structuredClone(this.world) }
  dispose() { this.status = 'disposed'; this.clock.reset() }
}
