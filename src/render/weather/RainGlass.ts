import {
  Camera, CanvasTexture, HalfFloatType, LinearFilter, Mesh, PlaneGeometry, Scene,
  ShaderMaterial, UnsignedByteType, Vector2, WebGLRenderTarget, type WebGLRenderer,
} from 'three'
import { defaultGlassLook, type GlassLook } from './glassWater'
import { glassSize, rainConfig as config } from './rainConfig'
import { RaindropSim, type DropOptions } from './rainny/RaindropSim.js'
import { blurFrag, composeFrag, quadVert } from './rainny/shaders'
import dropAlpha from './rainny/drop-alpha.png'
import dropColor from './rainny/drop-color.png'
import { warmPrograms } from '../warm'

function loadSprite(url: string) {
  const image = new Image()
  image.src = url
  return image
}

function canvasTexture(canvas: HTMLCanvasElement) {
  const texture = new CanvasTexture(canvas)
  texture.minFilter = texture.magFilter = LinearFilter
  texture.generateMipmaps = false
  return texture
}

// One sparse lift from the surface. Keep the centre clear, with a couple of
// heavier beads that slide under gravity using the original rain simulation.
function seedSurfaceDrops(sim: RaindropSim) {
  const w = sim.width / sim.scale, h = sim.height / sim.scale
  const size = Math.min(1.3, h / 740)
  for (let i = 0; i < 10; i++) {
    const side = i % 2
    const x = .05 + .31 * Math.random()
    const y = (.35 + Math.floor(i / 2) + Math.random() * .42) / 5
    const moving = i === 2 || i === 7
    const r = size * (moving ? 32 : 10 + 14 * Math.random())
    const drop = sim.createDrop({ x: (side ? x : 1 - x) * w, y: y * h, r, moving,
      vy: moving ? .13 * h : 0, shrink: r / (70 + Math.random() * 60) })
    if (drop) sim.drops.push(drop)
  }
}

/** The two shaders of the glass. They outlive a pass, which goes each time the glass dries. */
function glassMaterials() {
  const base = { vertexShader: quadVert, depthTest: false, depthWrite: false }
  return {
    blur: new ShaderMaterial({
      ...base, fragmentShader: blurFrag,
      uniforms: { tDiffuse: { value: null }, direction: { value: new Vector2() }, texelSize: { value: new Vector2() } },
    }),
    compose: new ShaderMaterial({
      ...base, fragmentShader: composeFrag,
      uniforms: {
        tScene: { value: null }, tBlur: { value: null }, tWater: { value: null }, tWet: { value: null }, resolution: { value: new Vector2() },
        minRefraction: { value: config.minRefraction }, refractionDelta: { value: config.maxRefraction - config.minRefraction },
        brightness: { value: config.brightness }, alphaMultiply: { value: config.alphaMultiply },
        alphaSubtract: { value: config.alphaSubtract }, renderShadow: { value: Number(config.renderShadow) },
        specular: { value: config.specular }, wetRefract: { value: config.wetRefract }, vignette: { value: config.vignette },
        blurMix: { value: 0 }, fogAmount: { value: 0 }, flash: { value: 0 }, daylight: { value: 1 }, time: { value: 0 }, glassEnabled: { value: 1 },
      },
    }),
  }
}

/** The demo's GlassRenderer, with the flight compositor as its linear scene input.
 * The DOM instruments stay outside this pass. Allocate only on wet flights. */
class GlassPass {
  readonly sim: RaindropSim
  readonly target: WebGLRenderTarget
  private readonly blurA: WebGLRenderTarget
  private readonly blurB: WebGLRenderTarget
  private readonly water: CanvasTexture
  private readonly film: CanvasTexture
  private readonly scene = new Scene()
  private readonly camera = new Camera()
  private readonly quad: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly blur: ShaderMaterial
  private readonly compose: ShaderMaterial
  private readonly size = new Vector2()

  constructor(renderer: WebGLRenderer, { blur, compose }: ReturnType<typeof glassMaterials>, alpha: HTMLImageElement, color: HTMLImageElement, options: DropOptions) {
    this.sim = new RaindropSim(1, 1, 1, alpha, color, options)
    this.water = canvasTexture(this.sim.canvas)
    this.film = canvasTexture(this.sim.wet)
    const type = renderer.extensions.has('EXT_color_buffer_float') ? HalfFloatType : UnsignedByteType
    this.target = new WebGLRenderTarget(1, 1, { type, depthBuffer: false })
    this.blurA = new WebGLRenderTarget(1, 1, { type, depthBuffer: false })
    this.blurB = new WebGLRenderTarget(1, 1, { type, depthBuffer: false })
    this.blur = blur
    this.compose = compose
    const u = compose.uniforms
    u.tScene.value = this.target.texture; u.tBlur.value = this.blurB.texture
    u.tWater.value = this.water; u.tWet.value = this.film
    u.time.value = 0
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.compose)
    this.quad.frustumCulled = false
    this.scene.add(this.quad)
  }

  update(renderer: WebGLRenderer, options: DropOptions, look: Readonly<GlassLook>, dt: number, wetness: number, shown: number, flash: number, daylight: number, lift: boolean) {
    const { sim } = this
    const { x, y } = renderer.getDrawingBufferSize(this.size)
    const w = Math.max(1, Math.floor(x / 4)), h = Math.max(1, Math.floor(y / 4))
    this.target.setSize(x, y)
    this.blurA.setSize(w, h)
    this.blurB.setSize(w, h)
    this.blur.uniforms.texelSize.value.set(1 / w, 1 / h)
    const u = this.compose.uniforms
    u.resolution.value.set(x, y)
    const size = renderer.getSize(this.size)
    const { width, height, scale } = glassSize(size.x, size.y, renderer.getPixelRatio())
    if (sim.width !== width || sim.height !== height || sim.scale !== scale) {
      sim.resize(width, height, scale)
      // WebGL texture storage is immutable after the first upload.
      this.water.dispose()
      this.film.dispose()
      this.water.needsUpdate = this.film.needsUpdate = true
    }
    Object.assign(sim.options, options)
    if (lift) seedSurfaceDrops(sim)
    if (dt > 0 || lift) {
      sim.update(dt)
      this.water.needsUpdate = this.film.needsUpdate = true
    }
    u.time.value += dt
    u.flash.value = flash
    u.daylight.value = daylight
    u.blurMix.value = wetness * look.blur
    u.fogAmount.value = wetness * look.haze
    u.refractionDelta.value = look.refraction - config.minRefraction
    u.wetRefract.value = look.filmRefraction
    u.specular.value = look.specular
    // A few beads leave the corners bright.
    u.vignette.value = look.vignette * Math.min(1, wetness * 2.5)
    u.glassEnabled.value = shown
  }

  private filter(renderer: WebGLRenderer, input: WebGLRenderTarget, output: WebGLRenderTarget, x: number, y: number) {
    this.blur.uniforms.tDiffuse.value = input.texture
    this.blur.uniforms.direction.value.set(x, y)
    renderer.setRenderTarget(output)
    renderer.render(this.scene, this.camera)
  }

  render(renderer: WebGLRenderer, drawWorld: () => void) {
    const previous = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(this.target)
      drawWorld()
      if (this.compose.uniforms.blurMix.value > .001) {
        this.quad.material = this.blur
        this.filter(renderer, this.target, this.blurA, 1, 0)
        this.filter(renderer, this.blurA, this.blurB, 0, 1)
        this.filter(renderer, this.blurB, this.blurA, 2.5, 0)
        this.filter(renderer, this.blurA, this.blurB, 0, 2.5)
      }
      this.quad.material = this.compose
      renderer.setRenderTarget(previous)
      renderer.render(this.scene, this.camera)
    } finally { renderer.setRenderTarget(previous) }
  }

  dispose() {
    this.target.dispose()
    this.blurA.dispose()
    this.blurB.dispose()
    this.water.dispose()
    this.film.dispose()
    this.quad.geometry.dispose()
    for (const name of ['tScene', 'tBlur', 'tWater', 'tWet']) this.compose.uniforms[name].value = null
    this.blur.uniforms.tDiffuse.value = null
  }
}

/** Wait for the two original sprites without blocking aircraft loading or a dry flight. */
export class RainGlass {
  private pass?: GlassPass
  private materials?: ReturnType<typeof glassMaterials>
  private alpha?: HTMLImageElement
  private color?: HTMLImageElement
  private options?: DropOptions
  private dt = 0
  private flash = 0
  private daylight = 1
  private look: Readonly<GlassLook> = defaultGlassLook
  wetness = 0
  /** How much of the glass's water is drawn, 0–1: all of it while more comes, then it fades with the beads. */
  private presence = 0
  /** Drops on the glass now, without the small beads. */
  get drops() { return this.options && this.pass ? this.pass.sim.drops.length : 0 }
  private dipped = false
  get hasSurfaceWater() { return this.dipped || this.beads > 0 }
  private lift = false
  beads = 0

  /** `daylight`: how brightly beads shine, 0–1. */
  update(options: DropOptions, wetTarget: number, dt: number, flash: number, coverage?: number, daylight = 1, look: Readonly<GlassLook> = defaultGlassLook) {
    this.dt = dt
    this.look = look
    this.daylight = daylight
    this.flash = flash
    // Hysteresis keeps small ripples from triggering another lift. Leaving a
    // wreck or resetting the flight must never masquerade as resurfacing.
    if (coverage === undefined) {
      this.dipped = this.lift = false
      this.beads = 0
    } else if (coverage >= .75) {
      if (!this.dipped) {
        const sim = this.pass?.sim
        if (sim) sim.resize(sim.width, sim.height, sim.scale)
        this.dipped = true
        this.lift = false
        this.beads = this.wetness = this.presence = 0
      }
      this.options = undefined
      return
    } else if (this.dipped && coverage <= .2) {
      this.dipped = false
      this.lift = true
      this.beads = 1.8
    } else this.beads = Math.max(0, this.beads - dt)
    if (this.dipped) return
    this.wetness += (wetTarget - this.wetness) * Math.min(1, dt * (options.raining ? .5 : .3))
    this.presence += ((options.raining ? 1 : 0) - this.presence) * Math.min(1, dt * (options.raining ? 3 : .5))
    if (!options.raining && this.wetness < .001 && !this.beads) this.dry()
    else this.options = options
  }

  render(renderer: WebGLRenderer, drawWorld: () => void) {
    if (!this.options) return drawWorld()
    this.alpha ??= loadSprite(dropAlpha)
    this.color ??= loadSprite(dropColor)
    if (!this.alpha.naturalWidth || !this.color.naturalWidth) return drawWorld()
    this.pass ??= new GlassPass(renderer, this.materials ??= glassMaterials(), this.alpha, this.color, this.options)
    this.pass.update(renderer, this.options, this.look, this.dt, this.wetness, Math.max(this.presence, Math.min(.9, this.beads)), this.flash, this.daylight, this.lift)
    this.lift = false
    this.pass.render(renderer, drawWorld)
  }

  /** Has the shaders ready before the first drop. The glass is the last pass, on to the target of the frame. */
  warm(renderer: WebGLRenderer, linear: WebGLRenderTarget) {
    const { blur, compose } = this.materials ??= glassMaterials(), geometry = new PlaneGeometry(2, 2), camera = new Camera()
    warmPrograms(renderer, camera, renderer.getRenderTarget(), [new Mesh(geometry, compose)])
    warmPrograms(renderer, camera, linear, [new Mesh(geometry, blur)])
    geometry.dispose()
  }

  /** No water on the glass. The shaders stay for the next time. */
  dry() {
    this.pass?.dispose()
    this.pass = undefined
    this.options = undefined
    this.wetness = this.presence = this.beads = 0
    this.dipped = this.lift = false
  }

  /** Frees the shaders too. StrictMode disposes what it goes on using: they are made again on use. */
  dispose() {
    this.dry()
    this.materials?.blur.dispose(); this.materials?.compose.dispose()
    this.materials = undefined
  }
}
