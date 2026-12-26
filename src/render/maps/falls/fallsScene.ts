/*
Worldsend Falls as drawn: the plateau and the plain below as two heightfields, the cliffs between them
as real rock, and each of the falls as one sheet of water from the river to its foot. Ported from
example/worldsend-falls; the shaders are in fallsShaders.ts, the land in content/maps/fallsTerrain.ts.

Where the frame time goes, and what keeps it low:
- Land and water share one set of patches, finer near the camera, and are culled before the GPU sees
  them. Water is drawn before the land, so the river bed under it costs nothing.
- The cliffs are one batch of short pieces with three levels of detail.
- The mist is not a volume. The solid things thicken it along the view ray in a few steps, only near
  the falls, and soft round banks stand in front of the sky.
- The curtain is opaque: only one thin layer of spray in front of it blends.

It writes linear colour, takes no Three.js lights or fog, and leaves the haze to the cloud layer, like
Alps Valley (maps/alps/alpsScene.js). Past the map edge the land goes on as its own mirror image.
*/
import {
  BatchedMesh, BufferAttribute, BufferGeometry, Box3, DataTexture, DataUtils, DoubleSide, FloatType, Frustum, GLSL3, Group, HalfFloatType, IcosahedronGeometry,
  InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MirroredRepeatWrapping, NearestFilter,
  Quaternion, RedFormat, RepeatWrapping, RGBAFormat, RGFormat, Scene, Camera, ShaderMaterial, Texture, UnsignedByteType, Vector2, Vector3, Vector4, WebGLRenderTarget,
  type IUniform, type PerspectiveCamera, type PixelFormat, type TextureDataType, type Wrapping, type WebGLRenderer,
} from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { fallsExtent, flowGrid, lowerWater, lowSize, readGrid, RIM, streamGrid, topSize } from '../../../content/maps/fallsTerrain'
import { fallsWaterNear, type FallsWorld } from '../../../content/maps/fallsWorld'
import { noise3 } from './rockNoise'
import { surfaceTexture } from '../../range/Landscape'
import { surfaceWater } from '../../range/shaders'
import { createWaveGrid } from '../../water/grid'
import type { BakeSlice, FlightWeather } from '../../weather/FlightWeather'
import type { WeatherLayer } from '../../weather/clouds/WeatherLayer'
import * as glsl from './fallsShaders'

export type FallsQuality = 'low' | 'medium' | 'high'
/** `range`: metres in which the ground has its finest grid. `mist`: steps through the mist on a pixel. `shade`: side of the shadow map. */
export const FALLS_QUALITY: Record<FallsQuality, { range: number; walls: number; trees: number; water: number; mist: number; fine: boolean; spray: boolean; shade: number }> = {
  low: { range: 1200, walls: 2200, trees: 70, water: 6, mist: 2, fine: false, spray: false, shade: 512 },
  medium: { range: 1400, walls: 3400, trees: 110, water: 11, mist: 3, fine: true, spray: true, shade: 1024 },
  high: { range: 1900, walls: 5000, trees: 160, water: 18, mist: 4, fine: true, spray: true, shade: 1024 },
}
/** A clear morning. The weather's tints multiply it, as on Alps Valley. */
const LIGHT = { sun: [3.5, 2.95, 2.25], ambient: [.46, .56, .74], glow: [1, .8, .55], morning: [1, .906, .866], sky: [1.175, .989, .93] }
const EXPOSURE = .92

export interface FallsScene {
  readonly group: Group
  setQuality(quality: FallsQuality): void
  /** Shadows of the land for the light `towards` it. Run it to the end, or a slice a frame. */
  setSun(towards: Vector3, atOnce?: boolean): Generator<BakeSlice, void>
  /** Call every frame after the camera moves. `dt`: simulation seconds. */
  update(camera: PerspectiveCamera, dt: number): void
  dispose(): void
}

/** Kept from flight to flight, with the map: what the GPU gets, computed once. */
export interface FallsArt { zone: Uint16Array; zoneTop: Uint16Array; top: Uint8Array; low: Uint8Array; lowGround: Float32Array }
export function createFallsArt(world: FallsWorld): FallsArt {
  const { sd, fallA, fallB, low, bed, level } = world, half = DataUtils.toHalfFloat, step = 2 * fallsExtent / lowSize
  const zone = new Uint16Array(lowSize ** 2 * 4), zoneTop = new Uint16Array(zone.length), lowGround = new Float32Array(lowSize ** 2)
  for (let j = 0, k = 0; j < lowSize; j++) for (let i = 0; i < lowSize; i++, k++) {
    const x = (i + .5) * step - fallsExtent, z = (j + .5) * step - fallsExtent, q = k * 4, b = 2 * j * topSize + 2 * i
    zone[q] = zoneTop[q] = half(sd[k]); zone[q + 1] = zoneTop[q + 1] = half(readGrid(fallA, 512, x, z)); zone[q + 2] = zoneTop[q + 2] = half(readGrid(fallB, 512, x, z))
    zone[q + 3] = half(low[k]); zoneTop[q + 3] = half((bed[b] + bed[b + 1] + bed[b + topSize] + bed[b + topSize + 1]) / 4)
    lowGround[k] = lowerWater + low[k]
  }
  const normals = (heights: Float32Array, n: number, blue: (i: number, j: number) => number) => {
    const out = new Uint8Array(n * n * 4), run = 4 * fallsExtent / n
    for (let j = 0, q = 0; j < n; j++) for (let i = 0; i < n; i++, q += 4) {
      const at = (a: number, b: number) => heights[Math.min(n - 1, Math.max(0, b)) * n + Math.min(n - 1, Math.max(0, a))]
      const x = at(i - 1, j) - at(i + 1, j), z = at(i, j - 1) - at(i, j + 1), l = Math.hypot(x, run, z)
      out[q] = 127.5 + 127.5 * x / l; out[q + 1] = 127.5 + 127.5 * z / l; out[q + 2] = Math.min(255, Math.max(0, blue(i, j))); out[q + 3] = 255
    }
    return out
  }
  const cell = 2 * fallsExtent / topSize
  return {
    zone, zoneTop, lowGround,
    // Blue: metres over the upper water, 1/8 m steps around 128.
    top: normals(bed, topSize, (i, j) => 128 + 8 * (bed[j * topSize + i] - readGrid(level, lowSize, (i + .5) * cell - fallsExtent, (j + .5) * cell - fallsExtent))),
    low: normals(low, lowSize, () => 0),
  }
}

export function createFallsScene(renderer: WebGLRenderer, world: FallsWorld, art: FallsArt, { weather, layer }: { weather: FlightWeather['uniforms']; layer: WeatherLayer }): FallsScene {
  const group = new Group(); group.name = 'FallsMap'
  const owned: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(thing: T) => { owned.push(thing); return thing }
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const texture = (data: ArrayBufferView<ArrayBuffer>, width: number, height: number, format: PixelFormat, type: TextureDataType, wrap: Wrapping, mips = false) => {
    const t = keep(new DataTexture(data as never, width, height, format, type))
    t.wrapS = t.wrapT = wrap; t.magFilter = LinearFilter; t.minFilter = mips ? LinearMipmapLinearFilter : LinearFilter
    t.generateMipmaps = mips; t.anisotropy = mips ? aniso : 1; t.unpackAlignment = 1; t.needsUpdate = true
    return t
  }
  const square = (data: Float32Array, n: number) => texture(data as Float32Array<ArrayBuffer>, n, n, RedFormat, FloatType, MirroredRepeatWrapping)
  const zoneTop = texture(art.zoneTop as Uint16Array<ArrayBuffer>, lowSize, lowSize, RGBAFormat, HalfFloatType, MirroredRepeatWrapping)
  const normalsTop = texture(art.top as Uint8Array<ArrayBuffer>, topSize, topSize, RGBAFormat, UnsignedByteType, MirroredRepeatWrapping, true)
  const normalsLow = texture(art.low as Uint8Array<ArrayBuffer>, lowSize, lowSize, RGBAFormat, UnsignedByteType, MirroredRepeatWrapping, true)
  const tiled = (name: keyof FallsWorld['textures']) => ({ value: texture(world.textures[name] as Uint8Array<ArrayBuffer>, 512, 512, RGBAFormat, UnsignedByteType, RepeatWrapping, true) })
  const stream = new Float32Array(streamGrid.width * streamGrid.height * 2)
  for (let i = 0; i < world.streamU.length; i++) { stream[i * 2] = world.streamU[i]; stream[i * 2 + 1] = world.streamT[i] }
  const tStream = keep(new DataTexture(stream, streamGrid.width, streamGrid.height, RGFormat, FloatType))
  tStream.magFilter = tStream.minFilter = NearestFilter; tStream.needsUpdate = true
  const flow = keep(new DataTexture(world.flow as Uint8Array<ArrayBuffer>, flowGrid.width, flowGrid.height, RGBAFormat, UnsignedByteType))
  flow.magFilter = flow.minFilter = LinearFilter; flow.needsUpdate = true

  const u = {
    uCam: { value: new Vector3() }, uSunCol: { value: new Vector3() }, uZen: { value: new Vector3() }, uHor: { value: new Vector3() }, uAmb: { value: new Vector3() }, uGlow: { value: new Vector3() },
    uSun: weather.uSun, uCloudShade: weather.uCloudShade, uShadeFrame: weather.uShadeFrame, uSunlight: weather.uSunlight, uRefine: weather.uRefine,
    uExpo: { value: 1 }, uTime: { value: 0 }, uMist: { value: 1 }, uAir: { value: new Vector4(1e6, 0, 0, 0) },
    tZone: { value: texture(art.zone as Uint16Array<ArrayBuffer>, lowSize, lowSize, RGBAFormat, HalfFloatType, MirroredRepeatWrapping) as Texture }, tShade: { value: null as Texture | null },
    tNoise: tiled('noise'), tCan: tiled('canopy'), tRock: tiled('rock'), tFall: tiled('fall'),
    tTop: { value: square(world.bed, topSize) }, tLow: { value: square(art.lowGround, lowSize) }, tLevel: { value: square(world.level, lowSize) },
    tNormalLow: { value: normalsLow }, tNormal: { value: normalsTop }, uR0: { value: 1400 },
  }
  const common = glsl.common(world.sheets.map(sheet => sheet.length))
  const uSurface = { value: keep(surfaceTexture()) }

  type Options = { uniforms?: Record<string, IUniform>; defines?: Record<string, string | number>; vertex: string; fragment: string } & Partial<Pick<ShaderMaterial, 'transparent' | 'side' | 'polygonOffsetFactor'>>
  const materials: ShaderMaterial[] = []
  function material({ uniforms = {}, defines = {}, vertex, fragment, ...rest }: Options) {
    const m = keep(new ShaderMaterial({
      glslVersion: GLSL3, uniforms: { ...u, ...uniforms }, defines: { MIST_STEPS: 4, WSTEPS: 11, ...defines }, vertexShader: common + vertex, fragmentShader: common + fragment,
      depthWrite: !rest.transparent, ...rest, ...(rest.polygonOffsetFactor ? { polygonOffset: true, polygonOffsetUnits: 2 * rest.polygonOffsetFactor } : {}),
    }))
    materials.push(m)
    return m
  }
  const add = <T extends Mesh>(mesh: T, order: number, culled = false) => { mesh.renderOrder = order; mesh.frustumCulled = culled; group.add(mesh); return mesh }

  /* ---------- Shadows of the land: the height where the light begins, over a coarse map ---------- */
  const bakeScene = new Scene(), bakeCamera = new Camera(), bakedSun = new Vector3(0, 1, 0)
  const screen = keep(new BufferGeometry()).setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
  const shadeMaterial = keep(new ShaderMaterial({
    glslVersion: GLSL3, uniforms: { tZone: { value: zoneTop }, tLow: u.tLow, uTo: { value: bakedSun }, uSize: { value: 512 }, uStride: { value: 1 } }, depthTest: false, depthWrite: false,
    vertexShader: 'void main(){ gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: /* glsl */`precision highp float; precision highp sampler2D; uniform sampler2D tZone,tLow; uniform vec3 uTo; uniform float uSize,uStride; out vec4 o;
    vec2 wuv(vec2 p){ return p/${(2 * fallsExtent).toFixed(1)}+.5; }
    float land(vec2 p){ vec4 z=textureLod(tZone,wuv(p),0.); return z.x<0.?z.w:textureLod(tLow,wuv(p),0.).r; }
    void main(){ vec2 p=(gl_FragCoord.xy/uSize-.5)*${(2 * fallsExtent).toFixed(1)}; float run=length(uTo.xz), k=uTo.y/max(run,1e-3), s=-1e4, t=70.; vec2 d=uTo.xz/max(run,1e-3);
      for(int i=0;i<120;i++){ s=max(s,land(p+d*t)-t*k); t+=(34.+t*.036)*uStride; if(4100.-t*k<s||t>5e4)break; } o=vec4(s); }`,
  }))
  const bakeMesh = new Mesh(screen, shadeMaterial); bakeMesh.frustumCulled = false; bakeScene.add(bakeMesh)
  const shadeTarget = (size: number) => new WebGLRenderTarget(size, size, { type: HalfFloatType, format: RedFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: MirroredRepeatWrapping, wrapT: MirroredRepeatWrapping })
  const draft = keep(shadeTarget(384))
  let sharp: WebGLRenderTarget | null = null
  function* bake(target: WebGLRenderTarget, stride: number, tiles: number): Generator<true, void> {
    const size = target.width / tiles
    target.scissorTest = tiles > 1
    for (let j = 0; j < tiles; j++) for (let i = 0; i < tiles; i++) {
      const before = renderer.getRenderTarget(), auto = renderer.autoClear
      shadeMaterial.uniforms.uSize.value = target.width; shadeMaterial.uniforms.uStride.value = stride
      target.scissor.set(i * size, j * size, size, size)
      renderer.autoClear = false; renderer.setRenderTarget(target); renderer.render(bakeScene, bakeCamera)
      renderer.setRenderTarget(before); renderer.autoClear = auto
      yield true
    }
  }
  let baked = false
  function* setSun(towards: Vector3, atOnce = false): Generator<BakeSlice, void> {
    if (baked && bakedSun.distanceToSquared(towards) < 1e-8) return
    baked = false
    bakedSun.copy(towards).normalize()
    if (!atOnce) { for (const _ of bake(draft, 2.6, 1)); u.tShade.value = draft.texture; yield 'draft' }
    if (sharp) { yield* bake(sharp, 1, atOnce ? 1 : 4); u.tShade.value = sharp.texture }
    baked = true
  }

  /* ---------- Ground and water: patches of 16 × 16, one list per kind ---------- */
  const G = 16, LODS = 7, LEAF = 320, FAR = 3 * fallsExtent, ROOT = LEAF * 2 ** (LODS - 1), MOST = 2400
  /** Per square and level of the map (not its mirror images): lowest and highest point, and what is in it. */
  const PRESENT = 1, EDGE = 2, WET = 4
  const pyramid = (upper: boolean) => {
    const levels: { n: number; low: Float32Array; high: Float32Array; kind: Uint8Array }[] = []
    let n = 2 * fallsExtent / LEAF
    const first = { n, low: new Float32Array(n * n).fill(1e9), high: new Float32Array(n * n).fill(-1e9), kind: new Uint8Array(n * n) }, each = lowSize / n
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
      let near = 1e9, far = -1e9
      for (let b = -1; b <= each; b++) for (let a = -1; a <= each; a++) {
        const x = Math.min(lowSize - 1, Math.max(0, i * each + a)), y = Math.min(lowSize - 1, Math.max(0, j * each + b)), q = y * lowSize + x, d = world.sd[q]
        near = Math.min(near, d); far = Math.max(far, d)
        if (upper) {
          if (d > 60) continue
          for (let c = 0; c < 4; c++) { const h = world.bed[(2 * y + (c >> 1)) * topSize + 2 * x + (c & 1)], w = world.level[q]; first.low[k] = Math.min(first.low[k], h); first.high[k] = Math.max(first.high[k], h, h < w ? w : h); if (h < w + .5) first.kind[k] |= WET }
        } else {
          if (d < -200) continue
          const h = art.lowGround[q]; first.low[k] = Math.min(first.low[k], h); first.high[k] = Math.max(first.high[k], h, lowerWater); if (h < lowerWater + .5) first.kind[k] |= WET
        }
      }
      if (upper ? near < 0 : far > -140) first.kind[k] |= PRESENT; else first.kind[k] = 0
      if (first.kind[k] && (upper ? far > -170 : near < -120)) first.kind[k] |= EDGE
      first.low[k] -= 40; first.high[k] += 30
    }
    levels.push(first)
    while (levels.length < LODS) {
      const below = levels[levels.length - 1], half = n / 2, next = { n: half, low: new Float32Array(half * half).fill(1e9), high: new Float32Array(half * half).fill(-1e9), kind: new Uint8Array(half * half) }
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = j * n + i, k = (j >> 1) * half + (i >> 1); next.low[k] = Math.min(next.low[k], below.low[q]); next.high[k] = Math.max(next.high[k], below.high[q]); next.kind[k] |= below.kind[q] }
      levels.push(next); n = half
    }
    return levels
  }
  const grid = (() => {
    const at: number[] = [], index: number[] = []
    for (let y = 0; y <= G; y++) for (let x = 0; x <= G; x++) at.push(x, 0, y)
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const a = y * (G + 1) + x, b = a + 1, c = a + G + 1, d = c + 1; if (x + y & 1) index.push(a, c, b, b, c, d); else index.push(a, c, d, a, d, b) }
    return { position: new BufferAttribute(new Float32Array(at), 3), index: new BufferAttribute(new Uint16Array(index), 1) }
  })()
  /** One draw call: the patches of one kind that are in view. */
  function patches(material: ShaderMaterial, order: number) {
    const geometry = keep(new InstancedBufferGeometry()), list = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
    geometry.setAttribute('position', grid.position); geometry.setIndex(grid.index); geometry.setAttribute('inst', list.setUsage(35048))
    add(new Mesh(geometry, material), order)
    let count = 0
    return {
      clear() { count = 0 },
      push(x: number, z: number, size: number, level: number) { if (count < MOST) { const o = count++ * 4; list.array[o] = x; list.array[o + 1] = z; list.array[o + 2] = size; list.array[o + 3] = level } },
      send() { geometry.instanceCount = count; list.clearUpdateRanges(); if (count) { list.addUpdateRange(0, count * 4); list.needsUpdate = true } },
    }
  }

  const noCaustics = 'uniform sampler2D uCaustics;'
  const upperBody = glsl.upperWaves('fragment') + glsl.upperReflection + '#define uCaustics uSurface\n' + surfaceWater.replace(noCaustics, '')
  const lowerBody = glsl.lowerWaves + glsl.lowerReflection + surfaceWater
  // The sheet has no moving waves and mirrors only the sky.
  const sheetBody = `#define uWaterLevel vWorld.y
float lakeShore(vec2 p){ return -99.; }
vec3 reflectedSky(vec2 p,vec3 R,float lod,float roughness){ return skyCol(normalize(vec3(R.x,abs(R.y)+.01+.3*roughness,R.z)))/max(.2,uLight); }
` + surfaceWater
  const water = { ALPS: 1 }
  function ground(upper: boolean) {
    const own = { uAgl2: { value: 0 }, tNormal: { value: upper ? normalsTop : normalsLow } }, mark: Record<string, number> = upper ? { TOP: 1 } : {}
    const wetOwn = upper ? { ...weather, ...own, tZone: { value: zoneTop }, tStream: { value: tStream }, tFlow: { value: flow }, uSurface } : { ...weather, ...own, uSurface }
    const wetDefines = { ...water, ...mark, ...(upper ? { SURFACE_NOISE: 1 } : {}) }
    const land = (defines: Record<string, number>) => material({ uniforms: own, defines: { ...mark, ...defines }, vertex: glsl.patchVertex, fragment: glsl.rock + glsl.landFragment })
    const fragment = upper ? glsl.upperFragment(upperBody) : glsl.stream + glsl.lowerFragment(lowerBody)
    const open = material({ uniforms: wetOwn, defines: { WATER: 1, ...wetDefines }, vertex: glsl.patchVertex, fragment, polygonOffsetFactor: -1 })
    const edge = material({ uniforms: wetOwn, defines: { WATER: 1, EDGE: 1, ...wetDefines }, vertex: glsl.patchVertex, fragment, polygonOffsetFactor: -1 })
    // One uniform for both: `createWaveGrid` switches the waves' hole on through it.
    open.uniforms.uGridActive = edge.uniforms.uGridActive = { value: false }
    return {
      upper, open, own, levels: pyramid(upper), waves: null as ReturnType<typeof createWaveGrid> | null, head: common + (upper ? glsl.upperWaves('vertex') : glsl.lowerWaves),
      lists: { land: patches(land({}), 3), landEdge: patches(land({ EDGE: 1 }), 3), water: patches(open, 2), waterEdge: patches(edge, 2) },
    }
  }
  const layers = [ground(true), ground(false)]

  /* ---------- The falls: one mesh each, river rows first and then the curtain ---------- */
  const sheetMaterial = material({ uniforms: { ...weather, uSurface, uShell: { value: 0 } }, defines: water, vertex: glsl.sheetVertex, fragment: glsl.sheetFragment(sheetBody), side: DoubleSide, polygonOffsetFactor: -2 })
  const sprayMaterial = material({ uniforms: { uShell: { value: 1 } }, vertex: glsl.sheetVertex, fragment: glsl.sprayFragment, side: DoubleSide, transparent: true })
  const sprays: Mesh[] = []
  for (const { columns, upstream, rows, lip, profile, river } of world.sheets) {
    const count = columns * rows, position = new Float32Array(count * 3), aW = new Float32Array(count * 4), aN = new Float32Array(count * 3), index: number[] = [], thin: number[] = []
    for (let c = 0; c < columns; c++) {
      const [x, z, nx, nz, along, share, y0] = lip.subarray(c * 7, c * 7 + 7)
      for (let k = 0; k < rows; k++) {
        const q = c * rows + k
        if (k < upstream) {
          const o = (c * upstream + k) * 6
          position.set(river.subarray(o, o + 3), q * 3); aW.set([along, river[o + 3], 0, share], q * 4); aN.set([river[o + 4], river[o + 5], 0], q * 3)
        } else {
          const o = (k - upstream) * 4, out = profile[o]
          position.set([x + nx * out, y0 + profile[o + 1], z + nz * out], q * 3); aW.set([along, profile[o + 2], -profile[o + 1], share], q * 4); aN.set([nx, nz, profile[o + 3]], q * 3)
        }
        if (c < columns - 1 && k < rows - 1) { index.push(q, q + 1, q + rows, q + rows, q + 1, q + rows + 1); if (k > upstream + 8) thin.push(q, q + 1, q + rows, q + rows, q + 1, q + rows + 1) }
      }
    }
    const solid = keep(new BufferGeometry()), veil = keep(new BufferGeometry())
    for (const g of [solid, veil]) { g.setAttribute('position', new BufferAttribute(position, 3)); g.setAttribute('aW', new BufferAttribute(aW, 4)); g.setAttribute('aN', new BufferAttribute(aN, 3)) }
    solid.setIndex(index); veil.setIndex(thin); solid.computeBoundingSphere(); solid.boundingSphere!.radius += 120; veil.boundingSphere = solid.boundingSphere
    add(new Mesh(solid, sheetMaterial), 0, true); sprays.push(add(new Mesh(veil, sprayMaterial), 3, true))
  }

  /* ---------- Cliffs: short pieces with three levels of detail, one draw call ---------- */
  const wallMaterial = material({ vertex: glsl.wallVertex, fragment: glsl.rock + glsl.wallFragment })
  const { rims, walls: reach, wallRows } = world, INSET = [130, 92, 58, 30, 10], WALL = INSET.length + wallRows, PIECE = 48
  interface Piece { instance: number; levels: number[]; middle: Vector3; level: number }
  const pieces: Piece[] = []
  const cliffs = (() => {
    const plan: { geometries: BufferGeometry[]; middle: Vector3 }[] = []
    let first = 0, vertices = 0, indices = 0
    for (const { columns, open, length } of world.loops) {
      const n = open ? columns : columns + 1, at = new Float32Array(n * WALL * 3), v = new Float32Array(n * WALL), wet = new Float32Array(n)
      for (let i = 0; i < n; i++) {
        const c = first + i % columns, r = rims.subarray(c * RIM.size, (c + 1) * RIM.size), back = r[RIM.back]
        wet[i] = r[RIM.wet]
        for (let k = 0; k < WALL; k++) {
          const q = i * WALL + k, inset = INSET[k]
          let out: number, y: number
          if (inset !== undefined) {
            out = -inset - back
            const x = r[0] + r[2] * out, z = r[1] + r[3] * out
            y = readGrid(world.bed, topSize, x, z) + (k ? 1.2 : -3) - 17 * r[RIM.wet]; v[q] = y + inset + back
          } else {
            const row = k - INSET.length, crown = r[RIM.crown] - 2
            out = reach[c * wallRows + row]; v[q] = y = crown + (r[RIM.bottom] - crown) * row / (wallRows - 1)
          }
          at[q * 3] = r[0] + r[2] * out; at[q * 3 + 1] = y; at[q * 3 + 2] = r[1] + r[3] * out
        }
      }
      // Normals from the full shape, so that a coarse piece keeps the light of its ledges.
      const normal = new Int8Array(n * WALL * 4), a = new Vector3(), b = new Vector3()
      const place = (i: number, k: number, to: Vector3) => to.fromArray(at, ((open ? Math.min(n - 1, Math.max(0, i)) : (i + columns) % columns) * WALL + Math.min(WALL - 1, Math.max(0, k))) * 3)
      const p = new Vector3()
      let facing = 0
      for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) for (let k = 0; k < WALL; k++) {
        place(i + 1, k, a).sub(place(i - 1, k, p)); place(i, k + 1, b).sub(place(i, k - 1, p)); a.cross(b).normalize()
        const o = (i * WALL + k) * 4, rim = (first + i % columns) * RIM.size
        if (!pass) { if (k > INSET.length) facing += a.x * rims[rim + 2] + a.z * rims[rim + 3]; continue }
        const s = facing < 0 ? -127 : 127
        normal[o] = a.x * s; normal[o + 1] = a.y * s; normal[o + 2] = a.z * s; normal[o + 3] = wet[i] * 127
      }
      const along = (i: number) => i === columns ? length : rims[(first + i) * RIM.size + RIM.u]
      for (let start = 0; start < n - 1; start += PIECE) {
        const end = Math.min(n - 1, start + PIECE), geometries: BufferGeometry[] = []
        for (const step of [1, 2, 5]) {
          const across: [column: number, skirt: number][] = [], down: number[] = INSET.map((_, k) => k)
          for (let i = start; i < end; i += step) across.push([i, 0])
          across.push([end, 0])
          for (let k = 0; k < wallRows - 1; k += step) down.push(INSET.length + k)
          down.push(WALL - 1)
          // A strip into the rock at both ends hides the gaps between levels.
          across.unshift([start, 60]); across.push([end, 60])
          const w = across.length, h = down.length, position = new Float32Array(w * h * 3), aN = new Int8Array(w * h * 4), aU = new Float32Array(w * h * 2), index: number[] = []
          across.forEach(([i, skirt], x) => down.forEach((k, y) => {
            const q = i * WALL + k, o = x * h + y, rim = (first + i % columns) * RIM.size
            position[o * 3] = at[q * 3] - rims[rim + 2] * skirt; position[o * 3 + 1] = at[q * 3 + 1] - (skirt && y < INSET.length ? 25 : 0); position[o * 3 + 2] = at[q * 3 + 2] - rims[rim + 3] * skirt
            aN.set(normal.subarray(q * 4, q * 4 + 4), o * 4); aU[o * 2] = along(i); aU[o * 2 + 1] = v[q]
            if (x < w - 1 && y < h - 1) { const c = o + h; if (facing > 0) index.push(o, c, o + 1, c, c + 1, o + 1); else index.push(o, o + 1, c, c, o + 1, c + 1) }
          }))
          const g = new BufferGeometry()
          g.setAttribute('position', new BufferAttribute(position, 3)); g.setAttribute('aN', new BufferAttribute(aN, 4, true)); g.setAttribute('aU', new BufferAttribute(aU, 2)); g.setIndex(index)
          geometries.push(g); vertices += w * h; indices += index.length
        }
        plan.push({ geometries, middle: new Vector3().fromArray(at, ((start + end >> 1) * WALL + (WALL >> 1)) * 3) })
      }
      first += columns
    }
    const mesh = keep(new BatchedMesh(plan.length, vertices, indices, wallMaterial))
    mesh.sortObjects = false
    for (const { geometries, middle } of plan) {
      const levels = geometries.map(g => mesh.addGeometry(g))
      pieces.push({ instance: mesh.addInstance(levels[2]), levels, middle, level: 2 })
      for (const g of geometries) g.dispose()
    }
    return add(mesh, 1)
  })()

  /* ---------- Thin falls down the flat-topped mountains ---------- */
  {
    const at: number[] = [], aW: number[] = [], index: number[] = [], ROWS = 46, smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
    let base = 0, from = 0
    for (const columns of world.ribbonColumns) {
      const shift = world.ribbons[from * 7 + 4] * .37
      for (let i = 0; i < columns; i++) {
        const [x, z, nx, nz, along, top, foot] = world.ribbons.subarray((from + i) * 7, (from + i + 1) * 7)
        for (let k = 0; k < ROWS; k++) {
          const f = k / (ROWS - 1), out = -8 + 74 * smooth(0, .1, f) + 26 * f
          at.push(x + nx * out, top - (top - foot) * f, z + nz * out); aW.push(along + shift, (top - foot) * f, i / (columns - 1), top - foot)
          if (i && k) { const b = base + i * ROWS + k, a = b - ROWS; index.push(a - 1, a, b - 1, b - 1, a, b) }
        }
      }
      base += columns * ROWS; from += columns
    }
    const g = keep(new BufferGeometry())
    g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3)); g.setAttribute('aW', new BufferAttribute(new Float32Array(aW), 4)); g.setIndex(index)
    // Always against rock, never against the sky, so the clouds and the haze may lie over it.
    add(new Mesh(g, material({ vertex: glsl.ribbonVertex, fragment: glsl.ribbonFragment, side: DoubleSide, transparent: true })), 6).userData.behindClouds = true
  }

  /** A round solid whose faces share their corners. */
  function ball(detail: number) {
    const g = new IcosahedronGeometry(1, detail)
    g.deleteAttribute('normal'); g.deleteAttribute('uv')
    const round = mergeVertices(g, 1e-3)
    g.dispose()
    return round
  }

  /* ---------- Boulders in the rapids and where the curtain splits ---------- */
  {
    const g = keep(ball(2)), p = g.attributes.position, v = new Vector3()
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); const { x, y, z } = v, k = 1 + .55 * noise3(x * 1.5 + 5, y * 1.5, z * 1.5) + .3 * noise3(x * 3.1, y * 3.1 + 7, z * 3.1) + .1 * noise3(x * 6, y * 6, z * 6)
      p.setXYZ(i, x * k, (y > 0 ? y * .85 : y) * k, z * k)
    }
    g.computeVertexNormals()
    const count = world.rocks.length / 6, mesh = keep(new InstancedMesh(g, material({ vertex: glsl.boulderVertex, fragment: glsl.rock + glsl.boulderFragment }), count)), m = new Matrix4(), turn = new Quaternion(), up = new Vector3(0, 1, 0)
    for (let i = 0; i < count; i++) {
      const [x, y, z, r, angle, squash] = world.rocks.subarray(i * 6, i * 6 + 6)
      mesh.setMatrixAt(i, m.compose(v.set(x, y, z), turn.setFromAxisAngle(up, angle), new Vector3(r, r * squash, r * (1 + .5 * Math.sin(angle * 3)))))
    }
    mesh.computeBoundingSphere()
    add(mesh, 1, true)
  }

  /* ---------- Trees around the camera ---------- */
  const treeGeometry = keep(new InstancedBufferGeometry()), treeMaterial = material({ uniforms: { uN: { value: 100 }, uStep: { value: 15 }, uFwd: { value: new Vector2() } }, defines: { MIST_STEPS: 0 }, vertex: glsl.treeVertex, fragment: glsl.treeFragment })
  {
    // Shared corners matter here: the vertex shader places each tree anew for every one of them.
    const round = ball(0), p = round.attributes.position, at: number[] = [], index: number[] = []
    for (const [x, y, z, r] of [[0, .32, 0, .74], [.5, 0, .25, .56], [-.45, .02, -.3, .58]]) {
      const base = at.length / 3
      for (let i = 0; i < p.count; i++) at.push(x + p.getX(i) * r, y + p.getY(i) * r * .8, z + p.getZ(i) * r)
      for (const i of round.index!.array) index.push(base + i)
    }
    round.dispose()
    treeGeometry.setAttribute('position', new BufferAttribute(new Float32Array(at), 3)); treeGeometry.setIndex(index)
  }
  const trees = add(new Mesh(treeGeometry, treeMaterial), 4)

  /* ---------- Mist: soft banks where the water lands, the tall plume, and the bank across the plain ---------- */
  {
    const aA: number[] = [], aB: number[] = []
    let seed = 7
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
    const bank = (x: number, y: number, z: number, r: number, rise: number, life: number, thick: number) => { aA.push(x, y, z, r); aB.push(rise, life, thick, random()) }
    for (const { columns, lip } of world.sheets) for (let c = 9; c < columns - 6; c += 18) {
      const [x, z, nx, nz, , share] = lip.subarray(c * 7, c * 7 + 7)
      if (share < .15) continue
      bank(x + nx * (130 + 60 * random()), lowerWater + 70, z + nz * (130 + 60 * random()), 200 + 90 * random(), 260 + 160 * random(), 13 + 6 * random(), .42)
      const out = 330 + 330 * random()
      bank(x + nx * out, lowerWater + 60, z + nz * out, 300 + 170 * random(), 170, 24 + 9 * random(), .26)
    }
    // The plume that the player sees from the first second, leaning with the wind of the plan.
    for (let i = 0; i < 26; i++) { const q = (i + .5) / 26; bank(640 + 900 * q + (random() - .5) * 700, lowerWater + 500 + 4500 * q, 6560 + 350 - 700 * q + (random() - .5) * 600, 520 + 900 * q, 620, 70 + 20 * random(), .34 * (1 - .55 * q)) }
    // The bank across the plain, between the start and the falls.
    for (let i = 0; i < 46; i++) { const q = random() * 2 - 1, tall = random() ** 2; bank(-1700 + 5200 * q, lowerWater + 130 + 900 * tall, 14700 + (random() - .5) * 1700 + 500 * q, 520 + 380 * random() + 260 * (1 - tall), 70, 90 + 40 * random(), .58 - .16 * tall) }
    const g = keep(new InstancedBufferGeometry())
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3])
    g.setAttribute('aA', new InstancedBufferAttribute(new Float32Array(aA), 4)); g.setAttribute('aB', new InstancedBufferAttribute(new Float32Array(aB), 4)); g.instanceCount = aA.length / 4
    add(new Mesh(g, material({ uniforms: { uWindXZ: { value: new Vector2(-4, -2) } }, vertex: glsl.mistVertex, fragment: glsl.mistFragment, transparent: true })), 5)
  }

  /* ---------- Birds over the pool, for scale ---------- */
  const birdGeometry = keep(new InstancedBufferGeometry())
  birdGeometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, .5, 0, 0, -.5, 1.5, 0, -.1, 0, 0, .5, -1.5, 0, -.1, 0, 0, -.5]), 3)); birdGeometry.instanceCount = 70
  const birds = add(new Mesh(birdGeometry, material({ vertex: glsl.birdVertex, fragment: glsl.birdFragment, side: DoubleSide })), 4)

  /* ---------- Every frame ---------- */
  const frustum = new Frustum(), matrix = new Matrix4(), box = new Box3(), ahead = new Vector3()
  const flock = new Vector3(-700, 1000, 9100)
  const mirrored = (i: number, n: number) => i < 0 ? -1 - i : i >= n ? 2 * n - 1 - i : i
  let wallRange = 3400
  function visit(land: typeof layers[number], level: number, i: number, j: number) {
    const size = LEAF << level, { n, low, high, kind } = land.levels[level], on = i >= 0 && j >= 0 && i < n && j < n
    const k = mirrored(j, n) * n + mirrored(i, n), x = i * size - fallsExtent, z = j * size - fallsExtent
    let bottom = low[k], top = high[k], holds = kind[k]
    // Past the map the upper layer draws both levels of ground, but the lower water still draws itself.
    if (!on) {
      const lower = layers[1].levels[level]
      if (land.upper) { bottom = Math.min(bottom, lower.low[k]); top = Math.max(top, lower.high[k]); holds = holds & WET | PRESENT }
      else holds = holds & WET ? holds & ~EDGE : 0
    }
    if (!holds) return
    box.min.set(x, bottom, z); box.max.set(x + size, top, z + size)
    if (!frustum.intersectsBox(box)) return
    if (level) {
      const { x: cx, z: cz } = u.uCam.value, dx = Math.max(x - cx, 0, cx - x - size), dz = Math.max(z - cz, 0, cz - z - size)
      if (dx * dx + dz * dz + land.own.uAgl2.value < (u.uR0.value * 2 ** (level - 1)) ** 2) {
        const a = cx > x + size / 2 ? 1 : 0, b = cz > z + size / 2 ? 1 : 0
        for (const [p, q] of [[a, b], [1 - a, b], [a, 1 - b], [1 - a, 1 - b]]) visit(land, level - 1, i * 2 + p, j * 2 + q)
        return
      }
    }
    const { lists } = land, edge = on && holds & EDGE
    if (on || land.upper) (edge ? lists.landEdge : lists.land).push(x, z, size / G, level)
    if (holds & WET) (edge ? lists.waterEdge : lists.water).push(x, z, size / G, level)
  }
  const roots: [number, number][] = []
  for (let j = 0; j < 2 * FAR / ROOT; j++) for (let i = 0; i < 2 * FAR / ROOT; i++) roots.push([i - fallsExtent * 2 / ROOT, j - fallsExtent * 2 / ROOT])
  const away = ([i, j]: [number, number]) => Math.hypot((i + .5) * ROOT - fallsExtent - u.uCam.value.x, (j + .5) * ROOT - fallsExtent - u.uCam.value.z)

  function daylight() {
    const { uSunTint: { value: t }, uSkyTint: { value: k }, zenith: { value: z }, uHaze: { value: h } } = weather, m = LIGHT.morning, s = LIGHT.sky
    u.uSunCol.value.set(LIGHT.sun[0] * t.x / m[0], LIGHT.sun[1] * t.y / m[1], LIGHT.sun[2] * t.z / m[2])
    u.uGlow.value.set(LIGHT.glow[0] * t.x, LIGHT.glow[1] * t.y, LIGHT.glow[2] * t.z).multiplyScalar(weather.uSunlight.value)
    u.uAmb.value.set(LIGHT.ambient[0] * k.x / s[0], LIGHT.ambient[1] * k.y / s[1], LIGHT.ambient[2] * k.z / s[2])
    u.uZen.value.set(z.r, z.g, z.b); u.uHor.value.set(h.r, h.g, h.b)
    u.uExpo.value = EXPOSURE * weather.uLight.value
    const { vis, fog, moist, groundLow } = layer.uniforms
    if (layer.active) u.uAir.value.set(vis.value, fog.value, moist.value, groundLow.value); else u.uAir.value.set(1e6, 0, 0, 0)
  }

  function update(camera: PerspectiveCamera, dt: number) {
    camera.updateMatrixWorld()
    const eye = u.uCam.value.setFromMatrixPosition(camera.matrixWorld)
    u.uTime.value += dt
    daylight()
    camera.getWorldDirection(ahead)
    const flat = Math.hypot(ahead.x, ahead.z) || 1
    treeMaterial.uniforms.uFwd.value.set(ahead.x / flat, ahead.z / flat).multiplyScalar(Math.min(1, flat * 1.6))
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    roots.sort((a, b) => away(a) - away(b))
    const edge = readGrid(world.sd, lowSize, eye.x, eye.z)
    for (const land of layers) {
      const under = land.upper ? Math.max(readGrid(world.bed, topSize, eye.x, eye.z), 1900) : lowerWater + Math.max(0, readGrid(world.low, lowSize, eye.x, eye.z))
      land.own.uAgl2.value = Math.max(0, land.upper ? Math.abs(eye.y - under) : eye.y - under) ** 2
      const all = Object.values(land.lists)
      for (const list of all) list.clear()
      for (const [i, j] of roots) visit(land, LODS - 1, i, j)
      for (const list of all) list.send()
      const over = land.upper ? edge < 0 : edge > 0
      land.waves?.update(over ? eye.y - (land.upper ? fallsWaterNear(eye.x, eye.z) : lowerWater) : -1)
    }
    for (const piece of pieces) {
      const d = piece.middle.distanceTo(eye), level = d < wallRange ? 0 : d < wallRange * 2.6 ? 1 : 2
      if (level !== piece.level) cliffs.setGeometryIdAt(piece.instance, piece.levels[piece.level = level])
    }
    trees.visible = eye.y < (edge < 0 ? 3400 : 1500)
    birds.visible = eye.distanceToSquared(flock) < 2.5e7
  }

  let quality: FallsQuality | null = null
  function setQuality(name: FallsQuality) {
    if (name === quality) return
    quality = name
    const q = FALLS_QUALITY[name]
    u.uR0.value = q.range; wallRange = q.walls
    for (const m of materials) {
      m.defines.WSTEPS = q.water
      if (m !== treeMaterial) m.defines.MIST_STEPS = q.mist
      if (q.fine) m.defines.FINE = 1; else delete m.defines.FINE
      if (m.defines.ALPS && !q.fine) m.defines.LOW_DETAIL = 1; else delete m.defines.LOW_DETAIL
      m.needsUpdate = true
    }
    for (const mesh of sprays) mesh.visible = q.spray
    treeMaterial.uniforms.uN.value = q.trees; treeGeometry.instanceCount = q.trees ** 2
    // The wave grids copy the water's settings, so they are built again with them.
    for (const land of layers) {
      land.waves?.mesh.removeFromParent(); land.waves?.dispose()
      land.waves = createWaveGrid(land.open, { head: land.head })
      land.waves.mesh.renderOrder = 2
      group.add(land.waves.mesh)
    }
    if (sharp?.width !== q.shade) { sharp?.dispose(); sharp = shadeTarget(q.shade); for (const _ of bake(sharp, 1, 1)); u.tShade.value = sharp.texture }
  }
  return {
    group, setQuality, setSun, update,
    dispose() { for (const land of layers) { land.waves?.mesh.removeFromParent(); land.waves?.dispose() } sharp?.dispose(); for (const thing of owned) thing.dispose() },
  }
}
