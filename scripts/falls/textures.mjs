/*
The tiling patterns of Worldsend Falls, 512 × 512 RGBA:
- noise  four kinds of soft noise
- canopy tree crowns: slope (RG), height (B), tint (A)
- rock   cracks and beds: slope (RG), height (B), 1 minus cracks (A)
- fall   water: slope (RG), thickness (B), foam heads (A); the v axis is time
*/
import { clamp, noise2, PERM, sst } from './math.mjs'

export const TEXTURE = 512
const S = TEXTURE
const by = v => clamp(v, 0, 1) * 255
const octaves = (x, y, p, o) => { let s = 0, a = .5; for (let i = 0; i < o; i++) { s += a * noise2(x * p, y * p, p); p *= 2; a *= .5 } return s }
const withSlope = (h, steep, b, a) => {
  const d = new Uint8Array(S * S * 4)
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const o = j * S + i, x = (h[j * S + (i + 1) % S] - h[j * S + (i + S - 1) % S]) * steep, y = (h[((j + 1) % S) * S + i] - h[((j + S - 1) % S) * S + i]) * steep
    d[o * 4] = by(.5 - x); d[o * 4 + 1] = by(.5 - y); d[o * 4 + 2] = by(b[o]); d[o * 4 + 3] = by(a[o])
  }
  return d
}

export function makeTextures() {
  const noise = new Uint8Array(S * S * 4)
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = i / S, y = j / S, o = (j * S + i) * 4
    noise[o] = by(.5 + .62 * octaves(x, y, 4, 5)); noise[o + 1] = by(.5 + .62 * octaves(y, x, 8, 4))
    noise[o + 2] = by(1 - 1.7 * Math.abs(octaves(x, y + .37, 6, 4))); noise[o + 3] = by(.5 + .7 * noise2(x * 64, y * 64, 64))
  }

  const M = 16, jitter = (a, b, k) => PERM[PERM[((a % M) + M) % M] + ((b % M) + M) % M + k] / 255, crown = new Float32Array(S * S), tint = new Float32Array(S * S)
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = i / S * M, y = j / S * M, X = Math.floor(x), Y = Math.floor(y)
    let m = 0, c = 0
    for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) {
      const u = X + a + .15 + .7 * jitter(X + a, Y + b, 0), v = Y + b + .15 + .7 * jitter(X + a, Y + b, 40), r = .55 + .42 * jitter(X + a, Y + b, 80), q = 1 - ((x - u) ** 2 + (y - v) ** 2) / (r * r)
      if (q > 0) { const h = Math.sqrt(q) * (.6 + .4 * jitter(X + a, Y + b, 120)); if (h > m) { m = h; c = jitter(X + a, Y + b, 160) } }
    }
    crown[j * S + i] = m + .10 * noise2(x * 5, y * 5, M * 5); tint[j * S + i] = c
  }

  const blocks = (x, y, mx, my) => {
    const X = Math.floor(x), Y = Math.floor(y)
    let a = 9, b = 9, id = 0
    for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) {
      const i = ((X + u) % mx + mx) % mx, j = ((Y + v) % my + my) % my, r = PERM[PERM[i] + j] / 255, q = PERM[PERM[i + 90] + j] / 255
      const k = Math.max(Math.abs(X + u + r - x), Math.abs(Y + v + q - y)) * .6 + .4 * Math.hypot(X + u + r - x, Y + v + q - y)
      if (k < a) { b = a; a = k; id = PERM[PERM[i + 7] + j + 31] / 255 } else if (k < b) b = k
    }
    return [b - a, id]
  }
  const rock = new Float32Array(S * S), cavity = new Float32Array(S * S)
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = i / S, y = j / S, wx = .05 * octaves(x, y, 5, 5), wy = .07 * octaves(x + .31, y, 5, 5), A = blocks((x + wx) * 13, (y + wy) * 9, 13, 9), B = blocks((x + wx * 1.3) * 31, (y + wy) * 24, 31, 24), f = octaves(x, y, 8, 6), weak = sst(-.12, .22, octaves(x + .7, y + .2, 5, 3))
    const crack = Math.max(weak * sst(.13, .0, A[0]), .55 * (1 - weak * .6) * sst(.10, .0, B[0])), bed = noise2(3.5, (y + wy * .5) * 30, 30), bed2 = noise2(9.5, (y + wy * .3) * 88, 88)
    rock[j * S + i] = .44 + .17 * A[1] + .10 * B[1] + .62 * f + .12 * sst(-.25, .25, bed) + .06 * bed2 - .24 * crack; cavity[j * S + i] = 1 - crack
  }

  const heads = new Float32Array(S * S), mass = new Float32Array(S * S)
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let k = 0; k < 420; k++) {
    const u0 = rnd() * S, t0 = rnd() * S, L = 40 + 150 * rnd() ** 2, w0 = 5 + 15 * rnd(), I = .35 + .6 * rnd()
    for (let t = 0; t < L; t++) {
      const q = t / L, w = w0 * Math.sqrt(q + .03) * (1 + .5 * q), a = I * Math.pow(1 - q, 1.2) * Math.min(1, (t + 1) / 6), J = Math.floor(t0 + t) % S, dx = Math.sin(t * .045 + k) * w * .25
      for (let i = Math.floor(-w * 2.2); i <= w * 2.2; i++) { const X = ((Math.floor(u0 + i + dx)) % S + S) % S, o = J * S + X; heads[o] += a * Math.exp(-(i * i) / (w * w)) * (1 - heads[o] * .75) }
    }
  }
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const o = j * S + i, x0 = i / S, y0 = j / S, x = x0 + .035 * noise2(x0 * 5, y0 * 5 + 1.5, 5), y = y0 + .035 * noise2(x0 * 5 + 2.5, y0 * 5, 5)
    let s = 0, a = .5, p = 5
    for (let k = 0; k < 6; k++) { s += a * Math.min(1, 1.9 * Math.abs(noise2(x * p, y * p + k * .37, p))); p *= 2; a *= .56 }
    mass[o] = clamp(.74 * s / 1.02 + .46 * heads[o] - .02)
  }
  return { noise, canopy: withSlope(crown, 3.2, crown, tint), rock: withSlope(rock, 2.1, rock, cavity), fall: withSlope(mass, 3.4, mass, heads) }
}
