/*
An immortal player (playerStatus.ts) never crashes: where the flight core or the terrain trace
would end the flight on land, a structure or water, the jet slides along the surface instead.

Only the part of the velocity that goes into the surface is taken away, so it neither bounces nor
stops, and what is left of the step carries on along the surface. The nose eases out of the
surface over a few ticks, and on ground or water the wings ease level with it. Pulling up leaves
the surface at once. Struck head-on there is no "along": a wall sends the jet up its face, the
ground sends it on along the nose's heading. It never slides slower than `minSpeed`: a jet
stopped against a wall would hang there, and could not fly away.
*/
import { Quaternion, Vector3 } from 'three'
import { gearClearance, inRect } from '../arcadeCore/landing'
import { blocksFlight, surfaceNormal, traceTerrain } from '../flight/terrain'
import type { AircraftState, Vec3 } from '../state/WorldState'

/** Provisional values, waiting on playtest. `headOn`: the share of the
 * speed left along the surface under which a strike counts as head-on. `noseRate`, `wingRate`:
 * how fast (1/s) the nose leaves the surface and the wings level with it. `gap`: metres kept off it. */
export const slideRules = { minSpeed: 90, headOn: 0.35, noseRate: 10, wingRate: 4, gap: 0.02 } as const

const UP = new Vector3(0, 1, 0)
const plain = ({ x, y, z }: Vector3): Vec3 => ({ x, y, z })
const flatten = (v: Vector3, normal: Vector3) => v.addScaledVector(normal, -v.dot(normal))
const blocked = (player: AircraftState, p: Vector3) => blocksFlight(player, p.x, p.y, p.z)
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

/**
 * Turns a crash of `player` into a slide over the step `dt`. `contact`: where the terrain trace
 * stopped it on the way to `wanted`, or null when the core judged the contact itself (water, the
 * sea-level floor, the airfield). Returns the surface's outward normal.
 */
export function slide(player: AircraftState, contact: Vec3 | null, wanted: Vec3, dt: number): Vec3 {
  const velocity = new Vector3().copy(player.velocity), speed = velocity.length()
  const q = new Quaternion().copy(player.orientation)
  const nose = new Vector3(1, 0, 0).applyQuaternion(q)
  const normal = contact ? surfaceNormal(player, contact, player.velocity) : UP.clone()

  // The way along the surface.
  const along = flatten(velocity.clone(), normal)
  const pace = along.length()
  if (pace < Math.max(1, speed * slideRules.headOn)) {
    flatten(along.copy(Math.abs(normal.y) < 0.7 ? UP : nose), normal)
    if (along.lengthSq() < 1e-4) flatten(along.set(1, 0, 0), normal)
    if (along.lengthSq() < 1e-4) flatten(along.set(0, 0, 1), normal)
  }
  along.normalize()
  velocity.copy(along).multiplyScalar(Math.max(pace, slideRules.minSpeed))

  if (contact) {
    // The rest of the step, along the surface and whatever else it runs into. `at` is always a free
    // place: a jet let into a solid, however little, would be held there.
    const target = new Vector3().copy(wanted), at = new Vector3().copy(contact), face = normal.clone()
    for (let i = 0; i < 4; i++) {
      const off = at.clone().addScaledVector(face, slideRules.gap)
      if (!blocked(player, off)) at.copy(off)
      const rest = target.clone().sub(at)
      if (rest.dot(face) < 0) flatten(rest, face)
      target.copy(at).add(rest)
      const next = traceTerrain(player, at, target, 'flight')
      if (!next) { at.copy(target); break }
      const stuck = at.distanceToSquared(next) < 1e-6
      at.copy(next)
      const before = face.clone()
      face.copy(surfaceNormal(player, next, plain(velocity)))
      // In the crease of two slopes the estimate is their mean, and the way along it leads into one of them: go level.
      if (stuck && face.dot(before) > 0.999) face.copy(UP)
      if (velocity.dot(face) < 0) flatten(velocity, face)
    }
    for (let i = 0; i < 400 && blocked(player, at); i++) at.y += 0.5
    player.position = plain(at)
  } else {
    // The core stops at the end of its step, which can be under the runway.
    const field = player.airfield, p = player.position, { wheels, belly } = gearClearance(player.aircraftId)
    if (field && inRect(field.field, p.x, p.z)) p.y = Math.max(p.y, field.height + ((player.landing?.gear ?? 0) >= 1 ? wheels : belly) + slideRules.gap)
  }
  player.velocity = plain(velocity)

  // The nose out of the surface: to its own heading along it, or the slide's when it points straight in.
  if (nose.dot(normal) < 0) {
    const level = flatten(nose.clone(), normal)
    const goal = level.length() < 0.5 ? along : level.normalize()
    q.premultiply(new Quaternion().slerp(new Quaternion().setFromUnitVectors(nose, goal), ease(slideRules.noseRate, dt)))
    nose.set(1, 0, 0).applyQuaternion(q)
  }
  // Wings level with ground or water; never against a wall or a roof.
  const level = flatten(normal.clone(), nose)
  if (normal.y > 0.5 && level.lengthSq() > 0.01) {
    const up = new Vector3(0, 1, 0).applyQuaternion(q)
    const bank = Math.atan2(up.clone().cross(level.normalize()).dot(nose), up.dot(level))
    q.premultiply(new Quaternion().setFromAxisAngle(nose, bank * ease(slideRules.wingRate, dt)))
  }
  q.normalize()
  player.orientation = { x: q.x, y: q.y, z: q.z, w: q.w }

  // Off the wheels: the flight core has it again, and a gentle enough touch can still become a landing.
  if (player.landing) { player.landing.onGround = false; delete player.landing.retractIn }
  player.alive = true
  delete player.stopReason
  return plain(normal)
}
