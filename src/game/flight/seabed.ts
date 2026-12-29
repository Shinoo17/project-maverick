import { coralDepth, reefAt } from '../../content/maps/bedPattern'
import { crimsonBed } from '../../content/maps/crimson'
import { coastline, landscape, riverCentre, riverWidth } from '../../content/maps/saltwind'
import { fbm, noise } from '../../content/maps/terrainNoise'
import { alpsDepth } from '../../content/maps/alpsWorld'
import { fallsDepth } from '../../content/maps/fallsWorld'
import { islandDepth, onIslandLake } from '../../content/maps/islandWorld'
import { surfaceBelow, waterLevel } from './terrain'
import type { WaterMap } from './water'

/** Which map this is, for what is worked out once per map. An aircraft's state serves as a map too. */
export const mapName = ({ island, crimson, canyon, alps, falls }: WaterMap) => island ? 'island' : crimson ? 'crimson' : alps ? 'alps' : falls ? 'falls' : canyon ? 'saltwind' : ''

const unit = (n: number) => Math.min(1, Math.max(0, n))

/** Whether a place on the water is open sea, with swell and reefs, rather than a lake or a river (render/water/basin.ts). */
export function openSea(map: WaterMap, x: number, z: number) {
  if (map.island) return !onIslandLake(x, z)
  return !!map.canyon && !map.crimson && !map.alps && !map.falls && Math.hypot((x - coastline.x) / coastline.rx, z / coastline.rz) > .95
}

/** Metres of water before the reef has grown on the bed. */
function plainDepth(map: WaterMap, x: number, z: number) {
  if (map.crimson) return Math.max(0, -crimsonBed(x, z))
  // These beds are a 12 or 20 m grid: add the same small relief as elsewhere, fading out at the shore.
  if (map.alps || map.falls || map.island) return (map.alps ? alpsDepth(x, z) : map.falls ? fallsDepth(x, z) : islandDepth(x, z)) * (1 + .2 * (fbm(x / 36, z / 36) - .5) + .05 * (noise(x / 7, z / 7) - .5))
  if (!map.canyon) return 0
  const shelf = -landscape(x, z).shore / 1200
  const channel = 6 * unit((riverWidth(x) - Math.abs(z - riverCentre(x))) / 90)
  const relief = 19 + 8 * (fbm(x / 36, z / 36) - .5) + 1.6 * (noise(x / 7, z / 7) - .5)
  return Math.max(channel, Math.sqrt(unit(shelf)) * relief)
}

/** Metres below the water surface. Crimson has signed terrain. Elsewhere the map defines
 * shelf contours, so give them a shallow coastal profile and local relief. In the sea, reefs stand
 * up from the bed as heads and ridges, never closer to the surface than half the depth. */
export function waterDepth(map: WaterMap, x: number, z: number) {
  const depth = plainDepth(map, x, z), light = coralDepth(depth)
  if (!light || !openSea(map, x, z)) return depth
  const reef = reefAt(x, z) * light
  return reef ? Math.max(.55 * depth, depth - reef * (.7 + 2.6 * noise(x / 9 + 31, z / 9))) : depth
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

/** Metres the free camera keeps from the bed. */
export const DIVE_CLEARANCE = 1.1
/** Shallower water, and water that runs downhill, has no view from inside. */
const DIVE_DEPTH = 2.4

/** Height of the bed a camera may go down to, or null where there is no water to dive in. */
export function diveFloor(map: WaterMap, x: number, z: number) {
  if (!map.island && !map.canyon && !map.crimson && !map.alps && !map.falls) return null
  if (waterDepth(map, x, z) < DIVE_DEPTH) return null
  const level = waterLevel(map, x, z)
  if (map.alps || map.falls) for (const step of [-12, 12]) if (Math.abs(waterLevel(map, x + step, z) - level) > .3 || Math.abs(waterLevel(map, x, z + step) - level) > .3) return null
  return level + bedHeight(map, x, z)
}
/** Whether the space over the water at a place is open: no bridge, arch or roof between it and `y`. */
export const openWaterBelow = (map: WaterMap, x: number, y: number, z: number) => surfaceBelow(map, x, y, z) <= waterLevel(map, x, z) + .5
