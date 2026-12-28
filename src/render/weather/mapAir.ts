/*
How each map takes the weather: where its clouds hang, where its fog lies, and the light the map was
made in. The presets measure the cloud base from the example's high valley. Over sea-level maps the
clouds come down to 1.1–1.8 km, a short climb from where most of the flying is.
*/
import { findMap } from '../../content/maps'
import { alpsElevation } from '../../content/maps/alpsWorld'
import { fallsElevation } from '../../content/maps/fallsWorld'
import { islandElevation } from '../../content/maps/islandWorld'
import { crimsonElevation } from '../../content/maps/crimson'
import { rangeElevation } from '../../content/maps/saltwind'
import type { MapAir } from './clouds/WeatherLayer'
import { ALPS_SUN, FALLS_SUN, ISLAND_SUN, SUN_POSITION } from './sun'

export interface MapLight extends MapAir {
  /** exp² haze on a clear day while the volumetric clouds are off, per metre. With them the cloud layer draws the air. */
  clearDensity: number
  /** Height of the map's own snow line, metres. */
  snowLine: number
  /** The sun the map's own light was tuned for: exactly this one at its default day and time. */
  sun: readonly [number, number, number]
}

const seaLevel = { cloudBase: (preset: number) => 1100 + (preset - 2020) * .45, floor: 0, clearDensity: .00012, sun: SUN_POSITION }

export function mapLight(mapId?: string): MapLight {
  return { ...mapAir(mapId), snowLine: (mapId && findMap(mapId)?.snow?.line) || 0 }
}

function mapAir(mapId?: string): Omit<MapLight, 'snowLine'> {
  const { alps, falls, island, crimson, canyon } = (mapId && findMap(mapId)?.world) || {}
  if (alps) return { cloudBase: preset => preset + 100, floor: 560, clearDensity: 0, sun: ALPS_SUN, span: 41_000, ground: alpsElevation }
  // Every deck hangs clear of the plateau's edge at 1,900 m, so the falls stay in view in all weathers.
  // Over the plain (+Z) it hangs lower and closes up: the flight starts above it.
  if (falls) return { cloudBase: preset => 2420 + (preset - 2020) * .12, lowDeck: { from: 12_300, to: 15_000, slant: .42, drop: 820, cover: .56 }, floor: 100, clearDensity: 0, sun: FALLS_SUN, span: 41_000, ground: fallsElevation }
  // The deck hangs at the shoulders of the high peaks (3,172 m), over the base and the lake in every weather.
  if (island) return { ...seaLevel, cloudBase: preset => 2300 + (preset - 2020) * .35, clearDensity: 0, sun: ISLAND_SUN, span: 24_500, ground: islandElevation }
  if (crimson) return { ...seaLevel, span: 11_000, ground: crimsonElevation }
  if (canyon) return { ...seaLevel, span: 30_000, ground: (x, z) => rangeElevation(x, Infinity, z) }
  return { ...seaLevel, span: 30_000, ground: () => 0 }
}
