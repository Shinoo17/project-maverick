import { Quaternion, Vector3 } from 'three'
import type { AircraftState } from '../state/WorldState'
import type { ControlState } from '../control/ControlAxes'
import { getAircraft } from '../../content/aircraft'
import { DEG2RAD, FLIGHT } from './config'
import type { FlightModel } from './FlightModel'

/*
Take off and landing on the arcade core (docs/game-design/24-takeoff-landing.md).

A map with an airfield (MapDefinition.world.airfield) has a flat field at one height, and a
runway on it, along X or along Z (runwayAlongX: its longer side), or turned from them (Rect.turn). Aircraft on such a map carry the field (AircraftState.airfield) and their landing
gear (AircraftState.landing).

In the air nothing changes until the jet comes down to the field: then the gear and the
touchdown are judged once. Gear down and locked, over the runway, and inside every limit of
TOUCHDOWN, it rolls; anything else is a crash.

On the ground FlightModel.step does not run. The jet rolls along its nose: heading turns with the
nosewheel (roll and yaw commands), speed comes from thrust and goes to rolling drag, the brakes
(S) and the airbrake, and the nose may come up once the speed passes GROUND.rotateSpeed. Past
GROUND.liftoffSpeed with the nose up, the model takes over again from that pose: lift does the rest.
Rolling off the flat field is a crash.

Arcade on purpose: no tyres, no struts, no bounce, no crosswind.
*/

/** `turn`: the rectangle stands turned about its own middle by this angle (rad), its X side towards (cos, sin) in (x, z). */
export interface Rect { x0: number; x1: number; z0: number; z1: number; turn?: number }

/** A point as the rectangle's own sides see it: unturned, about its middle. */
export function onRect(r: Rect, x: number, z: number) {
  if (!r.turn) return { x, z }
  const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, c = Math.cos(r.turn), s = Math.sin(r.turn), dx = x - cx, dz = z - cz
  return { x: cx + dx * c + dz * s, z: cz - dx * s + dz * c }
}
/** The place on the map of a point given along the rectangle's own sides. */
export const offRect = (r: Rect, x: number, z: number) => onRect({ ...r, turn: -(r.turn ?? 0) }, x, z)

/** A map's airfield: the flat field at `height`, the runway on it, and where a takeoff starts. */
export interface AirfieldSurface {
  height: number
  /** Where touchdowns are allowed. Its longer side is the runway's direction. */
  runway: Rect
  /** Flat ground that holds a rolling jet (contains the runway). */
  field: Rect
  /** The takeoff start: on the runway, nose along `headingDeg` (0 = north, −Z; 90 = east, +X). */
  start: { x: number; z: number; headingDeg: number }
}

export interface LandingState {
  /** Gear lever: down (true) or up. */
  gearDown: boolean
  /** Gear position, 0 = stowed, 1 = down and locked. */
  gear: number
  /** Rolling on the field. */
  onGround: boolean
  /** Seconds since the wheels last touched (or the roll began); counts while on the ground. */
  groundTime: number
  /** Auto retract after liftoff (GEAR.autoRetract): seconds left before the lever goes up. Absent when
   * none is pending; the pilot's own G press, or a touchdown, cancels it. */
  retractIn?: number
}

export const GEAR = {
  /** Seconds from stowed to down and locked, and back. */
  travelSeconds: 4,
  /** Drag of the gear down in flight (m/s²) at FLIGHT.cruiseSpeed, growing with the square of the speed:
   * about 0.6 m/s² on the approach, enough to notice left down at speed. */
  dragAtCruise: 6,
  /** After a liftoff the lever goes up by itself this many seconds later (owner request 2026-12-13),
   * once the wheels are at least `autoRetractHeight` m above the field, so a jet that settles back
   * onto the runway in those seconds still has its gear. */
  autoRetract: 2.5,
  autoRetractHeight: 8,
}

/** The gear's drag (m/s²) at `speed` m/s for gear position `gear` (0..1). */
export const gearDrag = (gear: number, speed: number) => GEAR.dragAtCruise * gear * (speed / FLIGHT.cruiseSpeed) ** 2

export const GROUND = {
  /** Above this speed (m/s) the pitch command raises the nose: 252 km/h. */
  rotateSpeed: 70,
  /** At or above this speed (m/s) with the nose at least `liftoffPitchDeg` up, the jet flies: 281 km/h. */
  liftoffSpeed: 78,
  liftoffPitchDeg: 5,
  /** Highest nose-up attitude on the wheels (deg). */
  maxPitchDeg: 14,
  /** Nose rate (deg/s) at full pitch command, and the rate it settles back onto the nosewheel. */
  rotateRateDeg: 8,
  derotateRateDeg: 5,
  /** No liftoff this soon (s) after a touchdown, so a landing with the nose up rolls out. */
  liftoffLockout: 1.5,
  /** Wheel brakes at full S (m/s²). */
  brakeDecel: 10,
  /** Rolling drag with W released (m/s²). On the ground a released throttle is not a held speed. */
  rollingDecel: 0.8,
  /** Nosewheel steering rate (deg/s) at full command: slow taxi, and at `steerFastSpeed` m/s. */
  steerSlowDeg: 35,
  steerFastDeg: 4,
  steerSlowSpeed: 10,
  steerFastSpeed: 80,
}

/** Limits a touchdown must be inside. Forgiving (TL-D2): a real fighter is about half the sink rate. */
export const TOUCHDOWN = {
  maxSinkRate: 6,
  maxBankDeg: 20,
  minPitchDeg: -6,
  maxPitchDeg: 16,
  maxSpeed: 125,
}

/**
 * Ground effect, arcade (TL-D2): over the field with the gear down and locked, the sink eases
 * toward `sink` m/s once the wheels are under `height` m, harder the lower they are (up to `rate`
 * 1/s at the ground). A firm approach arrives as a firm landing, not a crash.
 */
export const CUSHION = { height: 10, sink: 2, rate: 5 }
/** Wheels may touch this far (m) either side of the runway's edges, and anywhere along the field
 * (an undershoot onto the ground before the threshold rolls on). */
export const TOUCHDOWN_SIDE_MARGIN = 10

/** How far (m) the model centre sits above the ground on its wheels, and on its belly. Measured on
 * the flight models (buildFlightModel, flightModelLength scale; render/aircraft/landingGear.ts poses
 * the gear): the lowest point gear down and locked, and gear up. 2026-12-13. */
const clearance: Record<string, { wheels: number; belly: number }> = {
  f22: { wheels: 3.16, belly: 2.0 },
  su57: { wheels: 2.91, belly: 1.5 },
}
export function gearClearance(aircraftId: string) {
  return clearance[getAircraft(aircraftId).presentationId] ?? clearance.f22
}

export function inRect(r: Rect, x: number, z: number) {
  const p = onRect(r, x, z)
  return p.x >= r.x0 && p.x <= r.x1 && p.z >= r.z0 && p.z <= r.z1
}

/** When the HUD calls GEAR: descending toward the field with the gear not down and locked. */
export const GEAR_WARNING = {
  /** Height above the field (m), speed (m/s), and distance from the runway (m) it watches under. */
  height: 150, speed: 110, distance: 6000,
  /** Sink rate (m/s) that counts as descending. */
  sink: 1,
}
/** The runway runs along its own X (true) or Z: its longer side. */
export const runwayAlongX = (r: Rect) => r.x1 - r.x0 > r.z1 - r.z0

/** Metres from (x, z) to the nearest point of `r` (0 inside). */
export function rectDistance(r: Rect, x: number, z: number) {
  const p = onRect(r, x, z)
  return Math.hypot(Math.max(r.x0 - p.x, 0, p.x - r.x1), Math.max(r.z0 - p.z, 0, p.z - r.z1))
}

/** Gear down and locked within `GEAR_WARNING.distance` of the runway: the jet is set up to land. */
export function landingConfigured(state: Pick<AircraftState, 'position' | 'airfield' | 'landing'>) {
  const { airfield, landing, position } = state
  return !!airfield && !!landing && landing.gear >= 1 && rectDistance(airfield.runway, position.x, position.z) < GEAR_WARNING.distance
}

/** Approach mode: below this height (m) above the field, gear down and locked near the runway. */
export const APPROACH = { height: 600, maxOffsetDeg: 15 }

const nose = new Vector3(), aimAxis = new Vector3(), bodyQ = new Quaternion()
/**
 * The mouse aim on the approach (TL-D2, the glide assist): the instructor points the nose, and slow
 * with the gear down the flight path sits several degrees under it, so a nose put on the runway
 * dives into the sea short of it. Set up to land (gear down and locked near the runway, under
 * APPROACH.height), the aim is raised by that gap: the flight path goes where the aim is, and the
 * nose rides above it in a landing attitude. Returns `aim` itself outside approach mode.
 */
export function approachAim(state: Pick<AircraftState, 'position' | 'velocity' | 'orientation' | 'airfield' | 'landing'>, aim: Vector3, out: Vector3): Vector3 {
  if (!state.landing || state.landing.onGround || !landingConfigured(state) || state.position.y - state.airfield!.height > APPROACH.height) return aim
  const { x, y, z } = state.velocity, speed = Math.hypot(x, y, z)
  if (speed < 1) return aim
  const o = state.orientation
  nose.set(1, 0, 0).applyQuaternion(bodyQ.set(o.x, o.y, o.z, o.w))
  const gap = clamp(Math.asin(clamp(nose.y, -1, 1)) - Math.asin(clamp(y / speed, -1, 1)), 0, APPROACH.maxOffsetDeg * DEG2RAD)
  aimAxis.crossVectors(aim, UP)
  if (gap < 1e-6 || aimAxis.lengthSq() < 1e-9) return aim
  return out.copy(aim).applyAxisAngle(aimAxis.normalize(), gap)
}

/** Coming down toward the runway, low and slow, with the gear not down and locked. */
export function gearWarning(state: Pick<AircraftState, 'position' | 'velocity' | 'airfield' | 'landing' | 'alive'>) {
  const { airfield, landing, position, velocity } = state
  if (!state.alive || !airfield || !landing || landing.onGround || landing.gear >= 1) return false
  const W = GEAR_WARNING
  return position.y - airfield.height < W.height && -velocity.y > W.sink && Math.hypot(velocity.x, velocity.y, velocity.z) < W.speed
    && rectDistance(airfield.runway, position.x, position.z) < W.distance
}

export function createLandingState(onGround: boolean): LandingState {
  return { gearDown: onGround, gear: onGround ? 1 : 0, onGround, groundTime: 0 }
}

/** The gear lever (the 'gear' command action). Locked down while rolling. */
export function toggleGear(landing: LandingState) {
  if (landing.onGround) return
  landing.gearDown = !landing.gearDown
  delete landing.retractIn
}

/** The auto retract's countdown over `h` s in the air (GEAR.autoRetract). */
export function stepAutoRetract(fm: FlightModel, landing: LandingState, field: AirfieldSurface, aircraftId: string, h: number) {
  if (landing.retractIn === undefined || landing.onGround) return
  landing.retractIn = Math.max(0, landing.retractIn - h)
  if (landing.retractIn > 0 || fm.position.y - field.height - gearClearance(aircraftId).wheels < GEAR.autoRetractHeight) return
  landing.gearDown = false
  delete landing.retractIn
}

/** Moves the gear toward the lever over `h` seconds. */
export function stepGear(landing: LandingState, h: number) {
  const step = h / GEAR.travelSeconds
  landing.gear = landing.gearDown ? Math.min(1, landing.gear + step) : Math.max(0, landing.gear - step)
}

const UP = new Vector3(0, 1, 0), LEFT = new Vector3(1, 0, 0)
const f = new Vector3(), r = new Vector3(), u = new Vector3(), yawQ = new Quaternion(), pitchQ = new Quaternion()
const clamp = (v: number, lo: number, hi: number) => v < lo ? lo : v > hi ? hi : v
const smoothstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const headingOf = (x: number, z: number) => Math.atan2(x, -z)

/** The model's attitude (its frame: forward +Z, up +Y, left +X) for a heading (rad, 0 = north) and nose-up pitch (rad), wings level. */
function attitude(out: Quaternion, heading: number, pitch: number) {
  // FlightModel.reset: heading h is a yaw of π − h about world up; nose up is a turn about body left by −pitch.
  return out.copy(yawQ.setFromAxisAngle(UP, Math.PI - heading)).multiply(pitchQ.setFromAxisAngle(LEFT, -pitch))
}

/** The cushion (CUSHION) over one step of `h` s: eases the model's sink when low over the field. */
export function cushion(fm: FlightModel, landing: LandingState, field: AirfieldSurface, aircraftId: string, h: number) {
  if (!landing.gearDown || landing.gear < 1 || !inRect(field.field, fm.position.x, fm.position.z)) return
  const wheels = fm.position.y - field.height - gearClearance(aircraftId).wheels
  if (wheels >= CUSHION.height || fm.velocity.y >= -CUSHION.sink) return
  const k = CUSHION.rate * (1 - Math.max(0, wheels) / CUSHION.height)
  fm.velocity.y += (-CUSHION.sink - fm.velocity.y) * (1 - Math.exp(-k * h))
}

export type ContactResult = 'air' | 'landed' | 'crash'

/**
 * After a step in the air: has the jet come down onto the field? Touches down (and puts the model
 * on the ground pose) inside the limits, else a crash. 'air' when nothing touched.
 */
export function checkContact(fm: FlightModel, landing: LandingState, field: AirfieldSurface, aircraftId: string): ContactResult {
  const { x, y, z } = fm.position
  if (!inRect(field.field, x, z)) return 'air'
  const locked = landing.gearDown && landing.gear >= 1
  const c = gearClearance(aircraftId)
  if (y > field.height + (locked ? c.wheels : c.belly)) return 'air'
  const r0 = field.runway, on = onRect(r0, x, z)
  // Beside the runway (across it, past the margin) is a crash; before or past its ends, on the field, is not.
  const [across, low, high] = runwayAlongX(r0) ? [on.z, r0.z0, r0.z1] : [on.x, r0.x0, r0.x1]
  if (!locked || across < low - TOUCHDOWN_SIDE_MARGIN || across > high + TOUCHDOWN_SIDE_MARGIN) return 'crash'
  fm.forward(f); fm.right(r); fm.up(u)
  const pitch = Math.asin(clamp(f.y, -1, 1)) / DEG2RAD
  const bank = Math.atan2(-r.y, u.y) / DEG2RAD
  const sink = -fm.velocity.y
  if (sink > TOUCHDOWN.maxSinkRate || Math.abs(bank) > TOUCHDOWN.maxBankDeg || pitch < TOUCHDOWN.minPitchDeg
    || pitch > TOUCHDOWN.maxPitchDeg || fm.speed > TOUCHDOWN.maxSpeed) return 'crash'
  // Down: the speed along the nose's heading carries on as the roll.
  const heading = headingOf(f.x, f.z), horizontal = Math.hypot(f.x, f.z) || 1
  const speed = Math.max(0, (fm.velocity.x * f.x + fm.velocity.z * f.z) / horizontal)
  landing.onGround = true; landing.groundTime = 0
  delete landing.retractIn
  placeOnGround(fm, field, aircraftId, heading, clamp(pitch, 0, GROUND.maxPitchDeg) * DEG2RAD, speed)
  fm.rates.set(0, 0, 0)
  return 'landed'
}

function placeOnGround(fm: FlightModel, field: AirfieldSurface, aircraftId: string, heading: number, pitch: number, speed: number) {
  attitude(fm.quaternion, heading, pitch)
  fm.position.y = field.height + gearClearance(aircraftId).wheels
  fm.velocity.set(Math.sin(heading) * speed, 0, -Math.cos(heading) * speed)
}

/** Puts a jet at rest at the field's takeoff start (the runway spawn): position, attitude, zero velocity. */
export function groundStart(state: AircraftState, field: AirfieldSurface) {
  const heading = field.start.headingDeg * DEG2RAD
  // This project's body frame is forward +X: a quarter turn from the model's +Z (frame.ts).
  const yaw = Math.PI / 2 - heading
  state.position = { x: field.start.x, y: field.height + gearClearance(state.aircraftId).wheels, z: field.start.z }
  state.orientation = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }
  state.velocity = { x: 0, y: 0, z: 0 }
}

export type GroundResult = 'ground' | 'liftoff' | 'crash'

/**
 * One fixed step on the wheels. Moves the model (position, attitude, velocity, rates). On
 * 'liftoff' the caller hands the pose back to the flight model with FlightModel.place.
 */
export function stepGround(fm: FlightModel, c: ControlState, landing: LandingState, field: AirfieldSurface, aircraftId: string, h: number): GroundResult {
  const G = GROUND
  fm.forward(f)
  const heading = headingOf(f.x, f.z)
  let pitch = Math.asin(clamp(f.y, -1, 1))
  const along = Math.hypot(f.x, f.z) || 1
  let v = Math.max(0, (fm.velocity.x * f.x + fm.velocity.z * f.z) / along)

  // Along the runway: the arcade thrust (FlightModel.step's), rolling drag, brakes, airbrake.
  const n = FLIGHT.thrustTaperExp
  let accel = 0
  if (c.thrust > 0) accel += c.thrust * FLIGHT.dryAccel * Math.max(0, 1 - (v / FLIGHT.milSpeed) ** n)
  accel += c.afterburner * FLIGHT.afterburnerAccel * Math.max(0, 1 - (v / FLIGHT.afterburnerSpeed) ** n)
  let decel = c.thrust > 0 || c.afterburner > 0 ? 0 : G.rollingDecel
  if (c.thrust < 0) decel += -c.thrust * G.brakeDecel
  decel += FLIGHT.airbrakeDecel * c.airbrake * (v / FLIGHT.cruiseSpeed)
  v = Math.max(0, v + accel * h - decel * h)

  // Nosewheel: roll and yaw both steer; none at a standstill, less the faster it rolls.
  const steer = clamp(c.roll + c.yaw, -1, 1)
  const steerRate = steer * (G.steerSlowDeg + (G.steerFastDeg - G.steerSlowDeg) * smoothstep(G.steerSlowSpeed, G.steerFastSpeed, v)) * DEG2RAD * smoothstep(0, 3, v)
  const nextHeading = heading + steerRate * h

  // Nose: up on command past the rotate speed, else back down onto the nosewheel.
  const rotate = v >= G.rotateSpeed && c.pitch > 0 ? c.pitch * G.rotateRateDeg : -G.derotateRateDeg * (c.pitch > 0 ? 0.4 : 1)
  const before = pitch
  pitch = clamp(pitch + rotate * DEG2RAD * h, 0, G.maxPitchDeg * DEG2RAD)

  placeOnGround(fm, field, aircraftId, nextHeading, pitch, v)
  fm.position.x += fm.velocity.x * h
  fm.position.z += fm.velocity.z * h
  fm.rates.set((pitch - before) / h, steerRate, 0)
  landing.groundTime += h

  if (!inRect(field.field, fm.position.x, fm.position.z)) return 'crash'
  if (v >= G.liftoffSpeed && pitch >= G.liftoffPitchDeg * DEG2RAD && landing.groundTime >= G.liftoffLockout) {
    landing.onGround = false
    landing.retractIn = GEAR.autoRetract
    return 'liftoff'
  }
  return 'ground'
}
