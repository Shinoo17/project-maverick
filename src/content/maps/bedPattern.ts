import { hash } from './terrainNoise'

/*
Where reefs and meadows grow on the sea bed: one small tile, read by the simulation's bed (flight/seabed.ts),
by the scatter of corals (render/water/reef.ts) and, as a texture, by every shader that draws the bed. So a
dark patch seen from the sky is the same reef the camera swims through.
*/

export const patternSize = 256
/** Metres one tile covers. */
export const patternSpan = 256
/** The second, wider reading that hides the repeat. */
const WIDE = 1139, SHIFT = .31

/** Seamless value noise, 0–255, from blobs of `size / period` metres down to three octaves finer. */
function tile(period: number, seed: number) {
  const n = patternSize, field = new Float32Array(n * n)
  let sum = 0
  for (let octave = 0, weight = 1; octave < 4; octave++, weight *= .52, period *= 2) {
    sum += weight
    const mask = period - 1, at = (x: number, y: number) => hash((x & mask) + period + seed, (y & mask) + 3 * seed)
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const sx = i * period / n, sy = j * period / n, x = Math.floor(sx), y = Math.floor(sy), dx = sx - x, dy = sy - y
      const a = dx * dx * (3 - 2 * dx), b = dy * dy * (3 - 2 * dy)
      const top = at(x, y) * (1 - a) + at(x + 1, y) * a, low = at(x, y + 1) * (1 - a) + at(x + 1, y + 1) * a
      field[j * n + i] += weight * (top + (low - top) * b)
    }
  }
  // Stretched, or four octaves would leave everything close to the middle.
  return Uint8Array.from(field, v => Math.min(255, Math.max(0, 255 * (.5 + 1.7 * (v / sum - .5)))))
}
export const reefTile = tile(8, 11), meadowTile = tile(8, 47)

/** As a linear, repeating texture reads it. */
function read(data: Uint8Array, u: number, v: number) {
  const n = patternSize, x = u * n - .5, y = v * n - .5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j
  const at = (p: number, q: number) => data[(q & (n - 1)) * n + (p & (n - 1))]
  return ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b) / 255
}
const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }

/** Share of a place that is reef, 0–1, before its depth counts. */
export const reefAt = (x: number, z: number) => smooth(.5, .62, .7 * read(reefTile, x / patternSpan, z / patternSpan) + .3 * read(reefTile, z / WIDE + SHIFT, x / WIDE + SHIFT))
/** The same for meadows of weed. */
export const meadowAt = (x: number, z: number) => smooth(.52, .64, .7 * read(meadowTile, x / patternSpan, z / patternSpan) + .3 * read(meadowTile, z / WIDE + SHIFT, x / WIDE + SHIFT))
/** Corals need light, and water over them. */
export const coralDepth = (metres: number) => smooth(1.8, 3.4, metres) * (1 - smooth(16, 26, metres))
/** Weed grows closer to the shore and not as deep. */
export const weedDepth = (metres: number) => smooth(1.1, 2.6, metres) * (1 - smooth(9, 17, metres))

/** The same three for the shaders. `tile`: the texture's channel as `vec2 bedTile(vec2 uv, float lod)`. */
export const patternShader = /* glsl */ `
vec2 bedPattern(vec2 p, float lod) {
  vec2 v = .7*bedTile(p/${patternSpan.toFixed(1)},lod) + .3*bedTile(p.yx/${WIDE.toFixed(1)}+${SHIFT},max(0.,lod-2.));
  return smoothstep(vec2(.5,.52),vec2(.62,.64),v);
}
float coralDepth(float m) { return smoothstep(1.8,3.4,m)*(1.-smoothstep(16.,26.,m)); }
float weedDepth(float m) { return smoothstep(1.1,2.6,m)*(1.-smoothstep(9.,17.,m)); }
`
