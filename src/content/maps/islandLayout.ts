import type { AirfieldSurface, Rect } from '../../game/arcadeCore/landing'

/*
Where things stand on Alpine Island. Numbers of the map's author (scripts/alpine-island), unchanged:
metres, y = 0 at sea level, and the ground's own file (islandWorld.ts) is flat where it says so.

The author's north is -Z. The game's compass has north at +X, so the runway that lies along the
author's 08/26 reads 35/17 on the HUD, and those are the numbers painted on it.
*/

/** The height field: 2048 × 2048 samples, 12 m apart. `half` is the first sample's distance from the middle. */
export const islandGrid = { size: 2048, cell: 12, half: 12_288 } as const

export const islandRunway = { x: 2300, z: 5250, angle: -.14, height: 58, length: 3200, width: 64, names: ['35', '17'] } as const
/** The steerable dish. `hub` is its elevation axis over the pad, `radius` the reflector's. */
export const islandDish = { x: -2100, z: 2650, height: 640, radius: 325, hub: 297.5 } as const
/** The mountain lake: ground under `level` is water inside the ellipse. */
export const islandLake = { x: 2850, z: 350, rx: 2750, rz: 1500, level: 330 } as const
export const islandPeak = { x: -1740, z: -3432, height: 3172 } as const
export const islandHarbour = { x: 2463, z: 8559 } as const
export const islandVillage = { x: 3420, z: 1704 } as const
/** The author's radar stations, each on the highest ground within `reach` of its point. */
export const islandStations = [{ x: -1700, z: -400, reach: 500 }, { x: 5600, z: 1900, reach: 700 }, { x: -5200, z: 4300, reach: 600 }] as const

/** The three roads, (x, z) points: to the dish, to the village, to the harbour. The ground is graded along them. */
export const islandRoads: readonly (readonly (readonly [number, number])[])[] = [
  [[678,4489],[672,4449],[672,4365],[672,4281],[672,4197],[656,4082],[558,3882],[469,3680],[480,3573],[480,3489],[495,3390],[505,3147],[501,2895],[417,2659],[254,2498],[270,2336],[117,2256],[49,2240],[-99,2304],[-112,2265],[-165,2154],[-176,1970],[-282,1821],[-265,1666],[-261,1605],[-177,1458],[-176,1350],[-221,1257],[-363,1200],[-526,1279],[-579,1299],[-555,1374],[-678,1329],[-783,1329],[-714,1449],[-730,1651],[-753,1482],[-784,1534],[-795,1560],[-986,1671],[-1008,1755],[-1040,1618],[-1059,1694],[-1111,1792],[-1194,1791],[-1184,1728],[-1350,1686],[-1518,1749],[-1686,1947],[-1634,2126],[-1668,2096],[-1602,2323],[-1755,2529],[-1776,2655],[-1781,2751]],
  [[3052,4134],[3072,4065],[3072,3981],[3072,3897],[3072,3813],[2978,3634],[2829,3600],[2672,3637],[2538,3567],[2402,3441],[2181,3525],[2206,3438],[2187,3312],[2145,3312],[2097,3372],[2050,3302],[1962,3333],[2062,3154],[2276,3141],[2312,3056],[2262,2895],[2146,2722],[2061,2637],[1975,2548],[1791,2346],[1807,2257],[1923,2160],[1860,2123],[1899,2112],[1920,2096],[1875,2064],[1959,2064],[2043,2064],[2127,2064],[2211,2064],[2295,2064],[2379,2064],[2463,2064],[2547,2064],[2631,2064],[2715,2064],[2830,2048],[3066,1950],[3238,1784]],
  [[469,4801],[622,4879],[873,5046],[1125,5214],[1377,5382],[1629,5550],[1830,5667],[2000,5753],[2187,5856],[2366,5966],[2546,6066],[2564,6304],[2469,6465],[2448,6591],[2433,6690],[2384,6896],[2250,7083],[2145,7246],[2097,7410],[2055,7653],[2166,7905],[2192,8157],[2212,8394],[2320,8522],[2436,8553]],
]

const cos = Math.cos(islandRunway.angle), sin = Math.sin(islandRunway.angle)
/** A place at the base: `along` the runway from its middle (towards the lake end is positive), and `across` it (negative = the base's side). */
export function atBase(along: number, across: number) {
  return { x: islandRunway.x + along * cos - across * sin, z: islandRunway.z + along * sin + across * cos }
}

/** The rectangle `along` × `across` of the base, from least to greatest. */
function onBase([a0, a1]: [number, number], [c0, c1]: [number, number]): Rect {
  const { x, z } = atBase((a0 + a1) / 2, (c0 + c1) / 2), a = (a1 - a0) / 2, c = (c1 - c0) / 2
  return { x0: x - a, x1: x + a, z0: z - c, z1: z + c, turn: islandRunway.angle }
}

const start = atBase(-islandRunway.length / 2 + 60, 0)
export const islandAirfield: AirfieldSurface = {
  height: islandRunway.height,
  runway: onBase([-islandRunway.length / 2, islandRunway.length / 2], [-islandRunway.width / 2, islandRunway.width / 2]),
  // The ground is level a little further out than this on every side.
  field: onBase([-2050, 2050], [-1025, 205]),
  // Its compass counts from -Z: the takeoff runs along the runway, towards +X.
  start: { ...start, headingDeg: Math.atan2(cos, -sin) * 180 / Math.PI },
}
