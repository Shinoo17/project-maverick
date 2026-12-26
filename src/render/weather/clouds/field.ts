/*
The cloud density on the CPU, for the one question the game asks: how thick is the cloud right at
the camera? The same formula as `field` in glsl.ts without its fine detail. Keep the two in step.
*/
import { CLOUD_VOLUME } from './noise'

/** The uniforms the density reads, in the shader's units (km and 0–1). */
export interface CloudShape {
  base: number; thick: number; cover: number; rho: number; scale: number
  sheet: number; storm: number; turb: number; evo: number
  cloudOff: { x: number; y: number }
  /** The map's low deck: from and to on z, how much lower, least cover. */
  lowDeck?: { x: number; y: number; z: number; w: number }
  deckSlant?: number
}
const clamp = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** One channel of the volume, filtered, at texture coordinates that wrap. */
function sample(volume: Uint8Array, x: number, y: number, z: number, channel: number, size = CLOUD_VOLUME) {
  x = x * size - .5; y = y * size - .5; z = z * size - .5
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = x - i, v = y - j, w = z - k
  const at = (a: number, b: number, c: number) => {
    const wrap = (n: number) => (n % size + size) % size
    return volume[((wrap(c) * size + wrap(b)) * size + wrap(a)) * 4 + channel]
  }
  const layer = (c: number) => mix(mix(at(i, j, c), at(i + 1, j, c), u), mix(at(i, j + 1, c), at(i + 1, j + 1, c), u), v)
  return mix(layer(k), layer(k + 1), w) / 255
}

/** Highest point clouds can reach, km. */
export const cloudTop = ({ base, thick, storm }: CloudShape) => base + thick * (1.12 + storm * .96)

/** Density at a point in km: 0 in clear air, about 1 in the heart of a cloud. */
export function cloudDensity(volume: Uint8Array, s: CloudShape, px: number, py: number, pz: number) {
  const deck = s.lowDeck, low = deck?.z ? smooth(deck.x, deck.y, pz - (s.deckSlant ?? 0) * Math.min(px, 0) + .55 * Math.sin(px * .9) + .3 * Math.sin(px * 2.3 + 1)) : 0
  const cover = mix(s.cover, Math.max(s.cover, deck?.w ?? 0), low), rho = mix(s.rho, Math.max(s.rho, .8), low)
  const h = (py - s.base + (deck?.z ?? 0) * low) / s.thick
  if (h < -.14 || h > 1.12 + s.storm * .96 || cover < .001) return 0
  const z = (pz - s.cloudOff.y) / s.scale
  const x = (px - s.cloudOff.x) / s.scale + .16 * py + .16 * s.turb * Math.sin(z * .9 + s.evo)
  const y = py + s.evo * .18
  const region = (channel: number) => sample(volume, x * .033, .07 + s.evo * .008, z * .033, channel)
  const broad = region(2), regionR = region(0)
  const tower = smooth(.34, .71, broad) * s.storm
  const summit = mix(.60 + regionR * .69, .36 + .3 * regionR, s.sheet) + tower * 1.42
  const level = (h + .07 * (broad - .5)) / summit
  if (level <= 0 || level >= 1) return 0
  const anvil = smooth(.65, .9, level) * tower
  const profile = smooth(0, .115, level) * (1 - smooth(.32 + .36 * s.sheet + .28 * anvil, 1, level))
  const n = sample(volume, x * .111 + .71, y * .139 + .33, z * .111 + .41, 0)
  let m = n + .52 * (broad - .5) + .65 * (cover - .5) + .14 * s.sheet + .12 * anvil
  m -= .418 + .34 * (1 - profile) + .09 * level
  m -= s.sheet * (.095 + .52 * (.5 - n))
  return clamp(m * 4.7) * smooth(0, .06, level) * (1 - smooth(.81, 1, level)) * rho * smooth(0, .14, cover)
}
