/*
The routes each map comes with, read from the map's own content. A route is a list of parts, so two
routes that begin together share their first part: moving a waypoint there moves it on both. A map
without an entry has none, and the developer draws the first one.
*/
import alpsData from '../../../content/maps/alps.json'
import { fallsRoutes } from '../../../content/maps/fallsWorld'
import type { LocalizedText } from '../../../content/schemas'
import { findMap } from '../../../content/maps'
import { courseLevels, courses } from '../../../game/playground/course'
import { fitWaypoints, type Passage, type Waypoint } from './line'

export interface BuiltRoute {
  id: string
  name: LocalizedText
  parts: readonly string[]
  /** Metres over the ground of the waypoints that name no height. */
  clearance: number
}
export interface MapRoutes { routes: readonly BuiltRoute[]; parts: Readonly<Record<string, readonly Waypoint[]>>; passages: readonly Passage[] }

/** Told apart on snow, forest, rock and water, and from the Studio's own cyan. */
export const routeColours = ['#ffb74a', '#ff7fc4', '#b5ec5c', '#a99bff', '#ff8163', '#58e0c0'] as const
/** Metres over the ground of a new route. */
export const CLEARANCE = 150

const flat = (list: readonly (readonly number[])[]): Waypoint[] => list.map(([x, z]) => ({ x, z }))
const nothing: MapRoutes = { routes: [], parts: {}, passages: [] }

function alpsRoutes(): MapRoutes {
  return {
    routes: [
      { id: 'checkpoint', name: { en: 'Checkpoint route', th: 'เส้นทาง Checkpoint' }, parts: ['checkpoint'], clearance: 110 },
      { id: 'strike', name: { en: 'Strike route', th: 'เส้นทางโจมตี' }, parts: ['strike'], clearance: 110 },
    ],
    parts: { checkpoint: flat(alpsData.waypoints), strike: flat(alpsData.strike) },
    passages: alpsData.gates.filter(gate => gate.pas).map(({ x, z, dx, dz, g, pas }) => ({ x, z, dx, dz, y: g + pas })),
  }
}
function fallsParts(): MapRoutes {
  // The plan has a point every 60 m. Its narrow gorge leaves little room, so the fit is close.
  const fit = (id: keyof typeof fallsRoutes) => fitWaypoints(fallsRoutes[id], 14)
  return {
    routes: [
      { id: 'gorge', name: { en: 'Narrow gorge', th: 'หุบแคบ' }, parts: ['shared', 'gorge'], clearance: CLEARANCE },
      { id: 'valley', name: { en: 'Headwater lake', th: 'ทะเลสาบต้นน้ำ' }, parts: ['shared', 'valley'], clearance: CLEARANCE },
    ],
    // Both start where the shared part ends.
    parts: { shared: fit('shared'), gorge: fit('gorge').slice(1), valley: fit('valley').slice(1) },
    passages: [],
  }
}
function ringRoutes(): MapRoutes {
  const names: Record<string, LocalizedText> = { easy: { en: 'Easy rings', th: 'ห่วงระดับง่าย' }, normal: { en: 'Normal rings', th: 'ห่วงระดับกลาง' }, hard: { en: 'Canyon rings', th: 'ห่วงในหุบเขา' } }
  const rings = (level: typeof courseLevels[number]) => courses[level].map(({ centre: { x, y, z } }): Waypoint => ({ x: Math.round(x), z: Math.round(z), y: Math.round(y) }))
  return {
    routes: courseLevels.map(level => ({ id: level, name: names[level], parts: [level], clearance: CLEARANCE })),
    parts: Object.fromEntries(courseLevels.map(level => [level, rings(level)])),
    passages: [],
  }
}

const known = new Map<string, MapRoutes>()
export function routesOf(mapId: string): MapRoutes {
  const kept = known.get(mapId)
  if (kept) return kept
  const { alps, falls, courses: rings } = findMap(mapId)?.world ?? {}, made = alps ? alpsRoutes() : falls ? fallsParts() : rings ? ringRoutes() : nothing
  known.set(mapId, made)
  return made
}
