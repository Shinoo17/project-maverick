import { Vector3, type Texture, type WebGLRenderer } from 'three'
import { gridFragment } from './grid'
import { gustShader } from './gusts'
import { Wind } from '../weather/wind'
import { OceanSim, oceanLengths, oceanSize } from './OceanSim'

// Height multiplies displacement in metres, speed multiplies simulation time.
// These are the equivalents of Ultra Water's amplitude and timeScale controls. Wind is in m/s.
// Between the four, the sea blends by the cloud cover, the rain and the storm.
export const waveSettings = {
  sunny:  { waveHeight: .13, waveSpeed: 1, wind: 5 },
  cloudy: { waveHeight: .2,  waveSpeed: 1.04, wind: 8 },
  rain:   { waveHeight: .26, waveSpeed: 1.08, wind: 11 },
  storm:  { waveHeight: .62, waveSpeed: 1.32, wind: 18 },
}

/** Shares of the weather that move the water, 0–1, and the wind in km/h. */
export interface SeaWeather { cover: number; rain: number; storm: number; wind: number }

/** A gale raises the sea without rain too (blizzard, sandstorm). */
const gale = (wind: number) => Math.min(1, Math.max(0, (wind - 70) / 50))

/** Seconds between wave updates. Low down, every frame up to about 70 a second: fast displays
 * gain nothing from more. From high up, single waves are smaller than a pixel. */
export function waveInterval(altitude: number) {
  return altitude < 300 ? 1 / 75 : altitude < 1500 ? 1 / 30 : 1 / 15
}

const texture = () => ({ value: null as Texture | null })

export class WeatherWaves {
  readonly wind = new Wind()
  readonly uniforms = {
    ...this.wind.uniforms, uRain: { value: 0 },
    uWaveTime: { value: 0 }, uWaveHeight: { value: 0 }, uWaveReady: { value: false },
    uWaveLength: { value: new Vector3(...oceanLengths) },
    /** Height of the water surface near the camera. 0 at sea; a lake lies higher. */
    uWaterLevel: { value: 0 },
    /** The aircraft, with its height above the water. */
    uWaveAircraft: { value: new Vector3(0, 1000, 0) },
    uDisp0: texture(), uDisp1: texture(), uDisp2: texture(),
    uSlope0: texture(), uSlope1: texture(), uSlope2: texture(),
  }
  waveSpeed = 1
  private sim?: OceanSim
  private drawnTime = -1
  private drawnHeight = 0

  /** Without `fair`, the sea stays flat in dry weather and the wave passes are skipped. */
  update({ cover, rain, storm, wind }: Readonly<SeaWeather>, dt: number, reset: boolean, fair = true) {
    // A storm carries full rain too. Blend the weights once.
    const { sunny, cloudy, rain: wet, storm: rough } = waveSettings
    const blown = Math.max(storm, gale(wind)), shower = Math.max(0, rain - blown), dry = 1 - blown - shower
    const grey = Math.min(1, cover)
    const blend = (key: keyof typeof sunny, calm = sunny[key] + grey * (cloudy[key] - sunny[key])) =>
      dry * calm + shower * wet[key] + blown * rough[key]
    this.waveSpeed = blend('waveSpeed')
    this.wind.update(blend('wind'), dt, reset)
    const u = this.uniforms
    u.uRain.value = rain
    u.uWaveHeight.value = fair ? blend('waveHeight') : blend('waveHeight', 0)
    // Integrate speed instead of multiplying absolute time, which jumps on a change.
    u.uWaveTime.value = (reset ? 0 : u.uWaveTime.value) + dt * this.waveSpeed
    if (reset || !u.uWaveHeight.value) u.uWaveReady.value = false
  }

  render(renderer: WebGLRenderer, altitude = 0) {
    const u = this.uniforms
    const time = u.uWaveTime.value, height = u.uWaveHeight.value
    const since = time - this.drawnTime
    if (u.uWaveReady.value && since > 0 && since < waveInterval(altitude)) return
    if (!height || (u.uWaveReady.value && time === this.drawnTime && height === this.drawnHeight)) return
    if (!renderer.extensions.has('EXT_color_buffer_float')) return
    const sim = this.sim ??= new OceanSim()
    sim.update(renderer, time, height)
    ;[u.uDisp0.value, u.uSlope0.value] = sim.cascade(0)
    ;[u.uDisp1.value, u.uSlope1.value] = sim.cascade(1)
    ;[u.uDisp2.value, u.uSlope2.value] = sim.cascade(2)
    this.drawnTime = time
    this.drawnHeight = height
    u.uWaveReady.value = true
  }

  dispose() {
    this.sim?.dispose()
    this.sim = undefined
    this.uniforms.uWaveReady.value = false
  }
}

// Ultra Water slope and foam shading. Inside the patch, use the original
// FFT coordinates of each displaced vertex. Beyond it, approximate parallax.
export const waveShader = /* glsl */ `
${gridFragment}
uniform float uWaveTime, uWaveHeight;
#ifndef ALPS // Alps Valley declares it with its shore.
uniform float uWaterLevel;
#endif
uniform bool uWaveReady;
uniform vec3 uWaveLength;
uniform sampler2D uDisp0, uDisp1, uDisp2, uSlope0, uSlope1, uSlope2;
${gustShader}
float oceanWaves(vec2 p, float fw, float depth, vec3 V, float gust, inout vec2 tilt, out float height, out float roughness) {
  roughness = 0.;
  height = 0.;
  if (!uWaveReady) {
    tilt *= 1. + uWaveHeight;
    return 0.;
  }
  // The scrolling texture stands in for waves. Hand over to the real ones in fair weather.
  tilt *= mix(.45,1.,smoothstep(.13,.26,uWaveHeight));
  vec3 share = waveShare(p);
  float swell = smoothstep(5., 95., depth) * share.x;
  float chop = smoothstep(0., 18., depth) * share.y;
  vec3 lod = max(vec3(0.), log2(fw * ${oceanSize.toFixed(1)} / uWaveLength));
  // Limit grazing rays to keep the displaced lookup stable at lens height.
  vec3 d = textureLod(uDisp0, p / uWaveLength.x, lod.x + .5).xyz * swell
         + textureLod(uDisp1, p / uWaveLength.y, lod.y + .8).xyz * chop;
  vec2 ray = V.xz / max(.48, V.y) * smoothstep(.25, 4., cameraPosition.y - uWaterLevel);
  vec2 q = p + ray * d.y - d.xz;
  #ifdef WAVE_GRID
    q = mix(q, vWaveCoord.xy, vWaveCoord.z);
  #endif
  vec2 uv0 = q / uWaveLength.x, uv1 = q / uWaveLength.y, uv2 = q / uWaveLength.z;
  vec4 d0 = textureLod(uDisp0, uv0, lod.x);
  vec4 d1 = textureLod(uDisp1, uv1, lod.y);
  vec4 d2 = textureLod(uDisp2, uv2, lod.z);
  height = d0.y * swell + (d1.y + d2.y) * chop;
  vec4 s0 = textureLod(uSlope0, uv0, lod.x);
  vec4 s1 = textureLod(uSlope1, uv1, lod.y);
  vec4 s2 = textureLod(uSlope2, uv2, lod.z);
  // Gusts steepen the short waves only. The long ones take minutes to answer.
  float ruffle = chop * (.72 + .56 * gust);
  tilt -= s0.xy * swell + (s1.xy + s2.xy) * ruffle;
  // Unresolved slope variance softens the grazing reflection in distant mips.
  vec2 variance = (s0.zw - s0.xy*s0.xy) * swell*swell
                + (s1.zw - s1.xy*s1.xy + s2.zw - s2.xy*s2.xy) * ruffle*ruffle;
  roughness = sqrt(max(0., variance.x + variance.y));
  // Compression of the wave field leaves foam that recovers over time.
  float jac = 1. + (d0.w - 1.) * swell + (d1.w + d2.w - 2.) * chop;
  float foam = clamp((.78 + .06 * gust - jac) * 2.25, 0., 1.);
  float streaks = windrows(q, fw, gust) * chop;
  if (foam <= 0.) return streaks;
  vec3 bubbles = textureLod(uSurface, q * .11, lod.z + 1.).rgb;
  float pattern = bubbles.b * .65 + textureLod(uSurface, q * .031 + .37, lod.z).b * .35;
  float cover = smoothstep(.85 - foam, 1.44 - foam, pattern) * sqrt(foam);
  return max(streaks, cover * (.52 + .36*pattern + .12*bubbles.g));
}
`
