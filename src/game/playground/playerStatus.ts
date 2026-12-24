/*
The player's practice status (Playground modifier): immortal, regeneration and unlimited ammo.
It changes the player's own aircraft only, never the drone or the bot, and never exists in a match.
It can change in mid-flight without a restart (GameRuntime.setPlayerStatus).

- immortal:  guns and missiles do no damage, and the jet slides along the ground, structures and water
  (slide.ts) instead of crashing. Leaving the range still ends it.
- regen.hp:  HP comes back once nothing has hit the aircraft for `hpDelay` seconds.
- regen.gun: the gun has no round count, only heat (combat/gun.ts), so it cools faster.
- regen.missiles: every missile station that is not full gets one missile back per `missileSeconds`.
- regen.flares: one burst of flares and chaff back per `flareSeconds`.
- unlimited: the gun never heats and missiles never run out. The launch interval and the lock still
  apply. Flares and chaff keep their stock; regen or a refill brings them back.
- refill:    not a status: one press fills HP, gun, missiles or flares at once (GameRuntime.refill).
*/
import { fullArmament, missileStations, type GunProfile } from '../../content/weapons'
import { getAircraft } from '../../content/aircraft'
import { AIRCRAFT_HP } from '../combat/damage'
import type { GunState } from '../combat/gun'
import type { AircraftState } from '../state/WorldState'

export const regenKinds = ['hp', 'gun', 'missiles', 'flares'] as const
export type RegenKind = typeof regenKinds[number]
export interface PlayerStatus { immortal: boolean; unlimited: boolean; regen: Record<RegenKind, boolean> }
export const defaultPlayerStatus: Readonly<PlayerStatus> = { immortal: false, unlimited: false, regen: { hp: false, gun: false, missiles: false, flares: false } }

/** Provisional values, waiting on playtest. */
export const regenRules = { hpPerSecond: 10, hpDelay: 3, gunCooling: 3, missileSeconds: 8, flareSeconds: 8 } as const

/** The player's aircraft in every Playground session. */
export const PLAYER_ID = 'aircraft-1'

export const isPlayerStatus = (value: unknown): value is PlayerStatus => {
  const status = value as PlayerStatus | null
  return !!status && typeof status === 'object' && typeof status.immortal === 'boolean' && typeof status.unlimited === 'boolean'
    && !!status.regen && regenKinds.every(kind => typeof status.regen[kind] === 'boolean')
}
export const copyPlayerStatus = ({ immortal, unlimited, regen }: PlayerStatus): PlayerStatus =>
  ({ immortal, unlimited, regen: { hp: regen.hp, gun: regen.gun, missiles: regen.missiles, flares: regen.flares } })
export const isDefaultStatus = (status: PlayerStatus) => !status.immortal && !status.unlimited && !regenKinds.some(kind => status.regen[kind])

/** What the status counts between ticks (WorldState.playerCare). */
export interface PlayerCare {
  /** Seconds since the last damage. */
  unhurt: number
  /** Seconds toward the next missile, by station id, and toward the next flare burst (FLARES). */
  reloading: Record<string, number>
  /** Missiles launched under unlimited ammo, by station id: each leaves the next hardpoint in turn. */
  launched: Record<string, number>
}
/** The dispensers' key in `reloading`; no station has this id. */
const FLARES = 'countermeasures'
export const createPlayerCare = (): PlayerCare => ({ unhurt: 0, reloading: {}, launched: {} })

/** How many times faster than its profile the gun cools; the HUD's countdown uses the same number. */
export const gunCooling = (status: PlayerStatus | undefined) => status?.regen.gun ? regenRules.gunCooling : 1

/** The gun profile the player fires with this tick. Under unlimited ammo it also clears the heat already in `gun`. */
export function playerGun(status: PlayerStatus, gun: GunState, profile: GunProfile): GunProfile {
  if (status.unlimited) {
    gun.heat = 0; gun.overheated = false; gun.cooling = false
    return { ...profile, heatSeconds: Infinity }
  }
  return status.regen.gun ? { ...profile, coolRate: profile.coolRate * regenRules.gunCooling } : profile
}

/** One refill: full HP, a cold gun, every missile station loaded, or full dispensers. */
export function refillPlayer(player: AircraftState, kind: RegenKind) {
  if (kind === 'hp') player.hp = AIRCRAFT_HP
  else if (kind === 'gun') { player.gun.heat = 0; player.gun.overheated = false; player.gun.cooling = false }
  else if (kind === 'missiles') player.stores = fullArmament(getAircraft(player.aircraftId))
  else player.countermeasures.bursts = getAircraft(player.aircraftId).countermeasures.bursts
}

/** Regenerates HP, missiles and flares at the end of a tick. `hurt`: the aircraft took damage this tick. */
export function stepPlayerStatus(status: PlayerStatus, care: PlayerCare, player: AircraftState, hurt: boolean, dt: number) {
  care.unhurt = hurt ? 0 : care.unhurt + dt
  if (!player.alive) return
  if (status.regen.hp && player.hp < AIRCRAFT_HP && care.unhurt >= regenRules.hpDelay) player.hp = Math.min(AIRCRAFT_HP, player.hp + regenRules.hpPerSecond * dt)
  const definition = getAircraft(player.aircraftId)
  // One more of `key` once its wait is over; the wait starts again from nothing.
  const reload = (key: string, wanted: boolean, seconds: number, add: () => void) => {
    if (!wanted) { delete care.reloading[key]; return }
    const waited = (care.reloading[key] ?? 0) + dt
    // A hair under: summed float steps land just below the full wait.
    if (waited >= seconds - 1e-9) { add(); delete care.reloading[key] }
    else care.reloading[key] = waited
  }
  reload(FLARES, status.regen.flares && player.countermeasures.bursts < definition.countermeasures.bursts, regenRules.flareSeconds, () => { player.countermeasures.bursts++ })
  if (status.unlimited) player.stores = fullArmament(definition)
  for (const { station } of missileStations(definition)) {
    const store = player.stores.find(entry => entry.stationId === station.id)
    reload(station.id, !!store && status.regen.missiles && store.count < station.capacity, regenRules.missileSeconds, () => { store!.count++ })
  }
}
