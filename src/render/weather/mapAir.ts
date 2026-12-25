/*
How each map takes the weather: where its clouds hang, where its fog lies, and the light the map was
made in. The presets measure the cloud base from the example's high valley. Over sea-level maps the
clouds come down to 1.1–1.8 km, a short climb from where most of the flying is.
*/
import { findMap } from '../../content/maps'
import { alpsElevation } from '../../content/maps/alpsWorld'
import { islandElevation } from '../../content/maps/archipelago'
import { crimsonElevation } from '../../content/maps/crimson'
import { rangeElevation } from '../../content/maps/saltwind'
import type { MapAir } from './clouds/WeatherLayer'
import { ALPS_SUN, SUN_POSITION } from './sun'

export interface MapLight extends MapAir {
  /** exp² haze on a clear day while the volumetric clouds are off, per metre. With them the cloud layer draws the air. */
  clearDensity: number
  /** The sun the map's own light was tuned for: exactly this one at its default day and time. */
  sun: readonly [number, number, number]
}

const seaLevel = { cloudBase: (preset: number) => 1100 + (preset - 2020) * .45, floor: 0, clearDensity: .00012, sun: SUN_POSITION }

export function mapLight(mapId?: string): MapLight {
  const { alps, islands, crimson, canyon } = (mapId && findMap(mapId)?.world) || {}
  if (alps) return { cloudBase: preset => preset + 100, floor: 560, clearDensity: 0, sun: ALPS_SUN, span: 41_000, ground: alpsElevation }
  if (islands) return { ...seaLevel, clearDensity: .00011, span: 11_000, ground: islandElevation }
  if (crimson) return { ...seaLevel, span: 11_000, ground: crimsonElevation }
  if (canyon) return { ...seaLevel, span: 30_000, ground: (x, z) => rangeElevation(x, Infinity, z) }
  return { ...seaLevel, span: 30_000, ground: () => 0 }
}
