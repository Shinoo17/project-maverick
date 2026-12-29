/*
Navigation buoys: where they lie on each map, and of which kind (IALA region A: coming in from the sea, red
to port and green to starboard; yellow marks a special area, here the reefs; red and white the open fairway).
Every one is anchored in open water at least 90 m from any shore, where the waves are at their full height.
Drawn only (render/water/buoys.ts): an aircraft does not hit them.
*/
import { islandLake } from './islandLayout'

export type BuoyKind = 'port' | 'starboard' | 'special' | 'fairway'
export interface Buoy { x: number; z: number; kind: BuoyKind; /** Height of its water. */ level: number; /** On the open sea, with its long swell. */ sea: boolean }

const at = (kind: BuoyKind, x: number, z: number, level = 0): Buoy => ({ x, z, kind, level, sea: !level })
/** A dredged channel: pairs of red and green, `gap` apart, from the fairway buoy inwards. */
const channel = (x: number, z: number, dx: number, dz: number, spacing: number, pairs: number, gap: number): Buoy[] => [
  at('fairway', x, z),
  ...Array.from({ length: pairs }, (_, i) => {
    const s = (i + 1) * spacing, cx = x + dx * s, cz = z + dz * s
    return [at('port', cx + dz * gap / 2, cz - dx * gap / 2), at('starboard', cx - dz * gap / 2, cz + dx * gap / 2)]
  }).flat(),
]

const island: Buoy[] = [
  // Into the harbour, from the sea in the south.
  ...channel(2800, 10900, 0, -1, 420, 4, 190),
  // Round the reefs off the west coast.
  at('special', -10790, -1090), at('special', -10560, -1130), at('special', -10880, -830), at('special', -10800, -590),
  // Three on the mountain lake.
  at('special', 2050, 380, islandLake.level), at('special', 3300, 260, islandLake.level), at('special', 4300, 330, islandLake.level),
]
const saltwind: Buoy[] = [
  // Up to the mouth of the river.
  ...channel(27000, -310, -1, 0, 600, 4, 220),
  at('special', -6000, -14600), at('special', 22000, 14700), at('fairway', 14000, 14700),
]

/** `map`: the flags of the simulation's world (flight/terrain.ts). */
export function buoysOf(map: { island?: unknown; canyon?: unknown; crimson?: unknown; alps?: unknown; falls?: unknown }): readonly Buoy[] {
  if (map.island) return island
  return map.canyon && !map.crimson && !map.alps && !map.falls ? saltwind : []
}
