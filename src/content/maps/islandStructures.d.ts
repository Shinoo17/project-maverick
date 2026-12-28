import type { BufferGeometry } from 'three'

/** A simple shape an aircraft can hit. `y` is the foot of a box or a cylinder and the middle of a ball; `w` and `d` are half sides. */
export type IslandSolid =
  | { t: 'box'; x: number; y: number; z: number; w: number; h: number; d: number; cos: number; sin: number }
  | { t: 'cylinder'; x: number; y: number; z: number; r: number; h: number }
  | { t: 'ball'; x: number; y: number; z: number; r: number }
  | { t: 'rod'; ax: number; ay: number; az: number; bx: number; by: number; bz: number; r: number }
export interface IslandPart { solids: IslandSolid[]; geometry(): BufferGeometry }
export interface IslandStructureLayout {
  runway: { x: number; z: number; angle: number; elev: number }
  village: { x: number; z: number }
  harbour: { x: number; z: number }
  roads: readonly (readonly (readonly [number, number])[])[]
}
export function buildBase(layout: IslandStructureLayout, ground: (x: number, z: number) => number): IslandPart
export function buildDish(): { ground: IslandPart; alidade: IslandPart; reflector: IslandPart }
export const DISH: { scale: number; radius: number; axis: number; depth: number; offset: number }
export function dishFace(r: number): number
export function dishBack(r: number): number
export function dishPose(seconds: number): { azimuth: number; elevation: number }
