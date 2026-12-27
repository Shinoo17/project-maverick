/*
The volumetric weather of a flight: clouds, their shadows, high ice, god rays, fog, snow and dust,
lightning and the northern lights. Ported from example/Strata-Weather.html; the shaders are in
glsl.ts. A frame goes like this (vapor/CondensationVolume.ts calls it):

1. `prepare`: the cloud shadow map, which the ground reads, and the aurora, which the sky reads.
2. The opaque scene is drawn, with what `hold` marks as transparent left out.
3. `march`: the distance to the scene, the clouds at reduced resolution, their smoothing.
4. The transparent objects are drawn, `overlay` first: it lays the clouds over the opaque scene, so
   smoke, tracers and flames near the camera stay in front of the clouds behind them.

A known limit: a far transparent object inside or behind a cloud is not dimmed by it.
*/
import {
  BufferGeometry, Color, CustomBlending, Data3DTexture, DataTexture, DataUtils, Float32BufferAttribute, GLSL3, HalfFloatType, LinearFilter, LinearMipmapLinearFilter,
  MathUtils, Matrix3, Matrix4, Mesh, NearestFilter, OneFactor, RawShaderMaterial, RedFormat, RepeatWrapping, RGBAFormat, SRGBColorSpace, SrcAlphaFactor, TextureLoader,
  Vector2, Vector3, Vector4, WebGLRenderTarget, type Camera, type DepthTexture, type FogExp2, type IUniform, type Object3D, type PerspectiveCamera, type Scene, type WebGLRenderer,
} from 'three'
import { auroraPalettes, type SkyLook } from '../../../game/weather/tuning'
import type { WeatherState } from '../../../game/weather/WeatherSystem'
import type { MoonPassage } from '../../../game/weather/eclipse'
import type { CloudQuality, EffectQuality } from '../../graphicsSettings'
import { moonDirection, type SkyLight } from '../sky'
import { Aurora } from './aurora'
import { cloudDensity, cloudTop, type CloudShape } from './field'
import { createFlakes, flakeCounts } from './flakes'
import { cloudBase, SUN_RADIUS, densityShader, distanceShader, fullScreen, marchShader, overlayShader, resolveShader, shadeShader } from './glsl'
import { Lightning } from './lightning'
import { CLOUD_JITTER, CLOUD_VOLUME, loadCloudNoise } from './noise'

/** What the weather needs to know about a map. Metres. */
export interface MapAir {
  /** Where a preset's cloud base hangs here. The presets measure it from the example's high valley. */
  cloudBase: (preset: number) => number
  /** Lowest ground of the map: fog lies on it. */
  floor: number
  /** Ground height, and the side of the square it is known in. */
  ground: (x: number, z: number) => number
  span: number
  /** A part of the map where the clouds hang lower and close up, for a plain under a plateau: it comes in between
   * two places on z, `drop` metres lower, with at least `cover` (0–1). West of the middle its edge turns north by `slant`. */
  lowDeck?: { from: number; to: number; slant: number; drop: number; cover: number }
}

/**
[share of the width and height, most pixels, steps along a ray, light effort, shadow map size, frames between shadow maps]
Lighter than the example's levels: here the clouds share the frame with a landscape and a battle. The
pixel limit keeps their cost from growing with the screen.
*/
export const cloudModes: Record<Exclude<CloudQuality, 'off'>, readonly [number, number, number, number, number, number]> = {
  low: [.36, .34e6, 24, 1, 128, 3], medium: [.46, .56e6, 44, 2, 256, 3], high: [.56, .84e6, 64, 2.6, 384, 2], ultra: [.72, 1.4e6, 84, 3, 512, 2],
}
const levels = ['low', 'medium', 'high', 'ultra'] as const
/** What the clouds are drawn with: a level's numbers, and in their place those the Studio sets by hand. */
export function cloudDrawing(level: Exclude<CloudQuality, 'off'>, look?: Pick<SkyLook, 'cloudScale' | 'cloudSteps' | 'cloudLightSteps'>) {
  const [share, pixels, steps, light] = cloudModes[level]
  return {
    share: look?.cloudScale ? look.cloudScale / 100 : share,
    /** A share set by hand is meant as it is, however large the screen. */
    pixels: look?.cloudScale ? Infinity : pixels,
    steps: look?.cloudSteps || steps,
    lightSteps: look?.cloudLightSteps || Math.floor(1 + light * 1.55),
  }
}
/** The share of a picture's width and height the clouds get, within the pixel limit. */
export const cloudShare = ({ share, pixels }: { share: number; pixels: number }, width: number, height: number) => Math.min(share, 1, Math.sqrt(pixels / (width * height)))
/** Half a turn of small offsets, so a still picture settles without drifting. */
const phases = [1, -1, .35, -.35, -.74, .74, -.14, .14]
const HEIGHTS = 192
const up = new Vector3(0, 1, 0), north = new Vector3(1, 0, 0)
/** Right and up on screen for an eye that looks towards `to`, the horizon level. */
function facing(to: Vector3, right: Vector3, top: Vector3) {
  right.crossVectors(to, Math.abs(to.y) > .9999 ? north : up).normalize()
  top.crossVectors(right, to)
}
/** The moon crosses the sun on a slant. */
const path = new Vector2(Math.cos(.42), Math.sin(.42))

const uniform = <T>(value: T): IUniform<T> => ({ value })
function layerUniforms() {
  const u: Record<string, IUniform> = {}
  for (const name of ['vol', 'blue', 'blurSource', 'haloMap', 'polarMap', 'heightTex', 'distanceMap', 'cloudMap', 'zMap', 'oldCloud', 'oldData', 'shadeMap', 'sceneDepth']) u[name] = uniform(null)
  for (const name of ['lastEye', 'eye', 'sun', 'key', 'sunRGB', 'zen', 'hzn', 'boltPos', 'boltEnd', 'boltRGB', 'advect', 'flightV', 'particleFlow', 'gust']) u[name] = uniform(new Vector3())
  for (const name of ['arcLow', 'arcMid', 'arcHigh', 'arcPink']) u[name] = uniform(new Color())
  for (const name of ['blurAxis', 'px', 'cpx', 'windOff', 'cloudOff', 'shadowOrigin']) u[name] = uniform(new Vector2(1, 1))
  for (const name of ['clock', 'aspect', 'focal', 'base', 'thick', 'cover', 'rho', 'scale', 'rain', 'moist', 'fog', 'vis', 'sheet', 'storm', 'bow', 'detail', 'steps', 'lights', 'lightSteps', 'spark', 'ambient', 'scatter', 'daylight', 'evo', 'turb', 'phase', 'taa', 'shafts', 'shadows', 'bank', 'ice', 'sand', 'arcTime', 'arcWave', 'arcArea', 'arcAltitude', 'arcPower', 'arcPulse', 'groundLow', 'shadeBase', 'landEnd']) u[name] = uniform(0)
  u.axis = uniform(new Matrix3()); u.lastVP = uniform(new Matrix4()); u.unproject = uniform(new Matrix4())
  u.moonDir = uniform(moonDirection)
  for (const name of ['moonX', 'moonY', 'sunX', 'sunY', 'sunDisc']) u[name] = uniform(new Vector3())
  facing(moonDirection, u.moonX.value, u.moonY.value)
  u.moonMap = uniform(null); u.eclipse = uniform(new Vector4(0, 0, 1, 0)); u.moonSize = uniform(SUN_RADIUS); u.pixel = uniform(.001)
  u.refine = uniform(new Vector4()); u.aerosol = uniform(0)
  u.lowDeck = uniform(new Vector4()); u.deckSlant = uniform(0)
  u.heightSpan = uniform(1); u.scale.value = u.focal.value = u.aspect.value = 1
  u.windOff.value.set(4, 0); u.cloudOff.value.set(4, 0)
  return u
}

export interface LayerFrame {
  /** The weather with its cloud base already on this map. */
  weather: Readonly<WeatherState>; look: Readonly<SkyLook>; light: SkyLight; toSun: Vector3
  /** Where the wind blows to, unit length. */
  wind: { x: number; z: number }
  clock: number; dt: number; reset: boolean
  camera: PerspectiveCamera; velocity: Vector3
  quality: CloudQuality; flakes: EffectQuality; reducedMotion: boolean
  /** Strength of the northern lights, 0–1. */
  aurora: number
  /** The moon on its way past the sun. */
  moon: MoonPassage
}

const cloudTarget = (count: number) => new WebGLRenderTarget(1, 1, { count, type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })

export class WeatherLayer {
  readonly uniforms = layerUniforms()
  readonly lightning = new Lightning(this.uniforms)
  readonly flakes = createFlakes(this.uniforms)
  /** Drawn first among the transparent objects. */
  readonly overlay: Mesh<BufferGeometry, RawShaderMaterial>
  /** Shadow map of the clouds, for the ground (cloudLight.ts). */
  readonly shade = new WebGLRenderTarget(1, 1, { type: HalfFloatType, format: RedFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })
  /** Centre of that map, world metres. */
  readonly shadeOrigin = new Vector2()
  /** The volume is drawn this frame. Otherwise the sky shows its flat cloud sheet. */
  active = false
  /** Cloud shadows are in `shade`. */
  shaded = false
  /** Cloud at the camera, 0–1. */
  inCloud = 0
  /** Frames a paused picture still needs before its clouds stand still. */
  settling = 0

  /** exp² haze for the transparent objects, per metre: the overlay's air has already covered the solid ones. */
  airDensity = 0

  private readonly screen = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  private readonly quad = new Mesh<BufferGeometry, RawShaderMaterial>(this.screen)
  private readonly passes: Record<'distance' | 'shade' | 'march' | 'resolve', RawShaderMaterial>
  private readonly aurora = new Aurora(this.uniforms, this.screen)
  private readonly distance = new WebGLRenderTarget(1, 1, { type: HalfFloatType, format: RedFormat, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter })
  private readonly raw = cloudTarget(2)
  private previous = cloudTarget(2)
  private next = cloudTarget(2)
  private volume: Uint8Array | null = null
  private mode: typeof levels[number] = 'high'
  private scale = .68
  private history = false
  private frame = 0
  private shadeAge = Infinity
  private readonly lastEye = new Vector3(NaN)
  private loading: symbol | null = null
  private capable = true
  private look?: Readonly<SkyLook>
  private readonly held: Object3D[] = []
  private readonly masks: number[] = []

  /** A plain grey moon, until its picture is there. */
  private readonly plainMoon = new DataTexture(new Uint8Array([190, 190, 190, 255]), 1, 1)
  private moonPicture = false

  constructor(private readonly map: MapAir) {
    const u = this.uniforms
    this.plainMoon.needsUpdate = true
    u.moonMap.value = this.plainMoon
    const pass = (body: string, density = false) => new RawShaderMaterial({
      glslVersion: GLSL3, uniforms: u, vertexShader: fullScreen, fragmentShader: body === distanceShader ? body : cloudBase + (density ? densityShader : '') + body,
      depthTest: false, depthWrite: false,
    })
    this.passes = { distance: pass(distanceShader), shade: pass(shadeShader, true), march: pass(marchShader, true), resolve: pass(resolveShader) }
    this.quad.frustumCulled = false
    this.overlay = new Mesh(this.screen, pass(overlayShader))
    Object.assign(this.overlay.material, { transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: SrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor })
    this.overlay.frustumCulled = this.overlay.visible = false
    this.overlay.renderOrder = -1e6
    u.shadeMap.value = this.shade.texture
    u.distanceMap.value = this.distance.texture
    u.groundLow.value = u.shadeBase.value = map.floor / 1000
    u.heightSpan.value = map.span / 1000
    const { lowDeck: deck } = map
    if (deck) { u.lowDeck.value.set(deck.from / 1000, deck.to / 1000, deck.drop / 1000, deck.cover); u.deckSlant.value = deck.slant }
  }

  /** Called every frame, also when nothing is drawn: the wind and the storm go on. */
  update(f: LayerFrame) {
    const { weather: w, look, light, camera, dt, wind } = f, u = this.uniforms
    const on = f.quality !== 'off' && this.capable
    this.loadMoon()
    if (on || w.ice + w.sand > 0) this.load()
    if (on) {
      const mode = f.quality as typeof levels[number], size = cloudModes[mode][4], scale = cloudDrawing(mode, look).share
      if (mode !== this.mode || scale !== this.scale || this.shade.width !== size) { this.mode = mode; this.scale = scale; this.shade.setSize(size, size); this.cut() }
    }
    const cut = f.reset || !(this.lastEye.distanceTo(camera.getWorldPosition(u.eye.value)) < 400)
    this.lastEye.copy(u.eye.value)
    u.eye.value.multiplyScalar(.001)
    if (f.reset) {
      u.windOff.value.set(4, 0); u.cloudOff.value.set(4, 0); u.particleFlow.value.set(0, 0, 0)
      u.evo.value = u.arcTime.value = 0; this.lightning.reset()
    }
    if (cut) this.cut()

    const fraction = (key: keyof WeatherState) => w[key] * .01
    const speed = w.wind / 3600, move = speed * dt, t = w.turb * .01, clock = f.clock
    u.advect.value.set(wind.x * move, 0, wind.z * move)
    u.windOff.value.x += u.advect.value.x; u.windOff.value.y += u.advect.value.z
    u.cloudOff.value.x += u.advect.value.x; u.cloudOff.value.y += u.advect.value.z
    // Clouds that change size do it around the eye. From the middle of the map they would race across the sky.
    const size = fraction('scale'), grown = dt > 0 ? size / u.scale.value : 1
    if (grown !== 1) {
      const { x, z } = u.eye.value, off = u.cloudOff.value
      off.set(x + (off.x - x) * grown, z + (off.y - z) * grown)
    }
    u.evo.value += dt * .00024 * w.evolve
    u.gust.value.set(wind.x * speed, 0, wind.z * speed).multiplyScalar(1 + t * (.22 * Math.sin(clock * 1.24) + .115 * Math.sin(clock * 2.03)))
    u.gust.value.x += t * speed * .19 * Math.sin(clock * 1.5)
    u.gust.value.z += t * speed * .24 * Math.cos(clock * .76)
    u.particleFlow.value.addScaledVector(u.gust.value, dt)
    u.flightV.value.copy(f.velocity).multiplyScalar(.001)

    u.sun.value.copy(f.toSun); u.key.value.copy(light.key)
    u.sunRGB.value.copy(light.sun); u.zen.value.copy(light.zenith); u.hzn.value.copy(light.horizon)
    u.sunDisc.value.copy(light.disc)
    facing(f.toSun, u.sunX.value, u.sunY.value)
    // Off the sun there is no moon to see, day or night.
    const { moon } = f, there = 1 - MathUtils.smoothstep(Math.abs(moon.at), .86, 1), along = moon.along * SUN_RADIUS, across = moon.across * SUN_RADIUS
    u.eclipse.value.set(path.x * along - path.y * across, path.y * along + path.x * across, moon.sunlit, there)
    u.moonSize.value = moon.radius * SUN_RADIUS
    u.daylight.value = light.day; u.ambient.value = look.ambient * .01; u.scatter.value = look.scatter * .01
    u.clock.value = clock
    u.base.value = w.base * .001; u.thick.value = w.thick * .001
    u.cover.value = fraction('cover'); u.rho.value = fraction('density'); u.scale.value = size
    u.rain.value = fraction('rain'); u.moist.value = fraction('humidity'); u.fog.value = fraction('fog'); u.vis.value = w.visibility
    // Damp, foggy and murky air holds more haze. A clear day has a little, and its sky stays as it is.
    const refined = look.refined ? .01 : 0
    u.aerosol.value = .008 + .03 * fraction('humidity') ** 2 + .015 * fraction('fog') + .4 / Math.max(8, w.visibility)
    u.refine.value.set(look.sunHaze, look.backlight, look.landDepth, look.sunHaze * .12 * Math.max(0, u.aerosol.value - .015) * Math.exp(-.9 * Math.max(0, u.eye.value.y - u.groundLow.value))).multiplyScalar(refined)
    u.turb.value = t; u.sheet.value = w.sheet; u.storm.value = w.storm; u.bow.value = w.bow
    u.bank.value = w.bank; u.ice.value = w.ice; u.sand.value = w.sand
    // Ground stops at the camera's far plane.
    u.landEnd.value = camera.far * .001

    const detail = levels.indexOf(this.mode), drawing = cloudDrawing(this.mode, look)
    u.detail.value = detail; u.steps.value = drawing.steps; u.lightSteps.value = drawing.lightSteps; u.lights.value = cloudModes[this.mode][3]
    u.shafts.value = look.godRays ? 1 : 0; u.shadows.value = look.cloudShadows ? 1 : 0
    camera.updateMatrixWorld()
    u.axis.value.setFromMatrix4(camera.matrixWorld)
    u.aspect.value = camera.aspect
    u.focal.value = 1 / camera.projectionMatrix.elements[5]

    u.arcPower.value = f.aurora * look.auroraPower * .01 * (1 - light.day)
    u.arcTime.value += dt * look.auroraSpeed * .01
    u.arcWave.value = look.auroraTurb * .01; u.arcArea.value = look.auroraCover * .01; u.arcAltitude.value = look.auroraHeight
    if (this.look !== look) {
      this.look = look
      const palette = auroraPalettes[look.auroraPalette] ?? auroraPalettes[0]
      ;(['arcLow', 'arcMid', 'arcHigh', 'arcPink'] as const).forEach((name, i) => u[name].value.setHex(palette[i + 1]))
      this.cut()
    }

    const load = w.bank + w.fog * .01 + w.rain * .01
    this.active = on && !!this.volume && (w.cover > .5 || load > .12 || w.bow > .01)
    if (this.lightning.update({
      storm: (this.active || !on) && look.autoLightning && !f.reducedMotion ? w.storm * Math.min(1, w.rain / 60) : 0,
      rate: look.lightningRate, power: look.lightningPower * .021,
      base: u.base.value, thick: u.thick.value, ground: (x, z) => this.map.ground(x * 1000, z * 1000) / 1000,
    }, dt, u.eye.value, camera.matrixWorld)) this.history = false
    this.overlay.visible = this.active
    const blown = w.ice + w.sand > .02 && w.rain > .1 && u.eye.value.y < Math.max(u.groundLow.value + 3.6, u.base.value + u.thick.value * .67) + .1
    this.flakes.geometry.instanceCount = Math.floor(flakeCounts[f.flakes] * (f.reducedMotion ? .45 : 1))
    this.flakes.visible = this.active && blown && f.flakes !== 'off'

    // The same clouds, on the CPU: how thick they are right here. Smoothed by the glass, not here.
    this.inCloud = this.active ? cloudDensity(this.volume!, this.shape(), u.eye.value.x, u.eye.value.y, u.eye.value.z) : 0
    const steady = look.temporal && this.history && !this.lightning.active
    u.taa.value = steady ? Math.min(.89, Math.max(.14, .89 - f.velocity.length() * .001 * .21)) : 0
    u.phase.value = steady ? phases[this.frame & 7] : 0
    if (!this.active) this.settling = 0
    else if (dt > 0) this.settling = 20
  }

  /** What only some weathers show, for `FlightWeather.warm`. */
  get hidden(): readonly Mesh[] { return [this.overlay, this.flakes, this.lightning.mesh, ...this.aurora.meshes] }

  private shape(): CloudShape {
    const { base, thick, cover, rho, scale, sheet, storm, turb, evo, cloudOff, lowDeck, deckSlant } = this.uniforms
    return { base: base.value, thick: thick.value, cover: cover.value, rho: rho.value, scale: scale.value, sheet: sheet.value, storm: storm.value, turb: turb.value, evo: evo.value, cloudOff: cloudOff.value, lowDeck: lowDeck.value, deckSlant: deckSlant.value }
  }

  /** Forgets the last frames: the picture jumped. */
  cut() { this.history = false; this.shadeAge = Infinity; this.settling = 20 }

  /** The middle of what still shows of the sun, as a direction. Set by the last `update`. */
  crescent(out: Vector3) {
    const { sun, sunX, sunY, eclipse, moonSize } = this.uniforms, { x, y, w } = eclipse.value as Vector4, d = Math.hypot(x, y)
    out.copy(sun.value)
    // The crescent reaches from the sun's far edge to the edge of the moon. A moon wholly inside leaves a ring, and the
    // middle comes back to the sun's own.
    const inside = SUN_RADIUS - moonSize.value
    const back = w > 0 && d > 0 ? d < inside ? moonSize.value * d / inside : Math.max(0, SUN_RADIUS + moonSize.value - d) / 2 : 0
    if (back) out.addScaledVector(sunX.value, -x / d * back).addScaledVector(sunY.value, -y / d * back).normalize()
    return out
  }

  /** The moon in front of the sun: the direction of its middle. False while there is none. */
  moonAt(out: Vector3) {
    const { sun, sunX, sunY, eclipse } = this.uniforms, { x, y, w } = eclipse.value as Vector4
    out.copy(sun.value).addScaledVector(sunX.value, x).addScaledVector(sunY.value, y).normalize()
    return w > 0
  }

  /** Share of a ray's light that gets through the clouds from the eye, 0–1. On the CPU, so coarse: for what lies past the frame. */
  through(toward: Vector3) {
    if (!this.active || !this.volume) return 1
    const shape = this.shape(), eye = this.uniforms.eye.value as Vector3, rise = Math.max(.02, toward.y)
    const from = Math.max(0, (shape.base - (shape.lowDeck?.z ?? 0) - eye.y) / rise), to = Math.min(40, (cloudTop(shape) - eye.y) / rise)
    if (to <= from) return 1
    const steps = 12, step = (to - from) / steps
    let depth = 0
    for (let i = 0; i < steps && depth < 5; i++) {
      const t = from + (i + .5) * step
      depth += cloudDensity(this.volume, shape, eye.x + toward.x * t, eye.y + toward.y * t, eye.z + toward.z * t) * step * 6.6
    }
    return Math.exp(-depth)
  }

  private loadMoon() {
    if (this.moonPicture || typeof document === 'undefined') return
    this.moonPicture = true
    const u = this.uniforms
    new TextureLoader().load(`${import.meta.env.BASE_URL}assets/sky/moon.webp`, picture => {
      // Disposed while it loaded.
      if (!this.moonPicture || u.moonMap.value !== this.plainMoon) { picture.dispose(); return }
      picture.colorSpace = SRGBColorSpace
      u.moonMap.value = picture
      this.onReady?.()
    }, undefined, () => console.warn('The moon has no picture.'))
  }

  private load() {
    if (this.volume || this.loading) return
    if (typeof Worker === 'undefined') { this.capable = false; return }
    const load = this.loading = Symbol()
    loadCloudNoise().then(({ volume, jitter }) => {
      if (this.loading !== load) return
      const u = this.uniforms
      const texture = new Data3DTexture(volume, CLOUD_VOLUME, CLOUD_VOLUME, CLOUD_VOLUME)
      Object.assign(texture, { format: RGBAFormat, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping, wrapR: RepeatWrapping, generateMipmaps: true, unpackAlignment: 1, needsUpdate: true })
      u.vol.value = texture
      const blue = new DataTexture(jitter, CLOUD_JITTER, CLOUD_JITTER, RedFormat)
      Object.assign(blue, { minFilter: NearestFilter, magFilter: NearestFilter, unpackAlignment: 1, needsUpdate: true })
      u.blue.value = blue
      u.heightTex.value = this.heights()
      this.volume = volume
      this.cut()
      this.onReady?.()
    }).catch(error => { this.capable = false; console.warn('Volumetric clouds are off:', error) })
  }
  /** Called when the clouds can be drawn, for a paused scene. */
  onReady?: () => void

  private heights() {
    const data = new Uint16Array(HEIGHTS * HEIGHTS), { ground, span } = this.map
    for (let j = 0; j < HEIGHTS; j++) for (let i = 0; i < HEIGHTS; i++) {
      data[j * HEIGHTS + i] = DataUtils.toHalfFloat(ground(((i + .5) / HEIGHTS - .5) * span, ((j + .5) / HEIGHTS - .5) * span) / 1000)
    }
    const texture = new DataTexture(data, HEIGHTS, HEIGHTS, RedFormat, HalfFloatType)
    Object.assign(texture, { minFilter: LinearFilter, magFilter: LinearFilter, needsUpdate: true })
    return texture
  }

  private draw(renderer: WebGLRenderer, camera: Camera, pass: RawShaderMaterial, target: WebGLRenderTarget) {
    this.quad.material = pass
    renderer.setRenderTarget(target)
    renderer.render(this.quad, camera)
  }

  /** Before the scene. `size`: the drawing buffer. */
  prepare(renderer: WebGLRenderer, camera: Camera, size: Vector2) {
    if (this.capable && !renderer.extensions.has('EXT_color_buffer_float')) { this.capable = this.active = this.overlay.visible = this.flakes.visible = false }
    const u = this.uniforms, look = this.look
    u.pixel.value = 2 * u.focal.value / size.y
    const target = renderer.getRenderTarget()
    this.shaded = this.active && !!look?.cloudShadows
    if (this.active && (look?.cloudShadows || look?.godRays)) {
      // The map is drawn around where the eye was then. Nearby ground must stay inside it.
      if (++this.shadeAge >= cloudModes[this.mode][5]) {
        u.shadowOrigin.value.set(u.eye.value.x, u.eye.value.z)
        this.shadeOrigin.copy(u.shadowOrigin.value).multiplyScalar(1000)
        this.draw(renderer, camera, this.passes.shade, this.shade)
        this.shadeAge = 0
      }
    }
    if (u.arcPower.value > .001) this.clean(renderer, () => this.aurora.render(renderer, camera, size.x, size.y, levels.indexOf(this.mode)))
    renderer.setRenderTarget(target)
  }

  private readonly clearColor = new Color()
  private clean(renderer: WebGLRenderer, draw: () => void) {
    const alpha = renderer.getClearAlpha()
    renderer.getClearColor(this.clearColor)
    renderer.setClearColor(0, 0)
    try { draw() } finally { renderer.setClearColor(this.clearColor, alpha) }
  }

  /** Takes the transparent objects out of the next render of `scene`. */
  hold(scene: Scene) {
    this.held.length = this.masks.length = 0
    scene.traverseVisible(object => {
      const material = (object as Mesh).material
      const light = (object as { isLight?: boolean }).isLight
      if (!light) {
        if (!material || object.userData.behindClouds) return
        const list = Array.isArray(material) ? material : null
        if (!(list ? list.some(m => m.transparent) : (material as RawShaderMaterial).transparent)) return
        this.held.push(object); this.masks.push(object.layers.mask)
        if (list && list.some(m => !m.transparent)) object.layers.enable(1)
        else object.layers.set(1)
        return
      }
      this.held.push(object); this.masks.push(object.layers.mask)
      object.layers.enable(1)
    })
  }

  /** Draws only what `hold` took out, over what `target` holds. */
  release(renderer: WebGLRenderer, scene: Scene, camera: Camera, target: WebGLRenderTarget) {
    const { background, matrixWorldAutoUpdate } = scene, mask = camera.layers.mask, auto = renderer.autoClear
    const fog = scene.fog as FogExp2 | null, density = fog?.density ?? 0
    try {
      camera.layers.set(1)
      if (fog) fog.density = this.airDensity
      scene.background = null; scene.matrixWorldAutoUpdate = false; renderer.autoClear = false
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
    } finally {
      camera.layers.mask = mask
      if (fog) fog.density = density
      scene.background = background; scene.matrixWorldAutoUpdate = matrixWorldAutoUpdate; renderer.autoClear = auto
      this.restore()
    }
  }
  restore() {
    this.held.forEach((object, i) => { object.layers.mask = this.masks[i] })
    this.held.length = this.masks.length = 0
  }

  /** After the opaque scene, whose depth it reads. */
  march(renderer: WebGLRenderer, camera: PerspectiveCamera, depth: DepthTexture, size: Vector2) {
    const u = this.uniforms, { passes } = this
    const scale = cloudShare(cloudDrawing(this.mode, this.look), size.x, size.y), w = Math.max(2, Math.round(size.x * scale)), h = Math.max(2, Math.round(size.y * scale))
    if (this.distance.width !== size.x || this.distance.height !== size.y || this.raw.width !== w || this.raw.height !== h) {
      this.distance.setSize(size.x, size.y)
      for (const target of [this.raw, this.previous, this.next]) target.setSize(w, h)
      this.history = false
      u.taa.value = u.phase.value = 0
    }
    u.px.value.set(1 / size.x, 1 / size.y); u.cpx.value.set(1 / w, 1 / h)
    u.sceneDepth.value = depth; u.unproject.value.copy(camera.projectionMatrixInverse)
    this.draw(renderer, camera, passes.distance, this.distance)
    this.draw(renderer, camera, passes.march, this.raw)
    ;[u.oldCloud.value, u.oldData.value] = this.previous.textures
    ;[u.cloudMap.value, u.zMap.value] = this.raw.textures
    this.draw(renderer, camera, passes.resolve, this.next)
    u.lastEye.value.copy(u.eye.value)
    ;[u.cloudMap.value, u.zMap.value] = this.next.textures
    ;[this.previous, this.next] = [this.next, this.previous]
    u.lastVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(kilometres)
    this.history = true
    this.frame++
    if (this.settling > 0) this.settling--
  }

  /** Pixels of the clouds and of the whole picture, as last drawn. For the Studio. */
  get drawn() { return { width: this.raw.width, height: this.raw.height, fullWidth: this.distance.width, fullHeight: this.distance.height } }

  /** Highest cloud, metres: above it the glass stays dry. */
  get top() { return cloudTop(this.shape()) * 1000 }

  /** Frees the GPU. The next `update` loads it again: StrictMode disposes a scene it goes on using. */
  dispose() {
    this.volume = this.loading = null
    this.active = this.shaded = this.overlay.visible = this.flakes.visible = false
    this.cut()
    const u = this.uniforms
    if (u.moonMap.value !== this.plainMoon) u.moonMap.value.dispose()
    u.moonMap.value = this.plainMoon; this.plainMoon.dispose(); this.moonPicture = false
    for (const map of [u.vol, u.blue, u.heightTex]) { map.value?.dispose(); map.value = null }
    for (const target of [this.shade, this.distance, this.raw, this.previous, this.next]) target.dispose()
    for (const material of Object.values(this.passes)) material.dispose()
    this.overlay.material.dispose(); this.screen.dispose()
    this.aurora.dispose(); this.lightning.dispose()
    this.flakes.geometry.dispose(); this.flakes.material.dispose()
  }
}
const kilometres = new Matrix4().makeScale(1000, 1000, 1000)
