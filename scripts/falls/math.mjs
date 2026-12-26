/* Seeded noise and curves for the Worldsend Falls generator. The same seed gives the same map. */
export const DEG = Math.PI / 180
export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x
export const sst = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
export const lerp = (a, b, t) => a + (b - a) * t
export const interp = (x, X, Y) => {
  if (x <= X[0]) return Y[0]
  for (let i = 1; i < X.length; i++) if (x < X[i]) return lerp(Y[i - 1], Y[i], (x - X[i - 1]) / (X[i] - X[i - 1]))
  return Y[Y.length - 1]
}

export const PERM = (() => {
  const p = new Uint8Array(512), a = [...Array(256).keys()]
  let s = 90210
  for (let i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]] }
  for (let i = 0; i < 512; i++) p[i] = a[i & 255]
  return p
})()
const GX = new Float32Array(256), GY = new Float32Array(256)
for (let i = 0; i < 256; i++) { GX[i] = Math.cos(i / 256 * 6.28318); GY[i] = Math.sin(i / 256 * 6.28318) }

/** Gradient noise, about -1..1, repeating every `per` cells. */
export function noise2(x, y, per = 256, perY = per) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, m = (v, p) => ((v % p) + p) % p & 255
  const X0 = m(xi, per), X1 = m(xi + 1, per), Y0 = m(yi, perY), Y1 = m(yi + 1, perY)
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
  const g = (X, Y, dx, dy) => { const h = PERM[PERM[X] + Y]; return GX[h] * dx + GY[h] * dy }
  const a = g(X0, Y0, fx, fy), b = g(X1, Y0, fx - 1, fy), c = g(X0, Y1, fx, fy - 1), d = g(X1, Y1, fx - 1, fy - 1)
  return (a + (b - a) * u + (c - a + (a - b - c + d) * u) * v) * 1.5
}
export const fbm = (x, y, o = 4) => {
  let s = 0, a = .5
  for (let i = 0; i < o; i++) { s += a * noise2(x, y); x = x * 2.03 + 17.3; y = y * 2.03 + 5.1; a *= .5 }
  return s
}
/** Mountain relief, 0..1: sharp crests, smooth valleys, more detail where it is already high. */
export const ridged = (x, y, o = 5) => {
  let s = 0, a = .5, w = 1
  for (let i = 0; i < o; i++) { let r = 1 - Math.abs(noise2(x, y)); r *= r; s += a * r * w; w = clamp(r * 1.6); x = x * 2.07 + 11.7; y = y * 2.07 + 4.3; a *= .5 }
  return s
}
/** Value noise in space, -1..1. */
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
  let u = x - xi, v = y - yi, w = z - zi
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w)
  const h = (a, b, c) => PERM[PERM[PERM[(xi + a) & 255] + ((yi + b) & 255)] + ((zi + c) & 255)] / 127.5 - 1
  return lerp(lerp(lerp(h(0, 0, 0), h(1, 0, 0), u), lerp(h(0, 1, 0), h(1, 1, 0), u), v), lerp(lerp(h(0, 0, 1), h(1, 0, 1), u), lerp(h(0, 1, 1), h(1, 1, 1), u), v), w)
}

/** A smooth curve through the points (centripetal Catmull-Rom), about `step` metres apart. */
export function spline(pts, step) {
  const out = [], P = i => pts[clamp(i, 0, pts.length - 1)], K = Object.keys(pts[0])
  const D = (a, b) => Math.max(1e-3, Math.sqrt(Math.hypot(...K.map(k => a[k] - b[k]))))
  for (let i = 0; i < pts.length - 1; i++) {
    const a = P(i - 1), b = P(i), c = P(i + 1), d = P(i + 2), t1 = D(a, b), t2 = t1 + D(b, c), t3 = t2 + D(c, d)
    const n = Math.max(1, Math.ceil(Math.hypot(...K.map(k => b[k] - c[k])) / step))
    for (let j = 0; j < n; j++) {
      const t = t1 + (t2 - t1) * j / n, o = {}
      for (const k of K) {
        const A1 = i ? (a[k] * (t1 - t) + b[k] * t) / t1 : b[k], A2 = (b[k] * (t2 - t) + c[k] * (t - t1)) / (t2 - t1)
        const A3 = i < pts.length - 2 ? (c[k] * (t3 - t) + d[k] * (t - t2)) / (t3 - t2) : c[k]
        const B1 = (A1 * (t2 - t) + A2 * t) / t2, B2 = (A2 * (t3 - t) + A3 * (t - t1)) / (t3 - t1)
        o[k] = (B1 * (t2 - t) + B2 * (t - t1)) / (t2 - t1)
      }
      out.push(o)
    }
  }
  out.push({ ...pts[pts.length - 1] })
  return out
}
