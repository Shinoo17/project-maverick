/*
The land and water of Worldsend Falls, from the plan in example/worldsend-falls (docs/PLAN.md) and
the ground of its demo. 1 unit = 1 m, +Y up, +X east and -Z north, the map's own compass.

The map is two heightfields joined by cliffs: a plateau with the upper river, and the gorge floor and
plain 1,800 m below. `SD` is the signed distance to the cliff edge: negative on the plateau, positive
below. Edit the tables here, then run `node scripts/falls/build.mjs`.
*/
import { clamp, DEG, fbm, interp, lerp, noise2, noise3, ridged, spline, sst } from './math.mjs'

export const SIZE = 40960, HALF = SIZE / 2
export const N1 = 1024, C1 = SIZE / N1, N2 = 2048, C2 = SIZE / N2
export const WL1 = 100, LIP = 1900
const pz = a => a.map(([x, z]) => ({ x, z }))

/* ---- The two falls. `pts`: the lip, with the basin on the right hand. `ribs`: rock that splits the
   curtain, [metres along the lip, reach into the basin, width, water left 0..1]. ---- */
export const FALLS = [
  { name: 'Worldsend Falls', u0: 0, seed: 3, wob: 1, thick: 1,
    pts: pz([[-3420, 8020], [-3000, 7560], [-2480, 7330], [-1900, 7090], [-1268, 6781], [-760, 6500], [-330, 6330], [40, 5990], [330, 5660], [760, 5520], [1190, 5640], [1420, 5980], [1390, 6420], [1560, 6900], [1930, 7270], [2060, 7760], [2010, 8240], [2290, 8700], [2420, 9200], [2360, 9640], [2620, 10060]]),
    ribs: [[620, 58, 80, .38], [1510, 46, 62, .5], [3560, 64, 90, .34], [4180, 34, 46, .55], [5650, 52, 70, .42], [8300, 60, 85, .30], [9050, 40, 60, .5]], island: [6800, 105] },
  { name: 'Shadowfall', u0: 20000, seed: 11, wob: .55, thick: .62,
    pts: pz([[5390, 2900], [5290, 2560], [5120, 2300], [5160, 1980], [5110, 1700], [5168, 1375], [5330, 1130], [5350, 880], [5560, 640]]),
    ribs: [[560, 42, 50, .13], [1010, 26, 36, .35], [1830, 44, 56, .16]] },
]
for (const f of FALLS) { // the lip every ~12 m: place, normal into the basin, and distance u along it
  const S = spline(f.pts, 4), C = []
  let a = 0
  for (let i = 0; i < S.length - 1; i++) {
    const p = S[i], q = S[i + 1], l = Math.hypot(q.x - p.x, q.z - p.z)
    while (a < l) { C.push({ x: lerp(p.x, q.x, a / l), z: lerp(p.z, q.z, a / l) }); a += 12 }
    a -= l
  }
  const normals = w => C.forEach((p, i) => { const a = C[Math.max(0, i - w)], b = C[Math.min(C.length - 1, i + w)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; p.nx = -(b.z - a.z) / l; p.nz = (b.x - a.x) / l })
  normals(5)
  const moves = C.map((p, i) => {
    // The climb line stays clear, so the lip is calmer around it.
    const s = i * 12, calm = f.u0 ? .8 : 1 - .92 * Math.exp(-(((p.x + 1268) ** 2 + (p.z - 6781) ** 2) / 1.6e5)), e = sst(0, 260, Math.min(s, (C.length - 1 - i) * 12))
    let r = (58 * noise2(s / 560 + f.seed, 1.7) + 30 * noise2(s / 210 + f.seed, 8.2) + 10 * noise2(s / 90 + f.seed, 4.4)) * f.wob * calm * e
    for (const [q, k, w] of f.ribs) r -= k * Math.exp(-(((s - q) / w) ** 2))
    if (f.island) r -= 90 * Math.exp(-(((s - f.island[0]) / 210) ** 2))
    return r
  })
  C.forEach((p, i) => { p.x -= p.nx * moves[i]; p.z -= p.nz * moves[i] })
  normals(4)
  let u = 0
  C.forEach((p, i) => { if (i) u += Math.hypot(p.x - C[i - 1].x, p.z - C[i - 1].z); p.u = u; p.s = i * 12 })
  f.c = C; f.L = u
}
/** Water over the lip at crest point i, 0..1. */
export const crestFlow = (f, i) => {
  const p = f.c[clamp(i, 0, f.c.length - 1)], s = p.s, e = Math.min(p.u, f.L - p.u)
  let k = sst(0, 170, e) * f.thick * (.90 + .14 * noise2(s / 700, f.seed + 2.2))
  for (const [q, , w, v] of f.ribs) k *= 1 - (1 - v) * Math.exp(-(((s - q) / w / .8) ** 2))
  if (f.island) k *= sst(f.island[1], f.island[1] + 150, Math.abs(s - f.island[0]))
  return k
}
/** Nearest point of a lip: d positive upstream, negative in the basin; `end`: past its ends. */
export const crestAt = (f, x, z) => {
  const C = f.c, n = C.length
  let b = 0, m = 1e18
  for (let i = 0; i < n; i += 8) { const q = (C[i].x - x) ** 2 + (C[i].z - z) ** 2; if (q < m) { m = q; b = i } }
  for (let i = Math.max(0, b - 9), e = Math.min(n - 1, b + 9); i <= e; i++) { const q = (C[i].x - x) ** 2 + (C[i].z - z) ** 2; if (q < m) { m = q; b = i } }
  const p = C[b], tx = p.nz, tz = -p.nx, t = clamp((x - p.x) * tx + (z - p.z) * tz, -8, 8)
  const side = (x - p.x) * p.nx + (z - p.z) * p.nz > 0 ? -1 : 1, end = b === 0 || b === n - 1
  return { i: b, u: p.u + (end ? 0 : t), d: side * (end ? Math.sqrt(m) : Math.hypot(x - p.x - tx * t, z - p.z - tz * t)), nx: p.nx, nz: p.nz, end }
}

/* ---- Dry cliffs of the plain, and of the second basin ---- */
const CLIFF_E = pz([[2620, 10060], [3150, 10420], [3330, 11150], [3050, 11900], [3700, 12500], [4750, 12750], [5250, 13500], [5150, 14500], [6150, 15300], [7300, 15900], [7500, 17100], [8600, 18200], [8900, 19500], [9500, 21400]])
const CLIFF_W = pz([[-3420, 8020], [-3960, 8330], [-4180, 9000], [-5050, 9350], [-5650, 9900], [-7000, 9750], [-8300, 10300], [-9900, 10050], [-11600, 10900], [-13400, 10700], [-15300, 11800], [-17600, 11600], [-20000, 12700], [-23000, 12900]])
const CLIFF_B = pz([[5560, 640], [5800, 250], [6350, 130], [6700, -130], [7250, 60], [7550, 520], [8180, 760], [8330, 1350], [8020, 1900], [8120, 2550], [7560, 3050], [7330, 3700], [7000, 4300], [6300, 4500], [5700, 4250], [5480, 3500], [5390, 2900]])
/** Flat-topped mountains of the southern plain: x, z, radius x, radius z, top, turn, thin falls. */
const MESA = [[-8450, 15050, 1350, 830, 1880, .35, 2], [-5650, 14050, 1080, 760, 2060, -.3, 2], [-13100, 15900, 1750, 1150, 1640, .2, 2], [-11300, 12900, 1300, 900, 1960, 0, 1], [-16900, 14600, 1500, 1200, 1820, .5, 1], [-3050, 19150, 1200, 800, 1760, .3, 2], [800, 18450, 1500, 1050, 2010, -.2, 2], [4300, 16900, 950, 1250, 1840, .15, 1], [2950, 14250, 560, 700, 1480, .1, 1], [-3150, 12150, 560, 450, 1390, .5, 1], [-17300, 18900, 1700, 1100, 1560, .1, 1]]

/* ---- Rivers ---- */
/** Water speed: 18 m/s at the lip, slower upstream. */
export const flowV = d => Math.max(5, 18 / (1 + Math.max(0, d) / 1000))
const AX_L = spline(pz([[620, 6500], [250, 7600], [-60, 8900], [-120, 10300], [20, 11700], [-180, 13000], [-900, 14600], [-2350, 15480], [-3600, 15950], [-4700, 16400], [-5800, 17050], [-7000, 17750], [-8300, 18330], [-9600, 18750], [-11600, 18700], [-13800, 17900], [-16200, 17500], [-22500, 17300]]), 60)
const AX_E = spline(pz([[6950, 1850], [6390, 3200], [6420, 4700], [7350, 6250], [8900, 7600], [9300, 9250], [8250, 10550], [8150, 12000], [9450, 13250], [10900, 14300], [11500, 16000], [12800, 18000], [13500, 20900]]), 60)
/** The narrow gorge opens here onto the plain: the end of Route B. */
const AX_O = spline(pz([[10700, 14150], [9850, 14900], [8800, 15650], [7600, 16250], [6500, 16900]]), 60)
const hwL = z => interp(z, [6000, 8000, 9500, 11000, 13000, 14600, 15600, 20500], [800, 1350, 1300, 1050, 860, 600, 430, 400])
const hwE = z => 1080 - 480 * sst(3300, 5000, z), hwO = z => lerp(560, 1150, sst(14300, 16200, z))
const plateau = z => 1950 - 950 * sst(12700, 17700, z)
// The upper river's surface by z: the lake, three steps of rapids, the wide river, the lip.
const _zw = [-13800, -13250, -12950, -12000, -11500, -10700, -10200, -9600, -4000, 2600, 4500, 6000, 6500]
const _yw = [2222, 2218, 2148, 2143, 2062, 2058, 1990, 1985, 1955, 1945, 1940, 1906, 1900]
/** Where a step of rapids is, 0..1 (the slope of the river over 2 %). */
export const rapidStep = (x, z) => x > 2200 || z > -9600 || z < -13800 ? 0 : sst(.02, .09, Math.abs(interp(z + 60, _zw, _yw) - interp(z - 60, _zw, _yw)) / 120)
/** The east river falls evenly; only the west one has steps. */
const eastWater = z => interp(z, [-15500, -9600, -4000], [2062, 2003, 1955])
export function waterY(x, z) {
  let main = interp(z, _zw, _yw)
  if (z < -4000 && x > 600) main = lerp(main, eastWater(z), sst(600, 2600, x))
  const w = sst(3300, 4300, x) * sst(12500, 8600, x) * sst(-4300, -2800, z) * sst(5300, 4300, z)
  if (!w) return main
  const q = crestAt(FALLS[1], x, z), d = q.end ? Math.abs(q.d) : q.d
  return lerp(main, LIP + 6 * sst(0, 500, d) + 30 * sst(400, 2000, d) + 9 * sst(1800, 3200, d), w)
}
const _zb = [-4300, -2000, 0, 2000, 3600, 5000, 6600, 7700, 8250, 10150], _xw = [-2900, -3300, -3400, -3350, -3500, -4150, -4000, -3620, -3150, -3000], _xe = [3600, 4100, 4200, 3950, 3750, 3950, 3700, 3850, 3720, 2900]
const BR2 = spline(pz([[2900, -300], [3800, 600], [4600, 1350], [5200, 1850]]), 60)
const WR = spline(pz([[-1200, -3300], [-1700, -4700], [-2500, -6000], [-1750, -7350], [-2450, -8700], [-1750, -10000], [-950, -11350], [-1250, -12800], [-1200, -13900], [-2600, -14650], [-4300, -14950], [-6300, -14250], [-8700, -14950], [-11300, -14050], [-14600, -14850], [-18000, -14150], [-21500, -14600]]), 60)
const ER = spline(pz([[1800, -3300], [3700, -4700], [5600, -6900], [7100, -9200], [6900, -11300], [8700, -13200], [11300, -13500], [13900, -14700], [17200, -13900], [21500, -14900]]), 60)
/** The headwater lake: circles joined into one shore. */
const LAKE = [[-750, -14450, 820], [80, -14250, 560], [-1650, -14450, 640], [-250, -14850, 520]]

/* ---- Islands of the upper river: x, z, half length, half width, turn, height ---- */
const ISL = [[-1900, 5000, 240, 80, 8, 28], [-200, 5300, 230, 80, 0, 26], [1500, 4560, 250, 85, -6, 28], [2700, 5300, 240, 80, -12, 28], [4000, 1750, 190, 70, -55, 24],
  [-2980, 3650, 500, 180, 4, 70], [-800, 3700, 450, 170, -8, 60], [-2650, 350, 600, 210, 2, 95], [-2600, -1450, 640, 200, -3, 105], [-2280, -3150, 420, 170, 10, 100], [-650, -1950, 420, 170, 45, 80], [1500, -2620, 600, 210, 80, 95], [3700, -900, 520, 190, -40, 90], [2150, -50, 330, 130, -25, 70], [3000, 1750, 430, 170, -45, 75], [1500, 3500, 480, 180, 10, 60]]
{ const f = FALLS[0], p = f.c[Math.round(f.island[0] / 12)]; ISL.push([p.x - p.nx * 300, p.z - p.nz * 300, 430, 165, Math.atan2(p.nx, -p.nz) / DEG, 46]) } // splits the curtain, forest to the edge
/** The roundabout island in mid-river: radius by compass bearing from its centre, every 20 degrees. */
export const ISLAND = { x: 600, z: 950, radius: [1580, 1400, 1230, 1160, 1300, 1150, 1060, 1200, 1450, 1540, 1330, 1130, 1060, 1230, 1130, 1080, 1250, 1500].map(r => r * 1.14) }
/** Share of the way from its centre to its shore; over 1 in the water. */
function islandAt(x, z) {
  const dx = x - ISLAND.x, dz = z - ISLAND.z, far = Math.hypot(dx, dz)
  if (far > 2300) return 9
  const a = ((Math.atan2(dx, -dz) / DEG + 360) % 360) / 20, i = Math.floor(a), t = a - i, s = t * t * (3 - 2 * t), R = ISLAND.radius
  const r = lerp(R[i % 18], R[(i + 1) % 18], s) + 95 * noise2(x / 520 + 3, z / 520) + 42 * noise2(x / 190, z / 190 + 6)
  return far / r
}
function islandHeight(x, z, q) {
  if (q >= 1) return -1
  const in01 = 1 - q, west = sst(-250, -1000, x - ISLAND.x) * sst(1500, 500, z), south = sst(1400, 2350, z)
  // A west cliff 150 to 250 m high, a forested slope to the east, a low sandy tail to the south.
  const slope = 300 * Math.pow(sst(0, .75, in01), 1.15), cliff = 205 * sst(.015, .12, in01) + 105 * sst(.1, .7, in01)
  let h = 3 * sst(0, .03, in01) + lerp(slope, cliff, west) * (.86 + .26 * noise2(x / 640, z / 640)) * lerp(1, .22, south)
  h += 34 * ridged(x / 620 + 5, z / 620, 4) * sst(.08, .4, in01) * (1 - .8 * south)
  return h
}

/* ---- Mountains, valley spurs and the gorge's shoulders: x, z, half length, half width, turn, height ---- */
const MOUNTAINS = [[700, -7200, 3000, 1500, 8, 900], [-3500, -16700, 2100, 1500, 20, 1450], [1500, -16500, 2000, 1450, -15, 1280]]
const FAR_PEAKS = [[-9500, -17600, 3200, 1700, 80, 900], [8200, -17400, 3400, 1700, -75, 1000], [14800, -17900, 3000, 1600, 90, 760], [-16200, -17800, 3000, 1600, 85, 820], [12200, -7300, 2600, 1500, 15, 700], [-9200, -8800, 3000, 1500, -12, 640], [-14600, -2600, 2700, 1600, 25, 520], [15200, 1500, 2600, 1500, -20, 560]]
const SPURS = [[-3300, -4950, 420, 900, 0, 330], [-950, -6050, 380, 900, 0, 300], [-3300, -7300, 400, 950, 0, 360], [-900, -8650, 380, 900, 0, 340], [-3150, -10050, 420, 900, 0, 320]]
const SHOULDERS = [[8760, 7430, 330, 700, 60, 320], [7950, 11750, 330, 650, -10, 260], [9420, 12930, 330, 700, 40, 430]]
const bump = (list, x, z) => {
  let h = 0
  for (const [cx, cz, a, b, rot, H] of list) {
    const dx = x - cx, dz = z - cz, reach = 2.6 * Math.max(a, b)
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue
    const c = Math.cos(rot * DEG), s = Math.sin(rot * DEG), u = (-dx * s + dz * c) / a, w = (dx * c + dz * s) / b
    h = Math.max(h, H * Math.exp(-1.1 * (u * u + w * w)))
  }
  return h
}
/** The land north of the lake climbs over a saddle and falls to the map's north edge. */
const saddleAt = z => interp(z, [-20900, -18600, -17300, -16500, -15300, -14300], [900, 1050, 1950, 2560, 2430, 2235])

const saddle = (x, z) => {
  // The crest wanders, except where Route C crosses it.
  const loose = sst(1200, 4200, Math.abs(x + 700)), s = z + loose * (950 * noise2(x / 4200 + 3, 2.2) + 420 * noise2(x / 1500, z / 2600))
  return (saddleAt(s - 260) + saddleAt(s) + saddleAt(s + 260)) / 3 + (.25 + .75 * loose) * (330 * ridged(x / 2700 + 8, z / 2700, 6) - 130)
}
const smax = (a, b, k) => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.max(a, b) + h * h * k * .25 }

/** Reads a grid of n × n cells of `c` metres, mirrored past the map's edge. */
export const sampler = (A, n, c) => (x, z) => {
  let u = (x + HALF) / c - .5, v = (z + HALF) / c - .5
  const m = n * 2, mir = q => { q = ((q % m) + m) % m; return q >= n ? m - 1 - q : q }
  const i = Math.floor(u), j = Math.floor(v)
  u -= i; v -= j
  const a = mir(i), b = mir(i + 1), e = mir(j) * n, f = mir(j + 1) * n
  return lerp(lerp(A[e + a], A[e + b], u), lerp(A[f + a], A[f + b], u), v)
}
const centre1 = i => (i + .5) * C1 - HALF, centre2 = i => (i + .5) * C2 - HALF

export function buildWorld(log = () => {}) {
  const cells = N1 * N1
  const stamp = (A, line, halfWidth, ext) => {
    for (const p of line) {
      const h = halfWidth(p.z), R = h + ext
      const i0 = Math.max(0, (p.x - R + HALF) / C1 | 0), i1 = Math.min(N1 - 1, (p.x + R + HALF) / C1 | 0), j0 = Math.max(0, (p.z - R + HALF) / C1 | 0), j1 = Math.min(N1 - 1, (p.z + R + HALF) / C1 | 0)
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = Math.hypot(centre1(i) - p.x, centre1(j) - p.z) - h; if (d < A[j * N1 + i]) A[j * N1 + i] = d }
    }
  }

  /* ---- Cliff lines. F: positive in the gorge. LOW: the plain rather than the narrow gorge, 0..1 ---- */
  log('cliffs')
  const F = new Float32Array(cells).fill(1500), LOW = new Float32Array(cells)
  stamp(F, AX_E, hwE, 1500)
  const gorge = F.slice()
  stamp(F, AX_O, hwO, 1500)
  for (let o = 0; o < cells; o++) if (F[o] < 220 && F[o] < gorge[o] - 1) {
    const x = centre1(o % N1), z = centre1(o / N1 | 0)
    LOW[o] = sst(700, 1900, (10500 - x) * .72 + (z - 14150) * .69)
  }
  const outlines = [[...FALLS[0].c, ...spline(CLIFF_E, 60).slice(1), { x: -23000, z: 23000 }, ...spline(CLIFF_W, 60).slice(1).reverse()], [...FALLS[1].c, ...spline(CLIFF_B, 60).slice(1, -1)]]
  outlines.forEach((L, k) => {
    const D = new Float32Array(cells).fill(1500), n = L.length
    for (let i = 0; i < n; i++) {
      const a = L[i], b = L[(i + 1) % n], ex = b.x - a.x, ez = b.z - a.z, ll = ex * ex + ez * ez + 1e-9, R = 1500
      if (Math.min(a.z, b.z) > HALF + 300) continue
      const i0 = Math.max(0, (Math.min(a.x, b.x) - R + HALF) / C1 | 0), i1 = Math.min(N1 - 1, (Math.max(a.x, b.x) + R + HALF) / C1 | 0), j0 = Math.max(0, (Math.min(a.z, b.z) - R + HALF) / C1 | 0), j1 = Math.min(N1 - 1, (Math.max(a.z, b.z) + R + HALF) / C1 | 0)
      for (let j = j0; j <= j1; j++) for (let q = i0; q <= i1; q++) {
        const x = centre1(q) - a.x, z = centre1(j) - a.z, t = clamp((x * ex + z * ez) / ll), d = Math.hypot(x - ex * t, z - ez * t)
        if (d < D[j * N1 + q]) D[j * N1 + q] = d
      }
    }
    for (let j = 0; j < N1; j++) {
      const z = centre1(j), X = []
      for (let i = 0; i < n; i++) { const a = L[i], b = L[(i + 1) % n]; if ((a.z > z) !== (b.z > z)) X.push(a.x + (b.x - a.x) * (z - a.z) / (b.z - a.z)) }
      X.sort((a, b) => a - b)
      for (let m = 0; m + 1 < X.length; m += 2) for (let q = Math.max(0, Math.ceil((X[m] + HALF) / C1 - .5)); q <= Math.min(N1 - 1, Math.floor((X[m + 1] + HALF) / C1 - .5)); q++) { D[j * N1 + q] *= -1; if (!k) LOW[j * N1 + q] = 1 }
    }
    for (let o = 0; o < cells; o++) { if (!k && LOW[o] === 0 && D[o] < 220 && D[o] < F[o]) LOW[o] = 1; F[o] = Math.min(F[o], D[o]) }
  })
  const MID = new Uint8Array(cells), DA = new Float32Array(cells), DB = new Float32Array(cells)
  for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) {
    const o = j * N1 + i, x = centre1(i), z = centre1(j), a = crestAt(FALLS[0], x, z), b = crestAt(FALLS[1], x, z), cd = Math.min(Math.abs(a.d), Math.abs(b.d))
    let d = F[o]
    DA[o] = Math.min(9000, Math.abs(a.d)); DB[o] = Math.min(9000, Math.abs(b.d))
    if (d < 1400 && d > -1499) {
      const c = sst(50, 620, cd), big = LOW[o] * sst(500, 2400, cd)
      d += c * (105 * noise2(x / 1150 + 7, z / 1150) + 60 * noise2(x / 430, z / 430 + 4) + 26 * noise2(x / 170 + 2, z / 170)) + big * 230 * noise2(x / 1900 + 1, z / 1900)
    }
    for (let k = 0; k < MESA.length; k++) {
      const M = MESA[k], dx = x - M[0], dz = z - M[1], R = Math.min(M[2], M[3])
      if (dx * dx + dz * dz > (Math.max(M[2], M[3]) + 1700) ** 2) continue
      const c = Math.cos(M[5]), s = Math.sin(M[5]), u = (dx * c + dz * s) / M[2], v = (dz * c - dx * s) / M[3]
      const e = (Math.pow(Math.abs(u) ** 2.5 + Math.abs(v) ** 2.5, .4) - 1) * R + R * .34 * noise2(x / R / 1.05 + k * 9, z / R / 1.05) + 95 * noise2(x / 420 + k, z / 420) + 34 * noise2(x / 150, z / 150 + k)
      if (e < 520) MID[o] = k + 1
      d = Math.max(d, -e)
    }
    F[o] = -d
  }

  /* ---- The edges as loops (marching squares) ---- */
  const link = new Map(), pt = new Map()
  const H = (i, j) => { const k = 'h' + i + ',' + j; if (!pt.has(k)) { const a = F[j * N1 + i], b = F[j * N1 + i + 1]; pt.set(k, [(i + .5 + a / (a - b)) * C1 - HALF, centre1(j)]) } return k }
  const V = (i, j) => { const k = 'v' + i + ',' + j; if (!pt.has(k)) { const a = F[j * N1 + i], b = F[(j + 1) * N1 + i]; pt.set(k, [centre1(i), (j + .5 + a / (a - b)) * C1 - HALF]) } return k }
  const IN = o => F[o] < 0
  for (let j = 0; j < N1 - 1; j++) for (let i = 0; i < N1 - 1; i++) {
    const o = j * N1 + i, c = (IN(o) ? 1 : 0) | (IN(o + 1) ? 2 : 0) | (IN(o + N1 + 1) ? 4 : 0) | (IN(o + N1) ? 8 : 0)
    if (!c || c === 15) continue
    const T = () => H(i, j), B = () => H(i, j + 1), L = () => V(i, j), R = () => V(i + 1, j), add = (a, b) => link.set(a, b)
    ;({ 1: () => add(T(), L()), 2: () => add(R(), T()), 3: () => add(R(), L()), 4: () => add(B(), R()), 5: () => { add(T(), L()); add(B(), R()) }, 6: () => add(B(), T()), 7: () => add(B(), L()), 8: () => add(L(), B()), 9: () => add(T(), B()), 10: () => { add(R(), T()); add(L(), B()) }, 11: () => add(R(), B()), 12: () => add(L(), R()), 13: () => add(T(), R()), 14: () => add(L(), T()) })[c]()
  }
  const loops = [], ends = new Set(link.values()), heads = [...link.keys()].filter(k => !ends.has(k))
  while (link.size) {
    const s = heads.length ? heads.pop() : link.keys().next().value, L = []
    let k = s
    while (link.has(k)) { L.push(pt.get(k)); const n = link.get(k); link.delete(k); k = n }
    if (k !== s) { L.push(pt.get(k)); L.open = true }
    if (L.length > 24) loops.push(L)
  }

  /* ---- Exact signed distance to those loops ---- */
  log('distance')
  const SD = new Float32Array(cells).fill(1e9), near = new Int32Array(cells).fill(-1), seg = []
  for (const L of loops) for (let i = 0; i < L.length - (L.open ? 1 : 0); i++) { const a = L[i], b = L[(i + 1) % L.length]; seg.push(a[0], a[1], b[0], b[1]) }
  const toSegment = (k, x, z) => { const ax = seg[k], az = seg[k + 1], bx = seg[k + 2] - ax, bz = seg[k + 3] - az, t = clamp(((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz + 1e-9)); return Math.hypot(x - ax - bx * t, z - az - bz * t) }
  const attempt = (i, j, k) => { if (k < 0 || i < 0 || j < 0 || i >= N1 || j >= N1) return; const o = j * N1 + i, d = toSegment(k, centre1(i), centre1(j)); if (d < SD[o]) { SD[o] = d; near[o] = k } }
  for (let k = 0; k < seg.length; k += 4) { const i = Math.floor((seg[k] + HALF) / C1 - .5), j = Math.floor((seg[k + 1] + HALF) / C1 - .5); for (let b = -1; b < 3; b++) for (let a = -1; a < 3; a++) attempt(i + a, j + b, k) }
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < N1; j++) {
      for (let i = 0; i < N1; i++) { const o = j * N1 + i; if (i) attempt(i, j, near[o - 1]); if (j) { attempt(i, j, near[o - N1]); if (i) attempt(i, j, near[o - N1 - 1]); if (i < N1 - 1) attempt(i, j, near[o - N1 + 1]) } }
      for (let i = N1 - 2; i >= 0; i--) attempt(i, j, near[j * N1 + i + 1])
    }
    for (let j = N1 - 1; j >= 0; j--) {
      for (let i = N1 - 1; i >= 0; i--) { const o = j * N1 + i; if (i < N1 - 1) attempt(i, j, near[o + 1]); if (j < N1 - 1) { attempt(i, j, near[o + N1]); if (i) attempt(i, j, near[o + N1 - 1]); if (i < N1 - 1) attempt(i, j, near[o + N1 + 1]) } }
      for (let i = 1; i < N1; i++) attempt(i, j, near[j * N1 + i - 1])
    }
  }
  for (let o = 0; o < cells; o++) if (IN(o)) { SD[o] = -SD[o]; DA[o] *= -1; DB[o] *= -1 }
  const sdf = sampler(SD, N1, C1)

  /* ---- The gorge floor and the plain. WG: ground over the lower water, negative under it ---- */
  log('low ground')
  const WG = new Float32Array(cells), LW = new Float32Array(cells).fill(3000)
  stamp(LW, AX_L, hwL, 3000)
  // Where a curtain lands, 0..1. Blurred: its edges are straight lines out from the lip.
  let washed = new Float32Array(cells)
  for (let o = 0; o < cells; o++) {
    const cd = Math.min(Math.abs(DA[o]), Math.abs(DB[o]) + LOW[o] * 9e3)
    if (SD[o] < -400 || cd > 1500) continue
    const f = FALLS[LOW[o] > .5 ? 0 : 1], q = crestAt(f, centre1(o % N1), centre1(o / N1 | 0))
    washed[o] = q.end ? 0 : sst(1500, 900, cd) * Math.min(sst(.02, .3, crestFlow(f, q.i)), sst(0, 160 + cd * .9, Math.min(q.u, f.L - q.u)))
  }
  for (let k = 0; k < 6; k++) { const B = washed.slice(); for (let o = N1 + 1; o < cells - N1 - 1; o++) B[o] = (washed[o] * 2 + washed[o - 1] + washed[o + 1] + washed[o - N1] + washed[o + N1]) / 6; washed = B }
  for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) {
    const o = j * N1 + i, x = centre1(i), z = centre1(j), d = SD[o]
    let h = -30
    if (d > -200) {
      const e = Math.max(0, d), rg = 1 - Math.abs(noise2(x / 460 + 31, z / 460)), n = noise2(x / 170, z / 170), plain = LOW[o], cd = Math.min(Math.abs(DA[o]), Math.abs(DB[o]) + (plain ? 9e3 : 0))
      const wet = washed[o]
      // Boulders the falls have piled at their foot.
      const heap = 175 * Math.exp(-e / 100) * sst(-.25, .55, noise2(x / 330 + 6, z / 330)) * (.4 + rg * .7) + 12 * n * Math.exp(-e / 200)
      let low = 0, narrow = 0
      if (plain > 0) { // a winding river with sand bars, lowland forest, and fallen rock under the cliffs
        const kr = .42 + .58 * sst(15200, 12600, z)
        let w = LW[o] + kr * 290 * noise2(x / 1650 + 3, z / 1650) + kr * 130 * noise2(x / 560, z / 560 + 8) + 45 * noise2(x / 180 + 5, z / 180)
        w = Math.min(w, cd - 560 + 330 * noise2(x / 700 + 11, z / 700))
        w += 700 * sst(.45, .9, kr) * sst(.22, .50, noise2(x / 640 + 9.4, z / 980 + 2) + .25 * noise2(x / 210, z / 260)) * sst(700, 1300, cd) * sst(9000, 10200, z) * sst(120, -160, w)
        const base = w < 0 ? Math.max(w * .12, -30) : Math.min(w * .1, 12) + (26 + 120 * Math.max(0, fbm(x / 1500 + 4, z / 1500, 4) + .18) + 70 * sst(.0, .5, noise2(x / 2100 + 8, z / 2100))) * sst(60, 1100, w) + 5 * noise2(x / 95, z / 95) * sst(30, 200, w)
        low = base + (1 - wet) * (440 * Math.exp(-e / 255) * (.5 + .55 * rg + .16 * n) + 80 * Math.exp(-e / 700) - 14 * sst(900, 300, e)) + wet * heap
      }
      if (plain < 1) {
        narrow = lerp(400 * Math.exp(-e / 215) * (.55 + .5 * rg + .16 * n) + 80 * Math.exp(-e / 620) - 98 + 16 * n + 60 * noise2(x / 520, z / 520) * sst(200, 600, e), heap - 34, wet)
        const shoulder = bump(SHOULDERS, x, z)
        // Rock shoulders the route hops over; the river keeps a way around their feet.
        if (shoulder > 4) narrow = Math.max(narrow, shoulder * (.86 + .24 * ridged(x / 420, z / 420, 4)) - 40)
      }
      h = lerp(narrow, low, plain)
    }
    WG[o] = clamp(h, -30, 2000)
  }

  /* ---- The plateau and the upper river. WT: ground over its water level, negative under it ---- */
  log('plateau')
  const RD = new Float32Array(cells).fill(2500), LK = new Float32Array(cells).fill(2500)
  stamp(RD, BR2, () => 900, 2500); stamp(RD, WR, z => 420 + 480 * sst(-5600, -3600, z), 2500); stamp(RD, ER, z => 1500 - 620 * sst(-4600, -8600, z), 2500)
  for (const [x, z, r] of LAKE) stamp(LK, [{ x, z }], () => r, 2500)
  for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) {
    const o = j * N1 + i, x = centre1(i), z = centre1(j)
    RD[o] = Math.min(RD[o], LK[o], Math.max(interp(z, _zb, _xw) - x, x - interp(z, _zb, _xe), z - 10150, -4300 - z))
  }
  const riverRaw = sampler(RD, N1, C1), daAt = sampler(DA, N1, C1), dbAt = sampler(DB, N1, C1)
  const awayFromLip = (x, z) => sst(150, 700, Math.min(Math.abs(daAt(x, z)), Math.abs(dbAt(x, z))))
  const riverD = (x, z) => {
    const d = riverRaw(x, z)
    if (d > 900 || d < -900) return d
    return d + sst(900, 450, Math.abs(d)) * (.2 + .8 * awayFromLip(x, z)) * (110 * noise2(x / 1050, z / 1050 + 5) + 62 * noise2(x / 380 + 9, z / 380) + 24 * noise2(x / 130, z / 130 + 2))
  }
  const smallIslands = (x, z) => {
    let m = 0
    for (const [cx, cz, a, b, rot, h] of ISL) {
      const dx = x - cx, dz = z - cz
      if (dx * dx + dz * dz > a * a * 2) continue
      const c = Math.cos(rot * DEG), s = Math.sin(rot * DEG), u = (-dx * s + dz * c) / a, w = (dx * c + dz * s) / b
      const q = u * u + w * w + (h > 50 ? .5 : .34) * noise2(x / (h > 50 ? 190 : 70), z / (h > 50 ? 190 : 70)) + .2 * noise2(x / 28, z / 28) * (h > 50 ? .5 : 1)
      if (q < 1) m = Math.max(m, h * Math.sqrt(1 - q) * (.8 + .4 * noise2(x / (h > 50 ? 130 : 45) + 3, z / (h > 50 ? 130 : 45))))
    }
    return m
  }
  const T = new Float32Array(N2 * N2), WT = new Float32Array(N2 * N2)
  for (let j = 0; j < N2; j++) {
    const z = centre2(j)
    for (let i = 0; i < N2; i++) {
      const o = j * N2 + i, x = centre2(i), low = (j >> 1) * N1 + (i >> 1), sd = SD[low], mid = MID[low]
      if (sd > 260) { T[o] = 1000; WT[o] = 40; continue }
      if (mid) {
        const b = fbm(x / 620 + mid * 3, z / 620, 4), e = sst(0, 240, -sd)
        T[o] = MESA[mid - 1][4] + 40 * noise2(x / 1500, z / 1500 + mid) + e * (70 * b + 78 * sst(.05, .13, b) + 88 * sst(.19, .26, b) + 60 * sst(.31, .36, b)) + 7 * noise2(x / 70, z / 70)
        WT[o] = 60; continue
      }
      const wy = lerp(waterY(x, z), plateau(z) - 14, sst(10150, 10900, z)), d = riverD(x, z), spur = bump(SPURS, x, z) * sst(-4100, -4500, z)
      let rel
      if (d < 0) {
        // Shallow over the steps, so the rapids break; deep in the lake.
        const step = rapidStep(x, z), lake = LK[low] < 200 ? sst(200, -200, LK[low]) : 0
        rel = Math.max(d * .16, lerp(-30, -6, step) - 40 * lake)
        const q = Math.max(smallIslands(x, z), islandHeight(x, z, islandAt(x, z)))
        if (q > 0) rel = Math.max(rel, q)
        else { const s = islandAt(x, z); if (s < 1.25) rel = Math.max(rel, -(s - 1) * 150) }
      } else {
        const rid = .62 + .38 * noise2(x / 1500 + 3, z / 1900) + .22 * noise2(x / 520, z / 620), away = sst(60, 1500, d)
        const north = sst(-13700, -14900, z), bank = Math.min(d * .3, 14)
        const mountain = bump(MOUNTAINS, x, z) + bump(FAR_PEAKS, x, z) * sst(300, 2600, d)
        const relief = ridged(x / 2300 + 2, z / 2300, 6)
        const hill = (190 + 260 * sst(-3500, -6000, z)) * away * Math.max(.12, rid) + 420 * sst(1500, 9000, Math.hypot(x, z) - 6500) * Math.max(0, fbm(x / 4200 + 5, z / 4200, 4) + .12)
          + 330 * sst(1700, 5200, d) * (ridged(x / 4300 + 9, z / 4300, 6) - .3)
        const up = wy + bank + lerp(hill, sst(0, 1300, d) * Math.max(-1000, saddle(x, z) - wy), north) + mountain * sst(40, 900, d) * (.50 + .92 * relief)
        const flat = plateau(z) + 26 * noise2(x / 900, z / 900) + 40 * sst(300, 2400, -sd) * (1 + noise2(x / 1700, z / 1700)), k = sst(8200, 10400, z)
        rel = lerp(up, Math.max(flat, wy + bank), k) - wy + 9 * noise2(x / 150, z / 150) * sst(20, 200, d) + 4 * noise2(x / 55, z / 55) * sst(10, 60, d)
        // Dry land north of the saddle lies below the lake's level; it is no water.
        if (rel < 3 && d > 120) { T[o] = wy + rel; WT[o] = 60; continue }
      }
      // Spurs that step into the valley from both sides: the slalom of Route C.
      if (spur > 12) rel = smax(rel, spur * (.82 + .34 * ridged(x / 520, z / 520, 4)) - 25, 70)
      WT[o] = rel; T[o] = wy + Math.max(rel, 0)
    }
  }
  const ground = (x, z) => WL1 + Math.max(sampler(WG, N1, C1)(x, z), 0), top = sampler(T, N2, C2), topW = sampler(WT, N2, C2)

  /* ---- Current: a potential solved over the whole river, so the water runs around every island and
     finds both falls by itself. KD: 0 land, 1 water, 2 over the lip, 3 spring ---- */
  log('current')
  const W0 = { x: -20480, z: -15800, c: 40, w: 1024, h: 653 }, nw = W0.w, nh = W0.h, nn = nw * nh
  const PH = new Float32Array(nn), KD = new Uint8Array(nn), CD = new Float32Array(nn), CX = new Float32Array(nn), CZ = new Float32Array(nn), CE = new Float32Array(nn), wet = []
  for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) {
    const o = j * nw + i, x = W0.x + (i + .5) * 40, z = W0.z + (j + .5) * 40, q = FALLS.map(f => crestAt(f, x, z)), k = Math.abs(q[0].d) < Math.abs(q[1].d) ? 0 : 1, c = q[k]
    const over = !c.end && c.d < 0 && c.d > -400 && crestFlow(FALLS[k], c.i) > .04
    CD[o] = c.d; CX[o] = c.nx; CZ[o] = c.nz; CE[o] = c.end ? 0 : 1
    KD[o] = over ? 2 : sdf(x, z) > 0 ? 0 : topW(x, z) < -1 ? (i < 2 || i > nw - 3 ? 3 : 1) : 0
    // A start close to the answer: from both springs at the sides down to the lips.
    PH[o] = KD[o] === 2 ? 0 : KD[o] === 3 ? 1 : clamp(.35 * (6000 - z) / 20000 + .6 * Math.abs(x) / 20000, 0, 1)
    if (KD[o] === 1 && j > 0 && j < nh - 1) wet.push(o)
  }
  const reds = [[], []]
  for (const o of wet) reds[((o % nw) + (o / nw | 0)) & 1].push(o)
  for (let it = 0; it < 6000; it++) for (const cellsOf of reds) for (const o of cellsOf) {
    let s = 0, n = 0
    if (KD[o - 1]) { s += PH[o - 1]; n++ } if (KD[o + 1]) { s += PH[o + 1]; n++ } if (KD[o - nw]) { s += PH[o - nw]; n++ } if (KD[o + nw]) { s += PH[o + nw]; n++ }
    if (n) PH[o] += 1.985 * (s / n - PH[o])
  }
  const FX = new Float32Array(nn), FZ = new Float32Array(nn)
  for (const o of wet) {
    const g = (a, b) => (KD[a] ? PH[a] : PH[o]) - (KD[b] ? PH[b] : PH[o]), x = g(o - 1, o + 1), z = g(o - nw, o + nw), l = Math.hypot(x, z) || 1
    FX[o] = x / l; FZ[o] = z / l
  }
  const spread = (A, n, ok) => { for (let k = 0; k < n; k++) { const add = []; for (let j = 1; j < nh - 1; j++) for (let i = 1; i < nw - 1; i++) { const o = j * nw + i; if (ok[o]) continue; let c = 0; const s = A.map(() => 0); for (const q of [o - 1, o + 1, o - nw, o + nw]) if (ok[q]) { c++; A.forEach((a, m) => s[m] += a[q]) } if (c) add.push([o, s.map(v => v / c)]) } for (const [o, s] of add) { ok[o] = 1; A.forEach((a, m) => a[o] = s[m]) } } }
  {
    const ok = KD.map(k => k === 1 ? 1 : 0)
    spread([FX, FZ], 6, ok)
    for (let k = 0; k < 3; k++) for (const A of [FX, FZ]) { const B = A.slice(); for (let o = nw; o < nn - nw; o++) A[o] = (2 * B[o] + B[o - 1] + B[o + 1] + B[o - nw] + B[o + nw]) / 6 }
    for (let o = 0; o < nn; o++) if (!ok[o]) FZ[o] = 1
  }
  const wAt = (A, x, z) => { const u = clamp((x - W0.x) / 40 - .5, 0, nw - 1.001), v = clamp((z - W0.z) / 40 - .5, 0, nh - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * nw + i; return (A[o] * (1 - a) + A[o + 1] * a) * (1 - b) + (A[o + nw] * (1 - a) + A[o + nw + 1] * a) * b }
  const dirAt = (x, z, out) => {
    let fx = wAt(FX, x, z), fz = wAt(FZ, x, z)
    const nx = wAt(CX, x, z), nz = wAt(CZ, x, z), d = wAt(CD, x, z), k = sst(330, 60, d) * sst(.2, .8, wAt(CE, x, z)), n = Math.hypot(nx, nz) || 1
    let l = Math.hypot(fx, fz) || 1
    fx = lerp(fx / l, nx / n, k); fz = lerp(fz / l, nz / n, k); l = Math.hypot(fx, fz) || 1; out[0] = fx / l; out[1] = fz / l
    return d
  }
  // Follow the current: this water goes over the lip at u, in -T seconds.
  const UU = new Float32Array(nn), TT = new Float32Array(nn).fill(-420), WK = new Float32Array(nn), q = [0, 0], q2 = [0, 0]
  for (const o of wet) {
    if (CD[o] > 2700) continue
    let x = W0.x + (o % nw + .5) * 40, z = W0.z + ((o / nw | 0) + .5) * 40, t = 0
    for (let n = 0; n < 170; n++) { const d = dirAt(x, z, q); if (d <= 0) break; const h = Math.min(35, Math.max(d, 3)); dirAt(x + q[0] * h * .5, z + q[1] * h * .5, q2); x += q2[0] * h; z += q2[1] * h; t += h / flowV(d - h * .5); if (t > 330) break }
    const Q = FALLS.map(f => crestAt(f, x, z)), m = Math.abs(Q[0].d) < Math.abs(Q[1].d) ? 0 : 1
    if (Q[m].d < 40) { UU[o] = FALLS[m].u0 + Q[m].u - FALLS[m].L / 2; TT[o] = -t }
  }
  /* Rocks in the rapids: of both falls, and of the three steps. */
  log('rapids')
  const RAP = [], cellOf = (x, z) => ((z - W0.z) / 40 | 0) * nw + ((x - W0.x) / 40 | 0)
  {
    let s = 4711
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
    for (let k = 0; k < 2600 && RAP.length < 150; k++) {
      const x = -3900 + 9300 * rnd(), z = -200 + 10000 * rnd(), o = cellOf(x, z)
      if (KD[o] !== 1 || TT[o] > -42 || TT[o] < -215 || topW(x, z) < -29.5 && rnd() < .35 || noise2(x / 700 + 4, z / 700) < -.05) continue
      RAP.push({ x, z, r: 8 + 20 * rnd() ** 2, a: rnd() * 6.28 })
    }
    for (let k = 0, n = 0; k < 6000 && n < 130; k++) {
      const x = -2900 + 3100 * rnd(), z = -13500 + 3500 * rnd(), o = cellOf(x, z)
      if (KD[o] !== 1 || rnd() > rapidStep(x, z) + .06) continue
      RAP.push({ x, z, r: 6 + 17 * rnd() ** 2, a: rnd() * 6.28 }); n++
    }
  }
  /* Foam behind rocks and islands: is there one a little upstream? */
  const rockIn = new Map(RAP.map(p => [cellOf(p.x, p.z), p.r / 26]))
  for (const o of wet) {
    const x0 = W0.x + (o % nw + .5) * 40, z0 = W0.z + ((o / nw | 0) + .5) * 40
    let x = x0, z = z0, w = 0
    for (let n = 0; n < 13; n++) {
      const p = cellOf(x, z)
      if (p < 0 || p >= nn) break
      const hit = KD[p] === 0 && (smallIslands(x, z) > 0 || islandAt(x, z) < 1 || spurAt(x, z)) ? 1 : rockIn.get(p) || 0
      if (hit) { w = Math.max(w, hit * (1 - n / 13)); if (hit === 1) break }
      x -= wAt(FX, x, z) * 36; z -= wAt(FZ, x, z) * 36
    }
    WK[o] = Math.max(w, .95 * rapidStep(x0, z0))
  }
  { const ok = KD.map((k, o) => k === 1 && TT[o] > -400 ? 1 : 0); spread([UU, TT], 5, ok) }

  /* ---- One sheet of water per falls: the last ~600 m of river, the rounded lip and the curtain.
     Columns follow the real stream lines and rows are spaced by travel time, so no seam shows ---- */
  log('sheets')
  const T_IN = -41, sheets = FALLS.map(f => {
    const nc = f.c.length, up = 26, prof = [] // [out from the lip, y under it, T, slope]
    {
      let x = -40, y = 0, t = -(40 + .8) / 18, v = 17.3, s = 0, since = 0
      const bend = 82 * DEG
      prof.push([x, y, t, 0])
      while (y > -(LIP - WL1) - 30) {
        const ph = s < 80 * bend ? s / 80 : bend + (89.5 * DEG - bend) * sst(0, 260, s - 80 * bend)
        x += Math.cos(ph); y -= Math.sin(ph); v += (9.81 * Math.sin(ph) - 9.81 * (v / 58) ** 2) / v; t += 1 / v; s++; since++
        if (since >= (s < 115 ? 9 : s < 420 ? 18 : 29)) { since = 0; prof.push([x, y, t, ph]) }
      }
    }
    const rows = up + prof.length, pos = new Float32Array(nc * rows * 3), wu = new Float32Array(nc * rows * 4), dir = new Float32Array(nc * rows * 3), d2 = [0, 0], d3 = [0, 0]
    for (let c = 0; c < nc; c++) {
      const p = f.c[c], sx = -p.nx, sz = -p.nz, u = f.u0 + p.u - f.L / 2, fl = crestFlow(f, c), sink = -18 * sst(.10, .01, fl), first = c * rows + up, y0 = waterY(p.x + sx * 40, p.z + sz * 40)
      prof.forEach(([x, y, t, ph], k) => { const q = first + k; pos.set([p.x - sx * x, y0 + y + sink, p.z - sz * x], q * 3); wu.set([u, t, -y, fl], q * 4); dir.set([-sx, -sz, ph], q * 3) })
      let x = p.x + sx * 40, z = p.z + sz * 40, t = prof[0][2]
      const t0 = t
      for (let k = up - 1; k >= 0; k--) { // back upstream
        const want = t0 + (T_IN - t0) * ((up - k) / up) ** 1.25
        while (t > want) { const d = dirAt(x, z, d2), v = flowV(d), h = Math.min(12, (t - want) * v + .01); dirAt(x - d2[0] * h * .5, z - d2[1] * h * .5, d3); x -= d3[0] * h; z -= d3[1] * h; t -= h / flowV(d + h * .5) }
        const q = c * rows + k
        dirAt(x, z, d2); pos.set([x, waterY(x, z) + sink, z], q * 3); wu.set([u, t, 0, fl], q * 4); dir.set([d2[0], d2[1], 0], q * 3)
      }
    }
    return { nc, rows, up, pos, wu, dir }
  })
  /* Rocks where the curtain splits. */
  const LIPROCK = []
  {
    let s = 99
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
    for (const f of FALLS) {
      const S = f.ribs.map(q => [q[0], q[2], f.u0 ? 7 : 5])
      if (f.island) for (const k of [-1, 1]) S.push([f.island[0] + k * (f.island[1] + 60), 60, 9])
      for (const [s0, w, n] of S) for (let k = 0; k < n; k++) { const p = f.c[clamp(Math.round((s0 + (rnd() - .5) * w * 1.6) / 12), 0, f.c.length - 1)], r = 4 + rnd() * 52; LIPROCK.push({ x: p.x - p.nx * r, z: p.z - p.nz * r, r: (5 + 11 * rnd() ** 1.6) * (f.u0 ? .9 : 1), a: rnd() * 6.28 }) }
    }
  }

  /* ---- The cliffs' edges as evenly spaced columns ---- */
  log('walls')
  const rims = loops.map(L => {
    const n = L.length, wrap = (i, n) => L.open ? clamp(i, 0, n - 1) : (i + n) % n
    let P = L.map(p => [...p])
    for (let k = 0; k < 2; k++) P = P.map((p, i) => { const a = P[wrap(i - 1, n)], b = P[wrap(i + 1, n)]; return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4] })
    const out = []
    let acc = 0, u = 0
    for (let i = 0; i < n - (L.open ? 1 : 0); i++) {
      const a = P[i], b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]), ds = Math.min(Math.abs(daAt(a[0], a[1])), Math.abs(dbAt(a[0], a[1]))) < 2600 ? 26 : 50
      let t = acc
      while (t < l) { out.push({ x: lerp(a[0], b[0], t / l), z: lerp(a[1], b[1], t / l), u: u + t }); t += ds }
      acc = t - l; u += l
    }
    const m = out.length
    out.forEach((p, i) => {
      const a = out[wrap(i - 3, m)], b = out[wrap(i + 3, m)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1
      let nx = (b.z - a.z) / l, nz = -(b.x - a.x) / l
      if (sdf(p.x + nx * 40, p.z + nz * 40) < sdf(p.x, p.z)) { nx = -nx; nz = -nz }
      p.nx = nx; p.nz = nz; p.flow = 0
      for (const f of FALLS) { const q = crestAt(f, p.x, p.z); if (Math.abs(q.d) < 130 && !q.end) { p.flow = crestFlow(f, q.i); p.edge = Math.min(q.u, f.L - q.u) } }
    })
    out.length_u = u; out.open = !!L.open
    return out
  })
  /* The rock of each column: ledges, clefts and beds as real shape, `WALL_ROWS` steps from edge to foot. */
  for (const R of rims) for (const p of R) {
    const wetness = sst(.14, .45, p.flow), back = 46 * wetness
    p.bottom = Math.min(ground(p.x, p.z), ground(p.x + p.nx * 60, p.z + p.nz * 60), ground(p.x + p.nx * 120, p.z + p.nz * 120)) - 60
    p.crown = top(p.x - p.nx * (10 + back), p.z - p.nz * (10 + back)) - 17 * wetness
    p.back = back; p.wet = wetness; p.out = new Float32Array(WALL_ROWS)
    for (let k = 0; k < WALL_ROWS; k++) {
      const f = k / (WALL_ROWS - 1), y = p.crown - 2 + (p.bottom - p.crown + 2) * f, a = sst(0, 130, p.crown - y)
      const c0 = noise3(p.x / 760 + 3, y / 1500, p.z / 760), c1 = noise3(p.x / 300, y / 420, p.z / 300), c2 = noise3(p.x / 110 + 9, y / 150, p.z / 110), c3 = noise3(p.x / 47, y / 60 + 3, p.z / 47)
      const lv = y / 265 + 1.5 * noise3(p.x / 1500, y / 1900, p.z / 1500), fr = lv - Math.floor(lv), bed = (sst(.0, .22, fr) - fr) * 40 * sst(-.35, .5, c0 + c1 * .6)
      const lv2 = y / 88 + 1.3 * c1 + 1.1 * c0, f2 = lv2 - Math.floor(lv2), bed2 = (sst(0, .25, f2) - f2) * 15 * sst(-.4, .4, c1)
      let D = a * (52 * c0 + 40 * c1 + 21 * c2 + 9 * c3 - bed - bed2) - 20 * a + 70 * sst(.72, 1, f) * (1 - wetness)
      D = D * (1 - .55 * wetness) - back * (1 - .2 * f) - 14 * wetness
      D += 62 * sst(.04, .16, p.flow) * (1 - wetness) * a * sst(220, 420, p.edge || 0)
      p.out[k] = Math.min(D, lerp(72, 6, sst(0, .6, wetness)))
    }
  }
  /* Thin falls down the flat-topped mountains. */
  const ribbons = []
  for (const R of rims) {
    const m = R.length, id = MID[((R[0].z + R[0].nz * 60 + HALF) / C1 | 0) * N1 + ((R[0].x + R[0].nx * 60 + HALF) / C1 | 0)]
    if (R.open || !id) continue
    for (let k = 0, n = MESA[id - 1][6]; k < n; k++) {
      const c = Math.floor(m * ((k + .5) / n + .27 * noise2(id * 1.7, k * 2.3 + .5) + .31)) % m, w = 1 + (id + k) % 2
      ribbons.push(Array.from({ length: 2 * w + 3 }, (_, q) => { const p = R[(c + q - w - 1 + m) % m]; return { x: p.x, z: p.z, nx: p.nx, nz: p.nz, u: p.u, y0: top(p.x - p.nx * 20, p.z - p.nz * 20) + 2, y1: ground(p.x + p.nx * 90, p.z + p.nz * 90) - 6 } }))
    }
  }
  return { SD, DA, DB, WG, T, WT, MID, LOW, W0, UU, TT, FX, FZ, WK, KD, RAP, LIPROCK, rims, sheets, ribbons, sdf, ground, top, topW, rapidStep }

  function spurAt(x, z) { return z < -4100 && bump(SPURS, x, z) > 25 }
}
export const WALL_ROWS = 92
