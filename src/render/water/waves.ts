import { Vector3, type Texture, type WebGLRenderer } from 'three'
import { gridFragment } from './grid'
import { OceanSim, oceanLengths, oceanSize } from './OceanSim'

// Height multiplies displacement in metres, speed multiplies simulation time.
// These are the equivalents of Ultra Water's amplitude and timeScale controls.
export const waveSettings = {
  calm:  { waveHeight: 0,   waveSpeed: 1 },
  rain:  { waveHeight: .26, waveSpeed: 1.08 },
  storm: { waveHeight: .62, waveSpeed: 1.32 },
}

const texture = () => ({ value: null as Texture | null })

export class WeatherWaves {
  readonly uniforms = {
    uWaveTime: { value: 0 }, uWaveHeight: { value: 0 }, uWaveReady: { value: false },
    uWaveLength: { value: new Vector3(...oceanLengths) },
    uWaveAircraft: { value: new Vector3(0, 1000, 0) },
    uDisp0: texture(), uDisp1: texture(), uDisp2: texture(),
    uSlope0: texture(), uSlope1: texture(), uSlope2: texture(),
  }
  waveSpeed = 1
  private sim?: OceanSim
  private drawnTime = -1
  private drawnHeight = 0

  update(rain: number, storm: number, dt: number, reset: boolean) {
    // The storm preset also carries full rain. Blend the three weights once.
    const { calm, rain: wet, storm: gale } = waveSettings
    const dry = 1 - rain, shower = rain - storm
    this.waveSpeed = dry * calm.waveSpeed + shower * wet.waveSpeed + storm * gale.waveSpeed
    const u = this.uniforms
    u.uWaveHeight.value = dry * calm.waveHeight + shower * wet.waveHeight + storm * gale.waveHeight
    // Integrate speed instead of multiplying absolute time, which jumps on a change.
    u.uWaveTime.value = (reset ? 0 : u.uWaveTime.value) + dt * this.waveSpeed
    if (reset || !u.uWaveHeight.value) u.uWaveReady.value = false
  }

  render(renderer: WebGLRenderer) {
    const u = this.uniforms
    const time = u.uWaveTime.value, height = u.uWaveHeight.value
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
uniform bool uWaveReady;
uniform vec3 uWaveLength;
uniform sampler2D uDisp0, uDisp1, uDisp2, uSlope0, uSlope1, uSlope2;

float oceanWaves(vec2 p, float fw, float depth, vec3 V, inout vec2 tilt, out float height, out float roughness) {
  roughness = 0.;
  height = 0.;
  if (!uWaveReady) {
    tilt *= 1. + uWaveHeight;
    return 0.;
  }
  float swell = smoothstep(5., 95., depth);
  float chop = smoothstep(0., 18., depth);
  vec3 lod = max(vec3(0.), log2(fw * ${oceanSize.toFixed(1)} / uWaveLength));
  // Limit grazing rays to keep the displaced lookup stable at lens height.
  vec3 d = textureLod(uDisp0, p / uWaveLength.x, lod.x + .5).xyz * swell
         + textureLod(uDisp1, p / uWaveLength.y, lod.y + .8).xyz * chop;
  vec2 ray = V.xz / max(.48, V.y) * smoothstep(.25, 4., cameraPosition.y);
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
  tilt -= s0.xy * swell + (s1.xy + s2.xy) * chop;
  // Unresolved slope variance softens the grazing reflection in distant mips.
  vec2 variance = (s0.zw - s0.xy*s0.xy) * swell*swell
                + (s1.zw - s1.xy*s1.xy + s2.zw - s2.xy*s2.xy) * chop*chop;
  roughness = sqrt(max(0., variance.x + variance.y));
  // Compression of the wave field leaves foam that recovers over time.
  float jac = 1. + (d0.w - 1.) * swell + (d1.w + d2.w - 2.) * chop;
  float foam = clamp((.81 - jac) * 2.25, 0., 1.);
  if (foam <= 0.) return 0.;
  vec3 bubbles = textureLod(uSurface, q * .11, lod.z + 1.).rgb;
  float pattern = bubbles.b * .65 + textureLod(uSurface, q * .031 + .37, lod.z).b * .35;
  float cover = smoothstep(.85 - foam, 1.44 - foam, pattern) * sqrt(foam);
  return cover * (.52 + .36*pattern + .12*bubbles.g);
}
`
