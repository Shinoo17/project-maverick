import {
  Camera, CanvasTexture, HalfFloatType, LinearFilter, Mesh, PlaneGeometry, Scene,
  ShaderMaterial, UnsignedByteType, Vector2, WebGLRenderTarget, type WebGLRenderer,
} from 'three'
import { glassSize, rainConfig as config } from './rainConfig'
import { RaindropSim, type DropOptions } from './rainny/RaindropSim.js'
import { blurFrag, composeFrag, quadVert } from './rainny/shaders'
import dropAlpha from './rainny/drop-alpha.png'
import dropColor from './rainny/drop-color.png'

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

  constructor(renderer: WebGLRenderer, alpha: HTMLImageElement, color: HTMLImageElement, options: DropOptions) {
    this.sim = new RaindropSim(1, 1, 1, alpha, color, options)
    this.water = canvasTexture(this.sim.canvas)
    this.film = canvasTexture(this.sim.wet)
    const type = renderer.extensions.has('EXT_color_buffer_float') ? HalfFloatType : UnsignedByteType
    this.target = new WebGLRenderTarget(1, 1, { type, depthBuffer: false })
    this.blurA = new WebGLRenderTarget(1, 1, { type, depthBuffer: false })
    this.blurB = new WebGLRenderTarget(1, 1, { type, depthBuffer: false })
    const base = { vertexShader: quadVert, depthTest: false, depthWrite: false }
    this.blur = new ShaderMaterial({
      ...base, fragmentShader: blurFrag,
      uniforms: { tDiffuse: { value: null }, direction: { value: new Vector2() }, texelSize: { value: new Vector2() } },
    })
    this.compose = new ShaderMaterial({
      ...base, fragmentShader: composeFrag,
      uniforms: {
        tScene: { value: this.target.texture }, tBlur: { value: this.blurB.texture },
        tWater: { value: this.water }, tWet: { value: this.film }, resolution: { value: new Vector2() },
        minRefraction: { value: config.minRefraction }, refractionDelta: { value: config.maxRefraction - config.minRefraction },
        brightness: { value: config.brightness }, alphaMultiply: { value: config.alphaMultiply },
        alphaSubtract: { value: config.alphaSubtract }, renderShadow: { value: Number(config.renderShadow) },
        specular: { value: config.specular }, wetRefract: { value: config.wetRefract }, vignette: { value: config.vignette },
        blurMix: { value: 0 }, fogAmount: { value: 0 }, flash: { value: 0 }, time: { value: 0 }, glassEnabled: { value: 1 },
      },
    })
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.compose)
    this.quad.frustumCulled = false
    this.scene.add(this.quad)
  }

  update(renderer: WebGLRenderer, options: DropOptions, dt: number, wetness: number, flash: number) {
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
    if (dt > 0) {
      sim.update(dt)
      this.water.needsUpdate = this.film.needsUpdate = true
    }
    u.time.value += dt
    u.flash.value = flash
    u.blurMix.value = wetness * config.blurStrength
    u.fogAmount.value = wetness * config.fogStrength
    u.glassEnabled.value = Math.min(1, Math.max(options.rainIntensity / Math.max(.001, config.rainIntensity), wetness * 5))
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
    this.blur.dispose()
    this.compose.dispose()
  }
}

/** Wait for the two original sprites without blocking aircraft loading or a dry flight. */
export class RainGlass {
  readonly linearSky = { value: false }
  private pass?: GlassPass
  private alpha?: HTMLImageElement
  private color?: HTMLImageElement
  private options?: DropOptions
  private dt = 0
  private flash = 0
  wetness = 0

  update(options: DropOptions, wetTarget: number, dt: number, flash: number) {
    this.dt = dt
    this.flash = flash
    this.wetness += (wetTarget - this.wetness) * Math.min(1, dt * (options.raining ? .5 : .3))
    if (!options.raining && this.wetness < .001) this.dispose()
    else this.options = options
  }

  render(renderer: WebGLRenderer, drawWorld: () => void) {
    if (!this.options) return drawWorld()
    this.alpha ??= loadSprite(dropAlpha)
    this.color ??= loadSprite(dropColor)
    if (!this.alpha.naturalWidth || !this.color.naturalWidth) return drawWorld()
    this.pass ??= new GlassPass(renderer, this.alpha, this.color, this.options)
    this.pass.update(renderer, this.options, this.dt, this.wetness, this.flash)
    // ACES is applied once, by the last pass that writes to the screen.
    this.linearSky.value = true
    try { this.pass.render(renderer, drawWorld) }
    finally { this.linearSky.value = false }
  }

  dispose() {
    this.pass?.dispose()
    this.pass = undefined
    this.options = undefined
    this.wetness = 0
  }
}
