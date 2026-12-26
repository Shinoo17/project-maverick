/*
The flight along a route: where the aircraft is, how it banks, and where the camera stands. Everything
follows from the place on the line, not from the frame before, so dragging along the profile shows
exactly what the flight passes through there.
*/
import { Matrix4, MathUtils, Quaternion, Vector3 } from 'three'
import type { Vec3 } from '../../../game/state/WorldState'
import type { StudioView } from '../../../render/studio/studioView'
import { groundAt } from '../places'
import type { RouteDesk } from './desk'
import { STEP, type RouteLine } from './line'

const { clamp, degToRad, radToDeg } = MathUtils
const G = 9.81, UP = new Vector3(0, 1, 0)
const basis = new Matrix4(), side = new Vector3(), nose = new Vector3(), lift = new Vector3(), level = new Vector3(), a = new Vector3(), b = new Vector3()

/** The line, carried on straight past both ends. */
function beyond(line: RouteLine, s: number, out: Vector3) {
  if (s >= 0 && s <= line.length) return line.at(s, out)
  const end = s < 0 ? 0 : line.length, inner = s < 0 ? Math.min(50, line.length) : Math.max(0, line.length - 50)
  line.at(inner, b); line.at(end, out)
  return out.addScaledVector(b.sub(out).normalize(), -Math.abs(s - end))
}

/** A shot of the place `s` metres along, for editing there: from over the line a little before it, so the way there is clear. */
export function shotAlong(line: RouteLine, s: number): { eye: Vec3; at: Vec3 } {
  const eye = beyond(line, s - 480, new Vector3()), at = beyond(line, s, new Vector3())
  return { eye: { x: eye.x, y: Math.max(eye.y, at.y - 400) + 170, z: eye.z }, at: { x: at.x, y: at.y, z: at.z } }
}

/** Harder than this down onto the line, G, and the jet rolls over to pull instead of pushing: no pilot pushes for long. */
const PUSH = 2
/** Seconds: a shorter push is not worth the roll, and between two closer than this the jet stays on its back. */
const SHORTEST = .6, BETWEEN = 1.2
/** Seconds a change of bank is spread over, to each side. Rolling over takes about a second of flight. */
const ROLL = .32
/** What the wing keeps on the side it is on, G, so that the bank never swings about while it carries nothing. */
const LEAST = .35

/** The bank along a whole line at one speed, radians to the right, one value every STEP. It runs on past half a turn
 * rather than jump, and starts each roll before the bend that needs it, as a pilot who knows the way. */
function bankAlong(line: RouteLine, speed: number) {
  const n = line.ground.length, over = new Float32Array(n), right = new Float32Array(n), v2 = speed * speed / G
  for (let i = 0; i < n; i++) {
    const s = i * STEP
    nose.copy(beyond(line, s + 15, a)).sub(beyond(line, s - 15, side)).normalize()
    lift.set(0, 0, 0)
    for (const off of [-60, 0, 60]) lift.add(a.copy(line.turn(clamp(s + off, 0, line.length)) as Vector3).multiplyScalar(v2 / 3))
    lift.y++
    level.copy(UP).addScaledVector(nose, -nose.y).normalize()
    over[i] = lift.dot(level); right[i] = lift.dot(side.crossVectors(nose, level))
  }
  const back = new Uint8Array(n), count = (seconds: number) => Math.max(1, Math.round(seconds * speed / STEP))
  for (let i = 0; i < n; i++) if (over[i] < -PUSH) back[i] = 1
  /** Turns every run of `value` shorter than `least` into the other. */
  const without = (value: number, least: number) => {
    for (let i = 0, from = 0; i <= n; i++) {
      if (i < n && back[i] === back[from]) continue
      if (back[from] === value && i - from < least && (value === 1 || from > 0 && i < n)) back.fill(1 - value, from, i)
      from = i
    }
  }
  without(1, count(SHORTEST)); without(0, count(BETWEEN))
  const wanted = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const roll = Math.atan2(right[i], back[i] ? Math.min(-LEAST, over[i]) : Math.max(LEAST, over[i])), last = i ? wanted[i - 1] : 0
    wanted[i] = roll + Math.round((last - roll) / (2 * Math.PI)) * 2 * Math.PI
  }
  const sigma = Math.max(1, ROLL * speed / STEP), reach = Math.ceil(sigma * 3), bank = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let sum = 0, total = 0
    for (let j = -reach; j <= reach; j++) { const w = Math.exp(-j * j / (2 * sigma * sigma)); sum += wanted[clamp(i + j, 0, n - 1)] * w; total += w }
    bank[i] = sum / total
  }
  return bank
}
const banks = new WeakMap<RouteLine, { speed: number; bank: Float32Array }>()
function bankAt(line: RouteLine, s: number, speed: number) {
  let kept = banks.get(line)
  if (kept?.speed !== speed) banks.set(line, kept = { speed, bank: bankAlong(line, speed) })
  const { bank } = kept, f = clamp(s / STEP, 0, bank.length - 1), i = Math.min(bank.length - 2, Math.floor(f))
  return bank[i] + (bank[i + 1] - bank[i]) * (f - i)
}

export interface RoutePose { position: Vector3; orientation: Quaternion; /** Unit length. */ ahead: Vector3; up: Vector3; /** Level, to the right. */ right: Vector3; /** Radians to the right; half a turn is on its back. */ bank: number }
export const createRoutePose = (): RoutePose => ({ position: new Vector3(), orientation: new Quaternion(), ahead: new Vector3(), up: new Vector3(), right: new Vector3(), bank: 0 })

/** The aircraft `s` metres along at `speed` metres per second: nose down the line, banked as its turn needs, and on
 * its back where the line bends down too hard to push. */
export function routePose(line: RouteLine, s: number, speed: number, out: RoutePose) {
  // First: a new line or speed is worked out with the same scratch vectors.
  out.bank = bankAt(line, s, speed)
  beyond(line, s, out.position)
  nose.copy(beyond(line, s + 15, a)).sub(beyond(line, s - 15, side)).normalize()
  level.copy(UP).addScaledVector(nose, -nose.y).normalize()
  out.right.crossVectors(nose, level)
  lift.copy(level).multiplyScalar(Math.cos(out.bank)).addScaledVector(out.right, Math.sin(out.bank))
  side.crossVectors(nose, lift).normalize()
  out.ahead.copy(nose); out.up.copy(lift)
  out.orientation.setFromRotationMatrix(basis.makeBasis(nose, lift, side))
  return out
}

/** How far the drawn view was, to notice that something else moved the camera. */
interface Shot { x: number; y: number; z: number; heading: number; pitch: number }

/** Drives the Studio's camera and aircraft while the desk flies. Call once a frame, before the scene is drawn. */
export function createRide(desk: RouteDesk, view: StudioView, ended: () => void) {
  const pose = createRoutePose(), ride = { position: pose.position, orientation: pose.orientation, look: new Quaternion() }
  const eye = new Vector3(), at = new Vector3(), way = new Vector3(), tilt = new Vector3(), look = new Vector3()
  let last: Shot | null = null
  const lean = (angle: number) => tilt.copy(UP).multiplyScalar(Math.cos(angle)).addScaledVector(pose.right, Math.sin(angle))
  const leave = () => {
    last = null; view.ride = null
    if (view.camera === 'ride') { view.camera = 'free'; view.velocity.set(0, 0, 0) }
    desk.leave(); ended()
  }
  return {
    pose,
    /** Metres per second. */
    get speed() { return desk.view.speed / 3.6 },
    step(dt: number) {
      const line = desk.ride.on ? desk.line() : null
      if (!line) { if (view.ride) leave(); return }
      if (view.ride) {
        // A shot, a warp or the pilot took the camera: it is theirs now.
        const { x, y, z } = view.eye
        if (view.camera !== 'ride' || last && (x !== last.x || y !== last.y || z !== last.z || view.heading !== last.heading || view.pitch !== last.pitch)) return leave()
      }
      view.ride = ride; view.camera = 'ride'
      const { ride: state } = desk, speed = this.speed
      if (state.playing) {
        state.s += speed * dt * Math.max(.05, Math.hypot(pose.ahead.x, pose.ahead.z) || 1)
        if (state.s >= line.length) { state.s = line.length; desk.pause() }
      }
      routePose(line, state.s, speed, pose)
      const chase = desk.view.camera === 'chase'
      view.showAircraft = chase
      if (chase) {
        // Behind on the line itself, so the camera swings round a turn after the aircraft.
        way.copy(beyond(line, state.s + 40, a)).sub(beyond(line, state.s - 80, tilt)).normalize()
        // Leans into a turn with the jet, and is level again when the jet is on its back.
        lean(.4 * Math.sin(pose.bank))
        const heading = Math.atan2(way.z, way.x) + state.yaw, climb = clamp(degToRad(13) + state.pitch - Math.asin(clamp(way.y, -1, 1)), -1.45, 1.45)
        eye.set(-Math.cos(heading) * Math.cos(climb), Math.sin(climb), -Math.sin(heading) * Math.cos(climb)).multiplyScalar(state.distance).add(pose.position)
        // The profile covers the foot of the window, so the aircraft flies in the middle of it, not under.
        at.copy(pose.position)
      } else {
        eye.copy(pose.position).addScaledVector(pose.up, 1.5)
        beyond(line, state.s + clamp(speed, 150, 480), at)
        // Half the bank of a turn, but the whole of it on its back.
        lean(pose.bank - .55 * Math.sin(pose.bank))
        const heading = Math.atan2(at.z - eye.z, at.x - eye.x) + state.yaw, climb = clamp(Math.atan2(at.y - eye.y, Math.hypot(at.x - eye.x, at.z - eye.z)) - state.pitch, -1.5, 1.5)
        at.set(Math.cos(heading) * Math.cos(climb), Math.sin(climb), Math.sin(heading) * Math.cos(climb)).multiplyScalar(100).add(eye)
      }
      eye.y = Math.max(eye.y, groundAt(desk.map, eye.x, eye.z, eye.y) + 2)
      ride.look.setFromRotationMatrix(basis.lookAt(eye, at, tilt))
      if (dt > 0 && last) view.velocity.set(eye.x - last.x, eye.y - last.y, eye.z - last.z).divideScalar(dt).clampLength(0, 1000)
      look.subVectors(at, eye).normalize()
      view.eye.copy(eye)
      view.heading = (radToDeg(Math.atan2(look.z, look.x)) + 360) % 360
      view.pitch = clamp(radToDeg(Math.asin(clamp(look.y, -1, 1))), -89, 89)
      last = { x: eye.x, y: eye.y, z: eye.z, heading: view.heading, pitch: view.pitch }
    },
    /** Where the pilot takes over. */
    start(): { position: Vec3; direction: Vec3; speed: number } | null {
      if (!desk.ride.on) return null
      return { position: { ...pose.position }, direction: { ...pose.ahead }, speed: this.speed }
    },
  }
}
export type RouteRide = ReturnType<typeof createRide>
