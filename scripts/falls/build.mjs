/*
Bakes Worldsend Falls: node scripts/falls/build.mjs [--map picture.ppm]

Writes public/falls/terrain.bin (read by src/content/maps/fallsTerrain.ts) and
src/content/maps/falls.json (start, routes, radar spots), then checks both routes against the ground.
The routes come from scripts/falls/routes.json: points every 60 m from the plan in
example/worldsend-falls; heights are lifted here where the finished ground needs it.

terrain.bin is one deflate-raw stream: a 32-bit header length, the header (JSON), then the sections it
lists. Grids are stored as differences from what three neighbours predict, low bytes then high bytes.
*/
import { readFileSync, writeFileSync } from 'node:fs'
import { deflateRawSync } from 'node:zlib'
import { buildWorld, C1, C2, crestFlow, FALLS, HALF, LIP, N1, N2, SIZE, WALL_ROWS, waterY, WL1 } from './ground.mjs'
import { clamp, sst } from './math.mjs'
import { makeTextures, TEXTURE } from './textures.mjs'

const root = new URL('../../', import.meta.url), started = Date.now()
const W = buildWorld(step => console.log(`${((Date.now() - started) / 1000).toFixed(1)} s  ${step}`))

/* ---- Sections ---- */
const header = [], parts = []
let offset = 0
function add(name, bytes, info) { header.push({ name, offset, bytes: bytes.length, ...info }); parts.push(bytes); offset += bytes.length }
/** A grid of numbers in steps of `step`, 16 bits each, `w` wide. */
function grid(name, w, values, step) {
  const n = values.length, out = new Uint8Array(n * 2), at = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    const v = at[i] = Math.round(values[i] / step), x = i % w, y = i >= w
    if (!(Math.abs(v) < 65536)) throw new Error(`${name}[${i}] = ${values[i]} does not fit`)
    const d = (v - ((x ? at[i - 1] : 0) + (y ? at[i - w] : 0) - (x && y ? at[i - w - 1] : 0))) << 16 >> 16, z = (d << 1 ^ d >> 31) & 65535
    out[i] = z & 255; out[n + i] = z >> 8
  }
  add(name, out, { type: 'grid', width: w, step })
}
/** Bytes as differences from the one before, channel by channel. */
function bytes(name, w, channels, values) {
  const n = values.length / channels, out = new Uint8Array(values.length)
  for (let c = 0; c < channels; c++) for (let i = 0; i < n; i++) out[c * n + i] = values[i * channels + c] - (i % w ? values[(i - 1) * channels + c] : 0)
  add(name, out, { type: 'bytes', width: w, channels })
}
const floats = (name, values) => add(name, new Uint8Array(Float32Array.from(values).buffer), { type: 'floats' })

/** Fills the cells where `known` is false from the known ones around them, smoothly, through coarser copies. */
function fill(values, known, n) {
  if (n === 1) return
  const m = n >> 1, small = new Float32Array(m * m), has = new Uint8Array(m * m)
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    let s = 0, c = 0
    for (const o of [0, 1, n, n + 1]) { const p = j * 2 * n + i * 2 + o; if (known[p]) { s += values[p]; c++ } }
    if (c) { small[j * m + i] = s / c; has[j * m + i] = 1 }
  }
  fill(small, has, m)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (known[j * n + i]) continue
    const u = clamp((i - .5) / 2, 0, m - 1.001), v = clamp((j - .5) / 2, 0, m - 1.001), a = u | 0, b = v | 0, x = u - a, y = v - b, p = b * m + a
    values[j * n + i] = m > 1 ? (small[p] * (1 - x) + small[p + 1] * x) * (1 - y) + (small[p + m] * (1 - x) + small[p + m + 1] * x) * y : small[0]
  }
}
const level = new Float32Array(N1 * N1), bed = new Float32Array(N2 * N2)
for (let o = 0; o < N2 * N2; o++) bed[o] = W.T[o] + Math.min(0, W.WT[o])
// The plateau goes on past its edge, so a coarse mesh stays level up to the cliff.
fill(bed, Uint8Array.from(bed, (_, o) => W.SD[(o / N2 >> 1) * N1 + (o % N2 >> 1)] < 90 ? 1 : 0), N2)
for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) {
  const x = (i + .5) * C1 - HALF, z = (j + .5) * C1 - HALF, o = j * N1 + i, wy = waterY(x, z)
  let dry = z > 10300 || W.MID[o] > 0, low = 1e9
  for (let b = -1; b < 3; b++) for (let a = -1; a < 3; a++) {
    const p = clamp(j * 2 + b, 0, N2 - 1) * N2 + clamp(i * 2 + a, 0, N2 - 1)
    low = Math.min(low, bed[p])
    if (W.WT[p] > 0 && W.T[p] < wy + .5 && W.SD[o] < 0) dry = true
  }
  // Under the ground where there is no water.
  level[o] = dry ? Math.min(wy, low - 20) : wy
}
const half = A => Float32Array.from({ length: 512 * 512 }, (_, o) => { const p = (o >> 9) * 2 * N1 + (o & 511) * 2; return (A[p] + A[p + 1] + A[p + N1] + A[p + N1 + 1]) / 4 })
grid('sd', N1, W.SD.map(v => clamp(v, -8000, 8000)), .25)
grid('fallA', 512, half(W.DA), 1)
grid('fallB', 512, half(W.DB), 1)
grid('low', N1, W.WG, .125)
grid('bed', N2, bed, .125)
grid('level', N1, level, .0625)
{
  const { w, h } = W.W0, flow = new Uint8Array(w * h * 4)
  for (let o = 0; o < w * h; o++) { flow[o * 4] = 128 + 127 * W.FX[o]; flow[o * 4 + 1] = 128 + 127 * W.FZ[o]; flow[o * 4 + 2] = 255 * clamp(W.WK[o]); flow[o * 4 + 3] = 255 * W.rapidStep(W.W0.x + (o % w + .5) * 40, W.W0.z + ((o / w | 0) + .5) * 40) }
  bytes('flow', w, 4, flow)
  // Where the water goes over the lip and when, only near the falls.
  const i0 = 394, j0 = 269, sw = 262, sh = 384, U = new Float32Array(sw * sh), T = new Float32Array(sw * sh)
  for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) { const o = (j + j0) * w + i + i0; U[j * sw + i] = j + j0 < h ? W.UU[o] : 0; T[j * sw + i] = j + j0 < h ? W.TT[o] : -420 }
  grid('streamU', sw, U, .5); grid('streamT', sw, T, 1 / 64)
}
const columns = W.rims.flat()
floats('rims', W.rims.flatMap(R => R.flatMap(p => [p.x, p.z, p.nx, p.nz, p.u, p.flow, p.crown, p.bottom, p.back, p.wet])))
grid('walls', WALL_ROWS, Float32Array.from(columns.flatMap(p => [...p.out])), .125)
const sheets = W.sheets.map((s, k) => {
  const lip = [], up = [], profile = []
  for (let c = 0; c < s.nc; c++) {
    const q = c * s.rows + s.up, p = FALLS[k].c[c]
    lip.push(p.x, p.z, p.nx, p.nz, s.wu[q * 4], s.wu[q * 4 + 3], s.pos[q * 3 + 1])
    for (let r = 0; r < s.up; r++) { const o = c * s.rows + r; up.push(s.pos[o * 3], s.pos[o * 3 + 1], s.pos[o * 3 + 2], s.wu[o * 4 + 1], s.dir[o * 3], s.dir[o * 3 + 1]) }
  }
  for (let r = s.up; r < s.rows; r++) {
    const p = FALLS[k].c[0]
    profile.push((s.pos[r * 3] - p.x) * p.nx + (s.pos[r * 3 + 2] - p.z) * p.nz, s.pos[r * 3 + 1] - s.pos[s.up * 3 + 1], s.wu[r * 4 + 1], s.dir[r * 3 + 2])
  }
  floats(`lip${k}`, lip); floats(`profile${k}`, profile); floats(`river${k}`, up.map(v => Math.round(v * 256) / 256))
  return { name: FALLS[k].name, columns: s.nc, upstream: s.up, rows: s.rows, length: FALLS[k].L, u0: FALLS[k].u0 }
})
floats('rocks', [...W.RAP.map(p => ({ ...p, y: W.top(p.x, p.z) - p.r * .22, s: .62 })), ...W.LIPROCK.map(p => ({ ...p, y: W.top(p.x, p.z) - p.r * .30, s: .8 }))].flatMap(p => [p.x, p.y, p.z, p.r, p.a, p.s]))
floats('ribbons', W.ribbons.flatMap(R => R.flatMap(p => [p.x, p.z, p.nx, p.nz, p.u, p.y0, p.y1])))
const textures = makeTextures()
for (const [name, data] of Object.entries(textures)) bytes(name, TEXTURE, 4, data)

const info = Buffer.from(JSON.stringify({
  sections: header, wallRows: WALL_ROWS, sheets, ribbons: W.ribbons.map(R => R.length),
  rims: W.rims.map(R => ({ columns: R.length, open: R.open, length: R.length_u })),
}))
const head = Buffer.alloc(4); head.writeUInt32LE(info.length)
const packed = deflateRawSync(Buffer.concat([head, info, ...parts]), { level: 9 })
writeFileSync(new URL('public/falls/terrain.bin', root), packed)
console.log(`terrain.bin ${(packed.length / 1e6).toFixed(2)} MB, ${columns.length} wall columns`)

/* ---- Routes: hold the clearance over the finished ground, then report it ---- */
const surface = (x, z) => W.sdf(x, z) < 0 ? W.top(x, z) : W.ground(x, z)
const routes = JSON.parse(readFileSync(new URL('scripts/falls/routes.json', root)))
/** Metres a route keeps over the highest ground near it. The water runs may be low. */
const CLEARANCE = 38
for (const [id, points] of Object.entries(routes)) {
  const need = points.map(([x, y, z], i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, tx = (b[0] - a[0]) / l, tz = (b[2] - a[2]) / l
    if (Math.abs(b[1] - a[1]) > .5 * l) return 0 // climbing or diving along the falls
    let high = -1e9
    for (let s = -45; s <= 45; s += 15) for (const w of [-18, 0, 18]) high = Math.max(high, surface(x + tx * s - tz * w, z + tz * s + tx * w))
    return Math.max(0, high + CLEARANCE - y)
  })
  // Lift early and late enough for a gentle hop.
  const lift = need.map((_, i) => { let m = 0; for (let k = -14; k <= 14; k++) m = Math.max(m, (need[i + k] ?? 0) * (1 - sst(4, 14, Math.abs(k)))); return m })
  const smooth = lift.map((_, i) => { let s = 0, n = 0; for (let k = -4; k <= 4; k++) if (lift[i + k] !== undefined) { s += lift[i + k]; n++ } return s / n })
  points.forEach((p, i) => { p[1] = Math.round((p[1] + smooth[i]) * 10) / 10 })
  let low = 1e9, where = 0, wall = 1e9
  points.forEach(([x, y, z], i) => { const g = y - surface(x, z); if (g < low) { low = g; where = i } const d = W.sdf(x, z); if (y < W.top(x, z) - 10 && d > -200) wall = Math.min(wall, d) })
  console.log(`route ${id}: ${points.length} points, lifted up to ${Math.max(...smooth).toFixed(0)} m, lowest ${low.toFixed(0)} m over ground at ${points[where].map(Math.round)}, nearest cliff ${wall.toFixed(0)} m`)
}
writeFileSync(new URL('src/content/maps/falls.json', root), JSON.stringify({
  lip: LIP, lower: WL1, extent: SIZE / 2, skyline: Math.ceil(W.T.reduce((a, b) => Math.max(a, b)) / 10) * 10 + 20,
  // From the plan: x, z, metres over the ground, range. Nothing stands there yet.
  radars: [[-5550, 50, 4200], [750, -4150, 2900], [5550, -3050, 3700], [-4100, -7600, 2700], [1050, -11650, 2500]].map(([x, z, range]) => ({ x, z, y: Math.round(surface(x, z)), range })),
  routes,
}) + '\n')

const picture = process.argv.indexOf('--map')
if (picture > 0) {
  const n = 1024, b = Buffer.alloc(n * n * 3), S = SIZE / n
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + .5) * S - HALF, z = (j + .5) * S - HALF, lo = W.sdf(x, z) > 0, y = surface(x, z), slope = clamp((surface(x + 40, z) - y + surface(x, z + 40) - y) / 60, -.6, .6)
    const wet = lo ? y <= WL1 + .01 : W.topW(x, z) < 0, c = wet ? lo ? [40, 110, 110] : [60, 150, 140] : lo ? [60, 90, 50] : y > 2900 ? [235, 240, 245] : y > 2500 ? [140, 130, 115] : [90, 125, 70]
    const k = (1 + slope) * (wet ? 1 : lo ? .55 + y / 900 : .5 + y / 4600)
    for (let q = 0; q < 3; q++) b[(j * n + i) * 3 + q] = clamp(c[q] * k, 0, 255)
  }
  const dot = (x, z, c) => { const i = Math.round((x + HALF) / S), j = Math.round((z + HALF) / S); if (i >= 0 && j >= 0 && i < n && j < n) b.set(c, (j * n + i) * 3) }
  Object.values(routes).forEach((points, k) => points.forEach(([x, , z]) => dot(x, z, [[255, 220, 60], [255, 90, 60], [120, 160, 255]][k])))
  writeFileSync(process.argv[picture + 1], Buffer.concat([Buffer.from(`P6 ${n} ${n} 255\n`), b]))
}
