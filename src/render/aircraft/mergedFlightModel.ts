/*
A flight model for aircraft nobody animates: bots, the target drone and wrecks.

The GLBs are built from hundreds of small parts (the F-22 has about 280 meshes: cockpit knobs,
gear links, bay fittings), and every mesh is one draw call. Ten jets in a 5v5 drew about 1,800
times a frame, and the CPU time spent on those draws is what dropped the frame rate.

These copies never move a part, so every visible mesh that shares a material is baked into one
mesh: the F-22 draws in about 10 calls, the Su-57 in 6. The merged geometry is built once per
asset and shared by every copy; each copy carries the original materials, which the caller may
copy and paint.

The player's own jet moves parts: control surfaces, nozzles and bay doors. mergeStaticParts bakes
only the meshes with no moving node above them, and leaves the moving ones as they are. The baked
originals stay in the tree, so a rig or mixer still finds every node by name, but are drawn on no
layer.
*/
import { BufferGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, type AnimationClip, type BufferAttribute, type InterleavedBufferAttribute, type Material, type Object3D } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { AircraftDefinition } from '../../content/schemas'
import { buildFlightModel } from './flightModel'

interface Part { geometry: BufferGeometry; material: Material }
interface Template { scale: number; parts: Part[] }

type Asset = { scene: Object3D; animations: AnimationClip[] }
// Per loaded asset and aircraft (one GLB could serve two definitions). Held for the page's life:
// one entry per aircraft type, a few MB at most.
const templates = new WeakMap<Asset, Map<string, Template>>()

/** A fresh copy of `definition`'s flight model with its parts merged by material. */
export function buildMergedFlightModel(asset: Asset, definition: AircraftDefinition): Group {
  let byAircraft = templates.get(asset)
  if (!byAircraft) templates.set(asset, byAircraft = new Map())
  let template = byAircraft.get(definition.id)
  if (!template) byAircraft.set(definition.id, template = buildTemplate(asset, definition))
  const root = new Group()
  root.scale.setScalar(template.scale)
  for (const part of template.parts) {
    const mesh = new Mesh(part.geometry, part.material)
    mesh.matrixAutoUpdate = false
    root.add(mesh)
  }
  return root
}

function buildTemplate(asset: Asset, definition: AircraftDefinition): Template {
  const model = buildFlightModel(asset, definition)
  const meshes: Mesh[] = []
  model.traverseVisible(object => { if (object instanceof Mesh && !Array.isArray(object.material)) meshes.push(object) })
  return { scale: model.scale.x, parts: mergeByMaterial(model, meshes) }
}

/**
Bakes `model`'s visible meshes that do not move into one mesh per material, in place. `moving` are
the nodes a rig or animation writes: a mesh at or under one of them, a morphing or skinned mesh,
and a multi-material mesh stay as they are. Returns the merged geometries, which the caller owns.
Safe to call twice on one model (StrictMode): the second call finds nothing left to bake.
*/
export function mergeStaticParts(model: Object3D, moving: readonly Object3D[]): BufferGeometry[] {
  const keep = new Set(moving), meshes: Mesh[] = []
  const moves = (object: Object3D) => { for (let node: Object3D | null = object; node && node !== model; node = node.parent) if (keep.has(node)) return true; return false }
  model.traverseVisible(object => {
    if (!(object instanceof Mesh) || Array.isArray(object.material) || object.userData.merged || object.layers.mask === 0) return
    if (object.morphTargetInfluences?.length || 'isSkinnedMesh' in object || moves(object)) return
    meshes.push(object)
  })
  if (meshes.length < 2) return []
  const parts = mergeByMaterial(model, meshes)
  for (const mesh of meshes) mesh.layers.disableAll()
  for (const part of parts) {
    const mesh = new Mesh(part.geometry, part.material)
    mesh.matrixAutoUpdate = false; mesh.userData.merged = true
    model.add(mesh)
  }
  return parts.map(part => part.geometry)
}

/** `meshes` (all under `model`) baked into `model`'s frame, one geometry per material and attribute set. */
function mergeByMaterial(model: Object3D, meshes: readonly Mesh[]): Part[] {
  model.updateMatrixWorld(true)
  const toRoot = new Matrix4().copy(model.matrixWorld).invert()
  const groups = new Map<string, { material: Material; geometries: BufferGeometry[] }>()
  for (const object of meshes) {
    const material = object.material as Material
    const matrix = new Matrix4().multiplyMatrices(toRoot, object.matrixWorld)
    const geometry = flatCopy(object.geometry, matrix.determinant() < 0)
    geometry.applyMatrix4(matrix)
    const key = `${material.uuid}|${Object.keys(geometry.attributes).sort().join(',')}`
    const group = groups.get(key) ?? { material, geometries: [] as BufferGeometry[] }
    group.geometries.push(geometry)
    groups.set(key, group)
  }
  const parts: Part[] = []
  for (const { material, geometries } of groups.values()) {
    const merged = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries)
    if (geometries.length > 1) geometries.forEach(geometry => geometry.dispose())
    if (!merged) continue
    merged.computeBoundingSphere()
    parts.push({ geometry: merged, material })
  }
  return parts
}

/**
`geometry` with every attribute as plain floats (the GLBs are quantised and interleaved, which
merging cannot mix) and always indexed, so all parts merge alike. A mirrored part (`flip`) has its
triangles turned round: drawn alone, three.js flips its front face; baked, nothing would.
*/
function flatCopy(geometry: BufferGeometry, flip: boolean) {
  const copy = new BufferGeometry()
  for (const [name, attribute] of Object.entries(geometry.attributes)) copy.setAttribute(name, toFloat(attribute))
  const index = geometry.index ? Array.from(geometry.index.array) : Array.from({ length: geometry.attributes.position.count }, (_, i) => i)
  if (flip) for (let i = 0; i + 2 < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]]
  copy.setIndex(index)
  return copy
}
function toFloat(attribute: BufferAttribute | InterleavedBufferAttribute) {
  const { count, itemSize } = attribute, values = new Float32Array(count * itemSize)
  const read = [attribute.getX, attribute.getY, attribute.getZ, attribute.getW]
  // getX..getW denormalise and read through interleaving.
  for (let i = 0; i < count; i++) for (let c = 0; c < itemSize; c++) values[i * itemSize + c] = read[c].call(attribute, i)
  return new Float32BufferAttribute(values, itemSize)
}
