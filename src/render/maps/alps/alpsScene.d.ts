import type { Group, PerspectiveCamera, Vector3, WebGLRenderer } from 'three'
import type { AlpsWorld } from '../../../content/maps/alpsWorld'
import type { BakeSlice, FlightWeather } from '../../weather/FlightWeather'
import type { AlpsArt } from './alpsArt'

export type AlpsQuality = 'low' | 'medium' | 'high'
export interface AlpsScene {
  readonly group: Group
  /** Rebakes the sunlight when the bake size changes. Call once before the first frame. */
  setQuality(quality: AlpsQuality): void
  /**
  Bakes the shadows of the light (`towards` it, unit length). Run it to the end, or a slice a frame:
  then a rough version shows after the first slice, and fades into the sharp one at the end.
  */
  setSun(towards: Vector3, atOnce?: boolean): Generator<BakeSlice, void>
  /** Picks the terrain patches for `camera`; call every frame after it moves. `dt`: simulation seconds. */
  update(camera: PerspectiveCamera, dt: number): void
  dispose(): void
}
export const ALPS_QUALITY: Record<AlpsQuality, { lodRange: number; trees: number; treeStep: number; water: number; detail: 0 | 1; light: number }>
/** `weather`: the flight's shared uniforms, for the water and the light. Call `setSun` before the first frame. */
export function createAlpsScene(renderer: WebGLRenderer, world: AlpsWorld, art: AlpsArt, options: { weather: FlightWeather['uniforms'] }): AlpsScene
