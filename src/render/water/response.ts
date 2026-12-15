import { MathUtils, Vector3 } from 'three'
import type { Quat, Vec3 } from '../../game/state/WorldState'
import type { ExhaustNozzleShape } from '../exhaust/profile'

// Art direction, not measured aerodynamics. Rows are metres above water,
// columns are horizontal km/h at 400 km/h intervals starting at rest.
const heights = [2, 3, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100]
const dry = [
  [0,42,70,79,85,90,93], [0,35,63,74,81,86,90], [0,27,56,68,76,82,87],
  [0,17,44,58,67,74,80], [0,11,34,48,58,66,73], [0,7,26,39,49,58,65],
  [0,4,19,31,41,50,58], [0,2,14,24,34,43,50], [0,0,8,16,24,31,38],
  [0,0,4,10,16,22,28], [0,0,0,3,6,9,12], [0,0,0,0,2,4,6],
]
const lit = [
  [0,80,95,98,100,100,100], [0,69,89,94,97,99,100], [0,56,81,89,94,97,99],
  [0,38,65,78,85,91,95], [0,25,49,63,73,81,88], [0,16,36,49,59,68,75],
  [0,9,25,37,47,56,64], [0,4,17,27,37,46,53], ...dry.slice(8),
]
const { clamp, lerp, smoothstep } = MathUtils

/** Bilinear interpolation keeps the high-speed headroom. The burner increment
 * belongs to the two exhaust streams, never to the aerodynamic V. */
export function wakeResponse(height: number, horizontalMps: number) {
  const speed = clamp(horizontalMps * 3.6 / 400, 0, 6)
  const i = Math.min(5, Math.floor(speed))
  let j = 0
  while (j < heights.length - 2 && height > heights[j + 1]) j++
  const f = clamp((height - heights[j]) / (heights[j + 1] - heights[j]), 0, 1)
  const along = (row: number[]) => lerp(row[i], row[i + 1], speed - i)
  const level = (table: number[][]) => lerp(along(table[j]), along(table[j + 1]), f) * .01
  const base = level(dry)
  return {
    ripple: base * (1 - smoothstep(height, 94, 100)),
    foam: base * (1 - smoothstep(height, 5, 40)),
    spray: base * (1 - smoothstep(height, 3, 25)),
    boost: level(lit) - base,
  }
}

function curve(x: number, points: number[], values: number[]) {
  let i = 0
  while (i < points.length - 2 && x > points[i + 1]) i++
  return lerp(values[i], values[i + 1], clamp((x - points[i]) / (points[i + 1] - points[i]), 0, 1))
}

const spool = [0, .25, .5, .75, 1]
const strength = [.05, .15, .35, .6, .8]
const reach = [3, 6, 10, 16, 22]
const degrees = [-30, -15, -5, 0, 5, 10, 20, 30, 45]
const incidence = [.05, .2, .6, 1, 1.2, 1.45, 1.8, 2.1, 2.4]

/** Transform the exit and exhaust direction separately. Near parallel, the
 * spreading plume still grazes the water even when its centre line misses.
 * At steep angles the footprint converges to the ray/plane intersection. */
export function jetFootprint(shape: ExhaustNozzleShape, position: Vec3, orientation: Quat, power: number, burner: number, boost: number) {
  const point = new Vector3().copy(shape.origin).applyQuaternion(orientation).add(position)
  const axis = new Vector3().copy(shape.axis).applyQuaternion(orientation).normalize()
  const down = -axis.y
  const angle = Math.asin(clamp(down, -1, 1)) * 180 / Math.PI
  const h = Math.max(0, point.y)
  const limit = lerp(curve(power, spool, reach), 35, burner)
  const gain = curve(angle, degrees, incidence)
  const falloff = 1 - smoothstep(h, 0, limit * (1 + .45 * Math.max(0, down)))
  const widening = .32 * (1 - smoothstep(down, 0, .42))
  const distance = h / Math.max(.16, down + widening)
  const energy = lerp(curve(power, spool, strength), 1, burner)
  const attenuation = 1 / (1 + .00012 * distance * distance)
  const intensity = gain * falloff * attenuation * (energy * (.62 + .38 * burner) + burner * boost)
  point.addScaledVector(axis, distance).setY(0)
  return { point, axis, intensity: Math.min(1.5, intensity), width: shape.width + .08 * distance, flat: shape.width > shape.height * 1.4 }
}
