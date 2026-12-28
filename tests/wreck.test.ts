import { islandElevation } from '../src/content/maps/islandWorld'
import { crimsonElevation, vaults } from '../src/content/maps/crimson'
import { bridgeSolids } from '../src/content/maps/canyon'
import { beforeAll, describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { GROUND_Y } from '../src/game/combat/projectiles'
import { advanceWreck, createWreck, wreckFall } from '../src/render/vfx/wreck'
import { byHall, groundIsland, hall } from './alpineIsland'

beforeAll(groundIsland)

const level = { position: { x: 0, y: 400, z: 0 }, velocity: { x: 150, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } }
/** Steps a wreck in frames of `frame` seconds until it lands; returns its landing time and pose. */
function fall(frame: number, seed = 0) {
  const wreck = createWreck(level, 0, seed)
  let now = 0
  while (!advanceWreck(wreck, now += frame) && now < 60) { /* keep falling */ }
  return { now, wreck }
}

describe('falling wreck', () => {
  it('falls from 400 m to the ground in a few seconds and stops there', () => {
    const { wreck } = fall(1 / 60)
    expect(wreck.landed).toBe(true)
    expect(wreck.time).toBeGreaterThan(5)
    expect(wreck.time).toBeLessThan(9)
    expect(wreck.position.y).toBe(GROUND_Y + wreckFall.landing)
    // It carried on along its path while it fell.
    expect(wreck.position.x).toBeGreaterThan(400)
  })
  it('falls the same way at any frame rate', () => {
    const a = fall(1 / 30).wreck, b = fall(1 / 144).wreck
    expect(a.time).toBeCloseTo(b.time, 6)
    expect(a.position.distanceTo(b.position)).toBeLessThan(1e-6)
    expect(a.orientation.angleTo(b.orientation)).toBeLessThan(1e-6)
  })
  it('tumbles: rolls, either way by seed, and points its nose down the fall', () => {
    const wreck = createWreck(level, 0, 0), other = createWreck(level, 0, 1)
    advanceWreck(wreck, 3); advanceWreck(other, 3)
    const up = (q: typeof wreck.orientation) => new Vector3(0, 1, 0).applyQuaternion(q)
    expect(up(wreck.orientation).y).toBeLessThan(0.99)
    expect(Math.sign(up(wreck.orientation).z)).not.toBe(Math.sign(up(other.orientation).z))
    const nose = new Vector3(1, 0, 0).applyQuaternion(wreck.orientation)
    expect(nose.y).toBeLessThan(-0.2)
  })
})

describe('terrain impacts', () => {
  it('explodes on an elevated mountain instead of falling through to sea level', () => {
    const x = -1740, z = -3432
    const height = islandElevation(x, z)
    expect(height).toBeGreaterThan(800)
    const wreck = createWreck({ ...level, island: true, position: { x, y: height + 90, z }, velocity: { x: 0, y: -110, z: 0 } }, 0, 0)
    expect(advanceWreck(wreck, 1)).toBe(true)
    expect(wreck.position.y).toBeCloseTo(height + wreckFall.landing, 2)
    expect(wreck.normal).toBeNull()
    expect(wreck.waterContact).toBe(false)
    expect(advanceWreck(wreck, 3)).toBe(false)
  })

  it('hits a narrow building even when a single step would cross both walls', () => {
    const wreck = createWreck({ ...level, island: true, position: byHall(-hall.half - 5, 7),
      velocity: { x: 7000 * hall.across.x, y: 25, z: 7000 * hall.across.z } }, 0, 0)
    expect(advanceWreck(wreck, 1/120)).toBe(true)
    expect(wreck.position.z).toBeCloseTo(byHall(-hall.half - wreckFall.landing).z, 1)
    expect(wreck.normal).toBeNull()
  })

  it('can pass under an arch but hits the top when falling onto it', () => {
    const { x, z } = vaults[0]
    const top = crimsonElevation(x, z)
    const wreck = createWreck({ ...level, crimson: 'free', position: { x, y: top + 12, z },
      velocity: { x: 0, y: -65, z: 0 } }, 0, 0)
    expect(advanceWreck(wreck, 1)).toBe(true)
    expect(wreck.position.y).toBeCloseTo(top + wreckFall.landing, 2)
    const under = createWreck({ ...level, crimson: 'free', position: { x, y: 160, z: z - 200 },
      velocity: { x: 0, y: 25, z: 240 } }, 0, 0)
    expect(advanceWreck(under, 2)).toBe(false)
    expect(under.position.z).toBeGreaterThan(z + 200)
  })

  it('hits a bridge above a river without starting a splash', () => {
    const deck = bridgeSolids[1].deck
    const wreck = createWreck({ ...level, canyon: true, position: { x: deck.x, y: 210, z: deck.z },
      velocity: { x: 0, y: -80, z: 0 } }, 0, 0)
    expect(advanceWreck(wreck, 1)).toBe(true)
    expect(wreck.position.y).toBeCloseTo(deck.y + deck.height / 2 + wreckFall.landing, 2)
    expect(wreck.waterContact).toBe(false)
  })

  it('skids in the direction of momentum and stops without exploding at any frame rate', () => {
    const direct = () => createWreck({ ...level, canyon: true, position: { x: 0, y: 3, z: 0 },
      velocity: { x: 60, y: -6, z: -80 } }, 0, 0, 'terrain')
    const a = direct(), b = direct()
    expect(a.velocity.toArray()).toEqual([60, 0, -80])
    expect(advanceWreck(a, .5)).toBe(false)
    expect(a.velocity.length()).toBeLessThan(100)
    expect(a.position.x).toBeGreaterThan(20)
    expect(a.position.z / a.position.x).toBeCloseTo(-4/3, 5)
    expect(advanceWreck(a, 5)).toBe(true)
    for (let i = 0; i < 720; i++) advanceWreck(b, i/144)
    expect(a.position.distanceTo(b.position)).toBeLessThan(1e-6)
    expect(a.position.y).toBe(3)
    expect(a.normal?.y).toBe(1)
    expect(a.velocity.length()).toBe(0)
  })

  it('can skid after a shallow fall and explode against the next hangar', () => {
    const wreck = createWreck({ ...level, canyon: true, position: { x: 300, y: 5, z: 178 },
      velocity: { x: 110, y: 0, z: 0 } }, 0, 1)
    advanceWreck(wreck, .2)
    expect(wreck.normal?.y).toBe(1)
    expect(advanceWreck(wreck, 2)).toBe(true)
    expect(wreck.position.x).toBeCloseTo(341, 2)
    expect(wreck.normal).toBeNull()
  })

  it('uses the speed into the slope and follows the incline on a glancing hit', () => {
    const x = 6000, z = 6000
    const y = islandElevation(x, z) + wreckFall.landing
    const slope = islandElevation(x + .5, z) - islandElevation(x - .5, z)
    expect(Math.abs(slope)).toBeGreaterThan(.05)
    const wreck = createWreck({ ...level, island: true, position: { x, y, z },
      velocity: { x: 35, y: 35 * slope - 3, z: 0 } }, 0, 0, 'terrain')
    expect(wreck.velocity.dot(wreck.normal!)).toBeCloseTo(0)
    advanceWreck(wreck, .1)
    expect(wreck.position.x).toBeGreaterThan(x + 2)
    expect(wreck.position.y).toBeCloseTo(islandElevation(wreck.position.x, wreck.position.z) + wreckFall.landing, 2)
  })

  it('falls off the edge of a roof and continues checking for a second impact', () => {
    const wreck = createWreck({ ...level, island: true, position: byHall(-hall.half + 4, hall.height + wreckFall.landing),
      velocity: { x: -80 * hall.across.x, y: -4, z: -80 * hall.across.z } }, 0, 0, 'terrain')
    expect(wreck.normal?.y).toBe(1)
    advanceWreck(wreck, .7)
    expect(wreck.normal).toBeNull()
    expect(wreck.position.y).toBeLessThan(hall.ground + hall.height + wreckFall.landing)
    expect(advanceWreck(wreck, 8)).toBe(true)
    expect(wreck.position.y).toBeCloseTo(hall.ground + wreckFall.landing, 2)
    expect(wreck.normal?.y).toBe(1)
  })

  it('drops away after a gentle strike on the underside of a bridge', () => {
    const deck = bridgeSolids[1].deck
    const wreck = createWreck({ ...level, canyon: true,
      position: { x: deck.x, y: deck.y - deck.height / 2 - 4, z: deck.z },
      velocity: { x: 0, y: 34, z: 0 } }, 0, 0)
    advanceWreck(wreck, 1)
    expect(wreck.velocity.y).toBeLessThan(0)
    expect(wreck.position.y).toBeLessThan(deck.y - deck.height / 2 - 4)
    expect(advanceWreck(wreck, 10)).toBe(true)
    expect(wreck.waterContact).toBe(true)
  })
})
