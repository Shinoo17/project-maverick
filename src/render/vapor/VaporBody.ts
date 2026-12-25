/*
One aircraft's condensation: the smoothed effect levels, the flow phases and the shapes, written
into its own uniform values in that aircraft's frame.

The player's jet has one inside CondensationVolume; each other aircraft whose vapor shows gets one
too (BotVaporPass). The uniforms are plain { value } objects, so a material can hold them directly
(the player's composite) or have them copied in before each draw (the bot pass).
*/
import { MathUtils, Matrix4, Vector2, Vector3, type Camera } from 'three'
import type { AircraftId } from '../../content/schemas'
import type { EffectQuality } from '../graphicsSettings'
import type { VaporConditions, VaporSettings } from './conditions'
import { ConeTrigger, CONE_EVENT, vaporTargets } from './vaporModel'
import { vortexAirflow, vortexProfile, getVaporProfile, LEX_PATH_POINTS, type ConeShape, type LexPath } from './profile'
import { CloudSideTransition } from './CloudSideTransition'

/** Ray samples per quality step. Off skips the effect (and its rays, when both are off). */
export const VAPOR_SAMPLES: Record<EffectQuality, number> = { off: 0, low: 12, high: 24 }
/** LEX vortex and vapor-cone ray samples per quality. */
export const LEX_SAMPLES: Record<EffectQuality, number> = { off: 0, low: 16, high: 28 }
/** Pressure-cloud samples per quality: the heaviest march, so the fewest that still read as one soft cloud (was 72). */
export const CLOUD_SAMPLES: Record<EffectQuality, number> = { off: 0, low: 24, high: 40 }
/** Vapor builds in ~0.07 s; it clears over settings.fade. */
const ATTACK_SECONDS = .07
/** The pressure cloud's upper/lower crossfade keeps its original pace. */
const SIDE_FADE_SECONDS = .45
/** Below this, an effect (level × density) draws nothing. */
export const VAPOR_VISIBLE = .002
export type Effect = 'lex' | 'fog' | 'tip' | 'cone'
export const EFFECTS: readonly Effect[] = ['lex', 'fog', 'tip', 'cone']

/** Towards the sun in the world, for every pass that lights vapor. A flight moves it with the time of
 * day (FlightEffects); the studio leaves it where it is. */
export const vaporSun = new Vector3(100, 600, 300).normalize()

/** The uniforms one aircraft's vapor needs, in its own frame. */
export function createVaporUniforms() {
  return {
    worldToAircraft: { value: new Matrix4() }, cameraLocal: { value: new Vector3() }, lightDirection: { value: new Vector3() }, pixelAngle: { value: .001 },
    strength: { value: 0 }, fogStrength: { value: 0 }, lexStrength: { value: 0 }, coneStrength: { value: 0 },
    vaporSamples: { value: VAPOR_SAMPLES.high }, lexSamples: { value: LEX_SAMPLES.high }, cloudSamples: { value: CLOUD_SAMPLES.high },
    airflowDirection: { value: new Vector3(-1, 0, 0) }, flowPhase: { value: 0 },
    wingtipLeft: { value: new Vector3() }, wingtipRight: { value: new Vector3() },
    trailLength: { value: 18 }, trailRadius: { value: .045 },
    densityGain: { value: 1 }, noiseGain: { value: 1 }, turbulence: { value: 1 },
    cloudAdvection: { value: new Vector3() }, cloudUpperWeight: { value: .5 },
    alpha: { value: 0 }, load: { value: 0 }, speed: { value: 0 }, slip: { value: 0 },
    wingSpan: { value: 6.7 }, wingHeight: { value: -.74 },
    // x the left (−Z) vortex, y the right (+Z) one.
    lexBurst: { value: new Vector2(1.2, 1.2) }, lexSide: { value: new Vector2(1, 1) }, lexFlow: { value: 0 }, lexSwirl: { value: 0 },
    lexPath: { value: Array.from({ length: LEX_PATH_POINTS }, () => new Vector3()) }, lexPathS: { value: new Array<number>(LEX_PATH_POINTS).fill(0) },
    lexBoxMin: { value: new Vector3() }, lexBoxMax: { value: new Vector3() }, lexRadius: { value: new Vector2() },
    coneFront: { value: 0 }, coneBack: { value: 0 }, coneAxisY: { value: 0 },
    coneRadius: { value: new Vector2() }, coneBoxMin: { value: new Vector3() }, coneBoxMax: { value: new Vector3() },
  }
}
export type VaporUniforms = ReturnType<typeof createVaporUniforms>

export class VaporBody {
  readonly uniforms = createVaporUniforms()
  /** Smoothed intensity of each effect, 0–1 (vaporModel.ts). */
  readonly levels: Record<Effect, number> = { lex: 0, fog: 0, tip: 0, cone: 0 }
  private readonly flowDirection = new Vector3()
  private fogFlicker = 1
  private readonly cloudSide = new CloudSideTransition()
  private initialized = false
  /** Burst point and relative density of the left (x) and right (y) LEX vortex, smoothed. */
  private readonly burst = new Vector2(1.2, 1.2)
  private readonly lexSide = new Vector2(1, 1)
  private shock = 0
  private shotSweep = 0
  private flicker = 0
  private readonly coneTrigger = new ConeTrigger()
  private readonly conditions: VaporConditions = { altitude: 0, humidity: 0, speed: 0, aoa: 0, g: 1, sideslip: 0, mach: 0, dynamicPressure: 0, temperatureC: 15, depression: 10, water: .5 }

  /** `settings` is shared (the volume's), so every jet takes the same density, fade and flow. */
  constructor(private readonly settings: VaporSettings) {}

  reset() {
    this.initialized = false
    for (const effect of EFFECTS) this.levels[effect] = 0
    this.coneTrigger.reset()
    this.cloudSide.reset()
    this.uniforms.flowPhase.value = 0
    this.uniforms.lexFlow.value = 0
    this.uniforms.lexSwirl.value = 0
    this.uniforms.cloudAdvection.value.set(0, 0, 0)
  }

  update(next: VaporConditions, dt: number, reducedMotion = false, aircraft: AircraftId = 'f22', freezeFlow = false) {
    const wing = getVaporProfile(aircraft), targets = vaporTargets(next, wing.rig, next)
    const step = Math.max(0, dt), first = !this.initialized
    this.initialized = true
    // The cone is a one-shot event; its envelope already rises and fades smoothly.
    const coneShot = this.coneTrigger.update(next.mach, next.g, step)
    targets.cone *= coneShot
    for (const effect of EFFECTS) {
      const target = targets[effect], level = this.levels[effect]
      const seconds = target > level ? ATTACK_SECONDS : Math.max(.03, this.settings.fade)
      this.levels[effect] = first || effect === 'cone' ? target : level + (target - level) * -Math.expm1(-step / seconds)
    }
    // Shape inputs follow the air a little slower than intensity, so the geometry does not twitch.
    const shapeBlend = first ? 1 : -Math.expm1(-step / .1)
    for (const key of ['speed', 'aoa', 'g', 'sideslip', 'mach', 'dynamicPressure', 'water'] as const) this.conditions[key] += (next[key] - this.conditions[key]) * shapeBlend
    this.burst.x += (targets.burstLeft - this.burst.x) * shapeBlend
    this.burst.y += (targets.burstRight - this.burst.y) * shapeBlend
    this.lexSide.x += (targets.lexLeft - this.lexSide.x) * shapeBlend
    this.lexSide.y += (targets.lexRight - this.lexSide.y) * shapeBlend
    this.shock += (targets.shock - this.shock) * shapeBlend
    // During a shot the shock runs a little aft, so the collar sweeps down the fuselage.
    this.shotSweep = Math.min(1, this.coneTrigger.age / CONE_EVENT.seconds) * .25
    const c = this.conditions, u = this.uniforms
    u.cloudUpperWeight.value = this.cloudSide.update(next.aoa, dt, SIDE_FADE_SECONDS)
    const profile = vortexProfile(c), origins = wing.origins
    u.trailLength.value = profile.length; u.trailRadius.value = profile.radius
    u.wingtipLeft.value.fromArray(origins.left); u.wingtipRight.value.fromArray(origins.right)
    u.airflowDirection.value.copy(vortexAirflow(c, this.flowDirection))
    u.alpha.value = c.aoa; u.load.value = Math.min(1, Math.max(0, (Math.abs(c.g) - 1) / 7))
    u.speed.value = c.speed; u.slip.value = c.sideslip
    // Original pressure-sheet placement for the normalized F-22 / Su-57 wings.
    u.wingSpan.value = wing.span
    u.wingHeight.value = wing.height
    u.densityGain.value = this.settings.density; u.noiseGain.value = Math.min(1.5, this.settings.noise)
    u.turbulence.value = reducedMotion ? 0 : this.settings.turbulence * profile.turbulence
    // Upper-surface fog flickers 8–15 Hz by about 15%: the real flow there is unsteady.
    if (!reducedMotion && !freezeFlow) this.flicker += step
    const t = this.flicker * Math.PI * 2
    this.fogFlicker = reducedMotion ? 1 : 1 + .15 * (Math.sin(t * 9.3) * .6 + Math.sin(t * 13.1 + 1.7) * .4)
    this.placeLex(wing.lex)
    this.placeCone(wing.cone)
    u.lexBurst.value.copy(this.burst)
    u.lexSide.value.copy(this.lexSide)
    if (!reducedMotion && !freezeFlow) {
      // Density travels downstream continuously; the core itself stays straight.
      u.flowPhase.value += c.speed * .35 * this.settings.airflow * step
      u.lexFlow.value += Math.min(14, 1 + c.speed * .05) * this.settings.airflow * step
      // The cores spin far too fast to see; this slow turn (up to 1.6 rev/s) reads as rotation.
      u.lexSwirl.value = (u.lexSwirl.value + Math.min(1.6, .5 + c.speed * .006) * Math.PI * 2 * this.settings.airflow * step) % (Math.PI * 2)
      const cloudFlow = Math.min(12, .7 + c.speed * .027) * this.settings.airflow * step
      u.cloudAdvection.value.addScaledVector(this.flowDirection, cloudFlow)
    }
  }

  /** Whether any effect draws at `quality` (Off zeroes them all). */
  visible(quality: EffectQuality) {
    const l = this.levels
    return quality !== 'off' && Math.max(l.tip, l.fog, l.lex, l.cone) * this.settings.density >= VAPOR_VISIBLE
  }

  /**
  This frame's strengths and samples at `quality`, and the view: `aircraftMatrix` is the drawn
  aircraft's world matrix, `viewportHeight` the drawing buffer's height in pixels. Off zeroes the
  effects for this frame only; the state keeps running, so switching back is seamless.
  */
  applyView(quality: EffectQuality, camera: Camera, aircraftMatrix: Matrix4, viewportHeight: number) {
    const u = this.uniforms, l = this.levels, on = quality !== 'off' ? 1 : 0
    u.strength.value = l.tip * on
    u.fogStrength.value = l.fog * this.fogFlicker * on
    u.lexStrength.value = l.lex * on
    u.coneStrength.value = l.cone * on
    u.vaporSamples.value = VAPOR_SAMPLES[quality]
    u.lexSamples.value = LEX_SAMPLES[quality]
    u.cloudSamples.value = Math.max(1, CLOUD_SAMPLES[quality])
    u.worldToAircraft.value.copy(aircraftMatrix).invert()
    u.cameraLocal.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(u.worldToAircraft.value)
    u.pixelAngle.value = 2 * camera.projectionMatrixInverse.elements[5] / viewportHeight
    u.lightDirection.value.copy(vaporSun).transformDirection(u.worldToAircraft.value)
  }

  /** The baked skin path, its normalized arc length, and a box that covers the burst cloud. */
  private placeLex(path: LexPath) {
    const u = this.uniforms, points = u.lexPath.value, arc = u.lexPathS.value
    const min = u.lexBoxMin.value.setScalar(Infinity), max = u.lexBoxMax.value.setScalar(-Infinity)
    let length = 0
    points.forEach((point, i) => {
      point.fromArray(path.points[i])
      if (i) length += point.distanceTo(points[i - 1])
      arc[i] = length
      min.min(point); max.max(point)
    })
    for (let i = 0; i < arc.length; i++) arc[i] /= Math.max(.001, length)
    u.lexRadius.value.fromArray(path.radius)
    // 3.5 radii (3 plus the turbulence push), ÷ .65 for the burst cloud's sideways spread (vortexShader.ts).
    const margin = path.radius[1] * (Math.min(this.burst.x, this.burst.y) < 1.15 ? 2.4 / .65 : 1) * 3.5
    min.subScalar(margin); max.addScalar(margin)
    min.z = -max.z
  }

  private placeCone(shape: ConeShape) {
    const u = this.uniforms
    const back = MathUtils.lerp(shape.back[0], shape.back[1], Math.min(1, this.shock + this.shotSweep)), r = shape.radius[1]
    u.coneFront.value = shape.front; u.coneBack.value = back; u.coneAxisY.value = shape.axisY
    u.coneRadius.value.fromArray(shape.radius)
    u.coneBoxMin.value.set(back - r * 1.6 * .18 - .6, shape.axisY - r * 1.6, -r * 1.6)
    u.coneBoxMax.value.set(shape.front + .1, shape.axisY + r * 1.6, r * 1.6)
  }
}

/** Copies `from`'s values into `to` (same keys), in place: a shared material uploads `to`. */
export function copyVaporUniforms(to: VaporUniforms, from: VaporUniforms) {
  for (const key of Object.keys(from) as (keyof VaporUniforms)[]) {
    const source = from[key].value, target = to[key] as { value: unknown }
    if (Array.isArray(source)) {
      const into = target.value as (Vector3 | number)[]
      source.forEach((entry: Vector3 | number, i: number) => { if (typeof entry === 'number') into[i] = entry; else (into[i] as Vector3).copy(entry) })
    } else if (typeof source === 'number') target.value = source
    else (target.value as { copy(value: unknown): unknown }).copy(source)
  }
}
