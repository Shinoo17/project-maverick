/*
The low-level course through Alps Valley, seen from above: a smooth curve through the map's
waypoints, sampled every 25 m. For now it places the towns; the timed run will follow it. The
Studio draws every map's routes with the same curve (features/studio/routes/line.ts).
*/
export const STEP = 25

/** Natural cubic spline through (t, y): the curve has no kink at a waypoint. Returns y at `u` inside segment i. */
function spline(t: readonly number[], y: readonly number[]) {
  const n = t.length, bend = new Float64Array(n), c = new Float64Array(n), d = new Float64Array(n)
  for (let i = 1; i < n - 1; i++) {
    const before = t[i] - t[i - 1], after = t[i + 1] - t[i], b = 2 * (before + after) - before * c[i - 1]
    c[i] = after / b
    d[i] = (6 * ((y[i + 1] - y[i]) / after - (y[i] - y[i - 1]) / before) - before * d[i - 1]) / b
  }
  for (let i = n - 2; i > 0; i--) bend[i] = d[i] - c[i] * bend[i + 1]
  return (i: number, u: number) => {
    const h = t[i + 1] - t[i], a = (t[i + 1] - u) / h, b = (u - t[i]) / h
    return a * y[i] + b * y[i + 1] + ((a * a * a - a) * bend[i] + (b * b * b - b) * bend[i + 1]) * h * h / 6
  }
}

export interface AlpsCourse {
  /** Metres. */
  length: number
  /** Metres along the curve of each waypoint. */
  marks: readonly number[]
  /** Writes the point `s` metres along into `out` (x and z only) and returns it. */
  at<T extends { x: number; z: number }>(s: number, out: T): T
}

export function alpsCourse(waypoints: readonly (readonly number[])[]): AlpsCourse {
  const t = [0]
  for (let i = 1; i < waypoints.length; i++) t.push(t[i - 1] + Math.max(1, Math.hypot(waypoints[i][0] - waypoints[i - 1][0], waypoints[i][1] - waypoints[i - 1][1])))
  const fx = spline(t, waypoints.map(p => p[0])), fz = spline(t, waypoints.map(p => p[1]))
  const xs = [waypoints[0][0]], zs = [waypoints[0][1]], marks = [0]
  let travelled = 0, next = STEP, px = xs[0], pz = zs[0]
  for (let i = 0; i < waypoints.length - 1; i++) {
    const pieces = Math.max(2, Math.ceil((t[i + 1] - t[i]) / 5))
    for (let k = 1; k <= pieces; k++) {
      const u = t[i] + (t[i + 1] - t[i]) * k / pieces, x = fx(i, u), z = fz(i, u), d = Math.hypot(x - px, z - pz)
      while (d > 0 && travelled + d >= next) {
        const f = (next - travelled) / d
        xs.push(px + (x - px) * f); zs.push(pz + (z - pz) * f)
        next += STEP
      }
      travelled += d; px = x; pz = z
    }
    marks.push(travelled)
  }
  const n = xs.length
  const curve = (a: readonly number[], i: number, u: number) => {
    const p = a[Math.max(0, i - 1)], q = a[i], r = a[Math.min(n - 1, i + 1)], s = a[Math.min(n - 1, i + 2)]
    return .5 * (2 * q + (r - p) * u + (2 * p - 5 * q + 4 * r - s) * u * u + (3 * q - p - 3 * r + s) * u * u * u)
  }
  return {
    length: (n - 1) * STEP,
    marks: marks.map(s => Math.min(s, (n - 1) * STEP)),
    at(s, out) {
      const f = Math.min(n - 1.001, Math.max(0, s / STEP)), i = Math.floor(f)
      out.x = curve(xs, i, f - i); out.z = curve(zs, i, f - i)
      return out
    },
  }
}
