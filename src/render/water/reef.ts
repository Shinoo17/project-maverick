import { Color, DoubleSide, FrontSide, Group, InstancedMesh, MathUtils, Matrix4, MeshStandardMaterial, Quaternion, Vector3, type BufferGeometry } from 'three'
import { coralDepth, meadowAt, reefAt, weedDepth } from '../../content/maps/bedPattern'
import { bedHeight, mapName, openSea, waterDepth } from '../../game/flight/seabed'
import type { WaterMap } from '../../game/flight/water'
import { randomStream } from '../vfx/effects'
import { blades, brainCoral, branchCoral, fanCoral, rock, spongeCoral, tableCoral, tints } from './reefShapes'

/*
Rocks, corals and weed on the bed. The bed is divided into squares, each planted once from its own seed, so a
place looks the same however one comes to it: from the sky, from a dive or in a wreck. Corals stand where the
pattern of the bed has a reef (content/maps/bedPattern.ts), which is also what colours the bed. Only what is
near and in front of the eye goes to the GPU. Daylight only: the volume pass (underwater.ts) adds the water.
*/

const SQUARE = 24
/** Milliseconds a frame for planting new squares. */
const PLANTING = 1.6
const KEPT = 420
const up = new Vector3(0, 1, 0)

interface Kind {
  /** Metres to which it is drawn. */
  reach: number
  tints: Color[]
  size: [number, number]
  /** Share of its size it is sunk into the ground, and how far it leans with it. */
  sink: number
  lean: number
}
const kinds = {
  stone: { reach: 170, tints: tints(0x9a9382, 0x857f72, 0xa79a80), size: [.4, 2.3], sink: .1, lean: 1 },
  boulder: { reach: 200, tints: tints(0x958c7a, 0x7f7a6c), size: [1.6, 4.4], sink: .22, lean: 1 },
  branch: { reach: 92, tints: tints(0xe88a34, 0xf0b850, 0xf08a80, 0xf46a54, 0xd8b070, 0xf4d88c, 0xe0906c), size: [.6, 1.7], sink: 0, lean: .7 },
  table: { reach: 105, tints: tints(0xc79a5c, 0xa8a05a, 0xc4785a, 0xb58a78), size: [.55, 1.5], sink: .14, lean: .7 },
  brain: { reach: 80, tints: tints(0xc8a452, 0xb0a058, 0xd0905c, 0xb08a66), size: [.3, 1], sink: .16, lean: .7 },
  sponge: { reach: 74, tints: tints(0xf09a30, 0xf0605c, 0xf0cc40, 0xf07038), size: [.5, 1.3], sink: 0, lean: .7 },
  fan: { reach: 80, tints: tints(0xe8485a, 0xf4662a, 0xe05a78, 0xf4b03c), size: [.8, 2], sink: 0, lean: 0 },
  grass: { reach: 52, tints: tints(0x6f9a38, 0x8aa844, 0x5c8a44), size: [.6, 1.25], sink: .04, lean: .3 },
  kelp: { reach: 120, tints: tints(0xb8a83c, 0x9aa038, 0xc8a848), size: [4.5, 9], sink: .01, lean: 0 },
} satisfies Record<string, Kind>
type KindName = keyof typeof kinds
const coralKinds: ReadonlySet<string> = new Set<KindName>(['branch', 'table', 'brain', 'sponge', 'fan'])

/** 16 numbers of a matrix, its place counted from the corner of its square, and 3 of a colour. */
const STRIDE = 19
interface Square { x: number; z: number; low: number; high: number; items: Map<KindName, Float32Array> }

function plant(map: WaterMap, ix: number, iz: number): Square | null {
  const x0 = ix * SQUARE, z0 = iz * SQUARE, middle = waterDepth(map, x0 + SQUARE / 2, z0 + SQUARE / 2)
  if (middle < .5 && waterDepth(map, x0, z0) < .5 && waterDepth(map, x0 + SQUARE, z0 + SQUARE) < .5) return null
  const random = randomStream(1 + Math.abs(Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663)) % 2147483), sea = openSea(map, x0 + SQUARE / 2, z0 + SQUARE / 2)
  const items = new Map<KindName, number[]>(), square: Square = { x: x0, z: z0, low: 0, high: -1e9, items: new Map() }
  const matrix = new Matrix4(), turn = new Quaternion(), tilt = new Quaternion(), at = new Vector3(), size = new Vector3(), normal = new Vector3(), color = new Color()
  const put = (name: KindName, x: number, z: number, scale = 1, yaw = random.between(0, 6.283)) => {
    const { sink, lean, size: [least, most], tints: hues } = kinds[name], y = bedHeight(map, x0 + x, z0 + z)
    // Nothing breaks the surface: in thin water it stays small.
    const s = Math.min(scale * random.between(least, most), -y * (name === 'boulder' || name === 'stone' ? .8 : name === 'kelp' ? .82 : .5))
    if (s < .12) return
    turn.setFromAxisAngle(up, yaw)
    if (lean) {
      normal.set(y - bedHeight(map, x0 + x + 1, z0 + z), 1, y - bedHeight(map, x0 + x, z0 + z + 1))
      normal.x *= lean; normal.z *= lean
      turn.premultiply(tilt.setFromUnitVectors(up, normal.normalize()))
    }
    const wide = name === 'kelp' ? s * .16 : s
    matrix.compose(at.set(x, y - sink * s, z), turn, size.set(wide, s * random.between(.82, 1.18), wide * (name === 'stone' ? random.between(.7, 1.3) : 1)))
    color.copy(hues[Math.floor(random.next() * hues.length)]).multiplyScalar(random.between(.72, 1.12))
    let list = items.get(name)
    if (!list) items.set(name, list = [])
    list.push(...matrix.elements, color.r, color.g, color.b)
    square.low = Math.min(square.low, y); square.high = Math.max(square.high, y + s)
  }
  const spot = () => [random.between(0, SQUARE), random.between(0, SQUARE)] as const
  // Rocks lie in groups.
  for (let c = random.next() < .55 ? 1 : 0; c > 0; c--) {
    const [x, z] = spot(), wild = random.between(.5, 1)
    if (random.next() < .5) put('boulder', x, z, wild)
    for (let i = 2 + Math.floor(5 * random.next()); i > 0; i--) put('stone', x + random.between(-5, 5), z + random.between(-5, 5), wild * random.between(.4, 1))
  }
  const corals = ['branch', 'branch', 'branch', 'table', 'brain', 'brain', 'sponge', 'fan'] as const
  if (sea) for (let i = 0; i < 175; i++) {
    const [x, z] = spot(), depth = waterDepth(map, x0 + x, z0 + z), grown = reefAt(x0 + x, z0 + z) * coralDepth(depth)
    // A few stand alone on the sand between the reefs.
    if (random.next() > grown + .012 * coralDepth(depth)) continue
    const name = corals[Math.floor(random.next() * corals.length)]
    put(name, x, z, .55 + .45 * grown, name === 'fan' ? random.between(-.4, .4) : undefined)
  }
  for (let i = 0; i < 90; i++) {
    const [x, z] = spot(), depth = waterDepth(map, x0 + x, z0 + z)
    if (random.next() < meadowAt(x0 + x, z0 + z) * weedDepth(depth) * (sea ? 1 - .85 * reefAt(x0 + x, z0 + z) : 1)) put('grass', x, z)
  }
  // Tall weed needs deeper water: forests of it in the sea, thinner in the lakes.
  for (let i = 0; i < 16; i++) {
    const [x, z] = spot(), depth = waterDepth(map, x0 + x, z0 + z)
    if (depth > 6.5 && depth < 22 && random.next() < .7 * meadowAt(z0 + z, x0 + x)) put('kelp', x, z, sea ? 1 : .6)
  }
  for (const [name, list] of items) square.items.set(name, Float32Array.from(list))
  return square
}

export function createReef(clock: { value: number }) {
  const group = new Group()
  group.name = 'Reef'
  const shape = randomStream(97)
  // Fine grain without a texture: the corals' polyps, the rocks' growth.
  const grain = (material: MeshStandardMaterial, key: string, vertex = '') => {
    material.onBeforeCompile = shader => {
      shader.uniforms.clock = clock
      shader.vertexShader = 'uniform float clock;\nvarying vec3 vGrain;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        ${vertex}
        vGrain=position*vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));`)
      shader.fragmentShader = 'varying vec3 vGrain;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        float px=length(fwidth(vGrain)), g=sin(vGrain.x*31.+2.*sin(vGrain.y*23.))*sin(vGrain.y*37.+2.*sin(vGrain.z*19.))*sin(vGrain.z*29.+2.*sin(vGrain.x*17.));
        diffuseColor.rgb*=1.+.38*g*(1.-smoothstep(.01,.06,px))+.22*sin(vGrain.x*5.1+vGrain.y*3.)*sin(vGrain.z*4.3-vGrain.y*4.7)*(1.-smoothstep(.1,.5,px));`)
    }
    material.customProgramCacheKey = () => `reef-${key}`
    return material
  }
  const solid = grain(new MeshStandardMaterial({ roughness: .9, vertexColors: true, side: FrontSide }), 'solid')
  const open = grain(new MeshStandardMaterial({ roughness: .9, vertexColors: true, side: DoubleSide }), 'open')
  const sway = (amount: string) => `{ vec2 root=instanceMatrix[3].xz; float s=transformed.y*transformed.y*${amount};
    transformed.xz+=s*(vec2(1.,.6)*sin(clock*1.05+root*.31+transformed.y*2.2)+.3*sin(clock*2.3+root.yx*1.3)+vec2(.5,.2)); }`
  const blade = grain(new MeshStandardMaterial({ roughness: .85, vertexColors: true, side: DoubleSide }), 'blade', sway('.17'))
  // Its width is a sixth of its height, so the same sway needs more of it.
  const ribbon = grain(new MeshStandardMaterial({ roughness: .7, vertexColors: true, side: DoubleSide }), 'ribbon', sway('.75'))
  const make = (geometry: BufferGeometry, material: MeshStandardMaterial, capacity: number) => {
    const mesh = new InstancedMesh(geometry, material, capacity)
    mesh.count = 0
    mesh.frustumCulled = false
    // Create the colour buffer now, so the first look does not compile a second program.
    mesh.setColorAt(0, new Color(1, 1, 1))
    group.add(mesh)
    return mesh
  }
  const meshes: Record<KindName, InstancedMesh> = {
    stone: make(rock(1.3), solid, 700), boulder: make(rock(4.1), solid, 160),
    branch: make(branchCoral(shape, 4), open, 420), table: make(tableCoral(), open, 700), brain: make(brainCoral(), solid, 700),
    sponge: make(spongeCoral(shape), open, 500), fan: make(fanCoral(shape), open, 500),
    grass: make(blades(shape, 14, .026, .4, .34), blade, 1500), kelp: make(blades(shape, 7, .075, .5, .3), ribbon, 420),
  }
  /** Branches past 24 m: a third of the forks. */
  const farBranch = make(branchCoral(randomStream(97), 3), open, 1500), DETAIL = 24
  const all = [...Object.values(meshes), farBranch]

  const squares = new Map<string, Square | null>()
  let ground = '', complete = false
  const drawn = { x: 1e9, y: 0, z: 0, look: new Vector3(), share: 0, corals: 0, ox: 0, oz: 0 }
  const look = new Vector3()

  /** Plants what is missing around the eye, nearest first. True when anything new came up. */
  function grow(map: WaterMap, x: number, z: number, budget: number) {
    const name = mapName(map)
    if (name !== ground) { ground = name; squares.clear(); drawn.x = 1e9 }
    const reach = 200, a = Math.floor(x / SQUARE), b = Math.floor(z / SQUARE), n = Math.ceil(reach / SQUARE), missing: [number, number, number][] = []
    for (let j = b - n; j <= b + n; j++) for (let i = a - n; i <= a + n; i++) {
      const away = Math.hypot((i + .5) * SQUARE - x, (j + .5) * SQUARE - z)
      if (away < reach && !squares.has(`${i},${j}`)) missing.push([away, i, j])
    }
    const until = performance.now() + budget
    let planted = 0
    for (const [, i, j] of missing.sort((p, q) => p[0] - q[0])) {
      squares.set(`${i},${j}`, plant(map, i, j))
      planted++
      if (performance.now() > until) break
    }
    complete = planted === missing.length
    if (squares.size > KEPT) for (const key of squares.keys()) {
      const [i, j] = key.split(',').map(Number)
      if (Math.hypot((i + .5) * SQUARE - x, (j + .5) * SQUARE - z) > reach + 3 * SQUARE) squares.delete(key)
    }
    return missing.length > 0
  }

  function write(eye: Vector3, forward: Vector3, share: number, corals: number, origin: { x: number; z: number }) {
    for (const mesh of all) mesh.count = 0
    // From higher up single plants are no more than specks on the sand.
    const plants = 1 - MathUtils.smoothstep(eye.y, 18, 45)
    // Nearest first, so a full list drops the farthest.
    const near = [...squares.values()].filter(square => !!square).map(square => ({ square, away: Math.hypot(square.x + SQUARE / 2 - eye.x, square.z + SQUARE / 2 - eye.z) })).sort((p, q) => p.away - q.away)
    for (const { square, away } of near) {
      const cx = square.x + SQUARE / 2 - eye.x, cz = square.z + SQUARE / 2 - eye.z, cy = (square.low + square.high) / 2 - eye.y
      const round = 18 + (square.high - square.low) / 2, far = Math.hypot(cx, cy, cz)
      // Out of a cone that is wider than any lens of the game.
      if (far > round && cx * forward.x + cy * forward.y + cz * forward.z < far * .42 - round) continue
      for (const [name, items] of square.items) {
        const out = coralKinds.has(name) ? corals : name === 'grass' || name === 'kelp' ? Math.max(corals, plants) : 1
        if (!out) continue
        // From high up everything is as far as the eye is high, and still wanted.
        const reach = kinds[name].reach + Math.max(0, eye.y) * .8
        if (Math.hypot(Math.max(0, away - 17), cy) > reach) continue
        const wanted = Math.ceil(items.length / STRIDE * (name === 'boulder' || name === 'kelp' ? 1 : share)) * STRIDE
        for (let k = 0; k < wanted; k += STRIDE) {
          const x = square.x + items[k + 12], y = items[k + 13], z = square.z + items[k + 14], d = Math.hypot(x - eye.x, y - eye.y, z - eye.z)
          if (d > reach) continue
          const mesh = name === 'branch' && d > DETAIL ? farBranch : meshes[name]
          if (mesh.count >= mesh.instanceMatrix.count) continue
          const m = mesh.instanceMatrix.array, o = mesh.count * 16, c = mesh.instanceColor!.array, q = mesh.count * 3
          // It grows out of the ground at the edge of its reach instead of appearing.
          const grown = Math.min(1, (reach - d) / (.18 * reach)) * out
          for (let i = 0; i < 12; i++) m[o + i] = items[k + i] * grown
          m[o + 12] = x - origin.x; m[o + 13] = y; m[o + 14] = z - origin.z; m[o + 15] = 1
          c[q] = items[k + 16]; c[q + 1] = items[k + 17]; c[q + 2] = items[k + 18]
          mesh.count++
        }
      }
    }
    for (const mesh of all) {
      for (const [list, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor!, 3]] as const) {
        list.clearUpdateRanges(); list.addUpdateRange(0, mesh.count * size); list.needsUpdate = true
      }
      // `count` only limits drawing. Without this an empty mesh still costs a draw call.
      mesh.visible = mesh.count > 0
    }
  }

  return {
    group,
    /** `eye`: over its place in the world, heights from the water. `origin`: the world place of the scene's zero.
     * `share`: how much of it is drawn. `corals`: how far they are out, 0 to 1. `budget`: milliseconds for planting; the rest comes in the next frames. */
    update(map: WaterMap, eye: Vector3, forward: Vector3, origin: { x: number; z: number }, share: number, corals: number, budget = PLANTING) {
      const fresh = grow(map, eye.x, eye.z, budget)
      look.copy(forward)
      if (!fresh && complete && drawn.share === share && drawn.corals === corals && drawn.ox === origin.x && drawn.oz === origin.z
        && Math.hypot(eye.x - drawn.x, eye.y - drawn.y, eye.z - drawn.z) < 1.5 && drawn.look.dot(look) > .99) return
      Object.assign(drawn, { x: eye.x, y: eye.y, z: eye.z, share, corals, ox: origin.x, oz: origin.z })
      drawn.look.copy(look)
      write(eye, forward, share, corals, origin)
    },
    dispose() {
      for (const mesh of all) { mesh.geometry.dispose(); mesh.dispose() }
      for (const material of [solid, open, blade, ribbon]) material.dispose()
    },
  }
}
