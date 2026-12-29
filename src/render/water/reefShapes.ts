import {
  BufferGeometry, Color, CylinderGeometry, Euler, Float32BufferAttribute, IcosahedronGeometry, Matrix4, Quaternion, SphereGeometry, Vector3,
} from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import type { randomStream } from '../vfx/effects'

// What grows and swims on the bed, built in code after example/water-pro-max. One metre high or wide;
// the scatter scales it (reef.ts). Vertex colour is shading only: the hue comes per instance.

type Random = ReturnType<typeof randomStream>
const up = new Vector3(0, 1, 0)

class Parts {
  private readonly list: BufferGeometry[] = []
  add(source: BufferGeometry, shade: number | null, place?: Matrix4) {
    const g = source.index ? source.toNonIndexed() : source.clone()
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name)
    if (place) g.applyMatrix4(place)
    if (shade !== null) g.setAttribute('color', new Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(shade), 3))
    this.list.push(g)
    source.dispose()
    return this
  }
  /** An open tube: its ends are inside its neighbours. */
  tube(a: Vector3, b: Vector3, r: number, tip: number, sides: number, shade: number) {
    const along = b.clone().sub(a), long = along.length()
    return this.add(new CylinderGeometry(tip, r, long, sides, 1, true), shade,
      new Matrix4().compose(a.clone().add(b).multiplyScalar(.5), new Quaternion().setFromUnitVectors(up, along.divideScalar(long)), new Vector3(1, 1, 1)))
  }
  done() {
    const merged = mergeVertices(mergeGeometries(this.list)!)
    this.list.forEach(g => g.dispose())
    return merged
  }
}

/** Pushes every point in or out. Welded positions move together, so the shape stays closed. */
function shaped(source: BufferGeometry, move: (v: Vector3) => number | void) {
  source.deleteAttribute('normal'); source.deleteAttribute('uv')
  const g = mergeVertices(source), p = g.attributes.position, v = new Vector3(), color: number[] = []
  for (let i = 0; i < p.count; i++) {
    const shade = move(v.fromBufferAttribute(p, i)) ?? 1
    p.setXYZ(i, v.x, v.y, v.z)
    color.push(shade, shade, shade)
  }
  g.setAttribute('color', new Float32BufferAttribute(color, 3))
  g.computeVertexNormals()
  return g
}

/** Broken in flat steps, darker in the cracks. */
export const rock = (seed: number) => shaped(new IcosahedronGeometry(1, 5), v => {
  const n = Math.sin(v.x * 2.1 + seed) * Math.sin(v.y * 2.7 + 2 * seed) * Math.sin(v.z * 1.9 - seed) + .45 * Math.sin(v.x * 5.6 + v.z * 4.1) * Math.sin(v.y * 4.9 - seed) + .2 * Math.sin(v.z * 11 + seed) * Math.sin(v.x * 9.7 + v.y * 8)
  v.multiplyScalar(.82 + .16 * n + .1 * Math.round(n * 3))
  v.y *= .68
  return .72 + .32 * n
})

export function branchCoral(random: Random, forks: number) {
  const parts = new Parts()
  const grow = (from: Vector3, way: Vector3, long: number, r: number, left: number) => {
    const to = from.clone().addScaledVector(way, long)
    parts.tube(from, to, r, r * .72, forks > 3 ? 5 : 4, .5 + .5 * (1 - left / forks))
    if (left) for (let i = 0; i < 3; i++) {
      const turn = new Vector3(random.between(-1, 1), random.between(-.1, .7), random.between(-1, 1)).multiplyScalar(.75)
      grow(to, way.clone().multiplyScalar(1.1).add(turn).normalize(), long * random.between(.68, .88), r * .72, left - 1)
    }
  }
  grow(new Vector3(0, -.1, 0), up.clone(), forks > 3 ? .32 : .37, forks > 3 ? .075 : .1, forks)
  return parts.done()
}

export function tableCoral() {
  const parts = new Parts().tube(new Vector3(0, -.2, 0), new Vector3(0, .46, 0), .16, .3, 7, .5)
  const plate = shaped(new CylinderGeometry(1, .25, .2, 22, 2), v => {
    const a = Math.atan2(v.z, v.x), r = Math.hypot(v.x, v.z), wide = 1 + .13 * Math.sin(a * 5 + 1) + .07 * Math.sin(a * 11)
    v.set(v.x * wide, v.y * .75 + r * .2 + .03 * Math.sin(a * 9) * r, v.z * wide)
    return .6 + .4 * r
  })
  return parts.add(plate, null, new Matrix4().setPosition(0, .45, 0)).done()
}

export function spongeCoral(random: Random) {
  const parts = new Parts()
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4, r = .09 + .05 * i, high = random.between(.5, 1.2), wide = random.between(.09, .14)
    parts.add(new CylinderGeometry(wide * 1.15, wide * .8, high, 9, 1, true), .8 + .2 * (i % 2), new Matrix4().compose(
      new Vector3(Math.cos(a) * r, high / 2 - .05, Math.sin(a) * r), new Quaternion().setFromEuler(new Euler(Math.sin(a) * .25, 0, -Math.cos(a) * .25)), new Vector3(1, 1, 1)))
  }
  return parts.done()
}

export const brainCoral = () => shaped(new IcosahedronGeometry(1, 7), v => {
  const fold = Math.sin(v.x * 13 + 4 * Math.sin(v.z * 5 + v.y * 3)) * Math.sin(v.z * 11 + 4 * Math.sin(v.x * 4)), k = .93 + .05 * fold
  v.set(v.x * k, Math.max(v.y, -.3) * k * .75, v.z * k)
  return .7 + .3 * fold
})

/** Flat, across the current. */
export function fanCoral(random: Random) {
  const parts = new Parts()
  const grow = (x: number, y: number, lean: number, long: number, r: number, left: number) => {
    const tx = x + Math.sin(lean) * long, ty = y + Math.cos(lean) * long
    parts.tube(new Vector3(x, y, 0), new Vector3(tx, ty, random.between(-.03, .03)), r, r * .7, 3, .65 + .07 * (5 - left))
    const forks = left > 3 ? 3 : 2
    if (left) for (let i = 0; i < forks; i++) {
      grow(tx, ty, lean + (i - (forks - 1) / 2) * random.between(.45, .7) + random.between(-.12, .12), long * random.between(.74, .9), r * .72, left - 1)
    }
  }
  grow(0, -.1, 0, .26, .035, 5)
  return parts.done()
}

/** Curved blades from one root. */
export function blades(random: Random, count: number, width: number, lean: number, spread: number) {
  const position: number[] = [], normal: number[] = [], color: number[] = [], index: number[] = [], steps = 5
  for (let b = 0; b < count; b++) {
    const a = b * 2.399, r = spread * random.next(), high = random.between(.6, 1), cx = Math.cos(a), cz = Math.sin(a), first = position.length / 3
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, w = width * (1 - .85 * t * t) * (i ? 1 : .6), out = r + lean * t * t * high, shade = .35 + .65 * t
      for (const side of [-1, 1]) {
        position.push(cx * out - cz * w * side, high * t, cz * out + cx * w * side)
        // Lit from above like the bed, so a meadow does not flicker with each blade's facing.
        normal.push(cx * .35, .93, cz * .35)
        color.push(shade, shade, shade)
      }
      const k = first + 2 * i
      if (i < steps) index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(position, 3))
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  g.setAttribute('color', new Float32BufferAttribute(color, 3))
  g.setIndex(index)
  return g
}

/** Nose towards +X, half a body long each way. Dark back, pale belly. */
export function fishBody() {
  const body = shaped(new SphereGeometry(1, 12, 8), v => {
    const taper = v.x < 0 ? 1 - Math.pow(-v.x, 1.7) * .72 : 1, y = v.y
    v.set(v.x, y * .36 * taper, v.z * .15 * taper)
    return y > .15 ? .2 : .2 + .8 * Math.min(1, (.15 - y) * 2.4)
  })
  const parts = new Parts().add(body, null)
  const fin = (points: number[], shade: number) => {
    // Seen from both sides without a double-sided material.
    const back = [...points]
    for (let i = 0; i < points.length; i += 9) for (let k = 0; k < 3; k++) { back[i + 3 + k] = points[i + 6 + k]; back[i + 6 + k] = points[i + 3 + k] }
    const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([...points, ...back], 3))
    g.computeVertexNormals()
    parts.add(g, shade)
  }
  fin([-.85, 0, 0, -1.5, .42, 0, -1.28, 0, 0, -.85, 0, 0, -1.28, 0, 0, -1.5, -.42, 0], .55)
  fin([.3, .3, 0, -.5, .52, 0, -.55, .2, 0], .45)
  return parts.done()
}

/** A manta ray, nose towards +X, 2.9 m across: black above, white below. */
export function mantaBody() {
  const parts = new Parts(), n = 24, m = 20
  for (const side of [1, -1]) {
    const position: number[] = [], color: number[] = [], index: number[] = []
    for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) {
      const u = i / n * 2 - 1, v = j / m * 2 - 1, a = Math.abs(v), chord = (1 - Math.pow(a, 1.35)) * (a < .16 ? 1.12 : 1)
      const thick = .17 * Math.sqrt(Math.max(0, 1 - u * u)) * Math.pow(1 - a, 1.6) * .6
      position.push(u * .72 * chord - .55 * a * a, side > 0 ? thick : -.55 * thick, v * 1.45)
      const shade = side > 0 ? a > .35 && a < .55 && u > .1 && u < .5 ? .42 : .07 : .8 - .5 * a * a
      color.push(shade, shade, shade)
      const k = j * (n + 1) + i
      if (i < n && j < m) side > 0 ? index.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2) : index.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1)
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(position, 3)); g.setAttribute('color', new Float32BufferAttribute(color, 3)); g.setIndex(index); g.computeVertexNormals()
    parts.add(g, null)
  }
  parts.tube(new Vector3(-.6, 0, 0), new Vector3(-2.2, .02, 0), .025, .006, 5, .1)
  for (const side of [-1, 1]) parts.tube(new Vector3(.62, 0, side * .16), new Vector3(1.05, -.04, side * .24), .06, .03, 5, .1)
  return parts.done()
}

/** Tints of one kind of growth, linear light. */
export const tints = (...list: number[]) => list.map(hex => new Color(hex))
