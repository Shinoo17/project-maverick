import { Color, Quaternion, Vector3, MathUtils } from 'three'
import { surfaceBelow, waterLevel } from '../../game/flight/terrain'
import { waterAt } from '../../game/flight/water'
import { inRect } from '../../game/arcadeCore/landing'
import type { AircraftState, Vec3 } from '../../game/state/WorldState'
import { Sprite } from './atlas'
import type { EffectLayers, randomStream } from './effects'

/*
The land's answer to the wake on the water (water/surface.ts): a jet skimming the ground lifts
dust in two rows, one to each side, so what lies ahead of it and the chase view stay clear. The
chase camera sees no ground behind the middle of the jet, so the dust rises beside its nose and
is big from the start: born at the tail, the pilot would only ever see it by looking back.

Puffs are laid by distance flown, not by time, so the trail is as dense at 200 m/s as at 600 and
the same at any frame rate. On the desert maps it is sand; over grass, rock and snow, pale haze.
A paved airfield gives little. A view only: nothing here touches the flight.
*/
const { smoothstep } = MathUtils
/** Height over the ground (m) where the dust is full, and where there is none. */
const FULL = 7, NONE = 32
/** Metres flown between two pairs of puffs, stretched for a jet so fast that they would crowd out other effects. */
const SPACING = 3.5, MAX_RATE = 100
/** Most pairs laid in one frame: a long frame leaves a gap instead of a burst. */
const MAX_PAIRS = 14
/** Other aircraft's dust is not drawn beyond this (m). */
const REACH = 1500
const colour = (r: number, g: number, b: number) => new Color(r, g, b)
const SAND = [colour(.6, .49, .35), colour(.72, .64, .53)] as const, HAZE = [colour(.62, .63, .61), colour(.78, .8, .8)] as const
const sides = [-1, 1] as const

/** How much dust a jet lifts, 0–1, `height` metres over the ground at `speed` m/s. */
export const dustShare = (height: number, speed: number) => (1 - smoothstep(height, FULL, NONE)) * smoothstep(speed, 110, 280)

export function createLandWake(layers: EffectLayers, random: ReturnType<typeof randomStream>) {
  const last = new Map<string, { time: number; position: Vector3; left: number }>()
  const heading = new Vector3(), side = new Vector3(), at = new Vector3(), up = new Vector3(0, 1, 0), nose = new Vector3(), turn = new Quaternion()
  return {
    /** One frame of one jet, at its drawn position. `distance`: from the camera. Returns the share of dust, 0–1. */
    pass(state: AircraftState, position: Vec3, now: number, distance = 0): number {
      const { x, y, z } = position, v = state.velocity, speed = Math.hypot(v.x, v.y, v.z)
      const share = !state.alive || state.landing?.onGround || distance > REACH || speed < 1 ? 0 : dustShare(y - surfaceBelow(state, x, y, z), speed)
      if (share < .02) { last.delete(state.id); return 0 }
      let track = last.get(state.id)
      const moved = track ? track.position.distanceTo(position) : 0
      // New here, back in time, or put somewhere else (a respawn): the trail starts afresh.
      if (!track || now < track.time || now - track.time > .35 || moved > speed * (now - track.time) * 2 + 20) {
        track = { time: now, position: new Vector3().copy(position), left: 0 }
        last.set(state.id, track)
        return share
      }
      if (moved < 1e-3) return share
      const spacing = Math.max(SPACING, speed / MAX_RATE)
      const flat = Math.hypot(v.x, v.z)
      if (flat > 1) heading.set(v.x / flat, 0, v.z / flat)
      else heading.copy(nose.set(1, 0, 0).applyQuaternion(turn.copy(state.orientation))).setY(0).normalize()
      side.crossVectors(heading, up)
      const paved = !!state.airfield && inRect(state.airfield.field, x, z)
      const [young, old] = state.canyon || state.crimson ? SAND : HAZE
      let pairs = 0
      for (let along = spacing - track.left; along <= moved; along += spacing) {
        if (++pairs > MAX_PAIRS) break
        const back = along / moved
        for (const sign of sides) {
          const out = random.between(5.5, 10)
          at.copy(track.position).lerp(nose.copy(position), back).addScaledVector(heading, random.between(2, 13)).addScaledVector(side, sign * out)
          if (waterAt(state, at.x, at.z)) continue
          const floor = surfaceBelow(state, at.x, at.y, at.z)
          // Off a cliff edge or under an overhang there is no ground to lift dust from.
          if (floor > at.y || at.y - floor > NONE) continue
          const outward = random.between(9, 17) * sign, rise = random.between(4, 10) * share
          layers.smoke.spawn({ sprite: Sprite.smoke, position: { x: at.x, y: floor + 1.4, z: at.z },
            velocity: { x: side.x * outward + v.x * .06, y: rise, z: side.z * outward + v.z * .06 }, drag: 1.6, lift: .8,
            life: random.between(1.5, 2.8), size: [random.between(4, 6.5), 9 + 9 * share], color: [young, old], alpha: (paved ? .14 : .48) * share, fadeIn: .01,
            rotation: random.between(0, 6.28), spin: random.between(-.8, .8), minPx: 1 }, now)
        }
      }
      track.left = (track.left + moved) % spacing
      track.position.copy(position); track.time = now
      return share
    },
    reset() { last.clear() },
  }
}

/** Height over the ground or the water, whichever is higher (m). */
export function heightOver(state: AircraftState): number {
  const { x, y, z } = state.position
  return y - Math.max(surfaceBelow(state, x, y, z), waterLevel(state, x, z))
}
