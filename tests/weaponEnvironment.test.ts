import { beforeAll, describe, expect, it } from 'vitest'
import { islandLake, islandPeak } from '../src/content/maps/islandLayout'
import { islandElevation } from '../src/content/maps/islandWorld'
import { bridgeSolids } from '../src/content/maps/canyon'
import { crimsonElevation, vaults } from '../src/content/maps/crimson'
import { riverCentre } from '../src/content/maps/saltwind'
import { getWeapon } from '../src/content/weapons'
import { castSegment, type CollisionTarget } from '../src/game/combat/collision'
import { launchMissile, stepMissile } from '../src/game/combat/missiles'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { WORLD_STEP } from '../src/game/runtime/clock'
import type { Vec3, WorldState } from '../src/game/state/WorldState'
import { byHall, groundIsland, hall } from './alpineIsland'

beforeAll(groundIsland)

function scenario(mapId: string, position: Vec3, velocity: Vec3) {
  const game = new GameRuntime({ mode: 'playground', aircraftIds: ['f22'], mapId })
  const world = (game as unknown as { world: WorldState }).world
  const shooter = world.aircraft[0]
  const missile = launchMissile(2, 0, shooter, 'aim9', shooter, { stationId: 'test', mount: 'pylon', point: [0, 0, 0] }, false)
  Object.assign(missile, { position, velocity, targetId: '', armed: true })
  world.missiles.push(missile)
  world.projectiles.push({ id: 1, weaponId: 'm61a2', ownerId: shooter.id, spawnTick: 0, position, velocity, age: 0, travelled: 0 })
  game.start()
  return { game, missile }
}

function strike(mapId: string, position: Vec3, velocity: Vec3) {
  const { game } = scenario(mapId, position, velocity)
  game.advance(WORLD_STEP)
  const bursts = game.drainEvents().filter(e => e.type === 'missile-detonated')
  const hits = game.drainHits()
  expect(hits).toHaveLength(1)
  expect(bursts).toHaveLength(1)
  expect(bursts[0].targetId).toBeNull()
  expect(game.snapshot()).toMatchObject({ missiles: [], projectiles: [] })
  game.advance(WORLD_STEP)
  expect(game.drainHits()).toEqual([])
  expect(game.drainEvents()).toEqual([])
  return { hit: hits[0].hit, burst: bursts[0] }
}

const dive = { x: 0, y: -800, z: 0 }
describe('weapon impacts on the environment', () => {
  it.each([
    ['alpine-island', 14000, 0], ['crimson-canyon', 0, 0],
    ['flat-range', 10000, riverCentre(10000)], ['flat-range', -30000, 0],
  ] as const)('reaches the water plane in %s at %s', (map, x, z) => {
    const { hit, burst } = strike(map, { x, y: 8, z }, dive)
    expect(hit).toMatchObject({ kind: 'water', point: { x, y: 0, z } })
    expect(burst).toMatchObject({ cause: 'water', position: { x, y: 0, z } })
  })

  it('reaches the mountain lake of Alpine Island at its own height', () => {
    const { x, z, level } = islandLake, { hit, burst } = strike('alpine-island', { x, y: level + 8, z }, dive)
    expect(hit.kind).toBe('water'); expect(burst.cause).toBe('water')
    expect(hit.point.y).toBeCloseTo(level, 3)
  })

  it.each([
    ['alpine-island', islandPeak.x, islandPeak.z, null],
    ['crimson-canyon', vaults[0].x, vaults[0].z, crimsonElevation(vaults[0].x, vaults[0].z)],
    ['flat-range', 380, 178, 24], ['flat-range', 0, 0, 0],
  ] as const)('hits the actual surface of %s at %s without the aircraft margin', (map, x, z, known) => {
    // The island's ground is loaded after this table is made.
    const height = known ?? islandElevation(x, z)
    const { hit, burst } = strike(map, { x, y: height + 8, z }, dive)
    expect(hit.kind).toBe('ground')
    expect(burst.cause).toBe('ground')
    expect(hit.point.y).toBeCloseTo(height, 3)
    expect(burst.position.y).toBeCloseTo(height, 3)
  })

  it('stops at a bridge over water without blocking the gap below the deck', () => {
    const { x, y, z, height, dx, dz } = bridgeSolids[1].deck
    const top = y + height / 2
    const { hit, burst } = strike('flat-range', { x, y: top + 5, z }, dive)
    expect(hit.point.y).toBeCloseTo(top, 3)
    expect(burst.position.y).toBeCloseTo(top, 3)
    const under = (d: number) => ({ x: x + dx*d, y: y - 20, z: z + dz*d })
    expect(castSegment(under(-40), under(40), { groundY: 0, map: { canyon: true }, targets: [] })).toBeNull()
  })

  it('orders aircraft and terrain even when a round crosses the entire building in one tick', () => {
    const at = (across: number) => byHall(across, 8)
    const target = (across: number): CollisionTarget => {
      const pose = { position: at(across), orientation: { x: 0, y: 0, z: 0, w: 1 } }
      return { id: 'jet', from: pose, to: pose, shapes: [{ kind: 'box', center: [0, 0, 0], half: [1, 1, 1] }] }
    }
    const near = -hall.half, shoot = (across: number) => castSegment(at(near - 5), at(-near + 5), { groundY: 0, map: { island: true }, targets: [target(across)] })
    expect(shoot(near - 3)).toMatchObject({ kind: 'aircraft' })
    expect(shoot(-near + 3)).toMatchObject({ kind: 'ground' })
    expect(shoot(-near + 3)?.point.z).toBeCloseTo(at(near).z, 2)
  })

  it('blocks a proximity fuse through a bridge deck', () => {
    const { x, y, z, height } = bridgeSolids[1].deck
    const top = y + height / 2
    const { missile } = scenario('flat-range', { x, y: top + 1, z }, { x: 0, y: -120, z: 0 })
    const pose = { position: { x, y: y - height / 2 - 1, z }, orientation: { x: 0, y: 0, z: 0, w: 1 }, velocity: { x: 0, y: 0, z: 0 } }
    const body = { id: 'jet', shapes: [], radius: 1, from: pose, to: pose }
    const burst = stepMissile(missile, getWeapon('aim120').missile!, true, [], [body], WORLD_STEP, [], { canyon: true })
    expect(burst).toMatchObject({ cause: 'ground', entityId: null })
  })
})
