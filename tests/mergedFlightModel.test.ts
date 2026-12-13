import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { Box3, Mesh, Triangle, Vector3, type AnimationClip, type Object3D } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { aircraft } from '../src/content/aircraft'
import { buildFlightModel } from '../src/render/aircraft/flightModel'
import { buildMergedFlightModel, mergeStaticParts } from '../src/render/aircraft/mergedFlightModel'
import { createFlightRig } from '../src/render/aircraft/flightRig'
import { bayDoorNodes } from '../src/render/aircraft/bayDoors'
import { createLandingGear, gearNodes } from '../src/render/aircraft/landingGear'
import { gearClearance } from '../src/game/arcadeCore/landing'

// The GLBs without textures (node has no image decoder); materials are kept, they decide the merge.
const assets = new Map<string, { scene: Object3D; animations: AnimationClip[] }>()
beforeAll(async () => {
  vi.stubGlobal('ProgressEvent', class {})
  for (const entry of aircraft) {
    const bytes = readFileSync(new URL(`../public/assets/aircraft/${entry.modelFile}`, import.meta.url))
    const length = bytes.readUInt32LE(12), doc = JSON.parse(bytes.subarray(20, 20 + length).toString())
    delete doc.images; delete doc.textures
    for (const material of doc.materials ?? []) {
      const pbr = material.pbrMetallicRoughness ?? {}
      delete pbr.baseColorTexture; delete pbr.metallicRoughnessTexture
      delete material.normalTexture; delete material.occlusionTexture; delete material.emissiveTexture
    }
    doc.buffers[0].uri = `data:application/octet-stream;base64,${bytes.subarray(28 + length).toString('base64')}`
    assets.set(entry.id, await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(JSON.stringify(doc), ''))
  }
}, 60000)

function visibleMeshes(root: Object3D) {
  const meshes: Mesh[] = []
  root.updateMatrixWorld(true)
  root.traverseVisible(object => { if (object instanceof Mesh) meshes.push(object) })
  return meshes
}
/** Share of triangles whose winding agrees with their vertex normals: a mirrored part baked the wrong way round lowers it. */
function facingShare(root: Object3D) {
  let agree = 0, total = 0
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), face = new Vector3(), normal = new Vector3(), n = new Vector3()
  for (const mesh of visibleMeshes(root)) {
    const { position, normal: normals } = mesh.geometry.attributes, index = mesh.geometry.index
    if (!normals) continue
    const flip = mesh.matrixWorld.determinant() < 0 ? -1 : 1
    const count = index ? index.count : position.count
    for (let i = 0; i < count; i += 3 * 7) {
      const [i0, i1, i2] = [0, 1, 2].map(k => index ? index.getX(i + k) : i + k)
      a.fromBufferAttribute(position, i0).applyMatrix4(mesh.matrixWorld)
      b.fromBufferAttribute(position, i1).applyMatrix4(mesh.matrixWorld)
      c.fromBufferAttribute(position, i2).applyMatrix4(mesh.matrixWorld)
      new Triangle(a, b, c).getNormal(face).multiplyScalar(flip)
      normal.set(0, 0, 0)
      for (const k of [i0, i1, i2]) normal.add(n.fromBufferAttribute(normals, k))
      normal.transformDirection(mesh.matrixWorld)
      if (face.lengthSq() === 0) continue
      total++; if (face.dot(normal) > 0) agree++
    }
  }
  return agree / total
}

describe('merged flight model (bots, drone, wrecks)', () => {
  for (const entry of aircraft) {
    it(`${entry.id}: same shape in a handful of meshes`, () => {
      const asset = assets.get(entry.id)!
      const original = buildFlightModel(asset, entry), merged = buildMergedFlightModel(asset, entry)
      const before = visibleMeshes(original), after = visibleMeshes(merged)
      const materials = new Set(before.map(mesh => mesh.material))
      expect(after.length).toBeLessThanOrEqual(materials.size * 2)
      expect(after.reduce((sum, mesh) => sum + mesh.geometry.attributes.position.count, 0))
        .toBe(before.reduce((sum, mesh) => sum + mesh.geometry.attributes.position.count, 0))
      // What is drawn: the Su-57's down gear set stays in the original, hidden (landingGear.ts).
      const box = (root: Object3D) => { root.updateMatrixWorld(true); const bounds = new Box3(); root.traverseVisible(object => { if (object instanceof Mesh) bounds.expandByObject(object) }); return bounds }
      const [from, to] = [box(original), box(merged)]
      expect(to.min.distanceTo(from.min)).toBeLessThan(1e-3)
      expect(to.max.distanceTo(from.max)).toBeLessThan(1e-3)
      expect(facingShare(merged)).toBeCloseTo(facingShare(original), 2)
    })
  }
  it('copies share one merged geometry', () => {
    const entry = aircraft[0], asset = assets.get(entry.id)!
    const one = visibleMeshes(buildMergedFlightModel(asset, entry)), two = visibleMeshes(buildMergedFlightModel(asset, entry))
    expect(two.map(mesh => mesh.geometry)).toEqual(one.map(mesh => mesh.geometry))
  })

  for (const entry of aircraft) it(`${entry.id}: the player's jet keeps its moving parts and merges the rest`, () => {
    const asset = assets.get(entry.id)!, model = buildFlightModel(asset, entry)
    const drawn = () => { const meshes: Mesh[] = []; model.traverseVisible(object => { if (object instanceof Mesh && object.layers.mask !== 0) meshes.push(object) }); return meshes }
    const vertices = (meshes: Mesh[]) => meshes.reduce((sum, mesh) => sum + mesh.geometry.attributes.position.count, 0)
    const rig = createFlightRig(model, entry.id), moving = [...rig.moving, ...bayDoorNodes(model, asset.animations, entry.id)]
    expect(rig.moving.length).toBeGreaterThan(0)
    if (entry.presentationId === 'f22') expect(bayDoorNodes(model, asset.animations, entry.id).length).toBeGreaterThan(0)
    const before = drawn()
    const under = (mesh: Mesh) => { for (let node: Object3D | null = mesh; node && node !== model; node = node.parent) if (moving.includes(node)) return true; return false }
    const movingMeshes = before.filter(under)
    expect(movingMeshes.length).toBeGreaterThan(0)
    mergeStaticParts(model, moving)
    const after = drawn()
    expect(after.length).toBeLessThan(before.length)
    expect(vertices(after)).toBe(vertices(before))
    // Every moving part is still drawn as itself, so the rig and the bay doors still move what is seen.
    for (const mesh of movingMeshes) expect(after).toContain(mesh)
    // A second call (StrictMode) finds nothing left to merge.
    expect(mergeStaticParts(model, moving)).toEqual([])
    expect(drawn().length).toBe(after.length)
  })

  for (const entry of aircraft) it(`${entry.id}: the landing gear stays unmerged, lowers to the clearance the simulation lands on`, () => {
    const asset = assets.get(entry.id)!, model = buildFlightModel(asset, entry)
    const lowest = () => { model.updateMatrixWorld(true); const bounds = new Box3(); model.traverseVisible(object => { if (object instanceof Mesh && object.layers.mask !== 0) bounds.expandByObject(object) }); return bounds.min.y }
    const stowed = lowest()
    const rig = createFlightRig(model, entry.id)
    mergeStaticParts(model, [...rig.moving, ...bayDoorNodes(model, asset.animations, entry.id), ...gearNodes(model, asset.animations, entry.id)])
    const gear = createLandingGear(model, asset.animations, entry.id)!
    expect(gear).not.toBeNull()
    expect(lowest()).toBeCloseTo(stowed, 3)
    gear.update(1)
    // Model frame = world metres (the flight model is already at flight scale).
    expect(-lowest()).toBeCloseTo(gearClearance(entry.id).wheels, 1)
    expect(-stowed).toBeCloseTo(gearClearance(entry.id).belly, 1)
    gear.update(0)
    expect(lowest()).toBeCloseTo(stowed, 3)
  })
})
