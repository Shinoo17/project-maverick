import {
  BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, Euler, Float32BufferAttribute, Group, IcosahedronGeometry,
  InstancedMesh, MathUtils, Matrix4, MeshStandardMaterial, Quaternion, Vector3,
} from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { bedHeight } from '../../game/flight/seabed'
import { randomStream } from '../vfx/effects'
import type { WaterImpact } from './impact'

// Dressing for the bed around a wreck. Everything is instanced and placed once per splash, in the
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
function brain() {
  const g = lumpy(new IcosahedronGeometry(1, 4), .035, 11, 1.7)
  g.scale(1, .74, 1)
  return g
}
/** A clump of forked, tapering fingers. */
function staghorn(random: Random) {
  const parts: BufferGeometry[] = [], turn = new Quaternion(), m = new Matrix4()
  const finger = (base: Vector3, dir: Vector3, length: number, width: number) => {
    const g = new CylinderGeometry(width * .5, width, length, 5, 1).translate(0, length / 2, 0)
    g.applyMatrix4(m.makeRotationFromQuaternion(turn.setFromUnitVectors(up, dir)).setPosition(base))
    parts.push(g)
    return base.clone().addScaledVector(dir, length * .93)
  }
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, lean = random.between(.15, .95)
    const dir = new Vector3(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize()
    const tip = finger(new Vector3(Math.cos(a) * .12, -.1, Math.sin(a) * .12), dir, random.between(.5, .85), .1)
    for (let j = 0; j < 2; j++) finger(tip, dir.clone().add(random.scatter(.3, .6)).setY(Math.abs(dir.y)).normalize(), random.between(.25, .5), .06)
  }
  return mergeGeometries(parts)!
}
/** A shallow, ragged dish on a stem. */
function table() {
  const dish = new CylinderGeometry(1, .22, .22, 22, 3).translate(0, .62, 0)
  const p = dish.attributes.position
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i)), r = 1 + .1 * Math.sin(5 * a) + .06 * Math.sin(11 * a + 1)
    p.setXYZ(i, p.getX(i) * r, p.getY(i), p.getZ(i) * r)
  }
  dish.computeVertexNormals()
  return mergeGeometries([dish, new CylinderGeometry(.2, .3, .7, 8, 3).translate(0, .25, 0)])!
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
/** Nose towards +x, one metre long. */
function fish() {
  const front = new ConeGeometry(.17, .38, 7).rotateZ(-Math.PI / 2).translate(.31, 0, 0)
  const back = new ConeGeometry(.17, .56, 7).rotateZ(Math.PI / 2).translate(-.16, 0, 0)
  const tail = new ConeGeometry(.17, .24, 4).rotateZ(-Math.PI / 2).translate(-.5, 0, 0)
  const g = mergeGeometries([front, back, tail])!
  g.scale(1, 1, .42)
  return g
}

const school = 60

export function createReef(clock: { value: number }) {
  const group = new Group()
  group.name = 'Reef'
  const shape = randomStream(97)
  const stone = new MeshStandardMaterial({ roughness: 1, flatShading: false })
  const coral = new MeshStandardMaterial({ roughness: .95, side: DoubleSide })
  const blade = new MeshStandardMaterial({ roughness: .9, side: DoubleSide })
  blade.onBeforeCompile = shader => {
    shader.uniforms.clock = clock
    shader.vertexShader = 'attribute float sway;\nuniform float clock;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec2 root=instanceMatrix[3].xz;
      transformed.xz+=sway*(.17*sin(clock*1.15+root*.31)+.05*sin(clock*2.7+root.yx*1.3)+vec2(.12,.05));`)
  }
  blade.customProgramCacheKey = () => 'reef-grass-v1'
  const scales = new MeshStandardMaterial({ roughness: .5, metalness: .1, emissive: 0x1c2a30 })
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
  const heads = make(brain(), coral, 60)
  const branches = make(staghorn(shape), coral, 90)
  const plates = make(table(), coral, 40)
  const weed = make(grass(shape), blade, 900)
  const shoal = make(fish(), scales, school)
  const fishes = Array.from({ length: school }, () => ({
    a: shape.between(0, 6.28), r: shape.between(-1, 1), y: shape.between(-1, 1), size: shape.between(.5, .85), speed: shape.between(.92, 1.08),
  }))

  const matrix = new Matrix4(), turn = new Quaternion(), tilt = new Quaternion(), at = new Vector3(), size = new Vector3(), color = new Color()
  const normal = new Vector3(), euler = new Euler()
  let last: WaterImpact | undefined, detail = -1
  const centre = new Vector3()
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
    const { terrain, end } = hit, tropical = !!terrain.islands
    const all = [...rocks, heads, branches, plates, weed]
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
          tropical ? color.setRGB(.29 * shade, .27 * shade, .21 * shade) : color.setRGB(.19 * shade, .2 * shade, .17 * shade))
      }
      if (!tropical) continue
      for (let i = 0; i < 6; i++) {
        const x = c.x + random.between(-4, 4), z = c.z + random.between(-4, 4), { y, lean } = settle(x, z)
        if (y > -1.4) continue
        const pick = random.next(), hue = random.next(), s = random.between(.55, 1.25) * room
        // Pale, dusty corals. The water takes the red out of them long before the eye does.
        color.setHSL(hue < .55 ? random.between(.07, .14) : hue < .8 ? random.between(.02, .05) : random.between(.16, .24), random.between(.2, .45), random.between(.3, .5))
        if (pick < .34) put(heads, x, y + .2 * s, z, hue * 6.28, size.set(s, s * random.between(.7, 1), s), lean, color)
        else if (pick < .78) put(branches, x, y, z, hue * 6.28, size.setScalar(s * 1.25), lean, color)
        else put(plates, x, y, z, hue * 6.28, size.set(s * 1.3, s, s * 1.3), lean, color)
      }
    }
    const meadows = Array.from({ length: Math.round(17 * share) }, () => spot(52))
    for (const m of meadows) for (let i = 0; i < 52; i++) {
      const a = random.between(0, 6.28), r = 5.2 * Math.sqrt(random.next())
      const x = m.x + r * Math.cos(a) * 1.4, z = m.z + r * Math.sin(a), y = ground(x, z)
      if (y > -1.6) continue
      const s = random.between(.6, 1.25) * (tropical ? .85 : 1.5) * room, shade = random.between(.7, 1.15)
      put(weed, x, y - .04, z, a * 3, size.set(1.35 * s, s, 1.35 * s), null,
        tropical ? color.setRGB(.13 * shade, .23 * shade, .075 * shade) : color.setRGB(.14 * shade, .19 * shade, .06 * shade))
    }
    for (const mesh of all) {
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      // `count` only limits drawing. Without this an empty mesh still costs a draw call.
      mesh.visible = mesh.count > 0
    }
    // The shoal circles at half depth. The wreck comes down through the open middle of it.
    shoal.visible = hit.deep && tropical
    centre.copy(hit.forward).multiplyScalar(5).addScaledVector(hit.side, -3 * hit.bank)
    centre.y = -Math.min(.4 * hit.depth, 8)
    for (let i = 0; i < school; i++) shoal.setColorAt(i, color.setRGB(.62, .68, .7).multiplyScalar(.7 + .5 * fishes[i].size))
    shoal.count = school
    if (shoal.instanceColor) shoal.instanceColor.needsUpdate = true
  }
  return {
    group,
    update(hit: WaterImpact, share: number) {
      if (last !== hit || detail !== share) {
        last = hit
        detail = share
        place(hit, share)
      }
      if (!shoal.visible) return
      const now = clock.value
      for (let i = 0; i < school; i++) {
        const f = fishes[i]
        // They bunch and turn together, each a little ahead or behind.
        const a = -.14 * f.speed * now + .55 * f.a / 6.28 * 2 + .12 * Math.sin(now * .7 + f.a), r = 11 + 2.6 * f.r + .5 * Math.sin(now * .9 + f.a * 3)
        at.set(centre.x + r * Math.cos(a), centre.y + 1.5 * f.y + .35 * Math.sin(now * .8 + f.a * 2), centre.z + r * Math.sin(a) * .8)
        const yaw = Math.PI / 2 + a - Math.PI + .16 * Math.sin(now * 11 * f.speed + f.a * 5)
        euler.set(0, -yaw, .1 * Math.sin(now * .8 + f.a * 2))
        shoal.setMatrixAt(i, matrix.compose(at, turn.setFromEuler(euler), size.setScalar(f.size)))
      }
      shoal.instanceMatrix.needsUpdate = true
    },
    dispose() {
      for (const mesh of [...rocks, heads, branches, plates, weed, shoal]) { mesh.geometry.dispose(); mesh.dispose() }
      for (const material of [stone, coral, blade, scales]) material.dispose()
    },
  }
}
