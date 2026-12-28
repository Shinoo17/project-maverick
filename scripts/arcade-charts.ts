/*
Bakes the small 3D maps of Arcade's map page from the game's own terrain:
  node scripts/bake-arcade-charts.mjs        (needs cwebp)
writes, per stage, public/assets/menu/charts/<stage>.webp (the ground from above, painted and
lit, 1440 × 810, soft transparent edge), <stage>-height.webp (its heights in grey, 480 × 270) and
src/content/arcade/charts.json (routes, points, radar cover, height profiles) in picture pixels.
Run it again after changing a stage here or the terrain of its map.

These maps are stand-ins until the stages are built, so everything costly happens here and the
page only drapes the picture over the heights.

Ground coordinates are the game's: +x north, +z east, metres. A chart has either north or
west at the top; `width` is the ground the mission needs from left to right, and the picture
shows `surround` times as much.
*/
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { alpineIsland } from '../src/content/maps/alpineIsland'
import { islandDish, islandGrid, islandLake, islandPeak, islandRunway } from '../src/content/maps/islandLayout'
import { installIsland, islandElevation, islandWater } from '../src/content/maps/islandWorld'
import { centreZ, bridges } from '../src/content/maps/canyon'
import { crimsonBed, crimsonElevation, highCanyon, riverX, tributaries } from '../src/content/maps/crimson'
import { landscape, rangeElevation, riverCentre, riverWidth, solar, turbines } from '../src/content/maps/saltwind'

type P = [x: number, z: number]
type Field = (x: number, z: number, y?: number) => number
const W = 1440, H = 810, surround = 1.5
/** Height picture: every third pixel. */
const every = 3

await installIsland(new Uint8Array(readFileSync('public/alpine-island/height.png')))

const wetRange = (x: number, z: number) => landscape(x, z).shore < 0 || Math.abs(z - riverCentre(x)) < riverWidth(x)
/** Surface below `y` (arches and tunnel roofs count only from above); 0 is water, and so is what `lakes` says. */
const fields: Record<string, Field> = {
  // The sea goes on past the edge of the height field.
  island: (x, z) => Math.max(Math.abs(x), Math.abs(z)) < islandGrid.half - 20 ? Math.max(0, islandElevation(x, z)) : 0,
  // The map's rock ends 5.6 km out; past it a chart repeats the edge.
  crimson: (x, z, y = Infinity) => {
    const a = Math.max(-5500, Math.min(5500, x)), b = Math.max(-5500, Math.min(5500, z)), h = crimsonElevation(a, b, y)
    return crimsonBed(a, b) <= 0 && h <= 0 ? 0 : Math.max(1, h)
  },
  range: (x, z, y = Infinity) => Math.max(wetRange(x, z) ? 0 : 1, rangeElevation(x, y, z)),
}
/** Water above the sea. */
const lakes: Record<string, ((x: number, z: number, height: number) => boolean) | undefined> = {
  island: (x, z, height) => height > 0 && height < islandLake.level + 1 && islandWater(x, z) === islandLake.level,
}
/** Colours from 0 to 1: rock in shade and in light, growth on slopes, flat ground. `grow`: how much of the slopes is covered. `strata`: 0 streaks down the cliffs, 1 level bands. `snow`: metres above which it lies. */
interface Look { shade: number[]; light: number[]; growth: number[]; flat: number[]; grow: number; strata: number; snow?: number }
const looks: Record<string, Look> = {
  island: { shade: [.19, .20, .215], light: [.70, .69, .66], growth: [.13, .20, .10], flat: [.19, .27, .13], grow: 1, strata: .35, snow: alpineIsland.snow!.line },
  crimson: { shade: [.25, .13, .10], light: [.78, .50, .39], growth: [.34, .23, .17], flat: [.27, .17, .135], grow: .35, strata: 1 },
  range: { shade: [.26, .25, .22], light: [.76, .72, .62], growth: [.27, .28, .18], flat: [.21, .225, .155], grow: .9, strata: .35 },
}

interface Point { at: P; alt: number; bank: number }
interface Stage {
  id: string; field: string; up: 'north' | 'west'; centre: P; width: number
  /** Look down more steeply, where near walls would hide the route. */
  steep?: true
  route?: P[]
  /** Terrain Hugging and Silent Strike: height kept above the ground on the way, m. */
  low?: number
  points?: Point[]
  dots?: P[]
  /** Silent Strike. `pop`: share of the route flown high, from and to. */
  radar?: { at: P; range: number }; pop?: [number, number]
  sites?: P[]
  zone?: { at: P; radius: number }; start?: P
  waves?: { from: number; count: number }[]
}

const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor(Math.abs(to - from) / step) + 1 }, (_, i) => from + Math.sign(to - from) * i * step)

const riverValley = (x: number): P => [x, -(3280 + 1340 * Math.sin(x / 2460) + 320 * Math.sin(x / 620))]
const echo = tributaries[0], strip = turbines.map(t => t.x)
const turbineSlalom = (x: number): P => [x, 3510 + 490 * Math.cos((x - 1300) / 490 * .64) + 170 * Math.cos(Math.PI * (x - 1300) / 490)]
const matchWaves = [{ from: 90, count: 2 }, { from: 200, count: 3 }, { from: 320, count: 4 }, { from: 30, count: 5 }, { from: 250, count: 6 }]

const stages: Stage[] = [
  // Terrain Hugging
  { id: 'dish-valley', field: 'island', up: 'west', centre: [-2500, 4300], width: 13500, low: 20,
    route: [[-2930, 10200], [-2900, 9000], [-2710, 7920], [-2540, 7100], [-2540, 6190], [-2460, 5200], [-2610, 4400], [-2610, 3700], [-2950, 2900], [-3020, 1970], [-3100, 1100], [-3120, 240], [-3080, -340], [-2770, -760]] },
  { id: 'wind-farm-run', field: 'range', up: 'west', centre: [3700, 3500], width: 8600, low: 25, dots: turbines.map(t => [t.x, t.z]),
    route: [[-200, 3300], ...range(strip[0], strip[10], 122.5).map(turbineSlalom), [7500, 3700]] },
  { id: 'canyon-floor', field: 'crimson', up: 'north', centre: [0, 0], width: 9800, low: 20, route: range(-4500, 4500, 150).map(z => [riverX(z), z]) },
  // Precision Flight
  { id: 'island-circuit', field: 'island', up: 'west', centre: [1300, 3100], width: 12600,
    route: [[-2600, 5950], [-600, 5660], [islandRunway.x, islandRunway.z], [4300, 4950], [5450, 4150], [5300, 2900], [4500, 1700], [3300, 900], [1700, 600], [400, 1000], [-600, 1700], [-1450, 2050], [-2300, 1950], [-3000, 2500], [-2700, 3700], [-2500, 5000]],
    points: [{ at: [islandRunway.x, islandRunway.z], alt: 100, bank: 0 }, { at: [5450, 4150], alt: 420, bank: -75 }, { at: [3300, 900], alt: 380, bank: 0 }, { at: [-1450, 2050], alt: 900, bank: -90 }, { at: [-2700, 3700], alt: 420, bank: 60 }] },
  { id: 'bridge-rush', steep: true, field: 'range', up: 'west', centre: [5600, 0], width: 9000, route: range(1700, 9500, 200).map(x => [x, centreZ(x)]),
    points: [{ at: [bridges[0].x, centreZ(bridges[0].x)], alt: 120, bank: 0 }, { at: [5040, centreZ(5040)], alt: 90, bank: -90 }, { at: [bridges[1].x, centreZ(bridges[1].x)], alt: 70, bank: 0 }, { at: [7600, centreZ(7600)], alt: 80, bank: 0 }, { at: [9200, centreZ(9200)], alt: 160, bank: 75 }] },
  { id: 'tunnel-run', steep: true, field: 'crimson', up: 'north', centre: [1000, -1300], width: 10600,
    route: [[riverX(-4300), -4300], [riverX(-3700), -3700], [riverX(-3100), -3100], [riverX(-2700), -2700], ...range(700, 2150, 145).map((x): P => [x, echo.z(x)]), [2330, -1250], [2300, -900], [2600, -500], [2680, 80], [2350, 380], [1900, 300], [1350, 0], [600, 0], [0, 250]],
    points: [{ at: [riverX(-3700), -3700], alt: 60, bank: 0 }, { at: [700, echo.z(700)], alt: 90, bank: 70 }, { at: [1450, echo.z(1450)], alt: 100, bank: 0 }, { at: [2680, 80], alt: 220, bank: -80 }, { at: [1350, 0], alt: 250, bank: 0 }] },
  // Silent Strike
  { id: 'dish-strike', field: 'island', up: 'west', centre: [-3200, 3300], width: 16500, low: 60, pop: [.62, .74], radar: { at: [islandDish.x, islandDish.z], range: 9000 },
    route: [[-11200, 1300], [-10700, 3000], [-9500, 3700], [-8500, 4700], [-7500, 5700], [-6400, 6700], [-5200, 7300], [-4000, 7600], [-3000, 7300], [-2540, 6400], [-2430, 5400], [-2420, 4400], [-2350, 3500], [islandDish.x, islandDish.z], [-1300, 2100], [-200, 1500], [1100, 800], [2850, 350], [4700, 200]] },
  { id: 'river-valley', field: 'range', up: 'west', centre: [-9900, -2250], width: 16400, low: 70, pop: [.72, .86], radar: { at: [-6300, -600], range: 11000 },
    route: [...range(-17200, -8200, 300).map(riverValley), [-7500, -2500], [-6700, -1250], [-6000, -300], [-5000, 100], [-3600, 250], [-2300, 400]] },
  { id: 'red-valley', field: 'crimson', up: 'north', centre: [-1600, -500], width: 12400, low: 70, pop: [.62, .76], radar: { at: [-3600, 300], range: 8000 },
    route: [[riverX(-4600), -4600], [riverX(-3700), -3700], [riverX(-2700), -2700], [380, -1500], [150, -500], [-300, -50], [-1350, 0], [-1950, -380], [-2500, -470], [-3100, 0], [-3600, 500], [-3600, 1500], [-3560, 2600], [-3150, 3150], [-2300, 2850], [-1100, 3060]] },
  // Missile Gauntlet
  { id: 'lake-cauldron', field: 'island', up: 'west', centre: [2850, 200], width: 13000, zone: { at: [islandLake.x, islandLake.z], radius: 1500 }, sites: [[-700, -500], [3200, -3300], [6900, -1000], [5900, 2700]] },
  { id: 'open-lake', field: 'range', up: 'west', centre: [100, -2950], width: 12000, zone: { at: [0, -3300], radius: 1700 }, sites: [[solar.x, solar.z], [-3100, -4300], [3500, -4300], [-2700, -1500]] },
  { id: 'echo-arch', field: 'crimson', up: 'north', centre: [0, -2100], width: 9400, zone: { at: [100, -2000], radius: 1350 }, sites: [[1500, -4500], [-1450, -4300], [1500, 500], [-1500, 350]] },
  // Interception: the route is the targets' way in
  { id: 'island-airbase', field: 'island', up: 'west', centre: [1600, 1800], width: 18500, zone: { at: [islandRunway.x, islandRunway.z], radius: 1300 }, start: [-2500, 7600],
    route: [[6500, -9000], [6300, -6400], [6900, -3500], [7000, -600], [6000, 2300], [4300, 4300], [islandRunway.x, islandRunway.z]] },
  { id: 'solar-tower', field: 'range', up: 'west', centre: [7600, -1500], width: 17600, zone: { at: [solar.x, solar.z], radius: 900 }, start: [-300, 300],
    route: [[15800, -4600], [12500, -3100], [9000, -3000], [5200, -2600], [solar.x, solar.z]] },
  { id: 'canyon-interception', field: 'crimson', up: 'north', centre: [1000, 0], width: 11800, zone: { at: [0, -2650], radius: 850 }, start: [-250, -4300],
    route: [[0, 4900], [0, 3700], [500, 2850], ...highCanyon.slice(1, -1).reverse(), [600, -2850], [0, -2650]] },
  // Survival
  { id: 'summit-ridge', field: 'island', up: 'west', centre: [-900, -2900], width: 13500, zone: { at: [islandPeak.x + 500, islandPeak.z + 300], radius: 1700 }, waves: matchWaves },
  { id: 'last-runway', field: 'range', up: 'west', centre: [600, 0], width: 11000, zone: { at: [600, 0], radius: 1650 }, waves: matchWaves },
  { id: 'red-basin', field: 'crimson', up: 'north', centre: [0, 2300], width: 9400, zone: { at: [0, 2500], radius: 1400 }, waves: matchWaves },
]

/** A smooth line through the points (centripetal enough for our spacing), one sample about every `step` metres. */
function smooth(points: P[], step = 40): P[] {
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))]
  const line: P[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    const n = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / step))
    // Tangents scaled to this span, so uneven spacing cannot overshoot.
    const span = Math.hypot(c[0] - b[0], c[1] - b[1])
    const tangent = (p: P, q: P): P => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / l * span, (q[1] - p[1]) / l * span] }
    const m = tangent(a, c), k = tangent(b, d)
    for (let j = 0; j < n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t
      line.push([0, 1].map(q => (2 * t3 - 3 * t2 + 1) * b[q] + (t3 - 2 * t2 + t) * m[q] + (3 * t2 - 2 * t3) * c[q] + (t3 - t2) * k[q]) as P)
    }
  }
  return [...line, points[points.length - 1]]
}

function crc(data: Uint8Array) { let c = -1; for (const b of data) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xedb88320 : c >>> 1 } return ~c >>> 0 }
/** `channels`: 3 for RGB, 4 with alpha. */
function png(pixels: Uint8Array, width: number, height: number, channels: 3 | 4) {
  const chunk = (type: string, body: Uint8Array) => {
    const data = Buffer.concat([Buffer.from(type), body]), out = Buffer.alloc(data.length + 8)
    out.writeUInt32BE(body.length, 0); data.copy(out, 4); out.writeUInt32BE(crc(data), data.length + 4); return out
  }
  const head = Buffer.alloc(13), stride = width * channels
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = channels === 4 ? 6 : 2
  const rows = Buffer.alloc(height * (stride + 1))
  for (let j = 0; j < height; j++) Buffer.from(pixels.buffer, j * stride, stride).copy(rows, j * (stride + 1) + 1)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', new Uint8Array(0))])
}

const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v))
const smoothstep = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const fract = (v: number) => v - Math.floor(v)
function hash(x: number, y: number) { let a = fract(x * 123.34), b = fract(y * 456.21); const d = a * (a + 45.32) + b * (b + 45.32); a += d; b += d; return fract(a * b) }
function valueNoise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), a = smoothstep(0, 1, x - i), b = smoothstep(0, 1, y - j)
  return mix(mix(hash(i, j), hash(i + 1, j), a), mix(hash(i, j + 1), hash(i + 1, j + 1), a), b)
}
/** Layered noise, 0 to about 1. */
function fbm(x: number, y: number) { let sum = 0; for (let a = .5, k = 0; k < 5; k++, a /= 2) { sum += a * valueNoise(x, y); x = x * 2.03 + 17.1; y = y * 2.03 + 17.1 } return sum }
/** Mean over a square of 2r + 1 pixels, twice, which is close to a soft round brush. */
function blur(source: Float32Array, r: number) {
  let from = source, to = new Float32Array(source.length)
  const pass = (count: number, length: number, along: number, across: number) => {
    for (let k = 0; k < count; k++) {
      const at = (i: number) => from[k * across + clamp(i, 0, length - 1) * along]
      let sum = 0; for (let i = -r; i <= r; i++) sum += at(i)
      for (let i = 0; i < length; i++) { to[k * across + i * along] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r) }
    }
    from = to; to = new Float32Array(source.length)
  }
  for (let twice = 0; twice < 2; twice++) { pass(H, W, 1, W); pass(W, H, W, 1) }
  return from
}

/** The bake runs as several processes; this one draws every `shares`-th stage, starting at `share`. */
const pngDir = process.argv[2], jsonFile = process.argv[3], share = Number(process.argv[4] ?? 0), shares = Number(process.argv[5] ?? 1)
mkdirSync(pngDir, { recursive: true })
const charts: Record<string, unknown> = {}
const round = (v: number, d = 0) => Math.round(v * 10 ** d) / 10 ** d

for (const stage of stages.filter((_, i) => i % shares === share)) {
  const field = fields[stage.field], metres = stage.width * surround / W
  const toGround = (i: number, j: number): P => {
    const a = (i - W / 2) * metres, b = (j - H / 2) * metres
    return stage.up === 'north' ? [stage.centre[0] - b, stage.centre[1] + a] : [stage.centre[0] + a, stage.centre[1] + b]
  }
  const toPicture = ([x, z]: P) => {
    const dx = (x - stage.centre[0]) / metres, dz = (z - stage.centre[1]) / metres
    return stage.up === 'north' ? { x: round(W / 2 + dz, 1), y: round(H / 2 - dx, 1) } : { x: round(W / 2 + dx, 1), y: round(H / 2 + dz, 1) }
  }

  const height = new Float32Array(W * H)
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) height[j * W + i] = field(...toGround(i + .5, j + .5))
  const lake = lakes[stage.field], wet = height.map((v, k) => v <= 0 || lake?.(...toGround(k % W + .5, Math.floor(k / W) + .5), v) ? 1 : 0)
  const h = (i: number, j: number) => height[Math.max(0, Math.min(H - 1, j)) * W + Math.max(0, Math.min(W - 1, i))]

  // Can the radar see an aircraft `y` high over a spot? March across the picture's own heights.
  const antenna = stage.radar && { ...toPicture(stage.radar.at), y0: field(...stage.radar.at) + 45 }
  const seen = (px: number, py: number, y: number) => {
    if (!antenna) return false
    const dx = antenna.x - px, dy = antenna.y - py, far = Math.hypot(dx, dy)
    if (far * metres > stage.radar!.range) return false
    for (let s = 3; s < far - 3; s += 1.5) {
      const t = s / far
      if (h(Math.round(px + dx * t), Math.round(py + dy * t)) > y + (antenna.y0 - y) * t) return false
    }
    return true
  }

  // The page's 3D map is 16 units wide. `lift` raises low terrain so that it still reads as relief.
  const pixel = 16 / W, units = pixel / metres
  let top = 1
  for (let j = Math.round(H * .18); j < H * .82; j++) for (let i = Math.round(W * .18); i < W * .82; i++) top = Math.max(top, h(i, j))
  const lift = Math.min(2.6, 1.2 / (top * units)), peak = height.reduce((a, b) => Math.max(a, b), 1)

  const look = looks[stage.field], hollow = blur(height, 14), coast = blur(wet.map(v => 1 - v), 10)
  const rgba = new Uint8Array(W * H * 4)
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, v = height[k], x = i * pixel, y = v * units * lift, z = j * pixel
    const grain = fbm(x * 9, z * 9)
    let c: number[]
    if (wet[k]) {
      const shallow = smoothstep(.02, .62, coast[k]), tone = .85 + .35 * grain, glint = Math.max(0, fbm(x * 9, z * 34) - .56) * .55
      c = [mix(.024, .085, shallow), mix(.10, .275, shallow), mix(.135, .31, shallow)].map((q, n) => q * tone + glint * [.5, .8, .9][n])
    } else {
      const fine = fbm(x * 38, z * 38), raise = units * lift / (2 * pixel)
      const nx = (h(i - 1, j) - h(i + 1, j)) * raise, nz = (h(i, j - 1) - h(i, j + 1)) * raise, n = Math.hypot(nx, 1, nz), up = 1 / n
      const face = mix(fbm((x + z * .7) * 26, y * 4), fbm(y * 24 + grain * 1.6, grain * 2), look.strata)
      const covered = smoothstep(.42, .8, up + (fine - .5) * .42) * mix(look.grow, 1, smoothstep(.93, .99, up)), level = smoothstep(.9, 1, up)
      const key = Math.max(0, (nx * -.659 + .659 + nz * .361) / n), rim = Math.max(0, (nx * .802 + .267 - nz * .535) / n)
      const open = clamp(1 - (hollow[k] - v) * units * lift * 1.5, .38, 1.12)
      const over = look.snow === undefined ? -1000 : v - look.snow + (grain - .5) * 700, snow = smoothstep(-80, 220, over) * smoothstep(.22, .42, up + (fine - .5) * .3), bare = 1 - smoothstep(-500, 100, over)
      c = look.shade.map((shade, q) => {
        const rock = mix(shade, look.light[q], clamp(face * 1.5 - .22)), cover = mix(look.growth[q], look.flat[q], level) * (.62 + .85 * fine)
        return mix(mix(rock, cover, covered * bare), [.82, .86, .92][q], snow) * ([.22, .27, .31][q] + key * [1.1, 1.08, 1.02][q] + rim * [.1, .14, .17][q]) * open
      })
    }
    if (antenna && seen(i, j, Math.max(0, v) + 120)) c = [c[0] * .8 + .2, c[1] * .7 + .03, c[2] * .7 + .03]
    // The canyon map ends at 5,500 m, so the ground darkens towards its edge.
    if (stage.field === 'crimson') { const [gx, gz] = toGround(i, j), past = smoothstep(4700, 5600, Math.max(Math.abs(gx), Math.abs(gz))); c = c.map((q, n) => mix(q, [.035, .055, .07][n], past)) }
    c.forEach((q, n) => { rgba[k * 4 + n] = clamp(q) * 255 })
    rgba[k * 4 + 3] = 255 * (1 - smoothstep(.68, 1.04, Math.hypot((i / W - .5) * 2.3, (j / H - .51) * 2.15) + (grain - .5) * .12))
  }
  writeFileSync(`${pngDir}/${stage.id}.png`, png(rgba, W, H, 4))
  const gw = W / every, gh = H / every, grey = new Uint8Array(gw * gh * 3)
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) grey.fill(Math.round(Math.max(0, h(i * every + 1, j * every + 1)) / peak * 255), (j * gw + i) * 3, (j * gw + i) * 3 + 3)
  writeFileSync(`${pngDir}/${stage.id}-height.png`, png(grey, gw, gh, 3))

  const chart: Record<string, unknown> = { up: stage.up, metresPerPixel: round(metres, 3), peak: round(peak), lift: round(lift, 2), steep: stage.steep }
  if (stage.route) {
    const line = smooth(stage.route), run = [0]
    for (let i = 1; i < line.length; i++) run.push(run[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]))
    const length = run[run.length - 1]
    chart.length = Math.round(length)
    chart.route = 'M' + line.filter((_, i) => i % 3 === 0 || i === line.length - 1).map(p => { const q = toPicture(p); return `${round(q.x)} ${round(q.y)}` }).join('L')

    if (stage.low !== undefined) {
      const n = 120, sample = Array.from({ length: n + 1 }, (_, i) => {
        const want = length * i / n, k = Math.min(line.length - 2, run.findIndex((r, q) => r <= want && (run[q + 1] ?? Infinity) >= want))
        const [a, b] = [line[k], line[k + 1]], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, side: P = [-(b[1] - a[1]) / d, (b[0] - a[0]) / d]
        const highest = (reach: number) => { let top = 0; for (let u = -reach; u <= reach; u += 40) top = Math.max(top, field(a[0] + side[0] * u, a[1] + side[1] * u)); return top }
        const walls = highest(400)
        return { far: highest(720), at: a, ground: field(a[0], a[1], 90), walls }
      })
      let flight = sample.map((_, i) => Math.max(...sample.slice(Math.max(0, i - 2), i + 3).map(s => s.ground)) + stage.low!)
      // Terrain Hugging: an example flight that is not equally low all the way.
      const example = !stage.radar
      if (stage.pop) flight = flight.map((y, i) => { const t = (i / n - stage.pop![0]) / (stage.pop![1] - stage.pop![0]); return t > 0 && t < 1 ? y + 520 * Math.sin(Math.PI * t) : y })
      for (let pass = 0; pass < 2; pass++) flight = flight.map((y, i) => Math.max(sample[i].ground + 10, ((flight[i - 1] ?? y) + 2 * y + (flight[i + 1] ?? y)) / 4))
      if (example) flight = flight.map((y, i) => Math.max(sample[i].ground + 5, y - stage.low! + Math.exp(3.1 + .7 * Math.sin(i / n * 17) + .5 * Math.sin(i / n * 41 + 1))))
      chart.profile = { far: sample.map(s => round(s.far)), ground: sample.map(s => round(s.ground)), walls: sample.map(s => round(s.walls)), flight: flight.map(y => round(y)) }
      if (antenna) {
        // The strike is the closest point to the radar; past it there is no radar left to see.
        const away = sample.map(s => { const q = toPicture(s.at); return Math.hypot(q.x - antenna.x, q.y - antenna.y) }), strike = away.indexOf(Math.min(...away))
        chart.strike = strike
        chart.seen = sample.map((s, i) => { const q = toPicture(s.at); return i <= strike && seen(q.x, q.y, flight[i]) ? 1 : 0 })
      }
    }
    if (stage.points) {
      // Points sit on the line; one that hits rock at its height is a mistake in the list above.
      chart.points = stage.points.map((point, i) => {
        const at = line.reduce((a, b) => Math.hypot(b[0] - point.at[0], b[1] - point.at[1]) < Math.hypot(a[0] - point.at[0], a[1] - point.at[1]) ? b : a)
        if (field(at[0], at[1], point.alt) >= point.alt) console.warn(`${stage.id}: point ${i + 1} is inside rock`, Math.round(field(at[0], at[1], point.alt)))
        return { ...toPicture(at), alt: point.alt, bank: point.bank }
      })
    }
  }
  if (stage.dots) chart.dots = stage.dots.map(toPicture)
  if (stage.radar) {
    // The label goes to the upper side that the route leaves free.
    const at = toPicture(stage.radar.at), route = smooth(stage.route ?? []).map(toPicture)
    const crossed = (side: number) => route.filter(p => (p.x - at.x) * side > 5 && (p.x - at.x) * side < 110 && p.y - at.y < -5 && p.y - at.y > -65).length
    chart.radar = { ...at, label: crossed(-1) <= crossed(1) ? 'left' : 'right' }
  }
  if (stage.sites) chart.sites = stage.sites.map(toPicture)
  if (stage.zone) chart.zone = { ...toPicture(stage.zone.at), r: round(stage.zone.radius / metres), radius: stage.zone.radius }
  if (stage.start) chart.start = toPicture(stage.start)
  // `from` is the compass bearing the wave comes from; the picture's angle is clockwise from its top.
  if (stage.waves) chart.waves = stage.waves.map(wave => ({ angle: (wave.from + (stage.up === 'west' ? 90 : 0)) % 360, bearing: wave.from, count: wave.count }))
  charts[stage.id] = chart
  console.log(stage.id, chart.length ?? '', stage.low !== undefined ? `max wall ${Math.max(...(chart.profile as { walls: number[] }).walls)}` : '', chart.seen ? `seen ${(chart.seen as number[]).reduce((a, b) => a + b)}/121 ${(chart.seen as number[]).join('')}` : '')
}
writeFileSync(jsonFile, JSON.stringify({ order: stages.map(stage => stage.id), charts }))
