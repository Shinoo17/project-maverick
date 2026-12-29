import { transmissionUniforms } from '../water/transmission'
import { WeatherWaves } from '../water/waves'
import { rippleUniforms } from '../water/ripples'
import { SUN_POSITION } from './sun'
import { sinkSun } from '../water/medium'
import { bedTexture } from '../water/shallows'
import { Color, DataTexture, DirectionalLight, FogExp2, HemisphereLight, MathUtils, RedFormat, Vector2, Vector3, Vector4, type PerspectiveCamera, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three'
import { precipitation, WeatherSystem, type WeatherConfig, type WeatherState } from '../../game/weather/WeatherSystem'
import { sunAt, type DayTime } from '../../game/weather/daytime'
import { CHANGE_SECONDS, changeWeather, sunBetween } from '../../game/weather/transition'
import { eclipseKinds, MoonPassage } from '../../game/weather/eclipse'
import { tunedLook, tunedWeather, type WeatherTuning } from '../../game/weather/tuning'
import type { GraphicsSettings } from '../graphicsSettings'
import { warmPrograms } from '../warm'
import { flatRangeAtmosphere } from '../vapor/atmosphere'
import { SUN_RADIUS } from './clouds/glsl'
import { WeatherLayer } from './clouds/WeatherLayer'
import { EyeExposure, restingExposure } from './exposure'
import { flareInEclipse, flareInFrame, flareStrength, lensUniforms } from './lens'
import { mapLight, type MapLight } from './mapAir'
import { RainGlass } from './RainGlass'
import { followCloud, glassLook, glassOptions, mixWater, passing, sprayRain, waterOf, type GlassTuning } from './glassWater'
import { rainStreaks } from './rainConfig'
import { createRain } from './rain'
import { SkyLight } from './sky'
import { windToward } from './wind'

export { SUN_POSITION }

const { smoothstep } = MathUtils
/** No land of any map is higher, metres. */
const HIGHEST_GROUND = 4500
const onScreen = new Vector3()
const nightFloor = new Vector3(.045, .075, .125)
/** Milliseconds a frame for the shadows that maps bake, while the sun moves. */
const BAKE_BUDGET = 2

/**
Gets the direction towards the light. Long work comes back as an iterator: it is done a slice a frame
while the sun moves, and at once when the time of day jumps (`atOnce`). A slice that yields true ends
its frame. One that yields 'draft' ends it too, and says that a rough result for this light is on
screen: if the light moves on, the rest is dropped and the work starts again from the newest light.
*/
export type SunFollower = (key: Vector3, atOnce: boolean) => void | Iterator<BakeSlice>
export type BakeSlice = boolean | 'draft' | void
interface Following { follow: SunFollower; key: Vector3; draft?: boolean; job?: Iterator<BakeSlice> }

/** Shared by every map: the sky, the lights, the ground shaders and the final scene composite. */
export class FlightWeather {
  readonly air = { ...flatRangeAtmosphere }
  readonly fog = new FogExp2('#c4d4de', .00016)
  readonly ambient = new HemisphereLight('#dce9f7', '#857761', 1.5)
  readonly light = new DirectionalLight('#fff3e0', 3.1)
  private readonly ambientColor = this.ambient.color.clone()
  private readonly groundColor = this.ambient.groundColor.clone()
  private readonly lightColor = this.light.color.clone()
  readonly rain = createRain()
  readonly lens = lensUniforms()
  readonly glass = new RainGlass()
  readonly waves = new WeatherWaves()
  readonly ripples = rippleUniforms()
  readonly transmission = transmissionUniforms()
  readonly sky = new SkyLight()
  /** Clouds, fog, snow, lightning, aurora: everything drawn as a volume. */
  readonly layer: WeatherLayer
  private readonly bed = bedTexture()
  private readonly noShade = new DataTexture(new Uint8Array([255]), 1, 1, RedFormat)
  readonly uniforms = {
    ...this.waves.uniforms, ...this.ripples, ...this.transmission, uCaustics: { value: this.bed as Texture },
    uHaze: { value: this.fog.color }, uDensity: { value: this.fog.density },
    /** Height of the snow line, metres (maps/mountainArt.ts). */
    uSnow: { value: 0 },
    uSeconds: { value: 0 }, uCover: { value: 0 }, uCumulus: { value: 0 },
    uLight: { value: 1 }, uSunlight: { value: 1 }, uFlash: { value: 0 },
    zenith: { value: new Color() },
    /** Towards the light that casts shadows (the moon at night), and towards the disc in the sky. */
    uSun: { value: this.sky.key }, uDisc: { value: new Vector3(0, 1, 0) },
    uSunTint: { value: this.sky.sunTint }, uSkyTint: { value: this.sky.skyTint }, uAirTint: { value: this.sky.airTint },
    /** Brightness of the day for the underwater view, 0–1. */
    uDay: { value: 1 },
    heightTex: { value: null as DataTexture | null }, heightSpan: { value: 1 },
    uCloudShade: { value: this.noShade as DataTexture | WeatherLayer['shade']['texture'] }, uShadeFrame: { value: new Vector4() },
    /** Refined sunlight on the ground (`SkyLook.refined`), 0 = off: light through leaves, and sky light in the shade. */
    uRefine: { value: new Vector2() },
    /** 1 while the sky draws its flat cloud sheet instead of the volume. */
    uSheet: { value: 1 },
  }
  /** Day and time chosen for this flight; undefined = the light the map was made in. */
  when?: DayTime
  /** Height the snow line goes to, metres; undefined = the map's own. */
  snowLine?: number
  /** The moon is to cover the sun. It takes its own time (game/weather/eclipse.ts), whatever else changes. */
  eclipse = false
  /** Seconds the moon takes for one way; undefined = ECLIPSE_SECONDS. */
  eclipseSeconds?: number
  /** Whether it goes there at once; undefined = as the flight does: only before take-off and after a restart. */
  eclipseAtOnce?: boolean
  readonly moon = new MoonPassage()
  /** Single values on top of the preset, for the Studio's Weather page. */
  tuning?: WeatherTuning
  /** The Studio's edits of the water on the glass, and the water it wants to see. */
  glassTuning?: GlassTuning
  /** What wets the glass now: rain and cloud, 0–1, and the water they make. Read by the Studio. */
  readonly wetting = { rain: 0, cloud: 0, water: waterOf('rain', 0) }
  /** Real seconds since the last frame for the pilot's eye, where they differ from the sky's: the Studio can stop its sky. */
  eyeDt?: number
  /** What the renderer multiplies the picture by (`toneMappingExposure`). */
  get exposure() { return this.eye.value }
  private readonly eye = new EyeExposure()
  /** Share of the sun that hills and clouds leave, 0–1, as the CPU knows it: also with the sun out of the frame. */
  private sunFree = 1
  /** Rain falling around the camera, 0–1: none above the clouds. */
  shower = 0
  /** The cloud of the Studio's repeated dash. */
  private passMist = 0
  /** Cloud on the glass, 0–1: follows the cloud around the aircraft with a short lag. */
  mist = 0
  private system = new WeatherSystem()
  private config?: WeatherConfig
  private start = 0
  private last = 0
  private speed = 0
  /** Rain drift towards the right of the view, m/s. */
  private crossWind = 0
  /** The weather of this moment, before `tuning`. */
  private now?: Readonly<WeatherState>
  /** What the player changed in flight, and when: the weather, and the sun with its northern lights. */
  private change?: { from: Readonly<WeatherState>; at: number }
  private travel?: { from: readonly [number, number, number]; aurora: number; at: number }
  private aurora = 0
  private sunKey = ''
  private readonly followers = new Set<Following>()

  /** Towards the sun, unit length. Below the horizon at night. */
  readonly sun = new Vector3()

  constructor(private readonly map: MapLight = mapLight()) {
    this.noShade.needsUpdate = true
    this.layer = new WeatherLayer(map)
    // One object each: the layer loads the map's heights, and the ground shaders read them.
    Object.assign(this.uniforms, { heightTex: this.layer.uniforms.heightTex, heightSpan: this.layer.uniforms.heightSpan })
    this.uniforms.uDensity.value = this.fog.density = map.clearDensity
    this.uniforms.uSnow.value = map.snowLine
    this.placeSun(0, false)
  }

  /**
  Calls back with the direction towards the light, now and whenever it moves. For what a map bakes
  from it: shadows on the ground, mirrors that follow the sun. Returns the undo.
  */
  followSun(follow: SunFollower) {
    const following: Following = { follow, key: new Vector3() }
    this.followers.add(following)
    this.bake(following, Infinity)
    return () => { this.followers.delete(following); following.job?.return?.() }
  }

  /** Brings one follower up to the light of this moment, or as far as `until` allows. */
  private bake(following: Following, until: number) {
    const { key } = this.sky, moved = !following.key.equals(key)
    // A jump leaves nothing of the light before it. Otherwise work without a draft runs to its end,
    // or a sun that keeps moving would never show a shadow.
    if (moved && (until === Infinity || following.draft)) { following.job?.return?.(); following.job = undefined }
    if (!following.job) {
      if (!moved) return
      following.draft = false
      following.job = following.follow(following.key.copy(key), until === Infinity) || undefined
    }
    while (following.job) {
      const { done, value } = following.job.next()
      if (value === 'draft') following.draft = true
      if (done) following.job = undefined
      else if (until !== Infinity && (value || performance.now() >= until)) return
    }
  }

  private readonly mirror = { zenith: new Vector3(), horizon: new Vector3(), ground: new Vector3() }
  /** The sky and ground as the airframe's metal reflects them. */
  reflection() {
    const { sky, mirror } = this, { zenith, horizon, ground } = mirror, { cover } = sky
    // A closed deck hangs as a bright grey sheet over the jet. The jet keeps an outline on the darkest night.
    zenith.copy(sky.zenith).lerp(horizon.copy(sky.horizon).multiplyScalar(.8), .75 * cover).add(nightFloor)
    horizon.copy(sky.horizon).multiplyScalar(.75).add(nightFloor)
    ground.set(.235, .184, .12).multiply(sky.airTint)
    return mirror
  }

  /**
  `gradual`: a new time of day makes the sun travel there. Otherwise it is there at once.
  `fresh`: nothing of an earlier sky is on screen.
  */
  private placeSun(clock: number, gradual: boolean, fresh = true) {
    const { when, tuning } = this, place = tuning?.sun, byHand = !!place || when?.hour !== undefined
    const key = place ? `${place.elevation}/${place.azimuth}` : when ? `${when.day}/${when.time}/${when.hour ?? ''}` : ''
    const changed = key !== this.sunKey || !this.sun.lengthSq()
    // The Studio's sun stands where its slider is.
    if (changed) this.travel = gradual && !byHand ? { from: this.sun.toArray(), aurora: this.aurora, at: clock } : undefined
    else if (!gradual && this.travel) this.travel = undefined
    else if (!this.travel) return
    this.sunKey = key
    const { travel } = this, t = travel ? MathUtils.clamp((clock - travel.at) / CHANGE_SECONDS, 0, 1) : 1
    const aurora = when?.time === 'aurora' ? 1 : 0
    this.aurora = travel ? MathUtils.lerp(travel.aurora, aurora, t) : aurora
    if (place) {
      const e = MathUtils.degToRad(place.elevation), a = MathUtils.degToRad(place.azimuth)
      this.sun.set(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e))
    } else {
      this.sun.set(...(when ? sunAt(when).direction : this.map.sun)).normalize()
      if (travel) this.sun.set(...sunBetween(travel.from, this.sun.toArray(), t)).normalize()
    }
    if (t >= 1) this.travel = undefined
    this.sky.update(tunedWeather(this.system.sample(0)), tunedLook(tuning), this.sun, 0)
    const { uDisc } = this.uniforms
    // The glint on water stays under the disc, also when the disc is lower than any shadow.
    uDisc.value.copy(this.sun.y > -.07 ? this.sun : this.sky.key)
    uDisc.value.y = Math.max(.015, uDisc.value.y)
    sinkSun(uDisc.value)
    this.light.position.copy(this.sky.key).multiplyScalar(600)
    // A slider moves the sun many times a second. As on a journey, what a map bakes then follows a slice a frame.
    if (travel || byHand && !fresh) return
    this.layer.cut()
    for (const following of this.followers) this.bake(following, Infinity)
  }

  update(config: WeatherConfig, clock: number, reset: boolean, camera: PerspectiveCamera, velocity: Vector3, graphics: GraphicsSettings, reducedMotion: boolean, spray = 0, coverage?: number) {
    // Training may select a new forecast while paused, partway through a flight. It then builds up
    // from the weather of this moment, and a forecast's own timeline waits until it has.
    // Before take-off there is nothing to change from: the pick is the weather to start in.
    const underWay = !reset && !!this.now && clock > 0
    if (config !== this.config) {
      this.change = underWay ? { from: this.now!, at: clock } : undefined
      if (this.config && !underWay) this.layer.cut()
      this.config = config
      this.system = new WeatherSystem(config)
      this.start = underWay ? clock + CHANGE_SECONDS : clock
    }
    if (reset) {
      this.change = undefined
      this.start = this.last = 0
      this.glass.dry()
      this.speed = velocity.length()
      this.crossWind = this.mist = 0
      const u = this.rain.material.uniforms
      u.uTravel.value = u.uFallT.value = u.uWindT.value = 0
    }
    this.placeSun(clock, underWay, reset || !this.now)
    const until = performance.now() + BAKE_BUDGET
    for (const following of this.followers) this.bake(following, until)
    const dt = Math.max(0, clock - this.last)
    this.last = clock
    const { map, sky, layer, moon } = this, look = tunedLook(this.tuning)
    moon.kind = eclipseKinds[look.eclipseKind] ?? 'total'
    moon.step(this.eclipse, dt, this.eclipseAtOnce ?? !underWay, this.eclipseSeconds)
    this.now = this.system.sample(clock - this.start)
    if (this.change) {
      const t = (clock - this.change.at) / CHANGE_SECONDS
      if (t < 1) this.now = changeWeather(this.change.from, this.now, t)
      else this.change = undefined
    }
    const preset = tunedWeather(this.now, this.tuning)
    const weather: WeatherState = { ...preset, base: Math.max(map.floor + 350, map.cloudBase(preset.base)) }
    const height = camera.position.y
    sky.update(weather, look, this.sun, height / 1000, moon.sunlit, moon.kind === 'total')
    this.speed += (velocity.length() - this.speed) * Math.min(1, dt * 1.5)

    layer.update({
      weather, look, light: sky, toSun: this.sun, wind: windToward, clock, dt, reset, camera, velocity, moon,
      quality: graphics.clouds, flakes: graphics.rain, aurora: this.aurora, reducedMotion,
    })
    const cloudy = layer.active, inside = smoothstep(layer.inCloud, .02, .4)
    this.mist = followCloud(this.mist, inside, dt)

    // Rain and storm as the glass, the streaks and the sea know them. Dry above the clouds.
    const falling = precipitation(weather), wet = Math.min(1, falling.rain / .6)
    const storm = Math.min(wet, weather.storm)
    const under = 1 - smoothstep(height, weather.base, weather.base + .66 * weather.thick)
    const amount = wet * under, gust = storm * under
    // The glass and the streaks follow the whole range; the light and the sea are at their worst from 60 %.
    const shower = this.shower = falling.rain * under
    this.air.humidity = flatRangeAtmosphere.humidity + .065 * sky.cover + .075 * (.58 * amount + .42 * gust)

    const flash = Math.min(1, layer.uniforms.spark.value / 2.4)
    // Inside a cloud the light comes from all around.
    const sunHere = sky.sunlightHere * (1 - .55 * (cloudy ? this.mist : 0))
    this.light.intensity = 3.5 * (.9 * sunHere + .1)
    this.light.color.copy(this.lightColor); tint(this.light.color, sky.sunTint)
    this.ambient.intensity = 1.15 * (1 + .4 * (1 - sunHere) + .3 * flash)
    this.ambient.color.copy(this.ambientColor); tint(this.ambient.color, sky.skyTint)
    this.ambient.groundColor.copy(this.groundColor); tint(this.ambient.groundColor, sky.airTint)
    this.fog.color.setRGB(sky.horizon.x, sky.horizon.y, sky.horizon.z).multiplyScalar(1 + .8 * flash)
    // Far ground fades to about 2% at the visibility. Fog banks have their own volume.
    const haze = 1.98 / (weather.visibility * 1000) * (cloudy ? 1 - .6 * weather.bank : 1)
    // From above 8 km most of the way down is thin air: the ground stays as clear as from there.
    const flat = map.clearDensity && Math.hypot(map.clearDensity, .85 * haze) * Math.min(1, 8000 / Math.max(1, height))
    // The cloud layer draws the air over everything solid. What is transparent comes after it, with
    // about the same haze at 5 km: `aerial` in clouds/glsl.ts, in a form three's fog knows.
    const thickness = MathUtils.lerp(2.13 / weather.visibility, .022, weather.bank) + weather.fog * .00054 * (1 - weather.bank) + weather.humidity * .00006
    layer.airDensity = Math.sqrt(5 * thickness) / 5000
    this.fog.density = cloudy ? 0 : flat
    const u = this.uniforms
    u.uDensity.value = this.fog.density
    u.zenith.value.setRGB(sky.zenith.x, sky.zenith.y, sky.zenith.z)
    u.uCover.value = sky.cover
    u.uCumulus.value = sky.cumulus
    u.uSheet.value = cloudy ? 0 : 1
    u.uDay.value = Math.max(.05, sky.day)
    // A sunken camera draws no landscape, so there is room for real waves on the surface above it.
    this.waves.update({ cover: sky.cover, rain: wet, storm, wind: weather.wind }, dt, reset, graphics.waterEffects === 'high' || camera.position.y - this.uniforms.uWaterLevel.value < -.6)
    u.uLight.value = sky.light + .42 * flash
    u.uFlash.value = flash
    u.uSunlight.value = sky.sunlight
    u.uSeconds.value = clock
    // At once before take-off and while the flight stands still, for a slider; else it melts there.
    u.uSnow.value += ((this.snowLine ?? map.snowLine) - u.uSnow.value) * (underWay && dt > 0 ? 1 - Math.exp(-5 * dt) : 1)
    if (look.refined) u.uRefine.value.set(look.backlight, look.landDepth).multiplyScalar(.01); else u.uRefine.value.set(0, 0)

    // example/rainny/js/World.js and main.js, driven by the flight clock.
    const [rightX, , rightZ] = camera.matrixWorld.elements
    const breeze = 1 + .3 * Math.sin(clock * .23) + .2 * Math.sin(clock * .71 + 2)
    this.crossWind += (this.waves.wind.across({ x: rightX, z: rightZ }) * breeze - this.crossWind) * Math.min(1, dt * 2)
    const streaks = this.rain
    const detail = graphics.rain === 'high' ? 1 : graphics.rain === 'low' ? .4 : 0
    streaks.geometry.instanceCount = Math.floor(rainStreaks(shower) * detail * (reducedMotion ? .45 : 1))
    streaks.visible = streaks.geometry.instanceCount > 0
    const uniforms = streaks.material.uniforms
    uniforms.uTravel.value += this.speed * dt
    uniforms.uFallT.value += 9 * dt
    uniforms.uWindT.value += this.crossWind * dt
    uniforms.uVel.value.set(this.crossWind, -9, this.speed + .5)
    uniforms.uFlash.value = flash
    uniforms.uDaylight.value = .16 + .84 * sky.day
    uniforms.uWeather.value = shower ** .25
    const { glassTuning, wetting } = this, show = glassTuning?.show
    if (show || graphics.screenDrops) {
      if (show) {
        this.passMist = show.pass === null ? 0 : followCloud(this.passMist, passing(clock - show.pass) ? show.cloud : 0, dt)
        wetting.rain = show.rain
        wetting.cloud = show.pass === null ? show.cloud : this.passMist
      } else {
        const splash = this.glass.hasSurfaceWater || coverage ? 0 : sprayRain(spray)
        wetting.rain = Math.max(shower, splash)
        wetting.cloud = this.mist
      }
      const look = glassLook(glassTuning)
      wetting.water = mixWater(waterOf('rain', wetting.rain, glassTuning), waterOf('cloud', wetting.cloud, glassTuning))
      const { options, wetTarget } = glassOptions(wetting.water, look, show?.speed ?? this.speed, show?.wind ?? this.crossWind)
      this.glass.update(options, wetTarget, dt * (reducedMotion ? .35 : 1), flash, coverage, .1 + .9 * sky.day, look)
    }
    else this.glass.dry()

    // An eclipsed sun flares from the middle of its crescent.
    const { lens } = this, uv = layer.crescent(lens.sunUV.value).transformDirection(camera.matrixWorldInverse)
    const toSun = -uv.z, strength = flareStrength(toSun), { refined } = look
    // What a closed deck lets through is glow, not a disc.
    const open = Math.max(0, (sky.sunlightHere - .06) / .94) * smoothstep(this.sun.y, -.02, .12)
    const shine = open * (refined ? 1 : moon.sunlit ** .3)
    const eyeDt = this.eyeDt ?? dt
    if (refined && open > 0) {
      const free = this.freeSun(camera.position), jump = reset || eyeDt <= 0
      this.sunFree += (free - this.sunFree) * (jump ? 1 : 1 - Math.exp(-eyeDt / .09))
    }
    this.eye.step(refined ? restingExposure({ toSun, open: open * this.sunFree * moon.sunlit, cloud: cloudy ? this.mist : 0, day: Math.max(0, sky.day) }, look.adaptation * .01) : 1,
      eyeDt, look.adaptTime, reset || !refined)
    lens.lensGhosts.value = graphics.lensFlare === 'high'
    lens.starDetail.value = look.starDetail * .01
    const parts = lens.sunParts.value.set(1, 1, 1, refined ? 1 : 0)
    if (graphics.lensFlare !== 'off' && strength > 0 && shine > 0) {
      uv.applyMatrix4(camera.projectionMatrix).multiplyScalar(.5).addScalar(.5)
      const size = camera.projectionMatrix.elements[5] / 2
      lens.sunSize.value = SUN_RADIUS * size
      // Also rejects a sun outside the frame, at high zoom.
      const edge = Math.min(uv.x, 1 - uv.x, uv.y, 1 - uv.y)
      uv.z = shine * strength * (reducedMotion ? .45 : 1)
      if (!refined) { uv.z *= smoothstep(edge, 0, .04); return }
      const frame = flareInFrame(edge), left = flareInEclipse(moon.sunlit)
      parts.set(frame.glare * left.glare, frame.sharp * left.star, frame.sharp * left.ghosts, 1)
      if (parts.x <= 0) uv.z = 0
      const project = (at: Vector3) => at.transformDirection(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix).multiplyScalar(.5).addScalar(.5)
      const { x, y } = project(onScreen.copy(this.sun)), covered = layer.moonAt(onScreen), disc = lens.moonDisc.value
      lens.sunMiddle.value.set(x, y)
      project(onScreen)
      disc.set((onScreen.x - x) * camera.aspect, onScreen.y - y, covered ? moon.radius * SUN_RADIUS * size : 0)
      // The disc as `atmosphere` in clouds/glsl.ts draws it.
      lens.sunOpen.value.set(Math.max(.01, 12 * sky.disc.y), this.sunFree)
    } else uv.z = 0
  }

  /** Whether the way from the eye to the sun is free, 0–1. The disc has a width, so a ridge covers it by degrees. */
  private freeSun(eye: Vector3) {
    const { sun, map } = this
    let free = 1
    for (let t = 90; t < 40_000 && free > 0; t *= 1.24) {
      const y = eye.y + sun.y * t
      if (y > HIGHEST_GROUND) break
      free = Math.min(free, MathUtils.clamp((y - map.ground(eye.x + sun.x * t, eye.z + sun.z * t)) / (2 * SUN_RADIUS * t) + .5, 0, 1))
    }
    return free > 0 ? free * this.layer.through(sun) : 0
  }

  /**
  Builds the programs of what this weather does not show yet. `world` is like the target the scene
  is drawn to, `linear` like those of the passes after it; both are drawn over.
  */
  warm(renderer: WebGLRenderer, camera: PerspectiveCamera, world: WebGLRenderTarget, linear: WebGLRenderTarget) {
    warmPrograms(renderer, camera, world, [this.rain, ...this.layer.hidden])
    this.glass.warm(renderer, linear)
  }

  /** After the clouds' shadow map is drawn, before the ground reads it. */
  applyShade() {
    const { uCloudShade, uShadeFrame } = this.uniforms, { shaded, shade, shadeOrigin } = this.layer
    uCloudShade.value = shaded ? shade.texture : this.noShade
    uShadeFrame.value.set(shadeOrigin.x, shadeOrigin.y, this.map.floor, shaded ? 1 : 0)
  }

  dispose() {
    this.followers.clear()
    this.layer.dispose()
    this.noShade.dispose()
    this.waves.dispose()
    this.bed.dispose()
    this.glass.dispose()
    this.rain.geometry.dispose()
    this.rain.material.dispose()
    this.light.dispose()
    this.ambient.dispose()
  }
}

function tint(color: Color, by: Vector3) { color.r *= by.x; color.g *= by.y; color.b *= by.z }
