import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, IcosahedronGeometry, InstancedMesh, MathUtils, Matrix4,
  MeshStandardMaterial, Quaternion, Vector3,
} from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { bedHeight } from '../../game/flight/seabed'
import { randomStream } from '../vfx/effects'
import type { WaterImpact } from './impact'

// Rocks and weed on the bed around a wreck. Everything is instanced and placed once per splash, in the
// same place for the same splash. Daylight only: the volume pass (underwater.ts) adds the water.

type Random = ReturnType<typeof randomStream>
const up = new Vector3(0, 1, 0)

/** Push each vertex in or out. Welded positions move together, so the shape stays closed. */
function lumpy(source: BufferGeometry, amount: number, scale: number, seed: number) {
  source.deleteAttribute('normal')
  source.deleteAttribute('uv')
  const geometry = mergeVertices(source)
  const p = geometry.attributes.position, v = new Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const { x, y, z } = v
    const n = Math.sin(x * scale + seed) * Math.sin(y * scale * 1.3 + 2 * seed) * Math.sin(z * scale * .9 - seed)
      + .5 * Math.sin(x * scale * 2.7 + z * 2.1) * Math.sin(y * scale * 2.3 - seed)
    v.multiplyScalar(1 + amount * n)
    p.setXYZ(i, v.x, v.y, v.z)
  }
  geometry.computeVertexNormals()
  return geometry
}
function rock(seed: number) {
  const g = lumpy(new IcosahedronGeometry(1, 3), .2, 2.1, seed)
  g.scale(1, .62, 1)
  return g
}
/** Eight curved blades. `sway` grows towards the tips. */
function grass(random: Random) {
  const position: number[] = [], normal: number[] = [], sway: number[] = [], index: number[] = []
  for (let b = 0; b < 8; b++) {
    const a = random.between(0, Math.PI * 2), r = random.between(0, .3), h = random.between(.55, 1), lean = random.between(.1, .4)
    const cx = Math.cos(a), cz = Math.sin(a), width = .035, first = position.length / 3
    for (let i = 0; i <= 3; i++) {
      const t = i / 3, w = width * (1 - .85 * t * t), out = r + lean * t * t
      for (const side of [-1, 1]) {
        position.push(cx * out - cz * w * side, h * t, cz * out + cx * w * side)
        // Lit from above like the bed, so a meadow does not flicker with each blade's facing.
        normal.push(cx * .35, .93, cz * .35)
        sway.push(t * t)
      }
      if (i < 3) index.push(first + 2 * i, first + 2 * i + 1, first + 2 * i + 2, first + 2 * i + 1, first + 2 * i + 3, first + 2 * i + 2)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(position, 3))
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  g.setAttribute('sway', new Float32BufferAttribute(sway, 1))
  g.setIndex(index)
  return g
}
export function createReef(clock: { value: number }) {
  const group = new Group()
  group.name = 'Reef'
  const shape = randomStream(97)
  const stone = new MeshStandardMaterial({ roughness: 1, flatShading: false })
  const blade = new MeshStandardMaterial({ roughness: .9, side: DoubleSide })
  blade.onBeforeCompile = shader => {
    shader.uniforms.clock = clock
    shader.vertexShader = 'attribute float sway;\nuniform float clock;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec2 root=instanceMatrix[3].xz;
      transformed.xz+=sway*(.17*sin(clock*1.15+root*.31)+.05*sin(clock*2.7+root.yx*1.3)+vec2(.12,.05));`)
  }
  blade.customProgramCacheKey = () => 'reef-grass-v1'
  const make = (geometry: BufferGeometry, material: MeshStandardMaterial, capacity: number) => {
    const mesh = new InstancedMesh(geometry, material, capacity)
    mesh.count = 0
    mesh.frustumCulled = false
    // Create the colour buffer now, so the first splash does not compile a second program.
    mesh.setColorAt(0, new Color(1, 1, 1))
    group.add(mesh)
    return mesh
  }
  const rocks = [1.3, 4.1].map(seed => make(rock(seed), stone, 70))
  const weed = make(grass(shape), blade, 900)
  const matrix = new Matrix4(), turn = new Quaternion(), tilt = new Quaternion(), at = new Vector3(), size = new Vector3(), color = new Color()
  const normal = new Vector3()
  let last: WaterImpact | undefined, detail = -1
  function put(mesh: InstancedMesh, x: number, y: number, z: number, yaw: number, scale: Vector3, lean: Quaternion | null, tint: Color) {
    if (mesh.count >= mesh.instanceMatrix.count) return
    turn.setFromAxisAngle(up, yaw)
    if (lean) turn.premultiply(lean)
    mesh.setMatrixAt(mesh.count, matrix.compose(at.set(x, y, z), turn, scale))
    mesh.setColorAt(mesh.count, tint)
    mesh.count++
  }
  function place(hit: WaterImpact, share: number) {
    const random = randomStream(1 + Math.abs(Math.round(hit.end.x * 7 + hit.end.z * 13)) % 9973)
    const { terrain, end } = hit
    const all = [...rocks, weed]
    for (const mesh of all) mesh.count = 0
    const ground = (x: number, z: number) => bedHeight(terrain, end.x + x, end.z + z)
    // Water this deep hides nothing under a keel. In the shallows keep the dressing small.
    const room = MathUtils.clamp(hit.depth / 14, .15, 1)
    const settle = (x: number, z: number) => {
      const y = ground(x, z)
      normal.set(y - ground(x + 1, z), 1, y - ground(x, z + 1)).normalize()
      return { y, lean: tilt.setFromUnitVectors(up, normal) }
    }
    const spot = (radius: number) => {
      // Even over the disc, but clear of the ground the wreck is heading for.
      const r = Math.sqrt(random.between(.012, 1)) * radius, a = random.between(0, Math.PI * 2)
      return { x: r * Math.cos(a), z: r * Math.sin(a) }
    }
    const clusters = Array.from({ length: Math.round(26 * share) }, () => spot(62))
    for (const c of clusters) {
      const wild = random.between(.5, 1)
      for (let i = 0, n = 2 + Math.floor(3 * random.next()); i < n; i++) {
        const spread = i ? 3.4 : 0
        const x = c.x + random.between(-spread, spread), z = c.z + random.between(-spread, spread)
        const { y, lean } = settle(x, z)
        if (y > -1.2) continue
        const s = (i ? random.between(.25, .8) : random.between(.9, 1.9)) * wild * room
        const shade = random.between(.7, 1.1)
        put(rocks[i % 2], x, y + .12 * s, z, random.between(0, 6.28), size.set(s * random.between(.8, 1.35), s * random.between(.7, 1.1), s), lean,
          color.setRGB(.19 * shade, .2 * shade, .17 * shade))
      }
    }
    const meadows = Array.from({ length: Math.round(17 * share) }, () => spot(52))
    for (const m of meadows) for (let i = 0; i < 52; i++) {
      const a = random.between(0, 6.28), r = 5.2 * Math.sqrt(random.next())
      const x = m.x + r * Math.cos(a) * 1.4, z = m.z + r * Math.sin(a), y = ground(x, z)
      if (y > -1.6) continue
      const s = random.between(.6, 1.25) * 1.5 * room, shade = random.between(.7, 1.15)
      put(weed, x, y - .04, z, a * 3, size.set(1.35 * s, s, 1.35 * s), null,
        color.setRGB(.14 * shade, .19 * shade, .06 * shade))
    }
    for (const mesh of all) {
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      // `count` only limits drawing. Without this an empty mesh still costs a draw call.
      mesh.visible = mesh.count > 0
    }
  }
  return {
    group,
    update(hit: WaterImpact, share: number) {
      if (last === hit && detail === share) return
      last = hit
      detail = share
      place(hit, share)
    },
    dispose() {
      for (const mesh of [...rocks, weed]) { mesh.geometry.dispose(); mesh.dispose() }
      for (const material of [stone, blade]) material.dispose()
    },
  }
}
