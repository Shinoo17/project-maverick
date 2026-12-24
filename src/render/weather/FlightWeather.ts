import { transmissionUniforms } from '../water/transmission'
import { WeatherWaves } from '../water/waves'
import { rippleUniforms } from '../water/ripples'
import { SUN_POSITION } from './sun'
import { causticTexture } from '../water/shallows'
import { Color, DirectionalLight, FogExp2, HemisphereLight, MathUtils, Vector3, type PerspectiveCamera } from 'three'
import { WeatherSystem, type WeatherConfig } from '../../game/weather/WeatherSystem'
import type { GraphicsSettings } from '../graphicsSettings'
import { flatRangeAtmosphere } from '../vapor/atmosphere'
import { lensUniforms } from './lens'
import { RainGlass } from './RainGlass'
import { rainParameters } from './rainConfig'
import { createRain } from './rain'

export { SUN_POSITION }
const clearHaze = new Color('#c4d4de'), cloudHaze = new Color('#a9b6c1')
const rainHaze = new Color('#8194a3'), stormHaze = new Color('#565f69')
const clearSky = new Color('#2366ac'), cloudSky = new Color('#788999')
const stormSky = new Color('#27384e')

/** Shared by both map types, the ground shader and the final scene composite. */
export class FlightWeather {
  readonly air = { ...flatRangeAtmosphere }
  readonly fog = new FogExp2(clearHaze, .00016)
  readonly ambient = new HemisphereLight('#dce9f7', '#857761', 1.5)
  readonly light = new DirectionalLight('#fff3e0', 3.1)
  readonly rain = createRain()
  readonly lens = lensUniforms()
  readonly glass = new RainGlass()
  readonly waves = new WeatherWaves()
  readonly ripples = rippleUniforms()
  readonly transmission = transmissionUniforms()
  private readonly caustics = causticTexture()
  readonly uniforms = {
    ...this.waves.uniforms, ...this.ripples, ...this.transmission, uCaustics: { value: this.caustics },
    uLinearSky: this.glass.linearSky, uHaze: { value: this.fog.color }, uDensity: { value: this.fog.density },
    uSeconds: { value: 0 }, uCover: { value: 0 },
    uLight: { value: 1 }, uSunlight: { value: 1 }, uFlash: { value: 0 },
    zenith: { value: clearSky.clone() },
  }
  private system = new WeatherSystem()
  private config?: WeatherConfig
  private start = 0
  private last = 0
  private speed = 0
  /** Rain drift towards the right of the view, m/s. */
  private crossWind = 0

  /** Towards the sun, unit length. */
  readonly sun: Vector3

  constructor(private readonly clearDensity = .00016, sun: readonly [number, number, number] = SUN_POSITION) {
    this.sun = new Vector3(...sun).normalize()
    this.uniforms.uDensity.value = this.fog.density = clearDensity
    this.light.position.set(...sun)
  }

  update(config: WeatherConfig, clock: number, reset: boolean, camera: PerspectiveCamera, velocity: Vector3, graphics: GraphicsSettings, reducedMotion: boolean, spray = 0, coverage?: number) {
    // Training may select a new forecast while paused, partway through a flight.
    if (config !== this.config) {
      this.config = config
      this.system = new WeatherSystem(config)
      this.start = clock
    }
    if (reset) {
      this.start = this.last = 0
      this.glass.dispose()
      this.speed = velocity.length()
      this.crossWind = 0
      const u = this.rain.material.uniforms
      u.uTravel.value = u.uFallT.value = u.uWindT.value = 0
    }
    const dt = Math.max(0, clock - this.last)
    this.last = clock
    const conditions = this.system.sample(clock - this.start)
    const { cover, rain: amount, storm } = conditions
    // Preserve the range's lighting curve separately from rainny's shared intensity.
    const rain = .58 * amount + .42 * storm
    this.air.humidity = flatRangeAtmosphere.humidity + .065 * cover + .075 * rain
    // Single soft pulses in the cloud deck, deterministic on restart.
    const pulse = Math.abs((clock + 3) % 11 - 5.5)
    const flash = reducedMotion ? 0 : storm * (1 - MathUtils.smoothstep(pulse, 0, .36))
    const sunlight = 1 - MathUtils.smoothstep(cover, .1, .78)
    const light = 1 - .26 * cover - .38 * rain - .14 * storm + .42 * flash
    this.light.intensity = 3.1 * (.9 * sunlight + .1 * light)
    this.ambient.intensity = 1.5 * (light + .4 * cover + .3 * flash)
    this.fog.color.copy(clearHaze).lerp(cloudHaze, cover).lerp(rainHaze, rain).lerp(stormHaze, storm).multiplyScalar(1 + flash)
    this.fog.density = this.clearDensity + .000045 * cover + .00023 * rain + .00022 * storm
    const u = this.uniforms
    u.uDensity.value = this.fog.density
    u.zenith.value.copy(clearSky).lerp(cloudSky, cover).lerp(stormSky, rain)
    u.uCover.value = cover
    // A sunken camera draws no landscape, so there is room for real waves on the surface above it.
    this.waves.update(conditions, dt, reset, graphics.waterEffects === 'high' || camera.position.y - this.uniforms.uWaterLevel.value < -.6)
    u.uLight.value = light
    u.uFlash.value = flash
    u.uSunlight.value = sunlight
    u.uSeconds.value = clock

    // example/rainny/js/World.js and main.js, driven by the flight clock.
    this.speed += (velocity.length() - this.speed) * Math.min(1, dt * 1.5)
    const [rightX, , rightZ] = camera.matrixWorld.elements
    const gust = 1 + .3 * Math.sin(clock * .23) + .2 * Math.sin(clock * .71 + 2)
    this.crossWind += (this.waves.wind.across({ x: rightX, z: rightZ }) * gust - this.crossWind) * Math.min(1, dt * 2)
    const streaks = this.rain
    const frame = rainParameters(amount, amount > 0 ? storm / amount : 0, this.speed)
    const detail = graphics.rain === 'high' ? 1 : graphics.rain === 'low' ? .4 : 0
    streaks.geometry.instanceCount = Math.floor(frame.streaks * detail * (reducedMotion ? .45 : 1))
    streaks.visible = streaks.geometry.instanceCount > 0
    const uniforms = streaks.material.uniforms
    uniforms.uTravel.value += this.speed * dt
    uniforms.uFallT.value += 9 * dt
    uniforms.uWindT.value += this.crossWind * dt
    uniforms.uVel.value.set(this.crossWind, -9, this.speed + .5)
    uniforms.uFlash.value = flash
    uniforms.uWeather.value = Math.pow(frame.weatherMix, .4)
    if (graphics.screenDrops) {
      const splashing = spray > amount && !this.glass.hasSurfaceWater && !coverage
      const wet = splashing ? rainParameters(spray, 0, this.speed) : frame
      this.glass.update(wet.options, wet.wetTarget, dt * (reducedMotion ? .35 : 1), flash, coverage)
    }
    else this.glass.dispose()

    const uv = this.lens.sunUV.value.copy(this.sun).transformDirection(camera.matrixWorldInverse)
    // Full strength inside 3°, gone by 12°. Also reject off-screen suns at high zoom.
    const alignment = MathUtils.smoothstep(-uv.z, .97815, .99863)
    this.lens.lensGhosts.value = graphics.lensFlare === 'high'
    if (graphics.lensFlare !== 'off' && alignment > 0 && sunlight > 0) {
      uv.applyMatrix4(camera.projectionMatrix).multiplyScalar(.5).addScalar(.5)
      const edge = Math.min(uv.x, 1 - uv.x, uv.y, 1 - uv.y)
      uv.z = sunlight * alignment * (reducedMotion ? .45 : 1) * MathUtils.smoothstep(edge, 0, .08)
    } else uv.z = 0
  }

  dispose() {
    this.waves.dispose()
    this.caustics.dispose()
    this.glass.dispose()
    this.rain.geometry.dispose()
    this.rain.material.dispose()
    this.light.dispose()
    this.ambient.dispose()
  }
}
