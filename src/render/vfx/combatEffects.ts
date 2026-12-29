/*
Turns what the simulation reports into combat effects (effects.ts) and falling wrecks
(wreck.ts). A view only: it reads the hits and events the scene drains each frame and the
latest world snapshot, and changes nothing in the simulation.

- Gun hits on an aircraft spark on it, moved onto the model as drawn (it is drawn larger with
  distance, targetVisibility.ts). Land hits throw dust and smoke, water hits throw spray. At most
  MAX_HITS_PER_FRAME are shown per frame: the gun fires ~100 rounds a second.
- Shot-down aircraft trail smoke and fire until contact. Both falling wrecks and direct
  crashes can explode, skid to a halt, or splash into water. The player's model follows
  ownWreck(), sampled before the camera is placed.
- A missile trails its motor's plume (a short yellow-orange tongue of fire) while the motor burns,
  and white smoke from ignition until it is gone, burnt out or not, so it is easy to follow (none
  while it drops out of a bay), and bursts in a yellow-orange fireball where its warhead goes off
  (missile-detonated), grown with distance like the aircraft; surface impacts also
  throw debris or a column of spray. A dud (struck before it armed) only sparks where it broke up.
- A flare is a round orange ball trailing thick white smoke; each shrinks and dims on its own
  as it burns out (flareHeat). Chaff scatters faint specks where it bursts, over a thin haze.
- A jet skimming the land lifts dust (landWake.ts), as one over water lifts spray.
- Up to WRECK_SLOTS wrecks fall at once. Another death then blows up the oldest in the air.
  Each slot draws a scorched model of the aircraft type that died (wreckModels, by type).
- In a match the player flies again while the old wreck is still falling: releaseOwn() hands
  the player's wreck to a slot, so the player's model goes back to the new aircraft and the
  wreck falls on as a scorched copy.

Everything is timed by the simulation clock passed in, so pause freezes it, and reset() clears
it when the flight is reset. useSprites() swaps the sprite set (atlas.ts) under live effects;
each set is loaded once, on first use.
*/
import type { rippleUniforms } from '../water/ripples'
import type { EffectQuality } from '../graphicsSettings'
import { createSurface } from '../water/surface'
import { sampleImpact, waterImpact, type WaterImpact } from '../water/impact'
import { Group, Quaternion, Vector3, type PerspectiveCamera } from 'three'
import type { ProjectileHit } from '../../game/combat/projectiles'
import { surfaceNormal, waterLevel } from '../../game/flight/terrain'
import { gearClearance } from '../../game/arcadeCore/landing'
import type { GameEvent } from '../../game/runtime/events'
import type { Vec3, WorldState } from '../../game/state/WorldState'
import { distanceScale } from '../targetVisibility'
import { loadParticleAtlas, type ParticleAtlas, type SpriteSet } from './atlas'
import { airExplosion, chaffBloom, createFlareTrail, createMissileTrail, createTrail, groundExplosion, groundHit, hitSpark, missileBurst, randomStream, terrainHit, type EffectLayers } from './effects'
import { getWeapon } from '../../content/weapons'
import { WORLD_STEP } from '../../game/runtime/clock'
import { motorBurning, motorLit } from '../../game/combat/missiles'
import { flareHeat } from '../../game/combat/countermeasures'
import { createLandWake } from './landWake'
import { createParticleLayer } from './particles'
import { advanceWreck, createWreck, wreckFall, type Wreck } from './wreck'

/** A wreck falls 14–35 s, longer than a respawn, so several fall at once. Six cover a 2v2 and
 * most of a 5v5; past that the oldest blows up in the air. Each slot costs one scorched model per
 * aircraft type in the match. */
export const WRECK_SLOTS = 6
const MAX_HITS_PER_FRAME = 6
/** Metres a hit effect is drawn toward the camera from the hit point. */
const HIT_LIFT = 2.5
/** Metres behind the wreck's centre that its fire and smoke stream from. */
const TAIL = 7

/** Where the player's wreck is drawn this frame. */
export interface OwnWreck {
  position: Vector3
  orientation: Quaternion
  velocity: Vector3
  landed: boolean
  skid: boolean
  skidNow: boolean
  /** True on the frame it explodes, splashes or comes to rest. */
  landedNow: boolean
  water?: WaterImpact
}

export interface EffectsFrame {
  /** Simulation seconds now, between ticks. */
  clock: number
  events: readonly GameEvent[]
  hits: readonly ProjectileHit[]
  world: WorldState | null
  camera: PerspectiveCamera
  /** CSS pixels. */
  viewportHeight: number
  /** By aircraft type, one model per wreck slot; each is hidden unless its slot holds that type. */
  wreckModels: Readonly<Record<string, readonly (Group | null)[]>>
}

export function createCombatEffects({ sprites = 'classic', ripples }: { sprites?: SpriteSet; ripples?: ReturnType<typeof rippleUniforms> } = {}) {
  let water: EffectQuality = 'high'
  const layers: EffectLayers = {
    // Each missile's lingering trail holds one puff per 3 m over 7 s, about 1,400 at 600 m/s; a flare
    // burst up to 8 × 2.5 × 80 = 1,600.
    smoke: createParticleLayer({ capacity: 12000, additive: false, order: 5 }),
    glow: createParticleLayer({ capacity: 800, additive: true, order: 6 }),
  }
  // Smoke first, then the glow over it.
  const surface = createSurface(layers, ripples)
  const mesh = new Group().add(layers.smoke.mesh, layers.glow.mesh, surface.mesh, surface.sprayMesh)
  let match = false
  const random = randomStream(7)
  // Its own stream: a low pass must not change the shapes of the explosions after it.
  const land = createLandWake(layers, randomStream(11))
  type Falling = Wreck & { water?: WaterImpact; dustAt?: number; gear?: number }
  type Slot = { wreck: Falling; trail: ReturnType<typeof createTrail>; started: number; aircraftId: string }
  const slots: (Slot | null)[] = Array(WRECK_SLOTS).fill(null)
  // The player's own wreck, apart from the slots: it never blows up early to make room.
  let own: { wreck: Falling; trail: ReturnType<typeof createTrail>; view: OwnWreck; aircraftId: string; started: number } | null = null
  // Each missile's trail emitter, by missile id; dropped once the missile is gone.
  const trails = new Map<number, ReturnType<typeof createMissileTrail>>()
  // Each flare's emitter, and the chaff already burst, by decoy id; dropped once the decoy is gone.
  const flares = new Map<number, ReturnType<typeof createFlareTrail>>()
  const bloomed = new Set<number>()
  let lastClock: number | null = null, deaths = 0, disposed = false, wanted = sprites
  const atlases = new Map<SpriteSet, Promise<ParticleAtlas>>()
  /** Draws with `set` once it has loaded, unless another set was asked for meanwhile. */
  function useSprites(set: SpriteSet) {
    wanted = set
    if (!atlases.has(set)) atlases.set(set, loadParticleAtlas(set))
    atlases.get(set)!.then(atlas => {
      if (disposed || wanted !== set) return
      layers.glow.setAtlas(atlas); layers.smoke.setAtlas(atlas)
    }).catch(error => console.warn(error))
  }
  useSprites(sprites)

  const eye = new Vector3(), at = new Vector3(), nose = new Vector3(), centre = new Vector3()
  const scaleAt = (point: { x: number; y: number; z: number }) => distanceScale(eye.distanceTo(at.set(point.x, point.y, point.z)))

  /** A free slot, or the oldest one, blown up where it is to make room. */
  function freeSlot(clock: number) {
    let index = slots.findIndex(slot => slot === null)
    if (index < 0) {
      index = slots.reduce((oldest, slot, i) => slot!.started < slots[oldest]!.started ? i : oldest, 0)
      const old = slots[index]!.wreck
      if (!old.water && !old.normal) airExplosion(layers, clock, old.position, old.velocity, random, scaleAt(old.position))
    }
    return index
  }
  function splash(wreck: Falling, clock: number, shotDown = true, fallSeconds = 0) {
    const hit = waterImpact(wreck.map, wreck, clock, match, shotDown, fallSeconds)
    if (!hit) return
    wreck.water = hit
    surface.splash(hit)
  }
  /** The player flies again: a wreck still falling goes on falling in a slot; the player's model is free. */
  function releaseOwn(clock: number) {
    if (own && !own.wreck.landed) slots[freeSlot(clock)] = { wreck: own.wreck, trail: own.trail, started: own.started, aircraftId: own.aircraftId }
    own = null
  }

  // The collision margin is larger than the belly. Set the visible model
  // down onto the supporting surface and leave a dust trail as it skids.
  function drawPosition(out: Vector3, wreck: Falling, aircraftId: string, clock: number) {
    out.copy(wreck.position)
    if (wreck.normal) {
      const { belly, wheels } = gearClearance(aircraftId)
      const height = belly + (wheels - belly) * (wreck.gear ?? 0)
      out.addScaledVector(wreck.normal, height - wreckFall.landing * wreck.normal.y)
      if (!wreck.landed && clock >= (wreck.dustAt ?? 0)) {
        groundHit(layers, clock, out, random)
        wreck.dustAt = clock + .045
      }
    } else if (!wreck.landed) out.addScaledVector(wreck.velocity, clock - wreck.time)
  }

  /** Steps the player's wreck to `clock` and returns where to draw it, or null while there is none. */
  function ownWreck(clock: number): OwnWreck | null {
    if (!own) return null
    const { wreck, view } = own
    if (advanceWreck(wreck, clock) && wreck.waterContact) splash(wreck, clock, true, clock - own.started)
    view.landedNow = wreck.landed && !view.landed
    view.landed = wreck.landed
    view.skidNow = !!wreck.normal && !view.skid
    view.skid = !!wreck.normal
    if (wreck.water) {
      const sample = sampleImpact(wreck.water, clock)
      surface.trail('ownSlide', sample.position, clock, Math.max(0, 1 - 3 * sample.t), { level: wreck.water.base })
      sample.position.y += wreck.water.base
      return { ...view, ...sample, water: wreck.water }
    }
    if (view.landedNow && !view.skid) groundExplosion(layers, clock, wreck.position, random)
    drawPosition(view.position, wreck, own.aircraftId, clock)
    view.orientation.copy(wreck.orientation)
    view.velocity.copy(wreck.velocity)
    return view
  }

  function update(frame: EffectsFrame) {
    // Still drawn after dispose(): React's StrictMode runs an effect's cleanup once and keeps the
    // memoised object, so the scene goes on using it. Ask for the sprites again, or the layers stay
    // hidden for good (every combat effect was missing in development builds).
    if (disposed) { disposed = false; useSprites(wanted) }
    const { clock, world } = frame
    match = !!world?.match
    eye.copy(frame.camera.position)
    for (const jet of world?.aircraft ?? []) if (jet.control !== 'pilot') land.pass(jet, jet.position, clock, eye.distanceTo(jet.position))
    for (const jet of world?.aircraft ?? []) {
      if (water === 'off' || jet.control === 'pilot' || !jet.alive || jet.position.y - waterLevel(jet, jet.position.x, jet.position.z) >= 40) continue
      const distance = eye.distanceTo(jet.position)
      if (distance < (water === 'high' ? 1800 : 550)) surface.flyby(jet, at.copy(jet.position), clock, undefined, distance)
    }
    const landHit = (point: Vec3, missile: boolean) => {
      const normal = surfaceNormal(world?.aircraft[0] ?? {}, point, { x: 0, y: -1, z: 0 }, 0)
      terrainHit(layers, clock, point, normal, random, missile)
    }
    let shown = 0
    for (const record of frame.hits) {
      if (shown >= MAX_HITS_PER_FRAME) break
      const { hit } = record
      if (hit.kind === 'aircraft') {
        const target = world?.aircraft.find(entity => entity.id === hit.entityId)
        // The hit point is on the true-size hitbox; the model is drawn larger with distance, so the
        // point is scaled out from the target's centre onto the drawn skin, then pulled a little toward the eye.
        at.set(hit.point.x, hit.point.y, hit.point.z)
        if (target) {
          centre.set(target.position.x, target.position.y, target.position.z)
          at.sub(centre).multiplyScalar(distanceScale(eye.distanceTo(centre))).add(centre)
        }
        at.addScaledVector(nose.copy(eye).sub(at).normalize(), HIT_LIFT)
        hitSpark(layers, clock, { x: at.x, y: at.y, z: at.z }, target?.velocity ?? { x: 0, y: 0, z: 0 }, random)
      } else if (hit.kind === 'water') surface.weaponSplash(hit.point, clock, false)
      else landHit(hit.point, false)
      shown++
    }
    for (const event of frame.events) {
      if (event.type === 'missile-detonated') {
        if (event.cause === 'dud') hitSpark(layers, clock, event.position, { x: 0, y: 0, z: 0 }, random)
        else {
          missileBurst(layers, clock, event.position, random, scaleAt(event.position))
          if (event.cause === 'ground') landHit(event.position, true)
          if (event.cause === 'water') surface.weaponSplash(event.position, clock, true)
        }
        continue
      }
      if (event.type !== 'aircraft-destroyed') continue
      const entity = world?.aircraft.find(candidate => candidate.id === event.entityId)
      if (!entity) continue
      if (event.cause === 'boundary') continue
      const wreck: Falling = createWreck(entity, clock, deaths++, event.cause)
      if (entity.control === 'pilot') wreck.gear = entity.landing?.gear
      if (event.cause === 'water') splash(wreck, clock, false)
      if (event.cause === 'weapon') airExplosion(layers, clock, entity.position, entity.velocity, random, scaleAt(entity.position))
      const slot = { wreck, trail: createTrail(), aircraftId: entity.aircraftId, started: clock }
      if (entity.control === 'pilot') {
        own = { ...slot, view: { position: wreck.position.clone(), orientation: wreck.orientation.clone(), velocity: wreck.velocity.clone(), landed: false, landedNow: false, skid: false, skidNow: false } }
      } else slots[freeSlot(clock)] = slot
    }
    const dt = lastClock === null ? 0 : Math.max(0, clock - lastClock)
    lastClock = clock
    const flying = new Set<number>()
    for (const missile of world?.missiles ?? []) {
      flying.add(missile.id)
      if (!motorLit(missile)) continue
      if (!trails.has(missile.id)) trails.set(missile.id, createMissileTrail())
      const burning = motorBurning(missile, getWeapon(missile.weaponId).missile!)
      // Where the missile is drawn between ticks (the snapshot is the tick's end), less 1.6 m to its
      // tail, on the model as drawn: larger with distance (MissileModels.tsx).
      const speed = Math.hypot(missile.velocity.x, missile.velocity.y, missile.velocity.z) || 1
      const scale = scaleAt(missile.position)
      const back = 1.6 * scale / speed - (clock - (world?.tick ?? 0) * WORLD_STEP)
      trails.get(missile.id)!.emit(layers, clock, dt, { x: missile.position.x - missile.velocity.x * back, y: missile.position.y - missile.velocity.y * back, z: missile.position.z - missile.velocity.z * back }, missile.velocity, random, scale, burning)
    }
    for (const id of trails.keys()) if (!flying.has(id)) trails.delete(id)
    const airborne = new Set<number>()
    for (const decoy of world?.decoys ?? []) {
      airborne.add(decoy.id)
      // Drawn where it is between ticks: the snapshot is the tick's end.
      const ahead = clock - (world?.tick ?? 0) * WORLD_STEP
      const point = { x: decoy.position.x + decoy.velocity.x * ahead, y: decoy.position.y + decoy.velocity.y * ahead, z: decoy.position.z + decoy.velocity.z * ahead }
      if (decoy.kind === 'chaff') {
        if (!bloomed.has(decoy.id)) { bloomed.add(decoy.id); chaffBloom(layers, clock, point, decoy.velocity, random) }
        continue
      }
      if (!flares.has(decoy.id)) flares.set(decoy.id, createFlareTrail())
      // The heat the seeker sees (countermeasures.ts): each flare dims on its own life.
      flares.get(decoy.id)!.emit(layers, clock, dt, point, decoy.velocity, flareHeat(decoy), random)
    }
    for (const id of flares.keys()) if (!airborne.has(id)) flares.delete(id)
    for (const id of bloomed) if (!airborne.has(id)) bloomed.delete(id)
    slots.forEach((slot, index) => {
      // Only the model of the type in this slot shows.
      for (const [id, models] of Object.entries(frame.wreckModels)) if (models[index] && id !== slot?.aircraftId) models[index]!.visible = false
      if (!slot) return
      const model = frame.wreckModels[slot.aircraftId]?.[index] ?? null
      const { wreck } = slot
      if (advanceWreck(wreck, clock) && wreck.waterContact) splash(wreck, clock, true, clock - slot.started)
      if (wreck.water) {
        const sample = sampleImpact(wreck.water, clock)
        if (model) {
          model.visible = sample.t < 1
          model.position.copy(sample.position)
          model.position.y += wreck.water.base
          model.quaternion.copy(sample.orientation)
          model.scale.setScalar(1)
        }
        if (sample.t >= 1) slots[index] = null
        return
      }
      if (wreck.landed && (!wreck.normal || clock - wreck.time >= 1.5)) {
        if (!wreck.normal) groundExplosion(layers, clock, wreck.position, random)
        slots[index] = null
        if (model) model.visible = false
        return
      }
      drawPosition(at, wreck, slot.aircraftId, clock)
      if (!wreck.normal) {
        nose.set(1, 0, 0).applyQuaternion(wreck.orientation)
        slot.trail.emit(layers, clock, dt, { x: at.x - nose.x * TAIL, y: at.y - nose.y * TAIL, z: at.z - nose.z * TAIL }, wreck.velocity, random)
      }
      if (model) {
        model.visible = true
        model.position.copy(at); model.quaternion.copy(wreck.orientation)
        model.scale.setScalar(wreck.normal ? 1 : distanceScale(eye.distanceTo(at)))
      }
    })
    if (own && !own.wreck.landed && !own.wreck.normal) {
      const { view } = own
      nose.set(1, 0, 0).applyQuaternion(view.orientation)
      own.trail.emit(layers, clock, dt, { x: view.position.x - nose.x * TAIL, y: view.position.y - nose.y * TAIL, z: view.position.z - nose.z * TAIL }, view.velocity, random)
    }
    surface.update(clock)
    layers.smoke.update(clock, frame.camera, frame.viewportHeight)
    layers.glow.update(clock, frame.camera, frame.viewportHeight)
  }

  function reset() {
    surface.reset(); land.reset(); match = false
    layers.smoke.clear(); layers.glow.clear()
    slots.fill(null); own = null
    trails.clear(); flares.clear(); bloomed.clear()
    lastClock = null
  }
  function dispose() {
    disposed = true
    surface.dispose()
    layers.smoke.dispose(); layers.glow.dispose()
    for (const atlas of atlases.values()) atlas.then(loaded => loaded.texture.dispose()).catch(() => {})
  }
  function beginWater(setting: EffectQuality, light: number) {
    water = setting
    surface.begin(setting, light)
  }
  return {
    /** Colour of the light on smoke and dust; flames keep their own. */
    daylight: layers.smoke.daylight,
    mesh, update, beginWater, flyby: surface.flyby, lowPass: land.pass, ownWreck, releaseOwn, reset, dispose, useSprites, get sprites() { return wanted } }
}
