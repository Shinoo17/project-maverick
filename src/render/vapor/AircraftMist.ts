import {
  Color, Group, HalfFloatType, Scene, UnsignedByteType, Vector2, WebGLRenderTarget,
  type Camera, type DepthTexture, type WebGLRenderer, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Matrix4, Mesh,
  PlaneGeometry, ShaderMaterial, Vector3, type Data3DTexture,
} from 'three'
import { arcadeSpeed } from '../../game/flight/speedLimits'
import { getAircraft } from '../../content/aircraft'
import type { QualityPreset } from '../graphicsSettings'
import type { VaporConditions, VaporSettings } from './conditions'
import { layerCount, maxFlightTurbulence, vaporLayers, type VaporLabState, type VaporLook } from './config'
import { mistTargets } from './mistModel'
import { mistFragment, mistVertex } from './mistShader'
import { getVaporProfile, mistStations, vortexAirflow } from './profile'
import { vaporGuides } from './diagnostics'
import { TipHistory } from './TipHistory'

export const mistResolution = { low: .5, medium: .65, high: .8, ultra: 1 } as const

export function mistGeometry(quality: QualityPreset) {
  const geometry = new InstancedBufferGeometry()
  const quad = new PlaneGeometry(2, 2)
  geometry.setIndex(quad.index)
  geometry.setAttribute('position', quad.attributes.position)
  const layers: number[] = [], seeds: number[] = []
  vaporLayers.forEach((layer, k) => {
    const count = layerCount(quality, k)
    for (let i = 0; i < count; i++) {
      // Even spacing along the flow. Irrational steps across it avoid clumps or a visible grid.
      layers.push(k, i % 2 ? 1 : -1, (i + .5) / count, layer[1])
      seeds.push((i * .618034 + .17) % 1, (i * .414214 + .37) % 1, (i * .732051 + .53) % 1, layer[5] / count)
    }
  })
  geometry.setAttribute('layer', new InstancedBufferAttribute(new Float32Array(layers), 4))
  geometry.setAttribute('seed', new InstancedBufferAttribute(new Float32Array(seeds), 4))
  geometry.instanceCount = layers.length / 4
  return geometry
}

export class AircraftMist {
  private readonly scene = new Scene()
  private readonly frame = new Group()
  private readonly target: WebGLRenderTarget
  private readonly clearColor = new Color()
  private guides?: ReturnType<typeof vaporGuides>
  private guideKey = ''
  private readonly history: TipHistory | null
  private readonly targets = new Float32Array(20)
  private readonly u = {
    sceneDepth: { value: null as DepthTexture | null }, texel: { value: new Vector2() },
    inverseProjection: { value: new Matrix4() },
    levels: { value: new Float32Array(20) }, weights: { value: new Float32Array(10) },
    drift: { value: 0 }, elapsed: { value: 0 }, turbulence: { value: 0 }, detail: { value: 1 },
    density: { value: 1 }, heat: { value: false }, dorsal: { value: 1 },
    flow: { value: new Vector3() }, leading: { value: new Vector3() }, outerEdge: { value: new Vector3() },
    stabilizer: { value: new Vector3() }, fin: { value: new Vector3() }, apex: { value: new Vector3() },
    tips: { value: [new Vector3(), new Vector3()] }, cursor: { value: new Vector3() }, toLocal: { value: new Matrix4() },
  }
  get levels(): Readonly<Float32Array> { return this.u.levels.value }
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  private previousAlpha = NaN
  private pulse = 0
  private trailRemaining = 0
  private idleSeconds = 0
  private aircraft = ''
  private origins!: ReturnType<typeof getVaporProfile>['origins']
  private inspection = false

  constructor(readonly quality: QualityPreset, noise: Data3DTexture, floatTargets: boolean) {
    this.target = new WebGLRenderTarget(1, 1, { type: floatTargets ? HalfFloatType : UnsignedByteType, depthBuffer: false })
    this.history = quality === 'low' ? null : new TipHistory()
    const material = new ShaderMaterial({
      transparent: true, depthWrite: false,
      defines: { LOW_MIST: !this.history, FINE_MIST: quality === 'ultra' },
      uniforms: { ...this.u, noiseTex: { value: noise }, history: { value: this.history?.texture ?? null } },
      vertexShader: mistVertex, fragmentShader: mistFragment,
    })
    this.mesh = new Mesh(mistGeometry(quality), material)
    this.frame.matrixAutoUpdate = false
    this.frame.add(this.mesh)
    this.scene.add(this.frame)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
  }

  reset() {
    this.previousAlpha = NaN
    this.pulse = this.idleSeconds = this.trailRemaining = this.u.elapsed.value = this.u.drift.value = 0
    this.u.levels.value.fill(0)
    this.history?.reset()
    this.mesh.visible = false
  }

  /** `lab`: chosen air on a still aircraft. `look`: which layers and guides are drawn, the lab's own unless given. */
  update(c: VaporConditions, dt: number, still: boolean, aircraft: string, settings: VaporSettings, lab?: VaporLabState, look: Pick<VaporLook, 'layers' | 'debug'> | undefined = lab) {
    const u = this.u
    if (this.aircraft !== aircraft || this.inspection !== !!lab) {
      this.reset()
      this.aircraft = aircraft
      this.inspection = !!lab
      const profile = getVaporProfile(aircraft), stations = mistStations[getAircraft(aircraft).presentationId]
      u.leading.value.fromArray(stations.leading)
      u.outerEdge.value.fromArray(stations.outer)
      u.stabilizer.value.fromArray(stations.stabilizer)
      u.fin.value.fromArray(stations.fin)
      u.apex.value.fromArray(profile.lex.points[0])
      this.origins = profile.origins
      u.tips.value[0].fromArray(this.origins.left)
      u.tips.value[1].fromArray(this.origins.right)
    }
    const first = !Number.isFinite(this.previousAlpha)
    if (!first && dt > 0) this.pulse = Math.max(this.pulse * Math.exp(-dt * 3.6), Math.min(1, Math.abs(c.aoa - this.previousAlpha) * .018 / dt))
    this.previousAlpha = c.aoa
    if (!still) {
      u.elapsed.value += dt
      u.drift.value += dt * MathUtils.clamp(Math.sqrt(arcadeSpeed(c.speed) / 3.6) * .32, 1.9, 7) * settings.airflow
    }
    const turb = lab ? lab.inputs.turb / 100
      : Math.min(maxFlightTurbulence, (.08 + .009 * Math.abs(c.aoa) + .04 * Math.abs(c.g - 1)) * settings.turbulence)
    mistTargets(c, turb, this.pulse, u.elapsed.value, this.targets, !this.history)
    u.turbulence.value = still && !lab ? 0 : turb
    u.density.value = lab ? lab.inputs.density / 100 : settings.density
    u.detail.value = settings.noise
    u.heat.value = !!look?.debug[6]
    u.dorsal.value = MathUtils.clamp(c.aoa / 2, -1, 1)
    vortexAirflow(c, u.flow.value)
    // In flight the air never holds still: whole degrees keep the lines from being built every frame.
    const angle = (value: number) => lab ? value : Math.round(value)
    const key = look?.debug.some((on, i) => on && i !== 6)
      ? [aircraft, angle(c.aoa), angle(c.sideslip * MathUtils.RAD2DEG), ...look.debug].join('/') : ''
    if (this.guideKey !== key) {
      this.disposeGuides()
      this.guideKey = key
      if (key && look) {
        this.guides = vaporGuides(aircraft, look.debug, c.aoa, u.flow.value)
        this.frame.add(this.guides)
      }
    }
    let peak = 0
    for (let k = 0; k < 10; k++) {
      const layer = look?.layers[k]
      const weight = !layer ? 1 : layer.enabled ? layer.weight / 100 : 0
      u.weights.value[k] = weight
      if (!layerCount(this.quality, k)) continue
      for (let i = k; i < 20; i += 10) {
        const diff = this.targets[i] - u.levels.value[i]
        const blend = first || (lab && dt === 0) ? 1 : -Math.expm1(-dt / (diff > 0 ? .065 : Math.max(.03, settings.fade)))
        u.levels.value[i] += diff * blend
        peak = Math.max(peak, u.levels.value[i] * weight)
      }
    }
    this.mesh.visible = peak * u.density.value >= .002
    // At a standstill the last recorded metre may never leave the buffer.
    this.idleSeconds = c.speed <= 2 ? this.idleSeconds + dt : 0
    if (this.idleSeconds > .6) {
      this.history?.reset()
      this.trailRemaining = 0
    }
  }

  render(renderer: WebGLRenderer, camera: Camera, matrix: Matrix4, size: Vector2, depth: DepthTexture) {
    const u = this.u
    if (!this.mesh.visible && !this.guides && this.trailRemaining <= 0) {
      this.history?.reset()
      return null
    }
    if (this.history && !this.inspection) {
      const traveled = this.history.record(matrix, this.origins, u.levels.value)
      this.trailRemaining = Math.max(0, this.trailRemaining - traveled)
      if (Math.max(u.levels.value[3], u.levels.value[13]) > .002) this.trailRemaining = this.quality === 'medium' ? 64 : 119
      if (this.trailRemaining > 0 && u.density.value > 0) this.mesh.visible = true
      u.toLocal.value.copy(matrix).invert()
      u.cursor.value.set(this.history.head, this.history.fraction, this.history.length)
    } else u.cursor.value.setScalar(0)
    if (!this.mesh.visible && !this.guides) return null
    this.frame.matrix.copy(matrix)
    this.frame.matrixWorldNeedsUpdate = true
    // Low has a quarter of the full-resolution fill cost. Linear filtering on
    // resolve keeps the subpixel edges soft, including when scene MSAA is off.
    const scale = this.guides ? 1 : mistResolution[this.quality]
    const width = Math.ceil(size.x * scale), height = Math.ceil(size.y * scale)
    this.target.setSize(width, height)
    u.texel.value.set(1 / width, 1 / height)
    u.sceneDepth.value = depth
    u.inverseProjection.value.copy(camera.projectionMatrixInverse)
    const alpha = renderer.getClearAlpha(), auto = renderer.autoClear
    renderer.getClearColor(this.clearColor)
    try {
      renderer.setRenderTarget(this.target)
      renderer.setClearColor(0, 0)
      renderer.autoClear = true
      renderer.render(this.scene, camera)
    } finally {
      renderer.setClearColor(this.clearColor, alpha)
      renderer.autoClear = auto
    }
    return this.target.texture
  }

  private disposeGuides() {
    this.guides?.removeFromParent()
    this.guides?.geometry.dispose()
    this.guides?.material.dispose()
    this.guides = undefined
  }

  dispose() {
    this.disposeGuides()
    this.target.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.history?.texture.dispose()
  }
}
