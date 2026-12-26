import {
  DynamicDrawUsage, Frustum, Group, InstancedMesh, Loader, LoadingManager, Matrix4, Mesh,
  MeshLambertMaterial, MeshStandardMaterial, TextureLoader, Vector2, Vector3, type IUniform,
  type BufferGeometry, type Camera, type Object3D, type Sphere, type Texture,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { outcrops, type Karst } from '../../content/maps/karsts'
import { letSunThrough } from '../weather/foliage'
import { adaptiveCrown, crownBudget, type Crown } from './crown'
import { offerRock, withdrawRocks } from './submergedKarsts'

/*
Andaman karsts (public/andaman, imported by scripts/prepare-andaman.mjs):
- overview.glb: every shape untextured, the far level and the source of the placements' bounds;
- detail/: LOD2 rock with its own baked normal and AO maps, plus a light canopy;
- lod1/: LOD1 rock with its own baked normal and AO maps, plus the Monsoon canopy the 3D crowns
  (crown.ts) are built from.
Both rock levels share the calcite colour and porosity (roughness) textures in textures/.
*/
const base = import.meta.env.BASE_URL + 'andaman/'
export const overviewUrl = base + 'overview.glb'
export const configureKarsts = (loader: GLTFLoader) => loader.setMeshoptDecoder(MeshoptDecoder)

// Every file refers to the same calcite, porosity and monsoon WebPs. Share the source even
// across simultaneous requests and the texture clones for KHR_texture_transform. Each shape's
// own normal and AO maps (<shape>_Normal.webp, _AO.webp) are used once and load directly.
class SharedImages extends Loader<Texture> {
  private images = new Map<string, Promise<Texture>>()
  private loader = new TextureLoader()
  override load(url: string, done: (texture: Texture) => void, _: unknown, fail?: (e: unknown) => void) {
    const key = new URL(url, document.baseURI).href
    if (/_(Normal|AO)\.webp$/.test(key)) {
      this.loader.loadAsync(key).then(done, fail)
      return
    }
    let image = this.images.get(key)
    if (!image) {
      image = this.loader.loadAsync(key).catch(error => { this.images.delete(key); throw error })
      this.images.set(key, image)
    }
    image.then(done, fail)
  }
  dispose() {
    for (const image of this.images.values()) image.then(t => t.dispose(), () => {})
    this.images.clear()
  }
}

type Level = 'overview' | 'detail' | 'lod1' | 'canopy'
type Part = Mesh<BufferGeometry, MeshStandardMaterial>
function parts(root: Object3D) {
  const result: Part[] = []
  root.updateWorldMatrix(true, true)
  root.traverse(child => { if (child instanceof Mesh) result.push(child as Part) })
  return result
}

function release(source: Part[]) {
  for (const { geometry, material } of source) {
    geometry.dispose()
    material.map?.dispose()
    material.normalMap?.dispose()
    material.aoMap?.dispose()
    material.roughnessMap?.dispose()
    if (material.metalnessMap !== material.roughnessMap) material.metalnessMap?.dispose()
    material.dispose()
  }
}

// The LOD1 canopy's cards become adaptive 3D crowns (crown.ts). The source vertex order is
// what the crowns are sculpted from, so the geometry is swapped once, before batching.
function createCrown(canopy: Part) {
  const crown = adaptiveCrown(canopy.geometry)
  canopy.geometry.dispose()
  canopy.geometry = crown.geometry
  return crown
}

// Keep diffuse canopy light continuous across intersecting two-sided cards and crowns.
function canopyShading(material: MeshLambertMaterial, refine: IUniform<Vector2>) {
  letSunThrough(material, refine, 'monsoon-canopy-v1', shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\n normal = normalize(vNormal + 0.32 * mat3(viewMatrix) * vec3(0., 1., 0.));')
  })
  if (material.map) material.map.anisotropy = 4
  return material
}

// One draw per visible model/material/level, independent of copy count.
// Keep the GLB child transform: it dequantizes the packed vertex positions.
// `refine`: for leaves.
function batch(group: Group, part: Part, level: Level, capacity: number, refine?: IUniform<Vector2>) {
  const m = part.material
  // Use matching cliff shading at both distances. The canopy is a separate
  // batch, so changing cliff detail never swaps or rescales a single tree.
  const lambert = level === 'overview' || level === 'canopy' ? new MeshLambertMaterial({
    color: m.color, map: m.map, vertexColors: true, alphaTest: m.alphaTest, side: m.side,
  }) : null
  if (lambert && refine) canopyShading(lambert, refine)
  const material = lambert ?? m
  const mesh = new InstancedMesh(part.geometry, material, capacity)
  mesh.name = level
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.frustumCulled = mesh.visible = false
  group.add(mesh)
  const last: Matrix4[] = [], transform = new Matrix4()
  let count = 0, dirty = false, first = true
  return {
    mesh,
    add(matrix: Matrix4) {
      if (last[count] !== matrix) {
        last[count] = matrix
        mesh.setMatrixAt(count, transform.multiplyMatrices(matrix,part.matrixWorld))
        dirty = true
      }
      count++
    },
    flush() {
      // Submit an unused prefetched mesh once with zero instances. Three
      // uploads its buffers and prepares its shader without drawing triangles.
      mesh.visible = count > 0 || (first && level !== 'overview')
      first = false
      mesh.count = count
      if (dirty) mesh.instanceMatrix.needsUpdate = true
      dirty = false
      count = 0
    },
    dispose() {
      group.remove(mesh)
      mesh.dispose()
      if (material !== m) material.dispose()
      // The overview belongs to the shared useLoader cache.
      if (level !== 'overview') release([part])
    },
  }
}

type Batch = ReturnType<typeof batch>
interface Shape {
  name: string
  capacity: number
  far: Batch
  mid?: Batch
  near?: Batch
  /** The detail file's light canopy until LOD1 arrives, then the LOD1 canopy for both rock levels. */
  canopy?: Batch
  crown?: Crown
  priority: number
  loading: boolean
  retryAt: number
}

// Fractions of the viewport height. Only the slot and tiny-object budgets
// change with quality. A resize alone never moves the LOD boundaries.
const lod1Height = .18, lod2Height = .08
const normalBudget = { minHeight: .002, detailSlots: 12, nearSlots: 2, crowns: crownBudget }
const lowBudget = { minHeight: .006, detailSlots: 6, nearSlots: 1, crowns: 4500 }
const foliageMargin = 1.12

// Bound the projected diameter by both the sphere and the oriented box.
// Seen end-on, the long walls behind Moon Gate would otherwise take both
// close slots based on their length along the flight path.
function screenHeight(item: { sphere: Sphere, half: Vector3, placement: Karst }, eye: Vector3, focal: number) {
  const { sphere, half, placement } = item
  const dx = sphere.center.x-eye.x, dy = sphere.center.y-eye.y, dz = sphere.center.z-eye.z
  const distanceSq = Math.max(1,dx*dx+dy*dy+dz*dz)
  const radiusSq = sphere.radius*sphere.radius
  // Within the bounds use proximity to rank the walls on either side.
  if (distanceSq <= radiusSq) return focal*Math.sqrt(radiusSq/distanceSq)
  // Project box corners onto the plane perpendicular to the line of sight.
  // The longest projected diagonal has the smallest absolute depth component.
  const x = Math.abs(dx*placement.c-dz*placement.s)*half.x
  const y = Math.abs(dy)*half.y
  const z = Math.abs(dx*placement.s+dz*placement.c)*half.z
  const depth = 2*Math.max(x,y,z)-x-y-z
  const projectedSq = Math.max(0,half.lengthSq()-depth*depth/distanceSq)
  // Account for perspective close to the box and cap at the sphere estimate.
  return focal*Math.sqrt(Math.min(radiusSq/distanceSq, projectedSq/(distanceSq-radiusSq)))
}

/** `refine`: FlightWeather's `uRefine`. */
export function limestoneLayer(overview: Group, invalidate: () => void, refine: IUniform<Vector2> = { value: new Vector2() }) {
  const group = new Group(), images = new SharedImages()
  const manager = new LoadingManager().addHandler(/\.webp$/i, images)
  const loader = configureKarsts(new GLTFLoader(manager))
  const shapes: Shape[] = []
  const scale = new Vector3()
  // Rocks lent to the underwater view (submergedKarsts.ts), taken back on dispose.
  const offered: Part[] = []
  const instances = overview.children.flatMap(root => {
    const placements = outcrops.filter(p => p.asset === root.name)
    const [part] = parts(root)
    offerRock(root.name, part, 0)
    offered.push(part)
    part.geometry.computeBoundingSphere()
    const bounds = part.geometry.boundingSphere!.clone().applyMatrix4(part.matrixWorld)
    bounds.radius *= foliageMargin
    part.geometry.computeBoundingBox()
    const halfSize = part.geometry.boundingBox!.clone().applyMatrix4(part.matrixWorld)
      .getSize(new Vector3()).multiplyScalar(.5*foliageMargin)
    const shape: Shape = {
      name: root.name, capacity: placements.length, priority: 0, loading: false, retryAt: 0,
      far: batch(group, part, 'overview', placements.length),
    }
    shapes.push(shape)
    return placements.map(p => {
      const matrix = new Matrix4().makeRotationY(p.yaw).scale(scale.setScalar(p.scale)).setPosition(p.x,0,p.z)
      const sphere = bounds.clone().applyMatrix4(matrix)
      const half = halfSize.clone().multiplyScalar(p.scale)
      return { matrix, sphere, half, placement: p, shape, active: shape.far, coverage: 0, rank: 0, hidden: 0 }
    })
  })
  const frustum = new Frustum(), viewProjection = new Matrix4(), transform = new Matrix4()
  const previous = new Vector3(), ahead = new Vector3(), motion = new Vector3()
  const candidates: typeof instances = []
  let disposed = false, loading = 0, ready = 0, hasPrevious = false

  async function stream(shape: Shape) {
    loading++
    shape.loading = true
    const level = shape.mid ? 'lod1' : 'detail'
    try {
      const gltf = await loader.loadAsync(base + level + '/' + shape.name + '.glb')
      const source = parts(gltf.scene)
      if (disposed) return release(source)
      const [rock, canopy] = source
      const m = rock?.material
      if (!m?.map || !m.normalMap || !m.aoMap || !m.roughnessMap || !canopy?.material.map) {
        release(source)
        throw new Error('Missing Andaman textures')
      }
      offerRock(shape.name, rock, level === 'detail' ? 1 : 2)
      offered.push(rock)
      if (level === 'detail') {
        shape.mid = batch(group, rock, level, shape.capacity)
        shape.canopy = batch(group, canopy, 'canopy', shape.capacity, refine)
      } else {
        shape.near = batch(group, rock, level, shape.capacity)
        // From now on both rock levels share the LOD1 canopy, so changing cliff detail never
        // swaps a tree. Its crowns turn into 3D bushes close up.
        const crown = createCrown(canopy)
        shape.canopy?.dispose()
        shape.canopy = batch(group, canopy, 'canopy', shape.capacity, refine)
        shape.crown = crown
        ready++
      }
    } catch (error) {
      shape.retryAt = performance.now() + 5000
      if (!disposed) console.warn('Karst detail unavailable', shape.name, error)
    } finally {
      loading--
      shape.loading = false
      if (!disposed) invalidate()
    }
  }

  // The complete library is only 22 shapes. Warm it in priority order, even
  // at the flight menu, and keep it until map exit. A fast turn or a second
  // lap then needs no further network requests, decoding or texture creation.
  function prefetch() {
    const now = performance.now()
    while (loading < 2) {
      let next: Shape | undefined
      for (const shape of shapes) {
        if (shape.near || shape.loading || shape.retryAt > now) continue
        if (!next || shape.priority > next.priority) next = shape
      }
      if (!next) break
      void stream(next)
    }
  }

  /** `height`: the viewport height in pixels, for the crowns' on-screen size. */
  function update(camera: Camera, low: boolean, dt = 1/60, height = 1080) {
    const budget = low ? lowBudget : normalBudget
    camera.updateWorldMatrix(true, false)
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    const focal = camera.projectionMatrix.elements[5]
    const warming = ready < shapes.length && loading < 2
    // Project two seconds of actual camera travel, including banked turns
    // and free look. Ignore discontinuities on restart and resume.
    if (hasPrevious && dt > 0 && dt < .25) {
      motion.subVectors(camera.position,previous).multiplyScalar(2/dt).clampLength(0,1200)
    } else motion.setScalar(0)
    previous.copy(camera.position)
    hasPrevious = true
    ahead.copy(camera.position).add(motion)
    if (warming) for (const shape of shapes) shape.priority = 0
    candidates.length = 0
    for (const item of instances) {
      const { sphere, shape } = item
      const visible = frustum.intersectsSphere(sphere)
      item.coverage = visible ? screenHeight(item,camera.position,focal) : 0
      if (warming && !shape.near) {
        const future = screenHeight(item,ahead,focal)
        const demand = Math.max(item.coverage, future*(visible ? .9 : .55))
        shape.priority = Math.max(shape.priority, demand/(shape.mid ? lod1Height : lod2Height))
      }
      if (item.coverage < budget.minHeight) {
        item.hidden += dt
        if (item.hidden > .35) item.active = shape.far
        continue
      }
      item.hidden = 0
      const held = item.active !== shape.far
      if (shape.mid && item.coverage >= lod2Height*(held ? .68 : 1)) {
        // Apply hysteresis to slot competition too. Raw size ranking alone
        // makes equally sized neighbours trade places every frame.
        item.rank = item.coverage * (item.active === shape.near ? 1.55 : held ? 1.22 : 1)
        candidates.push(item)
      } else {
        item.active = shape.far
        shape.far.add(item.matrix)
      }
    }
    if (warming) prefetch()
    candidates.sort((a,b) => b.rank-a.rank)
    let closeSlots = budget.nearSlots
    for (let i = 0; i < candidates.length; i++) {
      const item = candidates[i], { shape, matrix } = item
      if (i >= budget.detailSlots) item.active = shape.far
      else {
        const threshold = lod1Height*(item.active === shape.near ? .68 : 1)
        if (shape.near && closeSlots && item.coverage >= threshold) {
          item.active = shape.near
          closeSlots--
        } else item.active = shape.mid!
        shape.canopy!.add(matrix)
      }
      item.active.add(matrix)
    }
    for (const shape of shapes) {
      shape.far.flush()
      shape.mid?.flush()
      shape.near?.flush()
      shape.canopy?.flush()
    }
    growCrowns(camera, height, budget.crowns)
  }

  // One budget across every canopy drawn, nearest island first.
  const crowned: { crown: Crown, mesh: InstancedMesh, range: number }[] = []
  const at = new Vector3()
  function growCrowns(camera: Camera, height: number, budget: number) {
    crowned.length = 0
    for (const { crown, canopy } of shapes) {
      if (!crown || !canopy) continue
      const mesh = canopy.mesh
      let range = Infinity
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, transform)
        range = Math.min(range, at.setFromMatrixPosition(transform).distanceToSquared(camera.position))
      }
      crowned.push({ crown, mesh, range })
    }
    crowned.sort((a, b) => a.range - b.range)
    let used = 0
    for (const { crown, mesh } of crowned) used += crown.update(mesh, camera, height, Math.max(0, budget - used))
    return used
  }
  return { group, update, dispose() {
    disposed = true
    withdrawRocks(offered)
    for (const shape of shapes) {
      shape.far.dispose()
      shape.mid?.dispose()
      shape.near?.dispose()
      shape.canopy?.dispose()
    }
    images.dispose()
  } }
}
