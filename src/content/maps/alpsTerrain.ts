/*
The ground of Alps Valley, decoded from public/alps/terrain.bin (written by scripts/alps/build.py).
The simulation and the renderer read the same arrays, so the jet hits the ground that is drawn.

- `heights`: 2048 × 2048 samples, 20 m apart, over the whole 40.96 km square. Lakes at their surface.
- `depth`: water over the lake bed on the same grid, in `depthStep` metres. The file stores the bed.
- `atlas`: a 10 m grid over the 640 m tiles along the routes and the lake shores, packed in one
  square texture. `tileOf` says which tile covers a place, -1 for none.
- `mask`: 1024 × 1024 RGBA, 40 m apart: signed distance to water, ice, streams, lake depth.
- Below the tiles, `atlas` has 1024 more rows for the far mountains: 1024 × 1024 samples, 120 m
  apart, around the map. Columns 0 to 1023 are heights, 1024 to 2047 metres below the lake surface
  (negative on land). Seen from inside but never reached; the middle, under the map, is empty.
  Columns from 2048 hold `tileOf` + 1 for the shaders, which can only read 16 textures.

1 unit = 1 m, y is altitude.
*/
const N = 2048, M = 1024, CELLS = 64, TILE = 65
export const alpsExtent = N * 10
export const alpsRing = { size: 1024, cell: 120 } as const
/** Metres for one step of `depth` and of the mask's fourth channel. */
export const depthStep = .4

/** A lake: its surface, and the box (x0, z0, x1, z1) where that level applies. */
export interface AlpsLake { level: number; box: readonly number[] }
export interface AlpsDam { x: number; z: number; dx: number; dz: number }

/** The lake level that applies at a place, or 0. The dam holds its lake back: behind the wall the
 * same box is a dry valley. Ground below the level is under water. */
export function lakeLevel(lakes: readonly AlpsLake[], dam: AlpsDam, x: number, z: number) {
  for (const { level, box } of lakes) {
    if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) continue
    const along = (x - dam.x) * dam.dx + (z - dam.z) * dam.dz, across = (z - dam.z) * dam.dx - (x - dam.x) * dam.dz
    // Only the dam's own box holds the wall; its curve leans into the lake.
    const holds = dam.x > box[0] && dam.x < box[2] && dam.z > box[1] && dam.z < box[3]
    if (!holds || along + across * across / 600 > 0) return level
  }
  return 0
}

export interface AlpsField {
  heights: Float32Array
  depth: Uint8Array
  mask: Uint8Array
  atlas: Float32Array
  /** Signed distance to water on the fine grid (the blue channel of the atlas normals). */
  atlasShore: Uint8Array
  /** Tiles per row, and samples per side, of the atlas. */
  columns: number
  side: number
  tileOf: Int16Array
  /** Height at a point of the 10 m grid (i, j from the north-west corner). */
  height10(i: number, j: number): number
  /** Ground height; lakes at their surface. */
  elevation(x: number, z: number): number
  /** Metres of water over the lake bed, 0 on land and in rivers. */
  lakeDepth(x: number, z: number): number
  /** Signed metres to the nearest water, lake or river; positive inside it. */
  shore(x: number, z: number): number
}

const signed = (n: number) => (n >> 1) ^ -(n & 1)

export async function decodeAlpsTerrain(packed: Uint8Array<ArrayBuffer>, { tiles, lakes, dam }: { tiles: number; lakes: readonly AlpsLake[]; dam: AlpsDam }): Promise<AlpsField> {
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const raw = new Uint8Array(await new Response(stream).arrayBuffer())
  const total = N * N, heights = new Float32Array(total), steps = new Int32Array(total)
  // Each height is stored as its difference from what its three neighbours predict, in 1/8 m.
  for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i++) {
    const left = x ? steps[i - 1] : 0, up = y ? steps[i - N] : 0, corner = x && y ? steps[i - N - 1] : 0
    steps[i] = left + up - corner + signed(raw[i] | raw[total + i] << 8)
    heights[i] = steps[i] * .125 + 400
  }

  const mask = new Uint8Array(M * M * 4).fill(255)
  let at = total * 2
  for (let c = 0; c < 3; c++) for (let y = 0, i = c; y < M; y++) {
    for (let x = 0, a = 0; x < M; x++, i += 4) { a = a + raw[at++] & 255; mask[i] = a }
  }

  const depth = new Uint8Array(total)
  const boxes = lakes.map(({ box }) => box.map(v => Math.min(N - 1, Math.max(0, Math.round(v / 20) + N / 2))))
  const flooded: number[] = [], levels: number[] = []
  for (const [x0, z0, x1, z1] of boxes) for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
    const k = j * N + i, level = lakeLevel(lakes, dam, (i - N / 2) * 20, (j - N / 2) * 20)
    if (heights[k] >= level) continue
    depth[k] = Math.min(255, Math.ceil((level - heights[k]) / depthStep))
    flooded.push(k); levels.push(level)
  }

  const columns = Math.ceil(Math.sqrt(tiles)), side = columns * TILE
  const atlas = new Float32Array(side * (side + alpsRing.size)), atlasShore = new Uint8Array(side * side)
  const tileOf = new Int16Array(CELLS * CELLS).fill(-1)
  const base = (x: number, y: number) => heights[(y > N - 1 ? 2 * N - 2 - y : y) * N + (x > N - 1 ? 2 * N - 2 - x : x)]
  const between = (i: number, j: number) => {
    const x = i >> 1, y = j >> 1
    const row = (v: number) => i & 1 ? (base(x, v) + base(x + 1, v)) / 2 : base(x, v)
    return j & 1 ? (row(y) + row(y + 1)) / 2 : row(y)
  }
  // The fine grid is stored as its difference from the 20 m grid, low bytes then high bytes.
  const samples = tiles * TILE * TILE, low = at + tiles * 2, high = low + samples
  let shore = high + samples
  for (let t = 0, k = 0; t < tiles; t++) {
    const tx = raw[at + t * 2], ty = raw[at + t * 2 + 1], column = t % columns, row = Math.floor(t / columns)
    tileOf[ty * CELLS + tx] = t
    atlas[(side + ty) * side + 2 * alpsRing.size + tx] = t + 1
    for (let j = 0; j < TILE; j++) {
      let q = (row * TILE + j) * side + column * TILE, a = 0
      for (let i = 0; i < TILE; i++, k++, q++) {
        const ground = between(tx * 64 + i, ty * 64 + j) + signed(raw[low + k] | raw[high + k] << 8) * .125
        atlas[q] = Math.max(ground, lakeLevel(lakes, dam, (tx * 64 + i) * 10 - alpsExtent, (ty * 64 + j) * 10 - alpsExtent))
        a = a + raw[shore++] & 255
        atlasShore[q] = a
      }
    }
  }

  // The fine tiles are differences from the bed, so the lakes are filled only now.
  flooded.forEach((k, i) => { heights[k] = levels[i] })
  for (let j = 0, k = 3; j < M; j++) for (let i = 0; i < M; i++, k += 4) mask[k] = depth[j * 2 * N + i * 2]

  const { size, cell } = alpsRing, around = new Int32Array(size * size)
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const left = x ? around[i - 1] : 0, up = y ? around[i - size] : 0, corner = x && y ? around[i - size - 1] : 0
    around[i] = left + up - corner + signed(raw[shore + i] | raw[shore + size * size + i] << 8)
    const ground = around[i] + 400, level = lakeLevel(lakes, dam, (x - size / 2) * cell, (y - size / 2) * cell)
    atlas[(side + y) * side + x] = Math.max(ground, level)
    atlas[(side + y) * side + size + x] = level ? level - ground : -500
  }

  const mirror = (i: number) => { i = Math.abs(i); return Math.max(0, i > 2 * N - 1 ? 4 * N - 4 - i : i) }
  const height10 = (a: number, b: number) => {
    const i = mirror(a), j = mirror(b), t = tileOf[(j >> 6) * CELLS + (i >> 6)]
    return t < 0 ? between(i, j) : atlas[(Math.floor(t / columns) * TILE + (j & 63)) * side + (t % columns) * TILE + (i & 63)]
  }
  const elevation = (x: number, z: number) => {
    const u = x / 10 + N, v = z / 10 + N, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j
    return (height10(i, j) * (1 - a) + height10(i + 1, j) * a) * (1 - b) + (height10(i, j + 1) * (1 - a) + height10(i + 1, j + 1) * a) * b
  }
  /** Bilinear between the four samples `at` a grid of `n` × `n`, clamped at its sides. */
  const blend = (n: number, u: number, v: number, at: (k: number) => number) => {
    u = Math.min(n - 1.001, Math.max(0, u)); v = Math.min(n - 1.001, Math.max(0, v))
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * n + i
    return (at(k) * (1 - a) + at(k + 1) * a) * (1 - b) + (at(k + n) * (1 - a) + at(k + n + 1) * a) * b
  }
  const lakeDepth = (x: number, z: number) => blend(N, x / 20 + N / 2, z / 20 + N / 2, k => depth[k]) * depthStep
  const shoreDistance = (x: number, z: number) => {
    const u = x / 10 + N, v = z / 10 + N, i = Math.floor(u), j = Math.floor(v)
    const t = i < 0 || j < 0 || i >= 2 * N || j >= 2 * N ? -1 : tileOf[(j >> 6) * CELLS + (i >> 6)]
    if (t >= 0) {
      const q = (Math.floor(t / columns) * TILE + (j & 63)) * side + (t % columns) * TILE + (i & 63), a = u - i, b = v - j
      const fine = (atlasShore[q] * (1 - a) + atlasShore[q + 1] * a) * (1 - b) + (atlasShore[q + side] * (1 - a) + atlasShore[q + side + 1] * a) * b
      return (fine - 170) / 2
    }
    return blend(M, x / 40 + M / 2, z / 40 + M / 2, k => mask[k * 4]) - 160
  }
  return { depth, lakeDepth, shore: shoreDistance, heights, mask, atlas, atlasShore, columns, side, tileOf, height10, elevation }
}
