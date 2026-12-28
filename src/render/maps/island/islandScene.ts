/*
Alpine Island as drawn: ground, lake and sea, woods, the base, the dish and its shadow. Ported from the
map author's example/alpine-island/island.js; the shaders are in islandShaders.ts, the ground and the
buildings in content/maps/islandWorld.ts, and what made the pictures in scripts/alpine-island/.

It writes linear colour: the flight scene's composite tone maps it. The materials take no Three.js
lights, shadows or fog; the light is baked here, again on each `setSun`.
*/
import {
  Box3, BufferGeometry, Camera, CanvasTexture, CustomBlending, DataTexture, DepthTexture, DoubleSide,
  Float32BufferAttribute, FloatType, Frustum, GLSL3, Group, InstancedBufferGeometry, LessEqualCompare, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, RedFormat, Scene, ShaderMaterial,
  SrcAlphaFactor, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget, ZeroFactor,
  type IUniform, type PerspectiveCamera, type Texture, type WebGLRenderer,
} from 'three'
import { islandDish, islandGrid, islandRunway } from '../../../content/maps/islandLayout'
import { DISH, dishPose } from '../../../content/maps/islandStructures'
import { islandLevel, type IslandWorld } from '../../../content/maps/islandWorld'
import { surfaceTexture } from '../../range/Landscape'
import { createWaveGrid } from '../../water/grid'
import type { BakeSlice, FlightWeather } from '../../weather/FlightWeather'
import type { MountainArt } from '../mountainArt'
import { instances, treeTiles } from '../trees'
import { builtFragment, builtVertex, groundFragment, hillPass, mixPass, normalPass, patchVertex, seaVertex, squareVertex, TREE_CELLS, treeFragment, treeVertex, waterFragment, waterHead } from './islandShaders'

const { size: N, cell: CELL, half: HALF } = islandGrid

/** `range`: metres to which the finest ground is drawn. `trees`: how far they stand with three tiers, and at all. */
export const ISLAND_QUALITY = {
  low: { range: 850, trees: [600, 2800], shadow: 2048, rock: 1, water: 7 },
  medium: { range: 1200, trees: [900, 5000], shadow: 4096, rock: 2, water: 14 },
  high: { range: 1700, trees: [1500, 8000], shadow: 4096, rock: 3, water: 22 },
} as const
export type IslandQuality = keyof typeof ISLAND_QUALITY

/*
The author's light at 08:12 (island.js setTime), as light on a surface: the sun, the sky from above and
the ground's glow from below. The weather's tints multiply it; `morning` and `sky` are those tints at
that hour, so there the map looks as its author lit it.
*/
const LIGHT = { sun: [1.317, 1.08, .822], ambient: [.22, .345, .596], bounce: [.13, .165, .159], morning: [1, .906, .866], sky: [1.175, .989, .93] }
const EXPOSURE = 1.42

/** Seconds between redraws of the turning dish's shadow. */
const DISH_SHADOW = .12
const DRAFT = 512, SHARP = 1024, TILES = 4, FADE = 10

export interface IslandArt extends MountainArt { masks: Texture; roads: Texture; foam: Texture }
export type IslandScene = ReturnType<typeof createIslandScene>

export function createIslandScene(renderer: WebGLRenderer, world: IslandWorld, art: IslandArt, weather: FlightWeather['uniforms']) {
  const { heights } = world, group = new Group()
  group.name = 'AlpineIsland'
  const heightMap = new DataTexture(heights, N, N, RedFormat, FloatType)
  heightMap.needsUpdate = true
  const numbers = runwayNumbers(), surface = surfaceTexture(), wide = { minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false } as const
  const normals = new WebGLRenderTarget(N, N, { ...wide, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, anisotropy: 8 })
  const draft = new WebGLRenderTarget(DRAFT, DRAFT, wide), sharp = new WebGLRenderTarget(SHARP, SHARP, wide), hills = new WebGLRenderTarget(SHARP, SHARP, wide)

  const shared = {
    tH: { value: heightMap }, tN: { value: normals.texture }, tMask: { value: art.masks }, tLight: { value: hills.texture }, tGround: { value: art.ground },
    uSun: weather.uSun, uCloudShade: weather.uCloudShade, uShadeFrame: weather.uShadeFrame, uSunlight: weather.uSunlight, uSeconds: weather.uSeconds, uSnow: weather.uSnow,
    uSunCol: { value: new Vector3() }, uAmb: { value: new Vector3() }, uBounce: { value: new Vector3() }, uZen: { value: new Vector3() }, uHor: { value: new Vector3() },
    uExpo: { value: 1 }, uNight: { value: 0 },
  }
  const { x, z, angle } = islandRunway
  const range = { value: 1700 }, cast = { value: new Vector2() }
  const base = shadowView(3700, new Vector3(2400, 200, 5100)), turning = shadowView(1.36 * islandDish.radius, new Vector3(islandDish.x, islandDish.height + islandDish.hub * .8, islandDish.z))
  const built = { tBase: { value: null as DepthTexture | null }, tDish: { value: null as DepthTexture | null }, uBaseView: { value: base.view }, uDishView: { value: turning.view }, uCast: cast }

  /* ---------- Drawn over a square: normals once, the mountains' shadow with each sun ---------- */
  const bakedSun = new Vector3(0, 1, 0), square = new Mesh(new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)))
  square.frustumCulled = false
  const squareScene = new Scene().add(square), squareCamera = new Camera()
  const size = { value: new Vector2() }, sharpness = { value: 0 }
  const pass = (fragmentShader: string, uniforms: Record<string, IUniform> = {}) => new ShaderMaterial({
    glslVersion: GLSL3, vertexShader: squareVertex, fragmentShader, depthTest: false, depthWrite: false, uniforms: { tH: shared.tH, uKey: { value: bakedSun }, uSize: size, ...uniforms },
  })
  const passes = { normal: pass(normalPass), hill: pass(hillPass), mix: pass(mixPass, { tDraft: { value: draft.texture }, tSharp: { value: sharp.texture }, uSharp: sharpness }) }
  /** Draws into a target and leaves the renderer as it was. */
  const into = (target: WebGLRenderTarget, scene: Scene, camera: Camera, clear: boolean) => {
    const before = renderer.getRenderTarget(), auto = renderer.autoClear
    renderer.autoClear = clear; renderer.setRenderTarget(target); renderer.render(scene, camera)
    renderer.setRenderTarget(before); renderer.autoClear = auto
  }
  const draw = (target: WebGLRenderTarget, material: ShaderMaterial) => { square.material = material; size.value.set(target.width, target.height); into(target, squareScene, squareCamera, false) }
  draw(normals, passes.normal)

  /* ---------- Ground, lake and sea ---------- */
  const land = new ShaderMaterial({
    glslVersion: GLSL3, vertexShader: patchVertex, fragmentShader: groundFragment, defines: { ROCK: 3 },
    uniforms: { ...shared, ...built, tRock: { value: art.rock }, tRoads: { value: art.roads }, tNum: { value: numbers }, uRange: range, uRunway: { value: new Vector4(x, z, Math.cos(angle), Math.sin(angle)) } },
  })
  // The edge of the water blends over the land's: a smooth shoreline from any distance.
  const wet = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } as const
  const waterUniforms = { ...weather, ...shared, uSurface: { value: surface }, tFoam: { value: art.foam }, uRange: range, uGridActive: { value: false } }
  const inland = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: patchVertex, fragmentShader: waterFragment, uniforms: waterUniforms, ...wet })
  const offshore = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: seaVertex, fragmentShader: waterFragment, uniforms: waterUniforms, side: DoubleSide, ...wet })
  const patches = patchGeometry(), wetPatches = patchGeometry(patches.geometry)
  const add = (geometry: BufferGeometry, material: ShaderMaterial, name: string, order = 0) => {
    const mesh = new Mesh(geometry, material)
    mesh.name = name; mesh.frustumCulled = false; mesh.renderOrder = order; group.add(mesh)
    return mesh
  }
  add(patches.geometry, land, 'Ground')
  const lake = add(wetPatches.geometry, inland, 'Water', 1)
  add(seaGeometry(), offshore, 'Sea', 1)
  let waves: ReturnType<typeof createWaveGrid> | null = null

  /* ---------- Woods ---------- */
  const treeRange = { value: new Vector2() }
  const treeMaterial = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: treeVertex, fragmentShader: treeFragment, side: DoubleSide, uniforms: { ...shared, uTrees: treeRange } })
  const near = treeTiles(true, 260, TREE_CELLS), distant = treeTiles(false, 3200, TREE_CELLS), wooded = woodTiles(art.masks)
  add(near.geometry, treeMaterial, 'Trees'); add(distant.geometry, treeMaterial, 'Far trees')

  /* ---------- The base and the dish ---------- */
  const wall = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: builtVertex, fragmentShader: builtFragment, side: DoubleSide, uniforms: { ...shared, ...built } })
  add(world.base.geometry(), wall, 'Base').frustumCulled = true
  const dish = new Group(), alidade = new Group(), reflector = new Group()
  dish.position.set(islandDish.x, islandDish.height, islandDish.z); dish.scale.setScalar(DISH.scale)
  reflector.position.y = DISH.axis
  for (const [part, name] of [[dish, 'ground'], [alidade, 'alidade'], [reflector, 'reflector']] as const) part.add(new Mesh(world.dish[name].geometry(), wall))
  dish.add(alidade); alidade.add(reflector); dish.name = 'Dish'; group.add(dish)
  const aim = (seconds: number) => {
    const { azimuth, elevation } = dishPose(seconds)
    alidade.rotation.y = azimuth; reflector.rotation.x = Math.PI / 2 - elevation
  }
  aim(weather.uSeconds.value)

  // Seen from the sun into two depth pictures: all that stands still, redrawn when the sun moves, and
  // the dish alone, redrawn as it turns.
  const depthOnly = new MeshBasicMaterial({ side: DoubleSide, colorWrite: false })
  const stillCasters = new Scene(), turningCasters = new Scene()
  const caster = (mesh: Mesh) => { const twin = new Mesh(mesh.geometry, depthOnly); twin.matrixAutoUpdate = false; twin.matrixWorldAutoUpdate = false; twin.frustumCulled = false; twin.userData.of = mesh; return twin }
  group.traverse(object => { if (object instanceof Mesh && object.material === wall) (object.parent === alidade || object.parent === reflector ? turningCasters : stillCasters).add(caster(object)) })
  let basePicture: WebGLRenderTarget | null = null
  const dishPicture = depthPicture(1024)
  built.tDish.value = dishPicture.depthTexture
  const castInto = (target: WebGLRenderTarget, scene: Scene, camera: Camera) => {
    group.updateMatrixWorld()
    for (const twin of scene.children) twin.matrixWorld.copy((twin.userData.of as Mesh).matrixWorld)
    into(target, scene, camera, true)
  }
  const castBase = () => { base.look(bakedSun); if (basePicture) castInto(basePicture, stillCasters, base.camera) }
  const castDish = () => { turning.look(bakedSun); castInto(dishPicture, turningCasters, turning.camera) }

  /* ---------- What is in view ---------- */
  const pyramid = groundPyramid(heights), frustum = new Frustum(), projection = new Matrix4(), box = new Box3(), eye = new Vector3()
  const setBox = (level: number, i: number, j: number) => {
    const { n, low, high } = pyramid[level], side = 32 * CELL * 2 ** level, k = j * n + i
    box.min.set(i * side - HALF, low[k], j * side - HALF); box.max.set((i + 1) * side - HALF, high[k], (j + 1) * side - HALF)
  }
  /** Draws a square, or one of its four quarters, with points `2 ** level` cells apart. */
  const emit = (level: number, i: number, j: number, quarter?: number) => {
    const step = 2 ** level, holdsWater = pyramid[level].wet[j * pyramid[level].n + i]
    for (let k = 0; k < 4; k++) if (quarter === undefined || quarter === k) {
      const cx = (i * 32 + (k & 1) * 16) * step, cz = (j * 32 + (k >> 1) * 16) * step
      patches.put(cx, cz, step)
      if (holdsWater) wetPatches.put(cx, cz, step)
    }
  }
  const visit = (level: number, i: number, j: number) => {
    setBox(level, i, j)
    if (!frustum.intersectsBox(box)) return
    const finer = range.value * 2 ** (level - 1)
    if (level === 0 || box.distanceToPoint(eye) >= finer) { emit(level, i, j); return }
    for (let k = 0; k < 4; k++) {
      const a = i * 2 + (k & 1), b = j * 2 + (k >> 1)
      setBox(level - 1, a, b)
      if (!frustum.intersectsBox(box)) continue
      if (box.distanceToPoint(eye) < finer) visit(level - 1, a, b); else emit(level, i, j, k)
    }
  }
  const plant = () => {
    const tile = 256, side = 96, { x: nearest, y: reach } = treeRange.value
    const at = (v: number) => Math.min(side - 1, Math.max(0, Math.floor((v + HALF) / tile)))
    for (let j = at(eye.z - reach); j <= at(eye.z + reach); j++) for (let i = at(eye.x - reach); i <= at(eye.x + reach); i++) {
      if (!wooded[j * side + i]) continue
      const tx = i * tile - HALF, tz = j * tile - HALF, { n, low, high } = pyramid[0], k = Math.min(n - 1, Math.floor(j * tile / 384)) * n + Math.min(n - 1, Math.floor(i * tile / 384))
      box.min.set(tx, low[k] - 120, tz); box.max.set(tx + tile, high[k] + 160, tz + tile)
      const away = box.distanceToPoint(eye)
      if (away > reach || !frustum.intersectsBox(box)) continue
      if (away >= nearest || !near.put(tx, tz)) distant.put(tx, tz)
    }
  }

  let shadowAge = 0
  /** `sunHeight`: the y of the direction to the sun itself, below 0 at night. */
  function update(camera: PerspectiveCamera, dt: number, sunHeight: number) {
    camera.updateMatrixWorld()
    eye.setFromMatrixPosition(camera.matrixWorld)
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    for (const list of [patches, wetPatches, near, distant]) list.start()
    visit(pyramid.length - 1, 0, 0); plant()
    for (const list of [patches, wetPatches, near, distant]) list.finish()
    lake.visible = wetPatches.geometry.instanceCount > 0
    daylight(sunHeight)
    aim(weather.uSeconds.value)
    if ((shadowAge += dt) > DISH_SHADOW) { shadowAge = 0; castDish() }
    waves?.update(eye.y - weather.uWaterLevel.value)
  }

  /** The weather's light on this map. */
  function daylight(sunHeight: number) {
    const { uSunTint: { value: t }, uSkyTint: { value: k }, zenith: { value: z }, uHaze: { value: h } } = weather, { sun, ambient, bounce, morning, sky } = LIGHT
    shared.uSunCol.value.set(sun[0] * t.x / morning[0], sun[1] * t.y / morning[1], sun[2] * t.z / morning[2])
    shared.uAmb.value.set(ambient[0] * k.x / sky[0], ambient[1] * k.y / sky[1], ambient[2] * k.z / sky[2])
    shared.uBounce.value.set(bounce[0] * k.x / sky[0], bounce[1] * k.y / sky[1], bounce[2] * k.z / sky[2])
    shared.uZen.value.set(z.r, z.g, z.b); shared.uHor.value.set(h.r, h.g, h.b)
    shared.uExpo.value = EXPOSURE * weather.uLight.value
    const dusk = Math.min(1, Math.max(0, (sunHeight - .02) / .2))
    shared.uNight.value = 1 - dusk * dusk * (3 - 2 * dusk)
  }

  /* ---------- Shadows that follow the sun ---------- */
  let baked = false
  const step = (to: number) => { const d = to - sharpness.value; sharpness.value = Math.abs(d) <= 1 / FADE ? to : sharpness.value + Math.sign(d) / FADE; draw(hills, passes.mix) }
  function* fade(to: number): Generator<BakeSlice> { while (sharpness.value !== to) { step(to); yield true } }
  function* bakeSharp(): Generator<BakeSlice> {
    const s = SHARP / TILES
    sharp.scissorTest = true
    for (let j = 0; j < TILES; j++) for (let i = 0; i < TILES; i++) { sharp.scissor.set(i * s, j * s, s, s); draw(sharp, passes.hill); yield true }
  }
  /** Towards the sun or the moon. A draft first, then the sharp shadow in slices; all at once when the time jumps. */
  function* setSun(sun: Vector3, atOnce = false): Generator<BakeSlice> {
    if (baked && bakedSun.distanceToSquared(sun) < 1e-8) return
    baked = false
    bakedSun.copy(sun).normalize()
    castBase(); castDish(); draw(draft, passes.hill)
    if (!atOnce) { step(0); yield 'draft'; yield* fade(0) }
    yield* bakeSharp()
    if (atOnce) { sharpness.value = 1; draw(hills, passes.mix) } else yield* fade(1)
    baked = true
  }

  function setQuality(name: IslandQuality) {
    const quality = ISLAND_QUALITY[name], low = name === 'low' ? { LOW_DETAIL: 1 } : {}
    range.value = quality.range; treeRange.value.set(quality.trees[0], quality.trees[1])
    land.defines = { ROCK: quality.rock }; land.needsUpdate = true
    for (const material of [inland, offshore]) { material.defines = { ALPS: 1, ISLAND: 1, WSTEPS: quality.water, ...low }; material.needsUpdate = true }
    // The wave grid copies the water material's settings, so it is built again with them.
    waves?.mesh.removeFromParent(); waves?.dispose()
    waves = createWaveGrid(inland, { head: waterHead }); waves.mesh.renderOrder = 1; group.add(waves.mesh)
    if (basePicture?.width !== quality.shadow) {
      basePicture?.depthTexture?.dispose(); basePicture?.dispose()
      basePicture = depthPicture(quality.shadow); built.tBase.value = basePicture.depthTexture
      cast.value.set(1.3 / quality.shadow, 1.3 / dishPicture.width)
      castBase()
    }
  }

  return {
    group, update, setSun, setQuality,
    dispose() {
      waves?.mesh.removeFromParent(); waves?.dispose()
      group.traverse(object => { if (object instanceof Mesh) object.geometry.dispose() })
      square.geometry.dispose()
      for (const material of [land, inland, offshore, treeMaterial, wall, depthOnly, ...Object.values(passes)]) material.dispose()
      for (const picture of [basePicture, dishPicture]) { picture?.depthTexture?.dispose(); picture?.dispose() }
      for (const item of [heightMap, numbers, surface, normals, draft, sharp, hills]) item.dispose()
    },
  }
}

/* ---------- Pieces ---------- */

function depthPicture(size: number) {
  const target = new WebGLRenderTarget(size, size, { format: RedFormat, generateMipmaps: false, depthTexture: new DepthTexture(size, size, UnsignedIntType) })
  const depth = target.depthTexture!
  depth.compareFunction = LessEqualCompare; depth.minFilter = depth.magFilter = LinearFilter
  return target
}

/** A camera at the sun that looks at a circle of `radius`, and the matrix from the world into its picture (0–1). */
function shadowView(radius: number, centre: Vector3) {
  const far = 24_000, camera = new OrthographicCamera(-radius, radius, radius, -radius, 0, far), view = new Matrix4()
  // A little nearer to the light than it is: a face does not shade itself.
  const picture = new Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5 - 2.2 / far, 0, 0, 0, 1)
  return {
    camera, view,
    look(sun: Vector3) {
      camera.position.copy(centre).addScaledVector(sun, far * .4)
      camera.up.set(0, Math.abs(sun.y) > .98 ? 0 : 1, Math.abs(sun.y) > .98 ? 1 : 0)
      camera.lookAt(centre); camera.updateMatrixWorld(); camera.updateProjectionMatrix()
      view.copy(picture).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse)
    },
  }
}

/** 16 × 16 cells. `like`: the same shape, for another list. */
function patchGeometry(like?: InstancedBufferGeometry) {
  const geometry = new InstancedBufferGeometry(), n = 16
  if (like) { geometry.setAttribute('position', like.getAttribute('position')); geometry.setIndex(like.index) } else {
    const points: number[] = [], index: number[] = []
    for (let z = 0; z <= n; z++) for (let x = 0; x <= n; x++) points.push(x, 0, z)
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) { const a = z * (n + 1) + x, c = a + n + 1; index.push(a, c + 1, a + 1, a, c, c + 1) }
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3)); geometry.setIndex(index)
  }
  return instances(geometry, 'patchAt', 3, 6000)
}

/** Square rings from the map's edge to the horizon. */
function seaGeometry() {
  const points: number[] = [], index: number[] = [], rings = [HALF - 24, 16_000, 24_000, 45_000, 110_000], around = 32
  for (const r of rings) for (let i = 0; i < around; i++) {
    const s = i % 8 / 4 - 1, [x, z] = [[s, -1], [1, s], [-s, 1], [-1, -s]][Math.floor(i / 8)]
    points.push(x * r, 0, z * r)
  }
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < around; i++) {
    const a = k * around + i, b = k * around + (i + 1) % around
    index.push(a, b, a + around, b, b + around, a + around)
  }
  const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3))
  geometry.setIndex(index)
  return geometry
}

/** Which tiles of 256 m hold any wood (the mask's blue). */
function woodTiles(masks: Texture) {
  const side = 96, canvas = document.createElement('canvas')
  canvas.width = canvas.height = side
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingQuality = 'high'; context.drawImage(masks.image as CanvasImageSource, 0, 0, side, side)
  const { data } = context.getImageData(0, 0, side, side)
  return Uint8Array.from({ length: side * side }, (_, i) => data[i * 4 + 2] < 5 ? 0 : 1)
}

/** Lowest and highest point of each square of 32 cells and whether it holds water, then of squares twice as wide, up to the whole map. */
function groundPyramid(heights: Float32Array) {
  interface Level { n: number; low: Float32Array; high: Float32Array; wet: Uint8Array }
  const level = (n: number): Level => ({ n, low: new Float32Array(n * n).fill(1e9), high: new Float32Array(n * n), wet: new Uint8Array(n * n) })
  const first = level(N / 32), levels = [first]
  for (let j = 0; j < first.n; j++) for (let i = 0; i < first.n; i++) {
    const k = j * first.n + i
    for (let z = j * 32; z <= Math.min(N - 1, j * 32 + 32); z++) for (let x = i * 32; x <= Math.min(N - 1, i * 32 + 32); x++) {
      const ground = heights[z * N + x], water = islandLevel(x * CELL - HALF, z * CELL - HALF), top = Math.max(ground, water)
      first.low[k] = Math.min(first.low[k], top); first.high[k] = Math.max(first.high[k], top)
      if (ground < water + 1) first.wet[k] = 1
    }
  }
  for (let below = first; below.n > 1;) {
    const next = level(below.n / 2)
    for (let j = 0; j < below.n; j++) for (let i = 0; i < below.n; i++) {
      const k = j * below.n + i, up = (j >> 1) * next.n + (i >> 1)
      next.low[up] = Math.min(next.low[up], below.low[k]); next.high[up] = Math.max(next.high[up], below.high[k]); next.wet[up] |= below.wet[k]
    }
    levels.push(next); below = next
  }
  return levels
}

/** The two runway numbers side by side, white on black. */
function runwayNumbers() {
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d')!
  canvas.width = 512; canvas.height = 256
  c.fillStyle = '#000'; c.fillRect(0, 0, 512, 256)
  c.fillStyle = '#fff'; c.font = '700 250px "Arial Narrow",Arial,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'
  islandRunway.names.forEach((name, i) => { c.save(); c.translate(128 + i * 256, 136); c.scale(.82, 1.08); c.fillText(name, 0, 0); c.restore() })
  const texture = new CanvasTexture(canvas)
  texture.anisotropy = 8
  return texture
}
