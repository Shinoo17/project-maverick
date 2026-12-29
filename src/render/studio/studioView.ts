/*
What the Studio (features/studio) adds to the flight scene. FlightScene reads `session.studio` every
frame, so the panels write plain values here and never re-render the scene:

- the camera: 'free' flies on its own, 'orbit' circles the aircraft, 'ride' and the aircraft with it are
  carried along a route (features/studio/routes/ride.ts), 'game' is the flight's own camera;
- what the Studio itself draws in the world (`overlay`: the routes), and its two calls into the frame;
- the sky's clock, which runs on while the flight is paused, so clouds, rain and lightning still move;
- the wind tunnel: engine, stick and attitude of a still aircraft instead of the simulated ones;
- the vapor's look: its layers, quality and lines, in the tunnel and in flight;
- a maneuver flown from code instead of the pilot's keys;
- read back by the panels: the drawn camera, the map's air, and what a frame costs.

Headings are the HUD's: 0° north (+X), 90° east (+Z).
*/
import { Euler, Group, MathUtils, Quaternion, Vector3, type Object3D, type PerspectiveCamera, type WebGLRenderer } from 'three'
import type { AircraftState, Vec3 } from '../../game/state/WorldState'
import type { PilotCommand } from '../../game/runtime/commands'
import { getFlightProfile } from '../../game/flight/profile'
import { readFlight, type FlightReadout } from '../../game/flight/readout'
import { DIVE_CLEARANCE, diveFloor, openWaterBelow } from '../../game/flight/seabed'
import { surfaceBelow, waterLevel, type TerrainMap } from '../../game/flight/terrain'
import type { ExhaustStyle } from '../exhaust/style'
import type { VaporAtmosphere } from '../vapor/atmosphere'
import type { GlassWater } from '../weather/glassWater'
import type { Summons } from '../weather/clouds/lightning'
import type { VaporLook } from '../vapor/config'

export type StudioCamera = 'free' | 'orbit' | 'ride' | 'game'

/** Degrees, against a wind that blows level from straight ahead: nose up, right wing down, nose right. */
export interface TunnelAttitude { pitch: number; roll: number; yaw: number }
/** How the wind meets the airframe, degrees, signed as in flight (flight/readout.ts). */
export interface TunnelFlow { aoa: number; beta: number }

/** Engine and stick of the still aircraft. Stick axes are -1 to 1; nozzle angles in degrees, positive = exhaust up. */
export interface WindTunnel {
  throttle: number
  burner: boolean
  nozzlePitch: number
  /** Added to the right nozzle and taken from the left: how the nozzles roll the jet. */
  nozzleSplit: number
  pitch: number
  roll: number
  yaw: number
  attitude: TunnelAttitude
}

export interface FrameCost { fps: number; calls: number; triangles: number; geometries: number; textures: number }

export interface StudioView {
  camera: StudioCamera
  eye: Vector3
  /** Degrees. */
  heading: number
  pitch: number
  /** Vertical field of view of the free and orbit cameras, degrees. */
  fov: number
  /** Free camera: metres per second, and what the keys ask for (right, up, ahead), each -1 to 1. */
  speed: number
  move: { right: number; up: number; ahead: number; fast: boolean }
  /** Orbit: radians and metres. `body` turns with the airframe; otherwise the horizon stays level and the aircraft turns in the picture. */
  orbit: { yaw: number; elevation: number; distance: number; body: boolean }
  showAircraft: boolean
  /** Sky seconds per real second while the flight is paused. */
  skyRate: number
  /** A weather or time picked builds up over seconds, as in flight. Otherwise it is there at once. */
  gradualSky: boolean
  tunnel: WindTunnel | null
  /** Replaces the airframe's own exhaust look. Compared by identity, so write a new object. */
  exhaustStyle: ExhaustStyle | null
  /** Null for the game's own vapor. */
  vapor: VaporLook | null
  /** Flies the jet instead of the pilot. */
  command: ((tick: number, entityId: string, state: AircraftState) => PilotCommand) | null
  /** Where a route carries the aircraft, and how the camera beside it is turned. The camera stands at `eye`. */
  ride: { position: Vector3; orientation: Quaternion; look: Quaternion } | null
  /** Drawn in the world with the scene. */
  overlay: Group
  /** Before anything is placed, with the seconds since the last frame. */
  onFrame: ((dt: number) => void) | null
  /** The camera of this frame is in place. */
  onPlaced: ((camera: PerspectiveCamera) => void) | null
  // --- Read by the panels ---
  /** The map's air, as the vapor feels it. */
  air: VaporAtmosphere | null
  /** Lightning or thunder called up by hand; the scene takes it on its next frame. */
  summons: Summons | null
  /** Rain and cloud on the glass, 0–1, the water they bring, and what is there. */
  glass: { rain: number; cloud: number; water: GlassWater; wetness: number; drops: number } | null
  /** Pixels of the clouds and of the whole picture. Null while no volume is drawn. */
  clouds: { width: number; height: number; fullWidth: number; fullHeight: number } | null
  cost: FrameCost
  /** The aircraft as drawn. */
  attitude: Quaternion
  // --- The scene's own ---
  clock: number
  simulated: number
  velocity: Vector3
  counted: { frames: number; seconds: number }
}

export function createStudioView(): StudioView {
  return {
    camera: 'free', eye: new Vector3(0, 400, 0), heading: 0, pitch: -8, fov: 60, speed: 250,
    move: { right: 0, up: 0, ahead: 0, fast: false },
    orbit: { yaw: .85, elevation: .35, distance: 26, body: true },
    showAircraft: true, skyRate: 1, gradualSky: false, tunnel: null, exhaustStyle: null, vapor: null, command: null, ride: null, overlay: new Group(), onFrame: null, onPlaced: null,
    air: null, summons: null, glass: null, clouds: null, attitude: new Quaternion(), cost: { fps: 0, calls: 0, triangles: 0, geometries: 0, textures: 0 },
    clock: 0, simulated: 0, velocity: new Vector3(), counted: { frames: 0, seconds: 0 },
  }
}

const { degToRad, radToDeg, clamp } = MathUtils
/** Metres kept between the free camera and the ground or water under it. */
export const EYE_CLEARANCE = 2
/** The free camera's ceiling: above every cloud, and inside every map's view distance. */
export const EYE_CEILING = 30_000
const FAST = 6
/** Under water the free camera swims: at most this fast, metres per second, before the fast key. */
export const SWIM = 9
/** What the free camera's speed can be set to, metres per second. */
export const SLOWEST = 5, FASTEST = 5000
/** The orbit stops just short of straight above and below, where left and right swap. */
export const ORBIT_TOP = 1.51

/** Unit vector the view looks along. */
export function lookDirection({ heading, pitch }: Pick<StudioView, 'heading' | 'pitch'>, out = new Vector3()) {
  const h = degToRad(heading), p = degToRad(pitch)
  return out.set(Math.cos(h) * Math.cos(p), Math.sin(p), Math.sin(h) * Math.cos(p))
}

/** Points the free camera from where it is at a place. */
export function lookAtPlace(view: StudioView, at: Vec3) {
  const x = at.x - view.eye.x, y = at.y - view.eye.y, z = at.z - view.eye.z
  view.heading = (radToDeg(Math.atan2(z, x)) + 360) % 360
  view.pitch = clamp(radToDeg(Math.atan2(y, Math.hypot(x, z))), -89, 89)
}

/** Drag, in pixels, of the free camera. */
export function turnView(view: StudioView, dx: number, dy: number) {
  const k = view.fov / 700
  view.heading = (view.heading - dx * k + 360) % 360
  view.pitch = clamp(view.pitch + dy * k, -89, 89)
}

/** Seconds the sky is at. It never runs back: a restarted flight only stops adding to it. `cut`: the sky starts afresh. */
export function skyClock(view: StudioView, simulated: number, dt: number, running: boolean, cut: boolean) {
  if (cut) view.clock = 0
  else view.clock += running ? Math.max(0, simulated - view.simulated) : dt * view.skyRate
  view.simulated = simulated
  return view.clock
}

const arm = new Vector3(), turn = new Quaternion()
/** From the aircraft to the orbit camera, unit length, in the orbit's own plane. */
function orbitArm({ yaw, elevation }: { yaw: number; elevation: number }, out: Vector3) {
  const flat = Math.cos(elevation)
  return out.set(-Math.cos(yaw) * flat, Math.sin(elevation), Math.sin(yaw) * flat)
}

/** Ties the orbit to the airframe or to the horizon. The camera stays where it is; only the picture rolls. */
export function setOrbitPlane({ orbit, attitude }: StudioView, body: boolean) {
  if (orbit.body === body) return
  orbitArm(orbit, arm).applyQuaternion(body ? turn.copy(attitude).invert() : attitude)
  orbit.yaw = Math.atan2(arm.z, -arm.x)
  orbit.elevation = clamp(Math.asin(clamp(arm.y, -1, 1)), -ORBIT_TOP, ORBIT_TOP)
  orbit.body = body
}

/** A shot named after a side of the aircraft: with a level horizon, that side of where the nose points. */
export function orbitShot({ orbit, attitude }: StudioView, shot: { yaw: number; elevation: number; distance: number }) {
  Object.assign(orbit, shot)
  if (orbit.body) return
  arm.set(1, 0, 0).applyQuaternion(attitude)
  orbit.yaw -= Math.atan2(arm.z, arm.x)
}

/** The lowest the free camera goes at a place: over the ground, or down to the bed where the water is deep enough
 * to dive in and nothing bridges it. `y`: seen from this height, so a roof above it does not count. */
export function eyeFloor(map: TerrainMap, x: number, y: number, z: number) {
  const level = waterLevel(map, x, z), under = diveFloor(map, x, z)
  if (under !== null && openWaterBelow(map, x, Math.max(y, level + 1), z)) return under + DIVE_CLEARANCE
  return Math.max(level, surfaceBelow(map, x, y, z)) + EYE_CLEARANCE
}

const ahead = new Vector3(), before = new Vector3(), target = new Vector3()

/** Draws the free or orbit camera; in the game's camera, takes its place instead, so leaving the jet starts from there. */
export function placeStudioCamera(view: StudioView, camera: PerspectiveCamera, aircraft: Object3D, map: TerrainMap, dt: number) {
  view.attitude.copy(aircraft.quaternion)
  if (view.camera === 'game') {
    view.eye.copy(camera.position)
    camera.getWorldDirection(ahead)
    view.heading = (radToDeg(Math.atan2(ahead.z, ahead.x)) + 360) % 360
    view.pitch = clamp(radToDeg(Math.asin(clamp(ahead.y, -1, 1))), -89, 89)
    return
  }
  camera.up.set(0, 1, 0)
  if (view.camera === 'free') {
    const { move, eye } = view
    before.copy(eye)
    lookDirection(view, ahead)
    const h = degToRad(view.heading), sunk = eye.y < waterLevel(map, eye.x, eye.z) && diveFloor(map, eye.x, eye.z) !== null
    const step = Math.min(view.speed, sunk ? SWIM : Infinity) * (move.fast ? sunk ? 3 : FAST : 1) * dt
    eye.addScaledVector(ahead, move.ahead * step)
    eye.x -= Math.sin(h) * move.right * step
    eye.z += Math.cos(h) * move.right * step
    eye.y += move.up * step
    const floor = eyeFloor(map, eye.x, Math.max(eye.y, before.y), eye.z)
    eye.y = clamp(eye.y, floor, Math.max(floor, EYE_CEILING))
    if (dt > 0) view.velocity.copy(eye).sub(before).divideScalar(dt)
    camera.position.copy(eye)
    camera.lookAt(target.copy(eye).add(ahead))
  } else if (view.camera === 'ride') {
    camera.position.copy(view.eye)
    if (view.ride) camera.quaternion.copy(view.ride.look)
  } else {
    const { distance, body } = view.orbit
    orbitArm(view.orbit, ahead).multiplyScalar(distance)
    if (body) { ahead.applyQuaternion(aircraft.quaternion); camera.up.applyQuaternion(aircraft.quaternion) }
    camera.position.copy(aircraft.position).add(ahead)
    camera.lookAt(aircraft.position)
    camera.up.set(0, 1, 0)
    // The eye follows, so the free camera starts from this shot.
    view.eye.copy(camera.position)
    lookAtPlace(view, aircraft.position)
  }
  if (camera.fov !== view.fov) { camera.fov = view.fov; camera.updateProjectionMatrix() }
}

const euler = new Euler(0, 0, 0, 'YZX'), wind = new Vector3(), wanted = new Vector3()
/** The airframe at an attitude, in a wind that comes from `heading` (radians, 0 = +X). */
export const tunnelOrientation = ({ pitch, roll, yaw }: TunnelAttitude, heading = 0, out = new Quaternion()) =>
  out.setFromEuler(euler.set(degToRad(roll), -degToRad(yaw) - heading, degToRad(pitch), 'YZX'))

export function tunnelFlow(attitude: TunnelAttitude): TunnelFlow {
  const { x, y, z } = wind.set(1, 0, 0).applyQuaternion(tunnelOrientation(attitude).invert()), flat = Math.hypot(x, y)
  return { aoa: flat < 1e-3 ? 0 : radToDeg(Math.atan2(-y, x)), beta: radToDeg(Math.atan2(z, flat)) }
}

/** The attitude nearest to this one that meets the wind so: the airframe turns the shortest way. */
export function attitudeInFlow(attitude: TunnelAttitude, { aoa, beta }: TunnelFlow): TunnelAttitude {
  const a = degToRad(aoa), b = degToRad(beta), now = tunnelOrientation(attitude)
  wind.set(1, 0, 0).applyQuaternion(turn.copy(now).invert())
  wanted.set(Math.cos(a) * Math.cos(b), -Math.sin(a) * Math.cos(b), Math.sin(b))
  euler.setFromQuaternion(now.multiply(turn.setFromUnitVectors(wanted, wind)), 'YZX')
  // Without the last digits' noise, or a slider at rest would read as changed.
  const degrees = (angle: number) => Math.round(radToDeg(angle) * 1e4) / 1e4 + 0
  return { pitch: degrees(euler.z), roll: degrees(euler.x), yaw: degrees(-euler.y) }
}

/** The still aircraft as the tunnel's attitude, stick and engine pose it. It keeps the heading it flew. */
export function tunnelFlight(state: AircraftState, tunnel: WindTunnel): { state: AircraftState; flight: FlightReadout } {
  const { pitchRate, rollRate, yawRate } = getFlightProfile(state.aircraftId).flight
  const { x, z } = state.velocity, heading = Math.atan2(z, x)
  const posed = { ...state, orientation: tunnelOrientation(tunnel.attitude, heading), rates: { pitch: tunnel.pitch * pitchRate, roll: tunnel.roll * rollRate, yaw: tunnel.yaw * yawRate } }
  const flight = readFlight(state)
  return { state: posed, flight: {
    ...flight, power: tunnel.throttle, noseVelocityDeg: 0, incidenceDeg: 0, burner: { ...flight.burner, active: tunnel.burner },
    nozzle: flight.nozzle && { left: tunnel.nozzlePitch - tunnel.nozzleSplit, right: tunnel.nozzlePitch + tunnel.nozzleSplit },
  } }
}

/** Reads the frame before this one, all its passes together. Call once a frame, before anything is drawn. */
export function measureFrame(view: StudioView, gl: WebGLRenderer, dt: number) {
  const { info } = gl, { counted } = view
  counted.frames++; counted.seconds += dt
  if (counted.seconds >= .5) {
    view.cost = { fps: Math.round(counted.frames / counted.seconds), calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures }
    counted.frames = counted.seconds = 0
  }
  info.autoReset = false
  info.reset()
}
