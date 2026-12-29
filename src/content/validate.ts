import { flightProfiles } from './flight-profiles'
import { validateFlightProfile } from '../game/flight/validateProfile'
import { resolveSpeedLimits } from '../game/flight/speedLimits'
import { flightCoreAvailable, isFlightCoreId } from '../game/flight/core'
import { coreProfileOf, validateCoreProfile } from '../game/flightCore/profile'
import { getWeapon, weaponStations, type GunProfile, type MissileProfile, type SeekerProfile } from './weapons'
import { hitboxes, validateHitboxes } from './hitboxes'
import { getAircraft } from './aircraft'
import { defaultFlightMapId, findMap, flightMapIds } from './maps'
import { RUSH_FROM } from '../game/camera/speedFeel'
import { isCourseLevel } from '../game/playground/course'
import { isPlayerStatus } from '../game/playground/playerStatus'
import { isBotDifficulty, isBotLoadout } from '../game/bot/botSetup'
import { matchWeapons, teams } from '../game/match/config'
import { presentationIds, type AircraftDefinition, type SessionConfig } from './schemas'

export function validateAircraft(entries: readonly AircraftDefinition[]) {
  const ids = new Set<string>()
  entries.forEach((entry, index) => {
    const path = `aircraft[${index}]`
    if (!entry.id || ids.has(entry.id)) throw new Error(`${path}.id: missing or duplicate`)
    ids.add(entry.id)
    if (!Object.hasOwn(flightProfiles, entry.flightProfileId)) throw new Error(`${path}.flightProfileId: unknown profile`)
    validateFlightProfile(flightProfiles[entry.flightProfileId], `${path}.flightProfile(${entry.flightProfileId})`)
    if (!presentationIds.includes(entry.presentationId)) throw new Error(`${path}.presentationId: unknown profile`)
    if (!Object.hasOwn(weaponStations, entry.weaponStationProfileId)) throw new Error(`${path}.weaponStationProfileId: unknown profile`)
    if (!Object.hasOwn(hitboxes, entry.hitboxProfileId)) throw new Error(`${path}.hitboxProfileId: unknown profile`)
    validateHitboxes(hitboxes[entry.hitboxProfileId], `${path}.hitboxes`)
    if (!(entry.radar?.coneDeg > 0 && entry.radar.coneDeg <= 180)) throw new Error(`${path}.radar.coneDeg: expected 0 to 180 degrees`)
    if (!(entry.radar.rangeM > 0)) throw new Error(`${path}.radar.rangeM: expected positive metres`)
    if (!(Number.isInteger(entry.countermeasures?.bursts) && entry.countermeasures.bursts >= 0)) throw new Error(`${path}.countermeasures.bursts: expected a whole number, 0 or more`)
    if (!(entry.countermeasures.points?.length > 0) || entry.countermeasures.points.some(point => point.length !== 3 || !point.every(Number.isFinite)))
      throw new Error(`${path}.countermeasures.points: expected at least one finite point`)
    const feel = entry.speedFeel
    if (!(feel?.topSpeedMps > RUSH_FROM && feel.topSpeedMps < Infinity)) throw new Error(`${path}.speedFeel.topSpeedMps: expected over ${RUSH_FROM} m/s`)
    for (const key of ['rush', 'punch'] as const) if (!(feel[key] >= 0 && feel[key] <= 2)) throw new Error(`${path}.speedFeel.${key}: expected 0 to 2`)
    const stations = weaponStations[entry.weaponStationProfileId]
    const stationIds = new Set<string>()
    for (const station of stations) {
      if (!station.id || stationIds.has(station.id)) throw new Error(`${path}.stations.id: missing or duplicate`)
      stationIds.add(station.id)
      if (!Number.isInteger(station.capacity) || station.capacity < 1) throw new Error(`${path}.stations.capacity: expected positive integer`)
      const weapon = getWeapon(station.weaponId)
      if (weapon.kind === 'gun') {
        const muzzle = station.muzzle
        if (!muzzle || muzzle.length !== 3 || !muzzle.every(Number.isFinite)) throw new Error(`${path}.stations.muzzle: gun station needs three finite numbers`)
        const elevation = station.elevationDeg ?? 0
        if (!(Number.isFinite(elevation) && Math.abs(elevation) <= 5)) throw new Error(`${path}.stations.elevationDeg: expected -5 to 5 degrees`)
        validateGunProfile(weapon.gun, `${path}.stations.weapon(${weapon.id}).gun`)
      } else {
        validateSeekerProfile(weapon.seeker, `${path}.stations.weapon(${weapon.id}).seeker`)
        validateMissileProfile(weapon.missile, `${path}.stations.weapon(${weapon.id}).missile`)
        // Each seeker resists its own decoy: flares for IR, chaff for radar.
        for (const [key, kind] of [['flareResist', 'ir'], ['chaffResist', 'radar']] as const) {
          const resist = weapon.missile![key]
          if (weapon.kind === kind ? !(resist !== undefined && resist >= 0 && resist < 1) : resist !== undefined)
            throw new Error(`${path}.stations.weapon(${weapon.id}).missile.${key}: ${weapon.kind === kind ? `expected 0 to under 1 for a ${kind} missile` : `${kind} missiles only`}`)
        }
        const launch = station.launch
        if (!launch || !['bay', 'pylon'].includes(launch.kind)) throw new Error(`${path}.stations.launch: missile station needs kind bay or pylon`)
        if (!launch.points.length || !launch.points.every(point => point.length === 3 && point.every(Number.isFinite))) throw new Error(`${path}.stations.launch.points: expected at least one point of three finite numbers`)
        // An IR missile's seeker is the one that locked: it sees as far in flight as it locked from.
        if (weapon.kind === 'ir' && weapon.missile!.activeRangeM !== weapon.seeker!.rangeM) throw new Error(`${path}.stations.weapon(${weapon.id}).missile.activeRangeM: an IR missile sees as far as its seeker.rangeM`)
      }
      for (const locale of ['th', 'en'] as const) if (!station.name[locale]?.trim()) throw new Error(`${path}.stations.name.${locale}: required`)
    }
    if (stations.filter(station => getWeapon(station.weaponId).kind === 'gun').length !== 1) throw new Error(`${path}.stations: expected exactly one gun station`)
    if (!/^[\w-]+\.glb$/.test(entry.modelFile)) throw new Error(`${path}.modelFile: expected local GLB filename`)
    if (entry.rotation.length !== 3 || entry.rotation.some((value) => !Number.isFinite(value))) {
      throw new Error(`${path}.rotation: expected three finite numbers`)
    }
    for (const locale of ['th', 'en'] as const) {
      if (!entry.description[locale]?.trim()) throw new Error(`${path}.description.${locale}: required`)
      if (!entry.role[locale]?.trim()) throw new Error(`${path}.role.${locale}: required`)
      for (const field of ['gameRole', 'playStyle', 'tip', 'history'] as const) {
        if (!entry.hangar[field][locale]?.trim()) throw new Error(`${path}.hangar.${field}.${locale}: required`)
      }
    }
  })
}

function validateGunProfile(gun: GunProfile | undefined, path: string) {
  if (!gun) throw new Error(`${path}: required for a gun`)
  for (const key of ['rate', 'muzzleSpeed', 'damage', 'lifetime', 'maxDistance', 'heatSeconds', 'coolRate'] as const) {
    if (!(Number.isFinite(gun[key]) && gun[key] > 0)) throw new Error(`${path}.${key}: expected a positive number`)
  }
  for (const key of ['spreadDeg', 'hotSpread'] as const) if (!(Number.isFinite(gun[key]) && gun[key] >= 0)) throw new Error(`${path}.${key}: expected zero or more`)
  if (!(gun.resumeHeat > 0 && gun.resumeHeat < 1)) throw new Error(`${path}.resumeHeat: expected between 0 and 1`)
  if (!(gun.lockHeat > gun.resumeHeat && gun.lockHeat < 1)) throw new Error(`${path}.lockHeat: expected between resumeHeat and 1`)
  if (!(gun.overheatResumeHeat >= 0 && gun.overheatResumeHeat <= gun.resumeHeat)) throw new Error(`${path}.overheatResumeHeat: expected between 0 and resumeHeat`)
}
function validateSeekerProfile(seeker: SeekerProfile | undefined, path: string) {
  if (!seeker) throw new Error(`${path}: required for a missile`)
  for (const key of ['rangeM', 'lockSeconds', 'releaseSeconds'] as const) {
    if (!(Number.isFinite(seeker[key]) && seeker[key] > 0)) throw new Error(`${path}.${key}: expected a positive number`)
  }
  if (seeker.coneDeg !== 'radar' && !(seeker.coneDeg > 0 && seeker.coneDeg <= 180)) throw new Error(`${path}.coneDeg: expected 0 to 180 degrees or 'radar'`)
}
function validateMissileProfile(missile: MissileProfile | undefined, path: string) {
  if (!missile) throw new Error(`${path}: required for a missile`)
  for (const key of ['burnSeconds', 'thrust', 'drag', 'maxG', 'turnRateDeg', 'rampSeconds', 'navigation', 'gimbalDeg', 'activeRangeM', 'searchDeg', 'acquireSeconds', 'searchSeconds', 'launchRangeM', 'fuseM', 'damage', 'lifetime', 'minSpeed'] as const) {
    if (!(Number.isFinite(missile[key]) && missile[key] > 0)) throw new Error(`${path}.${key}: expected a positive number`)
  }
  if (!(Number.isFinite(missile.turnDrag) && missile.turnDrag >= 0)) throw new Error(`${path}.turnDrag: expected zero or more`)
  if (!(missile.arm?.seconds >= 0 && missile.arm.seconds < missile.lifetime && missile.arm.metres >= 0)) throw new Error(`${path}.arm: expected seconds under lifetime and metres of zero or more`)
  if (missile.gimbalDeg > 90) throw new Error(`${path}.gimbalDeg: expected 0 to 90 degrees`)
}

/** A match session: an Offline session on a map with match spawns, the player first, both teams flying. */
function validateMatch(config: SessionConfig) {
  const match = config.match!
  if (config.mode !== 'offline') throw new Error('session.match: Offline only')
  if (config.targetDrone || config.course !== undefined) throw new Error('session.match: no target drone or ring course in a match')
  if (!findMap(config.mapId ?? defaultFlightMapId)?.match) throw new Error('session.match: this map has no match spawns')
  if (match.gameMode !== 'tdm') throw new Error('session.match.gameMode: expected tdm')
  if (!(Number.isFinite(match.timeLimitSeconds) && match.timeLimitSeconds > 0)) throw new Error('session.match.timeLimitSeconds: expected seconds above 0')
  if (!(Number.isInteger(match.scoreLimit) && match.scoreLimit > 0)) throw new Error('session.match.scoreLimit: expected a whole number above 0')
  if (!matchWeapons.includes(match.weapons)) throw new Error('session.match.weapons: expected guns or full')
  const roster = match.roster
  if (!Array.isArray(roster) || roster.length < 2) throw new Error('session.match.roster: expected at least two slots')
  if (roster[0].control !== 'pilot' || roster.slice(1).some(slot => slot.control !== 'bot')) throw new Error('session.match.roster: the player is the first slot and every other slot is a bot')
  roster.forEach((slot, index) => {
    if (!teams.includes(slot.team)) throw new Error(`session.match.roster[${index}].team: expected ally or enemy`)
    if (slot.difficulty !== undefined && !isBotDifficulty(slot.difficulty)) throw new Error(`session.match.roster[${index}].difficulty: expected easy, normal or hard`)
  })
  if (!teams.every(team => roster.some(slot => slot.team === team))) throw new Error('session.match.roster: both teams need an aircraft')
  if (roster.length !== config.aircraftIds.length || roster.some((slot, index) => slot.aircraftId !== config.aircraftIds[index])) throw new Error('session.match.roster: aircraftIds must list the roster\'s aircraft in order')
}
export function validateSession(config: SessionConfig) {
  if (!['playground', 'offline'].includes(config.mode)) throw new Error('session.mode: unsupported mode')
  if (config.mapId !== undefined && !flightMapIds.includes(config.mapId)) throw new Error('session.mapId: unsupported map')
  if (!config.aircraftIds.length) throw new Error('session.aircraftIds: expected at least one aircraft')
  if (config.targetDrone !== undefined && typeof config.targetDrone !== 'boolean' && !['still', 'racetrack', 'circle', 'flares', 'bot'].includes(config.targetDrone)) throw new Error('session.targetDrone: expected true, false, still, racetrack, circle, flares or bot')
  if (config.bot !== undefined && !(isBotDifficulty(config.bot.difficulty) && isBotLoadout(config.bot.loadout))) throw new Error('session.bot: expected a difficulty (easy, normal, hard) and a loadout (none, gun, missile, full)')
  if (config.targetDrone && config.mode !== 'playground') throw new Error('session.targetDrone: Playground only')
  if (config.course !== undefined) {
    if (!isCourseLevel(config.course)) throw new Error('session.course: expected easy, normal or hard')
    if (config.mode !== 'playground') throw new Error('session.course: Playground only')
    if (!findMap(config.mapId ?? defaultFlightMapId)?.world?.courses) throw new Error('session.course: this map has no ring courses')
  }
  if (config.playerStatus !== undefined) {
    if (!isPlayerStatus(config.playerStatus)) throw new Error('session.playerStatus: expected immortal, unlimited and regen (hp, gun, missiles, flares) as booleans')
    if (config.mode !== 'playground') throw new Error('session.playerStatus: Playground only')
  }
  if (config.match !== undefined) validateMatch(config)
  if (config.flightCore !== undefined && !isFlightCoreId(config.flightCore)) throw new Error('session.flightCore: expected legacy or new')
  if (config.flightCore !== undefined && !flightCoreAvailable(config.flightCore)) throw new Error(`session.flightCore: '${config.flightCore}' is not built yet`)
  config.aircraftIds.forEach((id, index) => {
    try { getAircraft(id) } catch { throw new Error(`session.aircraftIds[${index}]: unknown id "${id}"`) }
    if (getAircraft(id).playgroundOnly && config.mode !== 'playground') throw new Error(`session.aircraftIds: ${id} is a Playground validation variant`)
    validateAircraft([getAircraft(id)])
    if (config.flightCore === 'new') validateCoreProfile(coreProfileOf(id), `session.aircraftIds[${index}] core profile`)
  })
  if (config.flightOverrides !== undefined) {
    if (!config.flightOverrides || typeof config.flightOverrides !== 'object' || Array.isArray(config.flightOverrides)) {
      throw new Error('session.flightOverrides: expected aircraft overrides')
    }
    for (const [id, override] of Object.entries(config.flightOverrides)) {
      const path = `session.flightOverrides.${id}`
      if (!config.aircraftIds.includes(id)) throw new Error(`${path}: aircraft is not in this session`)
      if (!override || typeof override !== 'object' || Array.isArray(override)) throw new Error(`${path}: expected speed overrides`)
      for (const key of Object.keys(override)) {
        if (key !== 'topSpeedKph' && key !== 'afterburnerTopSpeedKph') throw new Error(`${path}.${key}: unsupported override`)
      }
      const profile = flightProfiles[getAircraft(id).flightProfileId]
      resolveSpeedLimits(profile.flight, override, path)
      if ((override.topSpeedKph ?? profile.flight.topSpeedKph) < profile.stall.separationAttachedSpeedKph) {
        throw new Error(`${path}.topSpeedKph: must be at least stall.separationAttachedSpeedKph`)
      }
    }
  }
}
