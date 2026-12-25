/*
The minimap's picture: height as shade and light from the north-west, water dark. North (+X) is up and
east (+Z) is right. Sampling a map is slow (the Saltwind ground is built as it is asked for), so the
picture is made in slices of a few milliseconds and the caller draws the last one meanwhile.
*/
import { surfaceBelow, waterLevel, type TerrainMap } from '../../game/flight/terrain'
import { waterAt } from '../../game/flight/water'

/** A square window on the map: its centre, and the metres from the centre to each side. */
export interface MapWindow { x: number; z: number; half: number }
export interface Relief { window: MapWindow; size: number; pixels: Uint8ClampedArray<ArrayBuffer> }

const low = [58, 74, 72], high = [218, 222, 214], water = [14, 46, 70], outside = 0.45
const mix = (a: number, b: number, t: number) => a + (b - a) * t

export function* drawRelief(map: TerrainMap, window: MapWindow, size: number, inside: (x: number, z: number) => boolean): Generator<undefined, Relief> {
  // One extra row and column at the south-east, for the slope of the last pixels.
  const n = size + 1, step = 2 * window.half / size, heights = new Float32Array(n * n), wet = new Uint8Array(size * size)
  const north = window.x + window.half, west = window.z - window.half
  let min = Infinity, max = -Infinity
  for (let row = 0; row < n; row++) {
    const x = north - (row + .5) * step
    for (let col = 0; col < n; col++) {
      const z = west + (col + .5) * step, h = Math.max(waterLevel(map, x, z), surfaceBelow(map, x, Infinity, z))
      heights[row * n + col] = h
      if (row < size && col < size) wet[row * size + col] = waterAt(map, x, z) || (map.islands && h <= .5) ? 1 : 0
      min = Math.min(min, h); max = Math.max(max, h)
    }
    if (row % 2) yield
  }
  const span = Math.max(120, max - min), pixels = new Uint8ClampedArray(size * size * 4)
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
    const at = row * n + col, h = heights[at], out = 4 * (row * size + col)
    // Light from the north-west: a slope that rises to the south-east is lit.
    const rise = (heights[at + n] - h + heights[at + 1] - h) / step
    const light = 1 + Math.max(-.42, Math.min(.42, rise * .4)), t = Math.sqrt(Math.max(0, h - min) / span)
    const shade = inside(north - (row + .5) * step, west + (col + .5) * step) ? 1 : outside
    for (let c = 0; c < 3; c++) pixels[out + c] = shade * (wet[row * size + col] ? water[c] : mix(low[c], high[c], t) * light)
    pixels[out + 3] = 255
  }
  return { window: { ...window }, size, pixels }
}
