import { hash } from '../../../content/maps/terrainNoise'

/** Smooth noise in three dimensions, -1 to 1, for the shape of the boulders. */
export function noise3(x: number, y: number, z: number) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), ease = (t: number) => t * t * (3 - 2 * t), a = ease(x - i), b = ease(y - j), c = ease(z - k)
  const at = (p: number, q: number, r: number) => 2 * hash(i + p + 57 * (k + r), j + q + 131 * (k + r)) - 1, mix = (from: number, to: number, t: number) => from + (to - from) * t
  const layer = (r: number) => mix(mix(at(0, 0, r), at(1, 0, r), a), mix(at(0, 1, r), at(1, 1, r), a), b)
  return mix(layer(0), layer(1), c)
}
