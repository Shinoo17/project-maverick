import { lensUniforms } from '../weather/lens'
import {
  Camera, Color, Data3DTexture, DepthTexture, HalfFloatType, LinearFilter, Matrix4, Mesh,
  NoBlending, PlaneGeometry, RedFormat, RepeatWrapping, Scene, ShaderMaterial,
  UnsignedByteType, UnsignedIntType, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three'
import type { AircraftId } from '../../content/schemas'
import { defaultVaporSettings, type VaporConditions, type VaporSettings } from './conditions'
import { cloudFragment, vaporFragment, vaporVertex } from './shaders'
import { VaporBody, VAPOR_VISIBLE } from './VaporBody'
import { BotVaporPass, type VaporAircraft } from './BotVaporPass'
import { ExhaustResponse, getExhaustProfile, nozzleShapes, type ExhaustConditions } from '../exhaust/profile'
import { HeatHazePass } from '../exhaust/heatHaze'
import type { JetExhaust } from '../exhaust/JetExhaust'
import type { EffectQuality } from '../graphicsSettings'

const EXHAUST_SAMPLE_SCALE: Record<EffectQuality, number> = { off: 0, low: 0.5, high: 1 }
const MSAA_SAMPLES = 4

/** One opaque scene pass + bounded ray integration. Owns all of its GPU resources. */
export class CondensationVolume {
  readonly settings: VaporSettings = { ...defaultVaporSettings }
  /** Graphics settings. The studio keeps the defaults (High, antialiased). */
  quality: { vapor: EffectQuality; exhaust: EffectQuality } = { vapor: 'high', exhaust: 'high' }
  /** Ray-marched plume (ExhaustStyle.volumePlume). Off: only the hot nozzle cavity; JetExhaust draws the flame. */
  exhaustPlume = false
  /** Ray-marched nozzle cavity glow, 0–1 (ExhaustStyle.volumeCavity). */
  exhaustCavity = 1
  private readonly haze: HeatHazePass
  private readonly shapes = { left: { origin: new Vector3(), axis: new Vector3(), up: new Vector3(), width: 0, height: 0 }, right: { origin: new Vector3(), axis: new Vector3(), up: new Vector3(), width: 0, height: 0 } }
  private readonly target: WebGLRenderTarget
  private readonly noise: Data3DTexture
  private readonly material: ShaderMaterial
  private readonly quad: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly scene = new Scene()
  // The pressure cloud's half-resolution pass (null without float targets: then the composite marches it).
  private readonly cloudTarget: WebGLRenderTarget | null
  private readonly cloudMaterial: ShaderMaterial
  private readonly cloudScene = new Scene()
  private readonly camera = new Camera()
  private readonly size = new Vector2()
  private readonly exhaust = new ExhaustResponse()
  // Other aircraft's vapor (bots): made on first use, and only with float targets.
  private othersPass: BotVaporPass | null = null
  // The flown aircraft's own condensation state; its uniforms are the composite's.
  private readonly body = new VaporBody(this.settings)
  /** Smoothed intensity of each effect, 0–1 (vaporModel.ts). */
  readonly levels = this.body.levels

  constructor(renderer: WebGLRenderer, lens = lensUniforms()) {
    const data = new Uint8Array(32 ** 3)
    let seed = 271828
    for (let i = 0; i < data.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; data[i] = seed >>> 24 }
    this.noise = new Data3DTexture(data, 32, 32, 32)
    Object.assign(this.noise, { format: RedFormat, type: UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping, wrapR: RepeatWrapping, unpackAlignment: 1, needsUpdate: true })
    this.target = new WebGLRenderTarget(1, 1, {
      type: renderer.extensions.has('EXT_color_buffer_float') ? HalfFloatType : UnsignedByteType,
      // Resolve depth as well as color so thin fins cleanly occlude the volume.
      samples: Math.min(MSAA_SAMPLES, renderer.capabilities.maxSamples), depthBuffer: true,
    })
    this.target.depthTexture = new DepthTexture(1, 1, UnsignedIntType)
    this.material = new ShaderMaterial({
      vertexShader: vaporVertex, fragmentShader: vaporFragment, depthTest: false, depthWrite: false, blending: NoBlending,
      uniforms: {
        nozzleLeft: { value: new Vector3() }, nozzleRight: { value: new Vector3() },
        nozzleRadiusLeft: { value: new Vector2() }, nozzleRadiusRight: { value: new Vector2() },
        nozzleAxisLeft: { value: new Vector3(-1, 0, 0) }, nozzleAxisRight: { value: new Vector3(-1, 0, 0) },
        nozzleUpLeft: { value: new Vector3(0, 1, 0) }, nozzleUpRight: { value: new Vector3(0, 1, 0) },
        exhaustResolution: { value: new Vector2(1, 1) },
        exhaustPower: { value: 0 }, burnerStrength: { value: 0 }, exhaustTime: { value: 0 },
        nozzleInset: { value: 0 }, nozzleRound: { value: 0 },
        chamberRadius: { value: 0 }, burnerViolet: { value: 0 },
        exhaustLength: { value: 0 }, exhaustTurbulence: { value: 0 }, exhaustPlume: { value: 0 }, exhaustCavity: { value: 1 },
        heatDistort: { value: null }, heatOn: { value: false }, exhaustSampleScale: { value: 1 },
        solidBackground: { value: false }, passThrough: { value: false }, sceneColor: { value: this.target.texture }, sceneDepth: { value: this.target.depthTexture }, noiseTex: { value: this.noise },
        inverseProjection: { value: new Matrix4() }, cameraWorld: { value: new Matrix4() },
        cloudMode: { value: -1 }, cloudTex: { value: null }, cloudTexel: { value: new Vector2(1, 1) },
        othersOn: { value: false }, othersTex: { value: null }, othersTexel: { value: new Vector2(1, 1) },
        // The same { value } objects the body writes: one update reaches both passes.
        ...this.body.uniforms, ...lens,
      },
    })
    this.haze = new HeatHazePass(renderer)
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.material)
    this.quad.frustumCulled = false
    this.scene.add(this.quad)
    this.cloudTarget = renderer.extensions.has('EXT_color_buffer_float') ? new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false }) : null
    // Shares the composite's uniforms, so both read the same frame's state.
    this.cloudMaterial = new ShaderMaterial({ vertexShader: vaporVertex, fragmentShader: cloudFragment, depthTest: false, depthWrite: false, blending: NoBlending, uniforms: this.material.uniforms })
    const cloudQuad = new Mesh(this.quad.geometry, this.cloudMaterial)
    cloudQuad.frustumCulled = false
    this.cloudScene.add(cloudQuad)
  }

  /** Graphics › Anti-aliasing. The multisampled target is rebuilt on its next use. */
  setAntialias(renderer: WebGLRenderer, on: boolean) {
    const samples = on ? Math.min(MSAA_SAMPLES, renderer.capabilities.maxSamples) : 0
    if (this.target.samples === samples) return
    this.target.samples = samples
    this.target.dispose()
  }

  reset() {
    this.body.reset()
    this.othersPass?.reset()
    this.exhaust.reset()
    this.material.uniforms.exhaustPower.value = 0
    this.material.uniforms.burnerStrength.value = 0
  }

  updateExhaust(next: ExhaustConditions, dt: number, reducedMotion = false) {
    this.exhaust.update(next, dt, reducedMotion)
    const p = getExhaustProfile(next.aircraftId), u = this.material.uniforms
    nozzleShapes(next, this.shapes)
    for (const side of ['Left', 'Right'] as const) {
      const shape = this.shapes[side === 'Left' ? 'left' : 'right']
      u[`nozzle${side}`].value.copy(shape.origin)
      u[`nozzleAxis${side}`].value.copy(shape.axis)
      u[`nozzleUp${side}`].value.copy(shape.up)
      u[`nozzleRadius${side}`].value.set(shape.width, shape.height)
    }
    u.nozzleInset.value = p.inset; u.nozzleRound.value = p.round
    u.chamberRadius.value = p.chamberRadius; u.burnerViolet.value = p.burnerViolet
    u.exhaustLength.value = p.length; u.exhaustTurbulence.value = p.turbulence
    u.exhaustPower.value = this.exhaust.power; u.burnerStrength.value = this.exhaust.burner
    u.exhaustTime.value = this.exhaust.time
  }

  update(next: VaporConditions, dt: number, reducedMotion = false, aircraft: AircraftId = 'f22', freezeFlow = false) {
    this.body.update(next, dt, reducedMotion, aircraft, freezeFlow)
  }

  /**
  Other aircraft as drawn this frame (Graphics › Bot vapor); an empty list turns their vapor off.
  Without float render targets there is no pass, and they show none.
  */
  updateOthers(others: readonly VaporAircraft[], dt: number, reducedMotion: boolean, camera: Camera) {
    if (!others.length) { this.othersPass?.reset(); return }
    if (!this.othersPass && this.cloudTarget) this.othersPass = new BotVaporPass(this.settings, this.quad.geometry, this.camera, this.noise)
    this.othersPass?.update(others, dt, reducedMotion, camera)
  }

  /** The ids whose vapor the last frame drew (checks and benches). */
  get othersDrawn(): readonly string[] { return this.othersPass?.drawn ?? [] }

  /** `exhausts` add their heat haze; the composite refracts the scene through it. */
  render(renderer: WebGLRenderer, scene: Scene, camera: Camera, aircraftMatrix: Matrix4, exhausts: readonly JetExhaust[] = []) {
    const previousTarget = renderer.getRenderTarget()
    // The scene always resolves through the multisampled target, so the canvas itself
    // needs no antialiasing; with exhaust and condensation both off, the rays are skipped.
    renderer.getDrawingBufferSize(this.size)
    if (this.target.width !== this.size.x || this.target.height !== this.size.y) this.target.setSize(this.size.x, this.size.y)
    const u = this.material.uniforms
    u.exhaustResolution.value.copy(this.size)
    u.solidBackground.value = scene.background instanceof Color
    const exhaust = this.quality.exhaust !== 'off' ? this.exhaust.power : 0
    this.body.applyView(this.quality.vapor, camera, aircraftMatrix, this.size.y)
    u.exhaustPower.value = exhaust
    u.exhaustSampleScale.value = EXHAUST_SAMPLE_SCALE[this.quality.exhaust]
    u.exhaustPlume.value = this.exhaustPlume ? 1 : 0
    u.exhaustCavity.value = this.exhaustCavity
    const ownQuiet = !this.body.visible(this.quality.vapor) && exhaust < VAPOR_VISIBLE
    u.passThrough.value = ownQuiet
    u.cameraWorld.value.copy(camera.matrixWorld)
    u.inverseProjection.value.copy(camera.projectionMatrixInverse)
    try {
      renderer.setRenderTarget(this.target)
      renderer.render(scene, camera)
      // Needs the resolved opaque depth, so it runs between the scene and the composite.
      const distortion = this.haze.render(renderer, camera, this.target.depthTexture!, exhausts)
      u.heatDistort.value = distortion; u.heatOn.value = !!distortion
      // The pressure cloud, at half resolution when it shows at all; the composite filters it up.
      const cloud = !ownQuiet && u.fogStrength.value * u.densityGain.value >= VAPOR_VISIBLE
      u.cloudMode.value = !cloud ? -1 : this.cloudTarget ? 1 : 0
      if (cloud && this.cloudTarget) {
        const width = Math.max(1, Math.ceil(this.size.x / 2)), height = Math.max(1, Math.ceil(this.size.y / 2))
        if (this.cloudTarget.width !== width || this.cloudTarget.height !== height) this.cloudTarget.setSize(width, height)
        renderer.setRenderTarget(this.cloudTarget)
        renderer.render(this.cloudScene, this.camera)
        u.cloudTex.value = this.cloudTarget.texture
        u.cloudTexel.value.set(1 / width, 1 / height)
      }
      // Other aircraft's vapor; with any drawn the composite runs even when the flown jet shows none.
      const others = this.quality.vapor !== 'off' ? this.othersPass?.render(renderer, camera, this.size, this.target.depthTexture!) ?? null : null
      u.othersOn.value = !!others
      if (others) { u.othersTex.value = others.texture; u.othersTexel.value.copy(others.texel) }
      u.passThrough.value = ownQuiet && !others
      renderer.setRenderTarget(previousTarget)
      renderer.render(this.scene, this.camera)
    } finally { renderer.setRenderTarget(previousTarget) }
  }

  dispose() {
    this.target.dispose(); this.haze.dispose(); this.noise.dispose(); this.material.dispose(); this.quad.geometry.dispose()
    this.cloudTarget?.dispose(); this.cloudMaterial.dispose(); this.othersPass?.dispose()
  }
}
