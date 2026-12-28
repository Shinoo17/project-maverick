import { MathUtils, Quaternion, Vector3, type PerspectiveCamera } from 'three'
import { matchRules } from '../../game/match/config'
import { SUN_POSITION } from '../weather/sun'
import { waterLevel } from '../../game/flight/terrain'
import { bedHeight } from '../../game/flight/seabed'
import { hardImpact, waterAt, type WaterMap } from '../../game/flight/water'
import type { Quat, Vec3 } from '../../game/state/WorldState'

type Pose = { position: Vec3; velocity: Vec3; orientation: Quat }
const up = new Vector3(0, 1, 0)
const longitudinal = new Vector3(1, 0, 0), lateral = new Vector3(0, 0, 1)
const smooth = MathUtils.smoothstep
// Approximate the underside of the nose, belly, wings and tail in model space.
const contactPoints = [
  new Vector3(9.5, -.4, 0), new Vector3(0, -1.7, 0),
  ...[-1, 1].flatMap(sign => [new Vector3(-3, -.45, sign * 7), new Vector3(-8, -1, sign * 4)]),
]

/** All motion after a loss is presentation only. Work in seconds from impact
 * so pausing, slow motion and handing a wreck off at respawn are continuous.
 * Heights in the shot count from its own water surface; `base` is that surface in the world. */
export function waterImpact(map: WaterMap, pose: Pose, start: number, match: boolean, shotDown = false, fallSeconds = 0) {
  const origin = new Vector3().copy(pose.position)
  const surface = waterAt(map, origin.x, origin.z)
  if (!surface) return null
  const base = waterLevel(map, origin.x, origin.z)
  origin.y -= base
  const initial = new Quaternion().copy(pose.orientation)
  const forward = new Vector3(pose.velocity.x, 0, pose.velocity.z)
  const speed = forward.length()
  if (speed < 1) {
    forward.set(1, 0, 0).applyQuaternion(initial).setY(0)
    if (forward.lengthSq() < .001) forward.set(1, 0, 0)
  }
  forward.normalize()
  const side = new Vector3().crossVectors(forward, up)
  const hard = shotDown || hardImpact(initial, pose.velocity.y)
  // Keep the aircraft's heading and low wing, even when sliding sideways.
  const nose = longitudinal.clone().applyQuaternion(initial)
  const wing = lateral.clone().applyQuaternion(initial)
  const heading = Math.hypot(nose.x, nose.z) > .08 ? nose : forward
  const level = new Quaternion().setFromAxisAngle(up, -Math.atan2(heading.z, heading.x))
  const inverted = up.clone().applyQuaternion(initial).y < -.35
  const severity = Math.max(hard ? .3 : 0, smooth(-pose.velocity.y, 2, 60), smooth(-nose.y, .05, .85))
  const entryPitch = Math.asin(MathUtils.clamp(nose.y, -1, 1))
  // Shorten the slide at a bank. Stay above water in the canyon and close to shore.
  let travel = Math.min(hard ? 14 : 37, speed * (hard ? .08 : .74))
  for (let s = 2; s <= travel + 8; s += 2) {
    if (!waterAt(map, origin.x + s * forward.x, origin.z + s * forward.z)) {
      travel = Math.max(0, s - 10)
      break
    }
  }
  const end = origin.clone().addScaledVector(forward, travel).setY(0)
  const clear = (d: Vector3, offset: number) => !!waterAt(map, end.x + d.x * offset, end.z + d.z * offset)
  const bank = !clear(side, 26) && clear(side, -26) ? -1 : 1
  side.multiplyScalar(bank)
  const terrain: WaterMap = { ...(map.island ? { island: true as const } : {}), crimson: map.crimson, canyon: map.canyon, ...(map.alps ? { alps: true as const } : {}), ...(map.falls ? { falls: true as const } : {}) }
  const depth = -bedHeight(terrain, end.x, end.z)
  const deep = surface === 'sea' && depth >= 12 && [forward, side].every(d => clear(d, 30) && clear(d, -30))
  // A match counts from destruction, including any time in free fall.
  // A late splash can be cut short by respawn without speeding up the shot excessively.
  const duration = match ? Math.max(3, matchRules.respawnSeconds - fallSeconds) : deep ? 9 : 6
  const heel = Math.abs(wing.y) > .035 ? -Math.sign(wing.y) : bank
  const slideRate = travel ? Math.min(hard ? 8 : 2.1, speed / travel) : 0
  return { base, start, duration, match, terrain, depth, bank, hard, deep, origin, end, initial, level, forward, side, travel,
    slideRate, severity, entryPitch, inverted, heel }
}
export type WaterImpact = NonNullable<ReturnType<typeof waterImpact>>

export function sampleImpact(hit: WaterImpact, clock: number) {
  // Motion runs in seconds. A short respawn clock cuts the shot instead of
  // speeding up the impact or the loss of buoyancy.
  const seconds = MathUtils.clamp(clock - hit.start, 0, hit.duration)
  const t = seconds / hit.duration
  const { hard, deep, severity, heel } = hit
  const travelLeft = Math.exp(-hit.slideRate * seconds)
  const position = hit.origin.clone().lerp(hit.end, 1 - travelLeft)

  // A belly landing compresses, rebounds once and floats briefly. A plunge
  // spends its momentum below the surface without springing back out.
  const trim = hard ? -.48 - 2.3 * severity : .58 - .45 * severity
  const damping = hard ? 6 + 4 * severity : 3.7
  const envelope = Math.exp(-damping * seconds)
  const heave = hard ? 1 : Math.cos(5.3 * seconds) + .35 * Math.sin(5.3 * seconds)
  const flooding = Math.max(0, seconds - (hard ? .72 - .36 * severity : 1.35 - severity))
  const dragTime = hard ? 1.6 : 1.25
  const terminal = hard ? 1.64 + .16 * severity : 2.35
  // Integral of v = terminal * (1 - exp(-time / dragTime)).
  const fall = terminal * (flooding + dragTime * Math.expm1(-flooding / dragTime))
  position.y = trim + (hit.origin.y - trim) * envelope * heave - fall

  // Let the low wing take water before the nose settles. A steep entry
  // gradually flattens under drag. Never right an overturned wreck by force.
  const clearance = smooth(hit.depth, 2, 15)
  const settle = smooth(flooding, 0, 3.35)
  const pitch = hard ? MathUtils.lerp(Math.min(hit.entryPitch, -.12 - .57 * severity), -.26 - .18 * severity, settle)
    : -.025 - .42 * settle - .14 * envelope * Math.sin(5.3 * seconds)
  const roll = (hard ? .18 : .055) + .29 * smooth(flooding, 0, 3.8)
  const attitude = hit.level.clone().multiply(new Quaternion().setFromAxisAngle(lateral, pitch * clearance))
    .multiply(new Quaternion().setFromAxisAngle(longitudinal, (hit.inverted ? Math.PI : 0) + roll * heel * clearance))
  const orientation = hit.initial.clone().slerp(attitude, smooth(seconds, 0, hard ? 2.35 : 1.25))
  if (deep) position.addScaledVector(hit.side, heel * hit.bank * 1.2 * settle)
  const point = new Vector3()
  for (const local of contactPoints) {
    point.copy(local).applyQuaternion(orientation)
    const ground = bedHeight(hit.terrain, position.x + point.x, position.z + point.z)
    position.y = Math.max(position.y, ground - point.y + .12)
  }
  const velocity = hit.forward.clone().multiplyScalar(hit.travel * hit.slideRate * travelLeft)
  return { position, orientation, velocity, t, submerged: deep && position.y < 0 }
}

/** `camera` in the shot's own heights, here and in frameImpact. Keep the player's azimuth. A mouse gesture takes over from the current
 * elevation and range, so the automatic move never fights a manual orbit. */
export function impactEntry(camera: PerspectiveCamera, hit: WaterImpact) {
  const arm = camera.position.clone().sub(hit.origin)
  const yaw = Math.atan2(arm.dot(hit.side), -arm.dot(hit.forward))
  const elevation = Math.atan2(arm.y, Math.hypot(arm.x, arm.z))
  const orbit = { yaw, pitch: elevation, radius: arm.length(), lift: 0, manual: false }
  return {
    hit, yaw, elevation, distance: arm.length(), rotation: camera.quaternion.clone(), fov: camera.fov, orbit,
    turn(dx: number, dy: number) {
      if (!dx && !dy) return
      orbit.manual = true
      orbit.yaw += dx * hit.bank
      orbit.pitch = MathUtils.clamp(orbit.pitch + dy, -.75, MathUtils.degToRad(80))
    },
  }
}

/** Seconds from impact until the middle of the lens reaches still water. The shot is timed for a
 * six second respawn. A shorter clock plays the camera faster, a longer one stays under longer. */
export function lensCrossing(hit: WaterImpact) { return (hit.hard ? 2.7 : 3.2) * Math.min(1, hit.duration / 6) }

/** Height of the automatic camera above still water, `u` seconds after the crossing. The camera is
 * heavy but buoyant: it settles slowly through the surface, then gathers way as it floods. */
const settling = .42, sinking = 3.1, flood = 1.3
export function lensHeight(u: number) {
  if (u < 0) return -settling * u + .62 * u * u
  const lag = -flood * Math.expm1(-u / flood)
  return -settling * lag - sinking * (u - lag)
}

const sunward = new Vector3(SUN_POSITION[0], 0, SUN_POSITION[2]).normalize()

export function frameImpact(camera: PerspectiveCamera, hit: WaterImpact, clock: number, reduced: boolean,
  entry?: ReturnType<typeof impactEntry>) {
  const { position, t } = sampleImpact(hit, clock)
  const { forward, side, hard, deep } = hit
  const elapsed = t * hit.duration
  const pace = Math.min(1, hit.duration / 6)
  // Shot time: seconds on a six second clock. `under` counts from the crossing.
  const shot = elapsed / pace, under = (elapsed - lensCrossing(hit)) / pace
  const orbit = entry?.orbit ?? { yaw: 0, pitch: 0, radius: 0, lift: 0, manual: false }
  const rise = smooth(shot, 0, hard ? .6 : .96)
  const lower = smooth(shot, hard ? .5 : .96, hard ? 2.2 : 2.7)
  const target = position.clone()
  target.y -= .8 * smooth(shot, hard ? .5 : 1.8, hard ? 1.3 : 3)
  const floor = bedHeight(hit.terrain, target.x, target.z)
  if (!deep) target.y = Math.max(1 + floor, target.y)
  // A steep plunge leaves much less time to lift the camera. Limit its
  // initial climb to keep the splash in view and avoid a rapid swing.
  if (!orbit.manual) {
    const peak = reduced ? 19 : hard ? 26 : 45
    const high = MathUtils.lerp(entry?.elevation ?? .25, MathUtils.degToRad(peak), rise)
    const wide = MathUtils.lerp(entry?.distance ?? 28, hard || reduced ? 30 : 36, rise)
    orbit.radius = MathUtils.lerp(wide, 26, lower)
    let low = MathUtils.degToRad(12)
    if (deep) {
      // Hold the lens to its own depth, not to the hull's: the wreck falls away from it.
      // Ease out above the bed instead of stopping on it.
      const rest = floor + 3.2, above = (lensHeight(under) - rest) / .7
      // Far above the bed the easing is the height itself; its exponential would overflow.
      const height = rest + .7 * (above > 30 ? above : Math.log1p(Math.exp(above)))
      low = Math.asin(MathUtils.clamp((height - target.y) / Math.max(1, orbit.radius), -.6, .9))
      // Drift slightly towards the sunlit side. A wide swing on top of the descent is dizzying.
      const drift = reduced ? 0 : .3 * smooth(under, -.2, 6)
      const look = forward.clone().multiplyScalar(Math.cos(entry?.yaw ?? 0)).addScaledVector(side, -Math.sin(entry?.yaw ?? 0))
      const turn = look.x * sunward.z - look.z * sunward.x > 0 ? -1 : 1
      orbit.yaw = (entry?.yaw ?? 0) + drift * turn * hit.bank
      // Look above the wreck once under, to show the surface it came through.
      orbit.lift = 7 * smooth(under, .1, 3.4)
    }
    orbit.pitch = MathUtils.lerp(high, low, lower)
  }
  const radius = orbit.radius * Math.cos(orbit.pitch)
  camera.position.copy(target).addScaledVector(forward, -radius * Math.cos(orbit.yaw))
    .addScaledVector(side, radius * Math.sin(orbit.yaw))
  const kick = reduced ? 0 : (hard ? .44 : .12) * Math.sin(elapsed * 33) * Math.exp(-elapsed * 6)
  camera.position.y += orbit.radius * Math.sin(orbit.pitch) + kick
  // The surface hold belongs to the automatic shot. The player can orbit
  // below it immediately, including in shallows with room above the bed.
  if (!orbit.manual && !deep) camera.position.y = Math.max(.85, camera.position.y)
  const bed = bedHeight(hit.terrain, camera.position.x, camera.position.z)
  camera.position.y = Math.max(bed + 1.1, camera.position.y)
  target.y += orbit.lift
  camera.up.copy(up)
  camera.lookAt(target)
  if (deep && !reduced) {
    // Loose in the water: one slow roll of about half a degree, just enough to feel afloat.
    camera.rotateZ(.009 * smooth(under, -1, .8) * Math.sin(.9 * elapsed + .6))
  }
  if (entry && !orbit.manual) camera.quaternion.slerp(entry.rotation, 1 - smooth(elapsed, 0, hard ? .25 : .55))
  camera.fov = MathUtils.lerp(entry?.fov ?? 50, 50, smooth(elapsed, 0, hard ? .54 : .95))
  camera.updateProjectionMatrix()
  return camera.position.y < 0
}
