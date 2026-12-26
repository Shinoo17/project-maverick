import { waterLevel } from '../../game/flight/terrain'
import { hardImpact, waterAt, waterLimits } from '../../game/flight/water'
import { alpsElevation } from '../../content/maps/alpsWorld'
import { fallsElevation } from '../../content/maps/fallsWorld'
import { crimsonElevation } from '../../content/maps/crimson'
import { readFlight, type BurnerStatus } from '../../game/flight/readout'
import { Quaternion, Vector3 } from 'three'
import type { AircraftState } from '../../game/state/WorldState'
import { flightEdge } from '../../game/flight/flightEdge'
import { islandElevation } from '../../content/maps/archipelago'
import { gearWarning, landingConfigured } from '../../game/arcadeCore/landing'

const degrees = 180 / Math.PI
export const wrapHeading = (value: number) => (value % 360 + 360) % 360

export function flightWarning(state: AircraftState | null) {
  if (!state || !state.alive) return null
  // 1.5 km inside the edge; a map without one warns only near the ceiling.
  if (flightEdge(state) < (state.crimson ? 400 : 1500)) return 'boundaryWarning'
  // Take off and landing (doc 24): on the wheels a hint, and the gear warning outranks low altitude,
  // which says nothing to a jet set up to land.
  if (state.landing?.onGround) return 'groundRoll'
  if (gearWarning(state)) return 'gearWarning'
  if (landingConfigured(state)) return null
  const { x, y, z } = state.position
  const terrain = state.crimson ? crimsonElevation(x,z,y) : state.islands ? islandElevation(x,z,y) : state.alps ? alpsElevation(x,z) : state.falls ? fallsElevation(x,z) : 0
  // A level skim is intentional. Bring the warning back on a dive or before a bank.
  const v = state.velocity
  if (y - waterLevel(state, x, z) < 10 && v.y >= -waterLimits.softSink && Math.hypot(v.x, v.z) >= waterLimits.minSpeed &&
      !hardImpact(state.orientation, v.y) && waterAt(state, x, z) && waterAt(state, x + v.x, z + v.z)) return null
  if (y < 100 + terrain) return 'lowAltitude'
  const flight = readFlight(state), label = flight.regime
  // The arcade core: only a real stall is warned of, the wing short of the lift to carry the jet.
  // PSM and the recovery from it are the pilot's own doing and get no plate (owner 2026-12-23).
  if (state.arcadeFlight) {
    const { model, fcs } = state.arcadeFlight
    if (model.stalled && fcs.mode === 'NORMAL') return 'hudStall'
    return flight.airspeed < 60 && flight.highAoa === 0 && fcs.mode === 'NORMAL' ? 'hudLowEnergy' : null
  }
  // Phase 4.5 treats active high-AoA input (including roll) as intentional drift,
  // even at full separation. Distinguishing a pilot fighting departure needs Phase 5 recovery signals.
  if (label === 'HIGH_AOA' || label === 'POST_STALL') return null
  // Low-speed separation alone should not hide the actionable energy advisory.
  // High-incidence recovery/departure still takes precedence below this speed.
  if (flight.airspeed < 60 && flight.highAoa === 0) return 'hudLowEnergy'
  if (label === 'RECOVERING') return 'hudStallRecovering'
  if (label === 'DEPARTED') return 'hudStall'
  // Held activity can leave mild separation labelled NORMAL. Match its severity
  // to the recovery advisory; DEPARTED above handles separation greater than 0.5.
  if (flight.postStall > 0.1) return 'hudStallRecovering'
  return null
}

/*
Terrain, the boundary and the gear warning end the flight: they blink. Stall, recovery and low-energy plates are
advisories: steady, and held briefly after their condition clears, so a label crossing its
threshold does not flicker the plate at the 10 Hz telemetry rate.
*/
export type FlightWarning = NonNullable<ReturnType<typeof flightWarning>>
export const warningSeverity = (warning: FlightWarning) => warning === 'boundaryWarning' || warning === 'lowAltitude' || warning === 'gearWarning' ? 'hazard' : 'advisory'
export const ADVISORY_HOLD_MS = 800
export interface HeldWarning { warning: FlightWarning | null; until: number }
export function holdWarning(shown: HeldWarning, next: FlightWarning | null, now: number): HeldWarning {
  if (next) return { warning: next, until: warningSeverity(next) === 'advisory' ? now + ADVISORY_HOLD_MS : now }
  return shown.warning && now < shown.until ? shown : { warning: null, until: now }
}

// Range convention: +X is north, +Z east, +Y up. Read the nose, not velocity
// (the two deliberately separate in PSM). Positive bank means right wing down.
export function flightAttitude(orientation: AircraftState['orientation']) {
  const q = new Quaternion().copy(orientation).normalize()
  const nose = new Vector3(1, 0, 0).applyQuaternion(q)
  const up = new Vector3(0, 1, 0).applyQuaternion(q)
  const right = new Vector3(0, 0, 1).applyQuaternion(q)
  const horizontal = Math.hypot(nose.x, nose.z)
  return {
    pitch: Math.atan2(nose.y, horizontal) * degrees,
    // Heading and bank have no unique value when pointing exactly vertical.
    heading: horizontal < 1e-5 ? null : wrapHeading(Math.atan2(nose.z, nose.x) * degrees),
    bank: horizontal < 1e-5 ? null : Math.atan2(-right.y, up.y) * degrees,
  }
}

const burnerKeys = { engaged: 'hudBurnerActive', depleted: 'hudBurnerLocked', recharging: 'recharging', ready: 'hudBurnerReady' } as const satisfies Record<BurnerStatus, string>
export function burnerStatus(state: AircraftState | null) {
  return state ? burnerKeys[readFlight(state).burner.status] : 'hudWaiting'
}
