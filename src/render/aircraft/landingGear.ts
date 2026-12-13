/*
The landing gear, drawn only (docs/game-design/24-takeoff-landing.md). The simulation moves the
gear (AircraftState.landing.gear, 0 stowed to 1 down and locked); this poses the model to match.

- F-22: the model's LandingGear_Deploy clip, scrubbed to the gear position like the bay doors
  (bayDoors.ts). Frame zero is stowed, the last frame down.
- Su-57: the model carries two static sets, `Gear_up` (closed doors) and `Gear_down` (the gear).
  There is no travel: the down set shows from half way.

The gear nodes are left out of mergeStaticParts (gearNodes), and the Su-57's down set is kept out
of the bounds that size the flight model (buildFlightModel), so the hitboxes still fit.
*/
import { AnimationMixer, LoopOnce, PropertyBinding, type AnimationAction, type AnimationClip, type Object3D } from 'three'
import { getAircraft } from '../../content/aircraft'
import { hasMotion, prepareAnimations } from './animationStages'

type GearSpec = { clip: string } | { down: string; up: string }
const gearSpecs: Record<string, GearSpec> = {
  f22: { clip: 'LandingGear_Deploy' },
  su57: { down: 'Gear_down', up: 'Gear_up' },
}
const specOf = (aircraftId: string): GearSpec | undefined => gearSpecs[getAircraft(aircraftId).presentationId]

/** Nodes of the gear set that is hidden while stowed: buildFlightModel keeps them though removeNodes lists them. */
export function stowedGearNodes(aircraftId: string): string[] {
  const spec = specOf(aircraftId)
  return spec && 'down' in spec ? [spec.down] : []
}

/** The nodes the gear moves or shows, for mergeStaticParts to leave as they are. */
export function gearNodes(model: Object3D, clips: AnimationClip[], aircraftId: string): Object3D[] {
  const spec = specOf(aircraftId)
  if (!spec) return []
  if ('down' in spec) return [spec.down, spec.up].map(name => model.getObjectByName(name)).filter((node): node is Object3D => !!node)
  const nodes = new Set<Object3D>()
  for (const clip of clips) if (clip.name === spec.clip) for (const track of clip.tracks) {
    const node = hasMotion(track) && model.getObjectByName(PropertyBinding.parseTrackName(track.name).nodeName)
    if (node) nodes.add(node)
  }
  return [...nodes]
}

export type LandingGear = ReturnType<typeof createLandingGear>
/** The gear of `model` (a flight model, buildFlightModel), or null when it has none. */
export function createLandingGear(model: Object3D, clips: AnimationClip[], aircraftId: string) {
  const spec = specOf(aircraftId)
  if (!spec) return null
  if ('down' in spec) {
    const down = model.getObjectByName(spec.down), up = model.getObjectByName(spec.up)
    let shown = -1
    const set = (position: number) => {
      const out = position >= 0.5 ? 1 : 0
      if (out === shown) return
      shown = out
      if (down) down.visible = out === 1
      if (up) up.visible = out === 0
    }
    set(0)
    return { update: set, reset() { set(0) }, dispose() { set(0) } }
  }
  const clip = prepareAnimations(model, clips.filter(entry => entry.name === spec.clip))[0]
  if (!clip) return null
  const mixer = new AnimationMixer(model)
  const action: AnimationAction = mixer.clipAction(clip)
  action.setLoop(LoopOnce, 1); action.clampWhenFinished = true; action.play(); action.paused = true
  let last = -1
  const set = (position: number) => {
    const time = Math.min(1, Math.max(0, position)) * clip.duration
    if (time === last) return
    last = time
    action.time = time
    mixer.update(0)
  }
  set(0)
  return {
    /** Poses the gear at `position`, 0 stowed to 1 down. */
    update: set,
    reset() { set(0) },
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(model) },
  }
}
