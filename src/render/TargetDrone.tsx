/*
The target drone (Playground practice modifier). It is an ordinary aircraft
entity that the runtime holds still or moves along a path. This view only
builds the model: FlightWorld places `group` each frame, interpolated between
ticks like the player's aircraft (a useFrame here would run a frame late), scales
`model` up with distance (targetVisibility.ts), and hides it while it is shot down.
The hitbox wireframe sits outside the scaled group, so `?hitboxes` shows the true hitbox. Painted high-visibility orange,
like real aerial targets, on its own copies of the materials: the GLB cache
shares materials with the player's aircraft and the menu scene, which must
keep their colours.

In a match MatchAircraft draws every slot but the player's, one view per slot keyed by its id,
each its own aircraft type in its own paint, tinted a little toward its team's colour (ally blue,
enemy red; M3) so two of one type on opposite sides still read apart. The HUD's markers carry
the real IFF; the tint only helps.

DroneWrecks builds the falling wrecks' models (vfx/wreck.ts): each aircraft type that can die
in this flight, scorched, one per wreck slot. The combat effects place and show them.
*/
import { Suspense, useEffect, useMemo, type RefObject } from 'react'
import { useThree } from '@react-three/fiber'
import { Color, Mesh, MeshStandardMaterial, type Group, type Material, type Object3D } from 'three'
import { getAircraft, modelUrl } from '../content/aircraft'
import { targetDrone } from '../game/playground/practice'
import { useAircraftAsset } from './aircraft/assetLoader'
import { buildMergedFlightModel } from './aircraft/mergedFlightModel'
import { HitboxWireframe } from './HitboxWireframe'
import { WRECK_SLOTS } from './vfx/combatEffects'

const highVisibility = new Color('#ff7a2e')
/** Team tints (M3): how far the paint leans toward the colour, and a faint glow of it. Provisional. */
const TEAM_TINT = { ally: new Color('#4fa8d8'), enemy: new Color('#d84f4f'), share: 0.22, glow: 0.12 } as const
const scorched = new Color('#2a2420')

/** `aircraftId`'s airframe on its own copies of the materials, recoloured by `paint` (a module-level function, so it never changes). */
function usePaintedModel(aircraftId: string, paint: (material: Material) => void) {
  const definition = getAircraft(aircraftId)
  const asset = useAircraftAsset(modelUrl(definition))
  const built = useMemo(() => {
    // Parts merged by material (mergedFlightModel.ts): nothing here moves a part.
    const model = buildMergedFlightModel(asset, definition), painted: Material[] = [], copies = new Map<Material, Material>()
    const copy = (material: Material) => {
      let own = copies.get(material)
      if (!own) { own = material.clone(); paint(own); painted.push(own); copies.set(material, own) }
      return own
    }
    model.traverse(object => {
      if (object instanceof Mesh) object.material = Array.isArray(object.material) ? object.material.map(copy) : copy(object.material)
    })
    return { model, painted }
  }, [asset, definition, paint])
  useEffect(() => () => disposeModel(built.model, built.painted), [built])
  return { definition, model: built.model }
}
function disposeModel(model: Object3D, painted: Material[]) {
  painted.forEach(material => material.dispose())
  model.traverse(object => {
    if ('isSkinnedMesh' in object && object.isSkinnedMesh && 'skeleton' in object) (object.skeleton as { dispose(): void }).dispose()
  })
}

function paintHighVisibility(material: Material) {
  if ('color' in material && material.color instanceof Color) material.color.lerp(highVisibility, 0.6)
  // The airframe textures are dark grey, so the colour alone reads brown; a faint glow keeps it orange in any light.
  if (material instanceof MeshStandardMaterial) { material.emissive.copy(highVisibility); material.emissiveIntensity = 0.35 }
}
function paintScorched(material: Material) {
  if ('color' in material && material.color instanceof Color) material.color.lerp(scorched, 0.75)
  if (material instanceof MeshStandardMaterial) { material.emissive.set(0, 0, 0); material.roughness = 1 }
}

function tint(material: Material, colour: Color) {
  if ('color' in material && material.color instanceof Color) material.color.lerp(colour, TEAM_TINT.share)
  if (material instanceof MeshStandardMaterial) { material.emissive.copy(colour); material.emissiveIntensity = TEAM_TINT.glow }
}
function paintAlly(material: Material) { tint(material, TEAM_TINT.ally) }
function paintEnemy(material: Material) { tint(material, TEAM_TINT.enemy) }

function paintNone() {}
/** `aircraftId` absent = the target drone's Su-57; `paint` false keeps the airframe's own colours. */
export function TargetDrone({ group, scaled, showHitboxes, aircraftId = targetDrone.aircraftId, paint = true }: { group: RefObject<Group | null>; scaled: RefObject<Group | null>; showHitboxes: boolean; aircraftId?: string; paint?: boolean }) {
  const { definition, model } = usePaintedModel(aircraftId, paint ? paintHighVisibility : paintNone)
  const invalidate = useThree(state => state.invalidate)
  // Paused, the canvas draws on demand: draw once the model has loaded.
  useEffect(() => { invalidate() }, [model, invalidate])
  return <group ref={group} visible={false}>
    <group ref={scaled}><primitive object={model} dispose={null} /></group>
    {showHitboxes && <HitboxWireframe profileId={definition.hitboxProfileId} />}
  </group>
}

/** One match slot's view: `group` placed by FlightScene, `scaled` grown with distance. */
export interface SlotView { group: Group | null; scaled: Group | null }
export interface MatchSlotModel { id: string; aircraftId: string; team: 'ally' | 'enemy' }

function SlotAircraft({ slot, views, showHitboxes }: { slot: MatchSlotModel; views: RefObject<Map<string, SlotView>>; showHitboxes: boolean }) {
  const { definition, model } = usePaintedModel(slot.aircraftId, slot.team === 'ally' ? paintAlly : paintEnemy)
  const invalidate = useThree(state => state.invalidate)
  useEffect(() => { invalidate() }, [model, invalidate])
  const view = (key: keyof SlotView) => (node: Group | null) => {
    const map = views.current, entry = map.get(slot.id) ?? { group: null, scaled: null }
    entry[key] = node
    if (entry.group || entry.scaled) map.set(slot.id, entry); else map.delete(slot.id)
  }
  return <group ref={view('group')} visible={false}>
    <group ref={view('scaled')}><primitive object={model} dispose={null} /></group>
    {showHitboxes && <HitboxWireframe profileId={definition.hitboxProfileId} />}
  </group>
}
/** Every match slot but the player's (M3). */
export function MatchAircraft({ slots, views, showHitboxes }: { slots: readonly MatchSlotModel[]; views: RefObject<Map<string, SlotView>>; showHitboxes: boolean }) {
  return <>{slots.map(slot => <Suspense key={slot.id} fallback={null}><SlotAircraft slot={slot} views={views} showHitboxes={showHitboxes} /></Suspense>)}</>
}

export type WreckModels = Record<string, (Group | null)[]>
function Wreck({ aircraftId, slot, models }: { aircraftId: string; slot: number; models: RefObject<WreckModels> }) {
  const { model } = usePaintedModel(aircraftId, paintScorched)
  return <group ref={group => { (models.current[aircraftId] ??= [])[slot] = group }} visible={false}><primitive object={model} dispose={null} /></group>
}
/** Wreck models for every type in `aircraftIds` (absent = the target drone's). */
export function DroneWrecks({ models, aircraftIds = [targetDrone.aircraftId] }: { models: RefObject<WreckModels>; aircraftIds?: readonly string[] }) {
  return <>{aircraftIds.flatMap(id => Array.from({ length: WRECK_SLOTS }, (_, slot) => <Wreck key={`${id}-${slot}`} aircraftId={id} slot={slot} models={models} />))}</>
}
