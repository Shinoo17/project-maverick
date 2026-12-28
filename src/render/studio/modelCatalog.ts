/*
Everything the Studio's Models page can show, and how to get each piece on its own. A piece is made by
the same code or file the maps use, never by a copy, so what stands here is what stands in the game.
Pieces modelled in world coordinates are brought to the origin with their foot on the ground.

To add one: put an entry in `catalog`. `load` returns the object and what frees it.
*/
import { Box3, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Mesh, MeshStandardMaterial, SkinnedMesh, Texture, Vector3, type AnimationClip, type Material, type Object3D } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { aircraft, modelUrl } from '../../content/aircraft'
import type { AircraftDefinition, LocalizedText } from '../../content/schemas'
import { loadAlps } from '../../content/maps/alpsWorld'
import { atBase, islandHarbour, islandStations, islandVillage } from '../../content/maps/islandLayout'
import { DISH } from '../../content/maps/islandStructures'
import { loadIsland } from '../../content/maps/islandWorld'
import { bridgeSolids, CANYON, spireSolids } from '../../content/maps/canyon'
import { tributaries, vaults } from '../../content/maps/crimson'
import { weaponModelUrl, weapons } from '../../content/weapons'
import { AnimationStages, prepareAnimations } from '../aircraft/animationStages'
import { buildFlightModel } from '../aircraft/flightModel'
import { createLandingGear } from '../aircraft/landingGear'
import { archesAndTunnels } from '../maps/CrimsonCanyon'
import { buildRoof, buildStacks, buildStructures, rockMaterial } from '../range/Canyon'
import { airfield, farm, mirrorFacets, mirrorFrame, pedestal, rotor, solarField, windFarm } from '../range/Landmarks'
import { surfaceTexture } from '../range/Landscape'

/** A part the viewer can switch: a clip of the file, or the landing gear. */
export interface ModelMotion { id: string; name: string }
export interface LoadedModel {
  object: Object3D
  /** Aircraft: the profile of the hitboxes fitted to `object`. */
  hitboxProfileId?: string
  motions: ModelMotion[]
  /** Moves each switched part toward its end. True: something still moves. */
  animate?: (dt: number, on: Record<string, boolean>) => boolean
  dispose: () => void
}
export type ModelGroup = 'aircraft' | 'weapons' | 'saltwind' | 'island' | 'crimson' | 'alps'
export const modelGroups: Record<ModelGroup, LocalizedText> = {
  aircraft: { en: 'Aircraft', th: 'เครื่องบิน' }, weapons: { en: 'Weapons', th: 'อาวุธ' }, saltwind: { en: 'Saltwind Range', th: 'Saltwind Range' }, island: { en: 'Alpine Island', th: 'เกาะแอลป์' },
  crimson: { en: 'Crimson Canyon', th: 'หุบผาโลหิต' }, alps: { en: 'Alps Valley', th: 'หุบเขาแอลป์' },
}
export interface CatalogEntry { id: string; group: ModelGroup; name: LocalizedText; /** Where it comes from, for whoever edits it. */ source: string; load: (loader: GLTFLoader) => Promise<LoadedModel> }

/** The bounds of what shows. By the points themselves: the box of a turned part's box is too large. */
export function shownBox(root: Object3D) {
  const box = new Box3(), part = new Box3(), from = new Vector3()
  root.updateMatrixWorld(true)
  root.traverseVisible(object => {
    if (!(object instanceof Mesh)) return
    if (object instanceof InstancedMesh || object instanceof SkinnedMesh) { box.union(part.setFromObject(object, true)); return }
    const position = object.geometry.getAttribute('position')
    for (let i = 0; i < position.count; i++) box.expandByPoint(from.fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld))
  })
  return box
}

/** Frees every geometry, material and texture under an object. */
export function disposeObject(root: Object3D) {
  const materials = new Set<Material>()
  root.traverse(object => {
    if (!(object instanceof Mesh)) return
    object.geometry.dispose()
    if (object instanceof InstancedMesh) object.dispose()
    if ('skeleton' in object) (object.skeleton as { dispose(): void } | undefined)?.dispose()
    for (const material of [object.material].flat() as Material[]) materials.add(material)
  })
  for (const material of materials) {
    for (const value of Object.values(material)) if (value instanceof Texture) value.dispose()
    material.dispose()
  }
}

const painted = (extra: object = {}) => new MeshStandardMaterial({ vertexColors: true, roughness: .75, ...extra })
/** World-placed pieces to the origin: centred, foot on the ground. */
function grounded(...parts: Object3D[]): LoadedModel {
  const inner = new Group(); inner.add(...parts)
  const box = shownBox(inner), centre = box.getCenter(new Vector3())
  inner.position.set(-centre.x, -box.min.y, -centre.z)
  const object = new Group(); object.add(inner)
  return { object, motions: [], dispose: () => disposeObject(object) }
}
const piece = (id: string, group: ModelGroup, en: string, th: string, source: string, make: () => Object3D | Object3D[]): CatalogEntry =>
  ({ id, group, name: { en, th }, source, load: async () => grounded(...[make()].flat()) })

function aircraftEntry(definition: AircraftDefinition): CatalogEntry {
  return {
    id: definition.id, group: 'aircraft', name: { en: `${definition.designation} ${definition.name}`, th: `${definition.designation} ${definition.name}` }, source: `public/assets/aircraft/${definition.modelFile}`,
    async load(loader) {
      const asset = await loader.loadAsync(modelUrl(definition)), object = buildFlightModel(asset, definition)
      const clips: AnimationClip[] = prepareAnimations(object, asset.animations).filter(clip => clip.tracks.length > 0)
      if (clips.length) {
        const stages = new AnimationStages(object, clips)
        return {
          object, hitboxProfileId: definition.hitboxProfileId, motions: stages.stages.map(({ id }) => ({ id, name: id.replaceAll('_', ' ') })),
          animate: (dt, on) => stages.update(dt, on, true, 1), dispose: () => { stages.dispose(); disposeObject(object); disposeObject(asset.scene) },
        }
      }
      const gear = createLandingGear(object, asset.animations, definition.id)
      return {
        object, hitboxProfileId: definition.hitboxProfileId, motions: gear ? [{ id: 'gear', name: 'Landing gear' }] : [],
        animate: (_, on) => { gear?.update(on.gear ? 1 : 0); return false }, dispose: () => { gear?.dispose(); disposeObject(object); disposeObject(asset.scene) },
      }
    },
  }
}

const rock = () => rockMaterial(surfaceTexture())
const crimsonRock = (geometry: BufferGeometry) => {
  // The map bakes the light on the rock into `sun`; its shader does the rest. Here it shades plain red rock.
  const sun = geometry.getAttribute('sun'), colors = new Float32Array(sun.count * 3), tint = new Color('#a4502f')
  for (let i = 0; i < sun.count; i++) colors.set([tint.r, tint.g, tint.b].map(c => c * (.45 + .55 * sun.getX(i))), i * 3)
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return new Mesh(geometry, painted({ roughness: .95, side: DoubleSide }))
}
const gateNames: Record<string, [string, string]> = { low: ['Low bridge', 'สะพานต่ำ'], viaduct: ['Stone viaduct', 'สะพานรถไฟหิน'], arch: ['Arch bridge', 'สะพานโค้ง'], rockarch: ['Rock arch', 'ซุ้มหิน'], dam: ['Dam', 'เขื่อน'], cable: ['Cable bridge', 'สะพานแขวน'] }

/** The Alps' structures are one mesh. Each triangle belongs to the nearest gate. */
function alpsPiece(id: string): CatalogEntry {
  const [en, th] = gateNames[id]
  return {
    id: `alps-${id}`, group: 'alps', name: { en, th }, source: 'src/content/maps/alpsStructures.js',
    async load() {
      const { structures: { position, normal, color }, gates } = await loadAlps(), picked: number[] = []
      for (let i = 0; i < position.length; i += 9) {
        const x = (position[i] + position[i + 3] + position[i + 6]) / 3, z = (position[i + 2] + position[i + 5] + position[i + 8]) / 3
        const near = gates.reduce((best, gate) => Math.hypot(gate.x - x, gate.z - z) < Math.hypot(best.x - x, best.z - z) ? gate : best)
        if (near.n === id) picked.push(i)
      }
      const take = (from: number[]) => new Float32BufferAttribute(picked.flatMap(i => from.slice(i, i + 9)), 3)
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', take(position)); geometry.setAttribute('normal', take(normal)); geometry.setAttribute('color', take(color))
      return grounded(new Mesh(geometry, painted({ side: DoubleSide, roughness: .9 })))
    },
  }
}

/** Alpine Island's buildings are one mesh too. Each triangle belongs to the nearest place. */
const islandPlaces: Record<string, { name: [string, string]; at: { x: number; z: number } }> = {
  'air-base': { name: ['Air base', 'ฐานทัพอากาศ'], at: atBase(0, -500) }, harbour: { name: ['Harbour', 'ท่าเรือ'], at: islandHarbour }, village: { name: ['Village', 'หมู่บ้าน'], at: islandVillage },
  ...Object.fromEntries(islandStations.map((at, i) => [`radar-station-${i + 1}`, { name: [`Radar station ${i + 1}`, `สถานีเรดาร์ ${i + 1}`], at }])),
}
function islandPiece(id: string): CatalogEntry {
  const { name: [en, th], at } = islandPlaces[id]
  return {
    id: `island-${id}`, group: 'island', name: { en, th }, source: 'src/content/maps/islandStructures.js buildBase()',
    async load() {
      const whole = (await loadIsland()).base.geometry(), position = whole.getAttribute('position'), picked: number[] = []
      for (let i = 0; i < position.count; i += 3) {
        const away = (place: { x: number; z: number }) => Math.hypot(position.getX(i) - place.x, position.getZ(i) - place.z), own = away(at)
        if (Object.values(islandPlaces).every(place => place.at === at || away(place.at) > own)) picked.push(i * 3)
      }
      const geometry = new BufferGeometry()
      for (const key of ['position', 'normal', 'color']) { const from = whole.getAttribute(key).array; geometry.setAttribute(key, new Float32BufferAttribute(picked.flatMap(i => [...from.slice(i, i + 9)]), 3)) }
      whole.dispose()
      return grounded(new Mesh(geometry, painted({ side: DoubleSide })))
    },
  }
}

export const catalog: readonly CatalogEntry[] = [
  ...aircraft.map(aircraftEntry),
  ...weapons.filter(weapon => weapon.model).map((weapon): CatalogEntry => ({
    id: weapon.id, group: 'weapons', name: { en: weapon.name.en, th: weapon.name.th }, source: `public/assets/missile/${weapon.model!.file}`,
    async load(loader) {
      const { scene } = await loader.loadAsync(weaponModelUrl(weapon)!), turned = new Group()
      turned.rotation.set(...weapon.model!.rotation); turned.add(scene)
      const size = new Box3().setFromObject(turned).getSize(new Vector3())
      turned.scale.setScalar(weapon.model!.length / Math.max(size.x, size.y, size.z))
      return grounded(turned)
    },
  })),
  piece('saltwind-airfield', 'saltwind', 'Airfield', 'สนามบิน', 'src/render/range/Landmarks.tsx airfield()', () => new Mesh(airfield(), painted())),
  piece('solar-tower', 'saltwind', 'Solar tower', 'หอรับแสงอาทิตย์', 'src/render/range/Landmarks.tsx solarField()', () => new Mesh(solarField(), painted())),
  piece('heliostat', 'saltwind', 'Heliostat', 'กระจกสะท้อนแสง', 'src/render/range/Landmarks.tsx mirrorFacets()', () => {
    const post = new Mesh(pedestal(), painted()), frame = new Mesh(mirrorFrame(), painted()), mirror = new Mesh(mirrorFacets(), new MeshStandardMaterial({ color: '#c6d4de', metalness: 1, roughness: .07 }))
    for (const part of [frame, mirror]) { part.position.y = 5.6; part.rotation.x = .7 }
    return [post, frame, mirror]
  }),
  piece('turbine', 'saltwind', 'Wind turbine', 'กังหันลม', 'src/render/range/Landmarks.tsx windFarm()', () => {
    const { x, y, z } = farm[0], blades = new Mesh(rotor(), painted())
    // Before the hub, as Landmarks hangs it.
    blades.position.set(x, y, z - 7)
    return [new Mesh(windFarm(farm.slice(0, 1)), painted()), blades]
  }),
  ...bridgeSolids.map((solid, i) => piece(`canyon-bridge-${i + 1}`, 'saltwind', `Canyon bridge ${i + 1}`, `สะพานหุบเขา ${i + 1}`, 'src/render/range/Canyon.tsx buildStructures()', () => buildStructures([solid], []).meshes.filter(mesh => mesh.count > 0))),
  ...CANYON.tunnels.map((tunnel, i) => piece(`canyon-roof-${i + 1}`, 'saltwind', `Canyon tunnel ${i + 1}`, `อุโมงค์หุบเขา ${i + 1}`, 'src/render/range/Canyon.tsx buildRoof()', () => new Mesh(buildRoof(tunnel), rock()))),
  ...spireSolids.map((spire, i) => piece(`spire-${i + 1}`, 'saltwind', `Rock stack ${i + 1}`, `เสาหิน ${i + 1}`, 'src/render/range/Canyon.tsx buildStacks()', () => new Mesh(buildStacks([spire]), rock()))),
  ...Object.keys(islandPlaces).map(islandPiece),
  {
    id: 'giant-dish', group: 'island', name: { en: 'Giant dish', th: 'จานยักษ์' }, source: 'src/content/maps/islandStructures.js buildDish()',
    async load() {
      const { dish } = await loadIsland(), [ground, alidade, reflector] = [dish.ground, dish.alidade, dish.reflector].map(part => new Mesh(part.geometry(), painted({ side: DoubleSide })))
      // As the map hangs it, looking halfway up.
      reflector.position.y = DISH.axis; reflector.rotation.x = Math.PI / 4; alidade.add(reflector)
      const whole = new Group(); whole.add(ground, alidade); whole.scale.setScalar(DISH.scale)
      return grounded(whole)
    },
  },
  ...vaults.map((vault, i) => piece(`crimson-arch-${i + 1}`, 'crimson', `Great arch ${i + 1}`, `ซุ้มหินยักษ์ ${i + 1}`, 'src/render/maps/CrimsonCanyon.tsx archesAndTunnels()', () => crimsonRock(archesAndTunnels([vault], [])))),
  ...tributaries.map((creek, i) => piece(`crimson-tunnel-${i + 1}`, 'crimson', `${creek.name} tunnel`, `อุโมงค์ ${creek.name}`, 'src/render/maps/CrimsonCanyon.tsx archesAndTunnels()', () => crimsonRock(archesAndTunnels([], [creek])))),
  ...Object.keys(gateNames).map(alpsPiece),
]

export interface ModelFacts { size: [number, number, number]; meshes: number; draws: number; triangles: number; vertices: number; materials: number; textures: number; texturePixels: number }
/** What a model is made of. Instances count as drawn; a texture shared by two materials counts once. */
export function modelFacts(root: Object3D): ModelFacts {
  const materials = new Set<Material>(), textures = new Set<unknown>(), geometries = new Set<BufferGeometry>()
  let meshes = 0, draws = 0, triangles = 0, texturePixels = 0
  root.traverseVisible(object => {
    if (!(object instanceof Mesh)) return
    const geometry = object.geometry as BufferGeometry, own = [object.material].flat() as Material[]
    meshes++; draws += own.length; geometries.add(geometry)
    triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3 * (object instanceof InstancedMesh ? object.count : 1)
    for (const material of own) {
      materials.add(material)
      for (const value of Object.values(material)) if (value instanceof Texture && !value.isRenderTargetTexture && !textures.has(value.source)) {
        textures.add(value.source)
        const image = value.image as { width?: number; height?: number } | undefined
        texturePixels += (image?.width ?? 0) * (image?.height ?? 0)
      }
    }
  })
  const size = shownBox(root).getSize(new Vector3())
  return { size: [size.x, size.y, size.z], meshes, draws, triangles: Math.round(triangles), vertices: [...geometries].reduce((sum, geometry) => sum + geometry.getAttribute('position').count, 0), materials: materials.size, textures: textures.size, texturePixels }
}
