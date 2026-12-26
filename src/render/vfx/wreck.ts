/*
A wreck is separate from the destroyed aircraft, which can respawn during the
fall. Advance on the simulation clock so pause, replay and slot handoff all
preserve the same path. Direct crashes start at contact without the kick.
*/
import { Quaternion, Vector3 } from 'three'
import { FLIGHT_STEP as STEP } from '../../game/runtime/clock'
import { terrainClearance, surfaceNormal, traceTerrain, waterLevel, type TerrainMap } from '../../game/flight/terrain'
import { waterAt } from '../../game/flight/water'
import { inRect } from '../../game/arcadeCore/landing'
import type { AircraftState } from '../../game/state/WorldState'

export const wreckFall = {
  gravity: 9.81, drag: .05, kick: 25, roll: 2.6, noseFollow: 1.1,
  landing: terrainClearance,
  /** m/s into the surface, independent of speed along it. */
  breakSpeed: 30,
  /** Sliding resistance in m/s² plus speed-proportional drag in 1/s. */
  friction: 10, slideDrag: .8,
} as const

export interface Wreck {
  position: Vector3
  velocity: Vector3
  orientation: Quaternion
  time: number
  roll: number
  map: TerrainMap
  /** Present while skidding and at rest after a soft impact. */
  normal: Vector3 | null
  landed: boolean
  waterContact: boolean
}

type Pose = TerrainMap & Pick<AircraftState, 'airfield' | 'position' | 'velocity' | 'orientation'>
export function createWreck(pose: Pose, time: number, seed: number, cause: 'weapon' | 'terrain' | 'water' = 'weapon'): Wreck {
  const { islands, crimson, canyon, alps, falls } = pose
  const wreck: Wreck = {
    position: new Vector3().copy(pose.position),
    velocity: new Vector3().copy(pose.velocity),
    orientation: new Quaternion().copy(pose.orientation),
    time, roll: (seed % 2 === 0 ? 1 : -1) * wreckFall.roll,
    map: { islands, crimson, canyon, alps, falls }, normal: null, landed: false, waterContact: false,
  }
  if (cause === 'weapon') wreck.velocity.y -= wreckFall.kick
  else if (cause === 'water') wreck.landed = wreck.waterContact = true
  else {
    const p = wreck.position
    // The gear can judge a failed landing below the map's collision margin.
    if (pose.airfield && inRect(pose.airfield.field, p.x, p.z)) p.y = Math.max(p.y, pose.airfield.height + terrainClearance)
    contact(wreck, false)
  }
  return wreck
}

const nose = new Vector3(), heading = new Vector3(), swing = new Quaternion(), partial = new Quaternion(), spin = new Quaternion(), X = new Vector3(1, 0, 0)
const next = new Vector3(), up = new Vector3()

function contact(wreck: Wreck, allowWater: boolean) {
  const { position: p, velocity: v, map } = wreck
  wreck.normal = null
  const floor = waterLevel(map, p.x, p.z) + terrainClearance
  if (p.y <= floor + .001) {
    p.y = floor
    if (allowWater && waterAt(map, p.x, p.z)) {
      wreck.landed = wreck.waterContact = true
      return
    }
  }
  const normal = surfaceNormal(map, p, v)
  const approach = -v.dot(normal)
  // A convex lip can still be under the body as it leaves the surface.
  // Projecting an outward velocity there would pull the jet down over the edge.
  if (approach < -.1) return
  if (approach >= wreckFall.breakSpeed) {
    wreck.landed = true
    return
  }
  v.projectOnPlane(normal)
  // A wall or underside takes the inward momentum but cannot support
  // the airframe against gravity. Release it clear of the face.
  if (normal.y <= 0) {
    p.addScaledVector(normal, .01)
    return
  }
  wreck.normal = normal
  // Keep the heading, including sideways slides. Let an inverted jet skid
  // on its back instead of rolling it upright through the surface.
  up.set(0, 1, 0).applyQuaternion(wreck.orientation)
  if (up.dot(normal) < 0) up.negate()
  wreck.orientation.premultiply(swing.setFromUnitVectors(up, normal)).normalize()
}

function slide(wreck: Wreck, normal: Vector3) {
  const { position: p, velocity: v, map } = wreck
  v.y -= wreckFall.gravity * STEP
  v.projectOnPlane(normal)
  const speed = v.length()
  const remaining = speed - (wreckFall.friction + wreckFall.slideDrag * speed) * STEP
  if (normal.y > .5) {
    if (remaining <= 0) {
      v.setScalar(0)
      wreck.landed = true
      return
    }
    v.setLength(remaining)
  }
  // A small separation keeps the sweep clear of the supporting face, so
  // another obstacle in the path can register a fresh impact.
  p.addScaledVector(normal, .01)
  next.copy(p).addScaledVector(v, STEP)
  const hit = traceTerrain(map, p, next)
  if (hit) {
    p.copy(hit)
    contact(wreck, true)
    return
  }
  p.copy(next)
  next.addScaledVector(normal, -.08)
  const support = traceTerrain(map, p, next)
  if (!support) {
    wreck.normal = null // Over an edge: resume the fall from the remaining momentum.
    return
  }
  p.copy(support)
  contact(wreck, true)
}

/** Returns true once, on explosion, splash or coming to rest. */
export function advanceWreck(wreck: Wreck, now: number) {
  if (wreck.landed) return false
  while (!wreck.landed && wreck.time + STEP <= now) {
    wreck.time += STEP
    if (wreck.normal) {
      slide(wreck, wreck.normal)
      continue
    }
    const v = wreck.velocity
    v.multiplyScalar(1 - wreckFall.drag * STEP)
    v.y -= wreckFall.gravity * STEP
    next.copy(wreck.position).addScaledVector(v, STEP)
    const hit = traceTerrain(wreck.map, wreck.position, next)
    if (hit) {
      wreck.position.copy(hit)
      contact(wreck, true)
      continue
    }
    wreck.position.copy(next)
    nose.copy(X).applyQuaternion(wreck.orientation)
    if (v.lengthSq() > 1) {
      heading.copy(v).normalize()
      swing.setFromUnitVectors(nose, heading)
      wreck.orientation.premultiply(partial.identity().slerp(swing, 1 - Math.exp(-wreckFall.noseFollow * STEP)))
    }
    wreck.orientation.multiply(spin.setFromAxisAngle(X, wreck.roll * STEP)).normalize()
  }
  return wreck.landed
}
