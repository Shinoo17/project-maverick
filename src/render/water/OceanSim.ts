// Adapted from example/ultra-water/src/water/OceanSim.js (MIT, Humpalumps).
// Three bands share one FFT atlas. The existing map texture supplies sub-metre detail.
import {
  FloatType, GLSL3, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, NearestFilter,
  RawShaderMaterial, RepeatWrapping, Vector2, Vector3, Vector4, WebGLRenderTarget,
  type IUniform, type WebGLRenderer,
} from 'three'
import { windToward } from '../weather/wind'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

export const oceanSize = 128
export const oceanLengths = [480, 73, 11] as const
const N = oceanSize
const G = 9.81
// surface tension / density (m³/s²): ω² = g·k + (σ/ρ)·k³
const SIGMA_RHO = 7.4e-5
// ω is quantised to multiples of 2π/LOOP and time wraps at LOOP, so the sim loops
// seamlessly and fp32 phase never degrades.
const LOOP = 300

const COMMON = /* glsl */`
precision highp float;
precision highp int;
#define N ${N}
#define PI 3.14159265359
#define G ${G.toFixed(2)}
#define ST ${SIGMA_RHO.toExponential()}
vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
float omega(float k) { return sqrt(G * k + ST * k * k * k); }
`;

const INIT_FRAG = COMMON + /* glsl */`
uniform vec4 uSpecA[2]; // scale, angle, spreadBlend, swell
uniform vec4 uSpecB[2]; // alpha, peakOmega, gamma, shortWavesFade
uniform vec3 uLength;
uniform vec2 uCut;
uniform uint uSeed;
out vec4 outColor;

uvec2 pcg2d(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  return v;
}

vec2 gauss(ivec2 id, int c) {
  uvec2 h = pcg2d(uvec2(id) + uvec2(uint(c) * 7919u, uint(c) * 104729u) + uSeed);
  float u1 = (float(h.x) + 1.0) / 4294967296.0;
  float u2 = float(h.y) / 4294967296.0;
  float r = sqrt(-2.0 * log(u1));
  return r * vec2(cos(2.0 * PI * u2), sin(2.0 * PI * u2));
}

float jonswap(float w, vec4 a, vec4 b) {
  float wp = b.y;
  float sigma = w <= wp ? 0.07 : 0.09;
  float r = exp(-(w - wp) * (w - wp) / (2.0 * sigma * sigma * wp * wp));
  float iw = 1.0 / w;
  float q = wp * iw;
  return a.x * b.x * G * G * iw * iw * iw * iw * iw * exp(-1.25 * q * q * q * q) * pow(b.z, r);
}

float normalisation(float s) {
  float s2 = s * s, s3 = s2 * s, s4 = s3 * s;
  if (s < 5.0) return -0.000564 * s4 + 0.00776 * s3 - 0.044 * s2 + 0.192 * s + 0.163;
  return -4.80e-08 * s4 + 1.07e-05 * s3 - 9.53e-04 * s2 + 5.90e-02 * s + 3.93e-01;
}

float directional(float theta, float w, vec4 a, vec4 b) {
  float x = w / b.y;
  float s = x > 1.0 ? 9.77 * pow(x, -2.5) : 6.97 * pow(x, 5.0);
  s += 16.0 * tanh(min(x, 20.0)) * a.w * a.w;
  float t = theta - a.y;
  float cosine2s = normalisation(s) * pow(abs(cos(0.5 * t)), 2.0 * s);
  return mix(2.0 / PI * cos(t) * cos(t), cosine2s, a.z);
}

vec2 h0(ivec2 id, int c) {
  float L = uLength[c];
  float dk = 2.0 * PI / L;
  vec2 k = vec2(id - N / 2) * dk;
  float kl = length(k);
  float lo = c == 0 ? 1e-4 : uCut[c - 1];
  float hi = c == 2 ? 1e4 : uCut[c];
  if (kl < lo || kl > hi) return vec2(0.0);
  float w = omega(kl);
  float dwdk = (G + 3.0 * ST * kl * kl) / (2.0 * w);
  float theta = atan(k.y, k.x);
  float S = 0.0;
  for (int i = 0; i < 2; i++) {
    if (uSpecA[i].x <= 0.0) continue;
    float fade = uSpecB[i].w;
    S += jonswap(w, uSpecA[i], uSpecB[i]) * directional(theta, w, uSpecA[i], uSpecB[i])
       * exp(-fade * fade * kl * kl);
  }
  return gauss(id, c) * sqrt(2.0 * S * dwdk / kl * dk * dk);
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int c = p.y / N;
  ivec2 id = ivec2(p.x, p.y - c * N);
  vec2 a = h0(id, c);
  vec2 b = h0((N - id) % N, c);
  outColor = vec4(a, b.x, -b.y); // h0(k), conj(h0(-k))
}`

const EVOLVE_FRAG = COMMON + /* glsl */`
uniform highp sampler2D uH0;
uniform vec3 uLength;
uniform float uTime;
layout(location = 0) out vec4 out0;
layout(location = 1) out vec4 out1;

// two real fields packed as one complex spectrum: IFFT(A + iB) = a + ib
vec2 pack2(vec2 a, vec2 b) { return vec2(a.x - b.y, a.y + b.x); }

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int c = p.y / N;
  vec2 k = vec2(ivec2(p.x, p.y - c * N) - N / 2) * (2.0 * PI / uLength[c]);
  float kl = length(k);
  float ik = kl > 1e-6 ? 1.0 / kl : 0.0;
  const float W0 = 2.0 * PI / ${LOOP.toFixed(1)};
  // ω = n·W0; phase reduced to [0, 2π) before sin/cos
  float ph = 2.0 * PI * fract(floor(omega(kl) / W0) * (uTime / ${LOOP.toFixed(1)}));
  vec2 e = vec2(cos(ph), sin(ph));
  vec4 h0 = texelFetch(uH0, p, 0);
  vec2 h = cmul(h0.xy, e) + cmul(h0.zw, vec2(e.x, -e.y));
  vec2 ih = vec2(-h.y, h.x);

  vec2 dx = ih * k.x * ik, dz = ih * k.y * ik;
  vec2 dxdx = -h * k.x * k.x * ik, dzdz = -h * k.y * k.y * ik, dxdz = -h * k.x * k.y * ik;
  vec2 dydx = ih * k.x, dydz = ih * k.y;

  out0 = vec4(pack2(dx, dz), pack2(h, dxdz));
  out1 = vec4(pack2(dydx, dydz), pack2(dxdx, dzdz));
}`

// Stockham radix-2 inverse FFT stage (e^{+i}); verified against a naive DFT.
const FFT_FRAG = COMMON + /* glsl */`
uniform highp sampler2D uIn0;
uniform highp sampler2D uIn1;
uniform int uSub;      // sub-transform size 2..N
uniform int uVertical;
layout(location = 0) out vec4 out0;
layout(location = 1) out vec4 out1;

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int i = uVertical == 1 ? p.y % N : p.x;
  int hs = uSub >> 1;
  int e = (i / uSub) * hs + (i & (hs - 1));
  ivec2 pe, po;
  if (uVertical == 1) { int base = p.y - i; pe = ivec2(p.x, base + e); po = ivec2(p.x, base + e + N / 2); }
  else { pe = ivec2(e, p.y); po = ivec2(e + N / 2, p.y); }
  float a = 2.0 * PI * float(i & (uSub - 1)) / float(uSub);
  vec2 tw = vec2(cos(a), sin(a));
  vec4 e0 = texelFetch(uIn0, pe, 0), o0 = texelFetch(uIn0, po, 0);
  vec4 e1 = texelFetch(uIn1, pe, 0), o1 = texelFetch(uIn1, po, 0);
  out0 = vec4(e0.xy + cmul(tw, o0.xy), e0.zw + cmul(tw, o0.zw));
  out1 = vec4(e1.xy + cmul(tw, o1.xy), e1.zw + cmul(tw, o1.zw));
}`

const ASSEMBLE_FRAG = COMMON + /* glsl */`
uniform highp sampler2D uIn0;
uniform highp sampler2D uIn1;
uniform sampler2D uPrev;
uniform int uCascade;
uniform float uLambda;
uniform float uDt;
uniform float uWaveHeight;
layout(location = 0) out vec4 outDisp;
layout(location = 1) out vec4 outSlope;

void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  ivec2 p = id + ivec2(0, uCascade * N);
  // undo the centred-k frequency shift
  float s = ((id.x + id.y) & 1) == 0 ? 1.0 : -1.0;
  vec4 a = texelFetch(uIn0, p, 0) * (s * uWaveHeight); // Dx, Dz, Dy, Dxz
  vec4 b = texelFetch(uIn1, p, 0) * (s * uWaveHeight); // Dyx, Dyz, Dxx, Dzz
  float dxx = uLambda * b.z, dzz = uLambda * b.w, dxz = uLambda * a.w;
  float jac = (1.0 + dxx) * (1.0 + dzz) - dxz * dxz;
  vec2 slope = b.xy / max(vec2(1.0 + dxx, 1.0 + dzz), vec2(0.2));
  float prev = texelFetch(uPrev, id, 0).w;
  // foam follows the jacobian down instantly and recovers at a dt-based rate
  float turb = uDt < 0.0 ? jac : min(jac, prev + uDt * 0.7 / max(jac, 0.5));
  outDisp = vec4(uLambda * a.x, a.z, uLambda * a.y, turb);
  outSlope = vec4(slope, slope * slope);
}`

function jonswapParams(windSpeed: number, fetchKm: number) {
  const fetch = fetchKm * 1000
  return {
    alpha: 0.076 * Math.pow((G * fetch) / (windSpeed * windSpeed), -0.22),
    peakOmega: 22 * Math.pow((windSpeed * fetch) / (G * G), -0.33),
  }
}

function pass(fragmentShader: string, uniforms: Record<string, IUniform>) {
  return new RawShaderMaterial({
    glslVersion: GLSL3, uniforms, fragmentShader,
    vertexShader: 'in vec3 position; void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    depthTest: false, depthWrite: false,
  })
}

const lengths = new Vector3(...oceanLengths)
const height = N * oceanLengths.length
const fft = { type: HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false, count: 2 }
const output = {
  ...fft, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true,
  wrapS: RepeatWrapping, wrapT: RepeatWrapping,
}

function spectrum() {
  // Fixed seed and spectrum. Scale the amplitudes at assembly so ramps never
  // regenerate phases, and compression, height and slope all change together.
  // The transform's e^(+i(kx + wt)) runs each wave against k, so aim k into the wind.
  const upwind = Math.atan2(-windToward.z, -windToward.x)
  const wind = jonswapParams(9, 120), swell = jonswapParams(7, 900)
  return pass(INIT_FRAG, {
    uSpecA: { value: [new Vector4(1, upwind, .85, .25), new Vector4(.7, upwind - 35 * Math.PI / 180, 1, 1)] },
    uSpecB: { value: [wind, swell].map(s => new Vector4(s.alpha, s.peakOmega, 3.3, .04)) },
    uLength: { value: lengths },
    uCut: { value: new Vector2(12 * Math.PI / lengths.y, 12 * Math.PI / lengths.z) },
    uSeed: { value: 1337 },
  })
}

export class OceanSim {
  private readonly quad = new FullScreenQuad()
  private readonly h0 = new WebGLRenderTarget(N, height, { ...fft, type: FloatType, count: 1 })
  private readonly ping = new WebGLRenderTarget(N, height, fft)
  private readonly pong = new WebGLRenderTarget(N, height, fft)
  private readonly out = oceanLengths.map(() => [new WebGLRenderTarget(N, N, output), new WebGLRenderTarget(N, N, output)])
  private readonly init = spectrum()
  private readonly evolve = pass(EVOLVE_FRAG, {
    uH0: { value: this.h0.texture }, uLength: { value: lengths }, uTime: { value: 0 },
  })
  private readonly transform = pass(FFT_FRAG, {
    uIn0: { value: null }, uIn1: { value: null }, uSub: { value: 2 }, uVertical: { value: 0 },
  })
  private readonly assemble = pass(ASSEMBLE_FRAG, {
    uIn0: { value: null }, uIn1: { value: null }, uPrev: { value: null }, uCascade: { value: 0 },
    uLambda: { value: .85 }, uDt: { value: 0 }, uWaveHeight: { value: 0 },
  })
  private parity = 0
  private ready = false
  private lastTime = -1

  private draw(renderer: WebGLRenderer, material: RawShaderMaterial, target: WebGLRenderTarget) {
    this.quad.material = material
    renderer.setRenderTarget(target)
    this.quad.render(renderer)
  }

  update(renderer: WebGLRenderer, time: number, waveHeight: number) {
    const previous = renderer.getRenderTarget()
    try {
      if (!this.ready) {
        this.draw(renderer, this.init, this.h0)
        this.ready = true
      }
      this.evolve.uniforms.uTime.value = time % LOOP
      this.draw(renderer, this.evolve, this.ping)
      let src = this.ping, dst = this.pong
      const transform = this.transform.uniforms
      for (let axis = 0; axis < 2; axis++) {
        transform.uVertical.value = axis
        for (let size = 2; size <= N; size *= 2) {
          transform.uSub.value = size
          transform.uIn0.value = src.textures[0]
          transform.uIn1.value = src.textures[1]
          this.draw(renderer, this.transform, dst)
          const swap = src
          src = dst
          dst = swap
        }
      }
      const u = this.assemble.uniforms
      u.uIn0.value = src.textures[0]
      u.uIn1.value = src.textures[1]
      const dt = time - this.lastTime
      u.uDt.value = dt > 0 && dt < .5 ? dt : -1
      u.uWaveHeight.value = waveHeight
      const next = 1 - this.parity
      for (let i = 0; i < this.out.length; i++) {
        u.uCascade.value = i
        u.uPrev.value = u.uDt.value < 0 ? src.textures[0] : this.out[i][this.parity].textures[0]
        this.draw(renderer, this.assemble, this.out[i][next])
      }
      this.lastTime = time
      this.parity = next
    } finally {
      renderer.setRenderTarget(previous)
    }
  }

  cascade(index: number) { return this.out[index][this.parity].textures }

  dispose() {
    for (const target of [this.h0, this.ping, this.pong, ...this.out.flat()]) target.dispose()
    for (const material of [this.init, this.evolve, this.transform, this.assemble]) material.dispose()
    this.quad.dispose()
  }
}
