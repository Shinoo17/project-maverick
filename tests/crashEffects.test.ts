import { describe, expect, it, vi } from 'vitest'
import { Group, InstancedBufferGeometry, Mesh, PerspectiveCamera, Texture } from 'three'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import type { WorldState } from '../src/game/state/WorldState'
import { createCombatEffects } from '../src/render/vfx/combatEffects'

// Exercise the actual particle layers without fetching textures in Node.
vi.mock('../src/render/vfx/atlas', async importOriginal => ({
  ...await importOriginal<typeof import('../src/render/vfx/atlas')>(),
  loadParticleAtlas: async () => ({ texture: new Texture(), cells: [], painted: new Float32Array() }),
}))

function crash(sink: number) {
  const game = new GameRuntime({ mode: 'playground', aircraftIds: ['f22'], flightCore: 'arcade', mapId: 'flat-range' })
  const jet = (game as unknown as { world: WorldState }).world.aircraft[0]
  jet.position = { x: 0, y: 2.01, z: 0 }
  jet.velocity = { x: 90, y: -sink, z: 0 }
  game.start()
  game.advance(1 / 60)
  const effects = createCombatEffects()
  const model = new Group()
  const frame = { camera: new PerspectiveCamera(), viewportHeight: 720, world: game.snapshot(), hits: [], wreckModels: { f22: [model] } }
  const draw = (clock: number) => effects.update({ ...frame, clock, events: game.drainEvents() })
  draw(0)
  const glow = (effects.mesh.children[1] as Mesh<InstancedBufferGeometry>).geometry
  return { effects, draw, glow, model }
}

describe('crash effects', () => {
  it('shows a soft belly impact through the slide and rest without an explosion', () => {
    const { effects, draw, glow } = crash(4)
    expect(effects.ownWreck(.01)).toMatchObject({ skidNow: true, landed: false })
    const skid = effects.ownWreck(.5)!
    expect(skid.position.x).toBeGreaterThan(30)
    expect(skid.position.y).toBeCloseTo(2)
    expect(skid.skidNow).toBe(false)
    draw(.5)
    expect(glow.instanceCount).toBe(0)
    expect(effects.ownWreck(4)).toMatchObject({ skid: true, landedNow: true })
    draw(4)
    expect(glow.instanceCount).toBe(0)
    expect(effects.ownWreck(4)?.landedNow).toBe(false)
    effects.dispose()
  })

  it('bursts once on a hard direct impact', () => {
    const { effects, draw, glow } = crash(55)
    expect(effects.ownWreck(.01)).toMatchObject({ skid: false, landedNow: true })
    draw(.01)
    expect(glow.instanceCount).toBeGreaterThan(0)
    expect(effects.ownWreck(.02)?.landedNow).toBe(false)
    effects.dispose()
  })

  it('continues a skid in a remote model slot on respawn', () => {
    const { effects, draw, glow, model } = crash(5)
    const start = effects.ownWreck(.1)!.position.x
    effects.releaseOwn(.1)
    expect(effects.ownWreck(.2)).toBeNull()
    draw(.5)
    expect(model.visible).toBe(true)
    expect(model.position.x).toBeGreaterThan(start)
    draw(6)
    expect(model.visible).toBe(false)
    expect(glow.instanceCount).toBe(0)
    effects.dispose()
  })
})

describe('weapon impact effects', () => {
  const point = { x: 7000, y: 0, z: 0 }

  function impact(kind: 'ground' | 'water', missile: boolean) {
    const effects = createCombatEffects()
    const frame = { world: null, camera: new PerspectiveCamera(), viewportHeight: 720, wreckModels: {} }
    effects.update({ ...frame, clock: 0,
      hits: missile ? [] : [{ ownerId: 'pilot', weaponId: 'm61a2', projectileId: 7, tick: 0, hit: { kind, point, t: .5 } }],
      events: missile ? [{ type: 'missile-detonated', id: 'event-1', ownerId: 'pilot', weaponId: 'aim9', tick: 0,
        missileId: 7, targetId: null, position: point, cause: kind }] : [],
    })
    const draw = (clock: number) => effects.update({ ...frame, clock, hits: [], events: [] })
    draw(.25)
    const [particles, glow, rings, spray] = effects.mesh.children.map(child => (child as Mesh<InstancedBufferGeometry>).geometry)
    const peak = Math.max(...Array.from({ length: particles.instanceCount }, (_, i) => particles.getAttribute('iPosition').getY(i)))
    return { effects, draw, particles, glow, rings, spray, peak }
  }

  it('raises a jet of spray and a small ring for a round, a larger plume and blast for a missile', () => {
    const gun = impact('water', false), missile = impact('water', true)
    expect(gun.peak).toBeGreaterThan(1)
    expect(gun.glow.instanceCount).toBe(0)
    expect(gun.rings.instanceCount).toBe(1)
    expect(gun.spray.instanceCount).toBeGreaterThan(0)
    expect(missile.peak).toBeGreaterThan(gun.peak * 2)
    expect(missile.glow.instanceCount).toBeGreaterThan(0)
    expect(missile.spray.instanceCount).toBeGreaterThan(gun.spray.instanceCount)
    for (const view of [gun, missile]) {
      view.draw(6)
      expect(view.particles.instanceCount + view.rings.instanceCount + view.spray.instanceCount).toBe(0)
      view.effects.dispose()
    }
  })

  it('leaves dust and drifting smoke on land without water effects', () => {
    const gun = impact('ground', false)
    expect(gun.spray.instanceCount + gun.rings.instanceCount + gun.glow.instanceCount).toBe(0)
    expect(gun.particles.instanceCount).toBeGreaterThan(1)
    gun.draw(1.1)
    expect(gun.particles.instanceCount).toBeGreaterThan(0)
    gun.effects.dispose()
  })
})
