import { MathUtils, Quaternion, Vector3 } from 'three'
import type { AircraftState, Vec3 } from '../state/WorldState'
import { solveGun, type GunMount, type GunSolution, type TargetMotion } from './gunSolution'
import { rangeShare, type AimAssistLevel } from './aimAssist'

/*
Gun assist, prototype (2026-11-29, branch feat/gun-assist-proto). One system in place of the
gun lock, its magnet, the lead tracking and the close-in follow, behind MouseSettings.assistModel
('proto'). The gun lock ('lock') stays beside it for the A/B.

Rules:
- One lead. The target's acceleration is filtered (`accelSeconds`) and capped (`accelCapG`), and
  the a·t²/2 term is trusted less the longer the rounds fly (`trustSeconds`): a jet can change
  what it is doing inside a second, so a guess further ahead than that is noise. The raw
  per-tick acceleration made the lead swing by tens of degrees a second at 4 km.
- Only where the gun reaches. The weight is reachable × the range fade (assistRange, the same as
  the other aids) × on the target × the hand letting it × not in the merge. Outside it is
  exactly 0, and the jet flies the aim alone.
- On the target is measured in metres, not fixed degrees: the target's size plus a margin at its
  range (`span`, `margin`), kept within `coneDeg`. Anywhere on the arc from the target to its
  lead counts, so a hand on the airframe is helped as well as one on the lead marker.
- Three forces, all on the aim, never on the jet or the rounds:
  carry    the aim turns with the lead (its own measured turn), capped at the jet's own rate;
  friction near the lead the hand's motion is scaled down, so it can place the aim finely;
  pull     while the trigger is held, the aim is drawn onto the lead, rate capped.
- The hand always wins: the faster it moves the aim, the less is added (`handGiveWay`).
- The merge (closing fast and close) fades the weight: a head-on snapshot is the pilot's.
- The instructor flies the aim as usual. No gain boost, no magnet in the flight core.
*/
export const gunAssistTuning = {
  /** Seconds the target's acceleration is smoothed over, and the most it is believed (g). */
  accelSeconds: 0.3,
  accelCapG: 9,
  /** Time of flight (s): the acceleration term counts whole up to the first, not at all past the second. */
  trustSeconds: [0.6, 1.6] as readonly [number, number],
  /** Seconds the lead's turn rate is smoothed over; a lead that jumps faster than jumpRadPerSecond starts over. */
  rateSeconds: 0.1,
  jumpRadPerSecond: 3,
  /** On the target: metres around its middle that count (half span plus margin), kept within coneDeg; the weight fades out to fadeOut × that. */
  span: 7, margin: 18,
  coneDeg: [1.2, 6] as readonly [number, number],
  fadeOut: 2,
  /** Aim speed of the hand (deg/s): the assist starts to give way at the first and is gone at the second. */
  handGiveWay: [25, 110] as readonly [number, number],
  /** Merge: seconds to closest approach (range / closing speed) under which the weight fades out, whole above the second. */
  mergeSeconds: [1, 2] as readonly [number, number],
  /** Strength by level: share of the lead's turn carried, share of hand motion taken off at the lead, pull (1/s) while firing. */
  levels: {
    standard: { carry: 0.85, friction: 0.35, pull: 3 },
    strong: { carry: 1, friction: 0.5, pull: 6 },
  } as Record<Exclude<AimAssistLevel, 'off'>, { carry: number; friction: number; pull: number }>,
  /** The pull never turns the aim faster than this (deg/s). */
  pullMaxDeg: 25,
  /** Seconds ahead along the carry the instructor is given the aim (its own lag), so the nose sits on the lead, not behind it. */
  aheadSeconds: 0.1,
}

export interface GunAssistState {
  targetId: string | null
  /** The target's acceleration, filtered (world, m/s²). */
  accel: Vector3
  /** The lead a step ago (null on the first) and its turn rate (rad/s, world axis). */
  lead: Vector3 | null
  rate: Vector3
  /** The last step's weight 0..1 (the friction reads it between steps) and whether it acted. */
  weight: number
  /** Metres to the target, and the closing speed (m/s), as of the last step. */
  range: number
  closing: number
}
export const createGunAssist = (): GunAssistState => ({ targetId: null, accel: new Vector3(), lead: null, rate: new Vector3(), weight: 0, range: Infinity, closing: 0 })
export function resetGunAssist(s: GunAssistState) { s.targetId = null; s.accel.set(0, 0, 0); s.lead = null; s.rate.set(0, 0, 0); s.weight = 0; s.range = Infinity; s.closing = 0 }

const G = 9.81
const filtered = { position: { x: 0, y: 0, z: 0 } as Vec3, velocity: { x: 0, y: 0, z: 0 } as Vec3, acceleration: { x: 0, y: 0, z: 0 } as Vec3 }
/**
 * The gun solution on the filtered target motion: acceleration smoothed, capped and trusted less
 * with time of flight. `s.accel` must already hold this step's filtered acceleration.
 */
export function steadySolution(s: GunAssistState, shooter: AircraftState, mount: GunMount, target: TargetMotion): GunSolution | null {
  const T = gunAssistTuning
  filtered.position = target.position; filtered.velocity = target.velocity
  filtered.acceleration = { x: s.accel.x, y: s.accel.y, z: s.accel.z }
  const first = solveGun(shooter, mount, filtered)
  if (!first) return null
  const trust = 1 - MathUtils.smoothstep(first.time, T.trustSeconds[0], T.trustSeconds[1])
  if (trust >= 1) return first
  filtered.acceleration = { x: s.accel.x * trust, y: s.accel.y * trust, z: s.accel.z * trust }
  return solveGun(shooter, mount, filtered)
}

/** Folds this step's target acceleration into the filter (call once per step before steadySolution). */
function filterAccel(s: GunAssistState, target: TargetMotion & { id: string }, dt: number) {
  const T = gunAssistTuning
  const a = new Vector3(target.acceleration.x, target.acceleration.y, target.acceleration.z)
  const cap = T.accelCapG * G
  if (a.length() > cap) a.setLength(cap)
  if (s.targetId !== target.id) { s.accel.copy(a); return }
  s.accel.lerp(a, 1 - Math.exp(-dt / T.accelSeconds))
}

export interface GunAssistStep {
  level: AimAssistLevel
  shooter: AircraftState
  target: (TargetMotion & { id: string; alive?: boolean }) | null
  mount: GunMount
  /** 'nose': `aim` is where the nose goes (world aim). 'eye': `aim` is the ray from `eye` through the ×
   * (screen steering), which wants the lead point itself under it: the reticle is flown there. */
  frame: 'nose' | 'eye'
  eye?: Vec3
  aim: Vector3
  dt: number
  firing: boolean
  /** Degrees a second the hand moved the aim over this step. */
  handDegPerSecond: number
  /** The fastest the jet turns its nose now (rad/s): the carry is kept to it. */
  maxRate: number
}

export interface GunAssistResult {
  weight: number
  /** The lead in the step's frame (world, unit), or null with no solution. */
  lead: Vector3 | null
  /** The carry's turn this step (rad/s, world axis), already scaled by the weight. */
  carry: Vector3
  /** The share of the gap to the lead the pull closes this step (0..1). */
  pull: number
}

const ORIENT = new Quaternion(), WING = new Vector3(), LEAD = new Vector3(), TO = new Vector3(), TURN = new Vector3(), AXIS = new Vector3()
const NONE: GunAssistResult = { weight: 0, lead: null, carry: new Vector3(), pull: 0 }

/**
 * One step of the assist: measures the lead and its turn and works out the weight and the
 * forces. It moves nothing; `applyGunAssist` turns a world aim, the cursor code moves the ×.
 */
export function stepGunAssist(s: GunAssistState, step: GunAssistStep): GunAssistResult {
  const T = gunAssistTuning
  const { level, shooter, target, mount, aim, dt } = step
  if (level === 'off' || !shooter.alive || !target || target.alive === false || !(dt > 0)) { if (!target || target.alive === false) resetGunAssist(s); s.weight = 0; return NONE }
  filterAccel(s, target, dt)
  if (s.targetId !== target.id) { s.lead = null; s.rate.set(0, 0, 0); s.range = Infinity; s.closing = 0 }
  s.targetId = target.id
  TO.set(target.position.x - shooter.position.x, target.position.y - shooter.position.y, target.position.z - shooter.position.z)
  const range = TO.length()
  s.closing = Number.isFinite(s.range) ? (s.range - range) / dt : 0
  s.range = range
  TO.normalize()
  const solution = steadySolution(s, shooter, mount, target)
  if (!solution) { s.lead = null; s.rate.set(0, 0, 0); s.weight = 0; return NONE }
  if (step.frame === 'eye' && step.eye) {
    const e = step.eye
    LEAD.set(solution.lead.x - e.x, solution.lead.y - e.y, solution.lead.z - e.z).normalize()
    TO.set(target.position.x - e.x, target.position.y - e.y, target.position.z - e.z).normalize()
  } else LEAD.set(solution.aim.x, solution.aim.y, solution.aim.z).normalize()
  ORIENT.set(shooter.orientation.x, shooter.orientation.y, shooter.orientation.z, shooter.orientation.w)
  if (step.frame === 'nose') {
    // The gun line sits elevationDeg above the nose, so the nose goes that far below the lead; the target the same.
    WING.set(0, 0, 1).applyQuaternion(ORIENT)
    LEAD.applyAxisAngle(WING, -mount.elevationDeg * MathUtils.DEG2RAD)
    TO.applyAxisAngle(WING, -mount.elevationDeg * MathUtils.DEG2RAD)
  }
  // The lead's own turn.
  if (s.lead) {
    const angle = s.lead.angleTo(LEAD)
    if (angle > T.jumpRadPerSecond * dt) s.rate.set(0, 0, 0)
    else {
      TURN.crossVectors(s.lead, LEAD)
      if (TURN.lengthSq() > 1e-16) TURN.normalize().multiplyScalar(angle / dt); else TURN.set(0, 0, 0)
      s.rate.lerp(TURN, 1 - Math.exp(-dt / T.rateSeconds))
    }
  }
  s.lead = (s.lead ?? new Vector3()).copy(LEAD)

  if (!solution.reachable) { s.weight = 0; return { ...NONE, lead: LEAD.clone() } }
  const cone = MathUtils.clamp(Math.atan2(T.span + T.margin, range) * MathUtils.RAD2DEG, T.coneDeg[0], T.coneDeg[1])
  const off = offArc(aim, TO, LEAD)
  const onTarget = 1 - MathUtils.smoothstep(off, cone, cone * T.fadeOut)
  const hand = 1 - MathUtils.smoothstep(step.handDegPerSecond, T.handGiveWay[0], T.handGiveWay[1])
  const toMerge = s.closing > 1 ? range / s.closing : Infinity
  const merge = MathUtils.smoothstep(toMerge, T.mergeSeconds[0], T.mergeSeconds[1])
  const weight = rangeShare(range) * onTarget * hand * merge
  s.weight = weight
  if (weight <= 0) return { ...NONE, lead: LEAD.clone() }
  const L = T.levels[level]
  const carry = s.rate.clone().multiplyScalar(L.carry * weight)
  if (carry.length() > step.maxRate) carry.setLength(step.maxRate)
  let pull = 0
  if (step.firing) {
    const gap = aim.angleTo(LEAD)
    pull = 1 - Math.exp(-L.pull * weight * dt)
    const most = T.pullMaxDeg * MathUtils.DEG2RAD * dt
    if (gap * pull > most) pull = most / gap
  }
  return { weight, lead: LEAD.clone(), carry, pull }
}

/** Turns a world `aim` (in place) by the step's carry and pull. */
export function applyGunAssist(aim: Vector3, result: GunAssistResult, dt: number) {
  if (result.weight <= 0 || !result.lead) return aim
  const turn = result.carry.length() * dt
  if (turn > 1e-9) aim.applyAxisAngle(AXIS.copy(result.carry).normalize(), turn)
  if (result.pull > 0) {
    const gap = aim.angleTo(result.lead)
    AXIS.crossVectors(aim, result.lead)
    if (gap > 1e-7 && AXIS.lengthSq() > 1e-14) aim.applyAxisAngle(AXIS.normalize(), gap * result.pull)
  }
  return aim.normalize()
}

/** The share of the hand's motion kept near the lead (friction), from the last step's weight. */
export function handShare(s: GunAssistState, level: AimAssistLevel) {
  if (level === 'off') return 1
  return 1 - gunAssistTuning.levels[level].friction * s.weight
}

const NORMAL = new Vector3(), ON_ARC = new Vector3(), SIDE = new Vector3()
/** Degrees from `aim` to the nearest point of the arc from `from` to `to`. */
function offArc(aim: Vector3, from: Vector3, to: Vector3) {
  const ends = Math.min(aim.angleTo(from), aim.angleTo(to)) * MathUtils.RAD2DEG
  NORMAL.crossVectors(from, to)
  if (NORMAL.lengthSq() < 1e-10) return ends
  NORMAL.normalize()
  const out = NORMAL.dot(aim)
  ON_ARC.copy(aim).addScaledVector(NORMAL, -out)
  if (SIDE.crossVectors(from, ON_ARC).dot(NORMAL) < 0 || SIDE.crossVectors(ON_ARC, to).dot(NORMAL) < 0) return ends
  return Math.asin(Math.min(1, Math.abs(out))) * MathUtils.RAD2DEG
}
