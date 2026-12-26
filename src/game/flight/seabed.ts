import { islandField } from '../../content/maps/archipelago'
import { crimsonBed } from '../../content/maps/crimson'
import { landscape, riverCentre, riverWidth } from '../../content/maps/saltwind'
import { fbm, noise } from '../../content/maps/terrainNoise'
import { alpsDepth } from '../../content/maps/alpsWorld'
import { fallsDepth } from '../../content/maps/fallsWorld'
import type { WaterMap } from './water'

const unit = (n: number) => Math.min(1, Math.max(0, n))

/** Metres below the water surface. Crimson has signed terrain. Elsewhere the map defines
 * shelf contours, so give them a shallow coastal profile and local relief. */
export function waterDepth(map: WaterMap, x: number, z: number) {
  if (map.crimson) return Math.max(0, -crimsonBed(x, z))
  // A lake or river bed is a 20 m grid: add the same small relief as elsewhere, fading out at the shore.
  if (map.alps || map.falls) return (map.alps ? alpsDepth(x, z) : fallsDepth(x, z)) * (1 + .2 * (fbm(x / 36, z / 36) - .5) + .05 * (noise(x / 7, z / 7) - .5))
  if (!map.islands && !map.canyon) return 0
  const shelf = map.islands ? islandField(x, z, 'depth') : -landscape(x, z).shore / 1200
  const channel = map.canyon ? 6 * unit((riverWidth(x) - Math.abs(z - riverCentre(x))) / 90) : 0
  const relief = 19 + 8 * (fbm(x / 36, z / 36) - .5) + 1.6 * (noise(x / 7, z / 7) - .5)
  return Math.max(channel, Math.sqrt(unit(shelf)) * relief)
}

// Match the two triangles in each cell of the submerged PlaneGeometry.
export const bedStep = 2
export function bedHeight(map: WaterMap, x: number, z: number) {
  const a = Math.floor(x / bedStep) * bedStep, b = Math.floor(z / bedStep) * bedStep
  const u = (x - a) / bedStep, v = (z - b) / bedStep
  const right = -waterDepth(map, a + bedStep, b), left = -waterDepth(map, a, b + bedStep)
  return u + v <= 1
    ? right * u + left * v - (1 - u - v) * waterDepth(map, a, b)
    : right * (1 - v) + left * (1 - u) - (u + v - 1) * waterDepth(map, a + bedStep, b + bedStep)
}
