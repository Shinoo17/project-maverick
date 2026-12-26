/*
The land of Worldsend Falls, decoded from public/falls/terrain.bin (written by scripts/falls/build.mjs).
The simulation and the renderer read the same arrays, so the jet hits the ground that is drawn.

The map is two heightfields joined by cliffs. `sd` is the signed distance to the cliff edge: negative
on the plateau, where `bed` holds the ground, and positive in the gorge and on the plain, where `low`
does. The cliffs are columns along that edge (`rims`), each with the reach of its rock at `wallRows`
heights (`walls`), so ledges and overhangs are solid as drawn.

1 unit = 1 m, y is altitude. Samples sit at the middle of their cells.
*/
export const fallsExtent = 20_480
/** Surface of the lower river. */
export const lowerWater = 100
/** Samples per side: `sd`, `low` and `level` 40 m apart, `bed` 20 m. */
export const lowSize = 1024, topSize = 2048
/** The stream near the falls: 40 m cells from this corner. */
export const streamGrid = { x: -4720, z: -5040, cell: 40, width: 262, height: 384 } as const
/** The current of the whole upper river. */
export const flowGrid = { x: -20_480, z: -15_800, cell: 40, width: 1024, height: 653 } as const
/** Numbers per column in `rims`. */
export const RIM = { x: 0, z: 1, nx: 2, nz: 3, u: 4, flow: 5, crown: 6, bottom: 7, back: 8, wet: 9, size: 10 } as const

export interface FallsSheet { name: string; columns: number; upstream: number; rows: number; length: number; u0: number; lip: Float32Array; profile: Float32Array; river: Float32Array }
export interface FallsField {
  sd: Float32Array
  /** Signed distance to the lip of each falls (512 × 512), negative on the plateau. */
  fallA: Float32Array
  fallB: Float32Array
  /** Ground over the lower water, negative under it. */
  low: Float32Array
  /** Ground of the plateau, river beds included. */
  bed: Float32Array
  /** Surface of the upper water. It runs on under the ground where there is none. */
  level: Float32Array
  flow: Uint8Array
  streamU: Float32Array
  streamT: Float32Array
  rims: Float32Array
  walls: Float32Array
  wallRows: number
  /** The cliff edges: runs of columns, closed around the flat-topped mountains. */
  loops: readonly { columns: number; open: boolean; length: number }[]
  sheets: readonly FallsSheet[]
  /** x, y, z, radius, turn, squash. */
  rocks: Float32Array
  /** Thin falls: columns per falls, and x, z, nx, nz, u, top, foot of each. */
  ribbonColumns: readonly number[]
  ribbons: Float32Array
  textures: Record<'noise' | 'canopy' | 'rock' | 'fall', Uint8Array>
}

interface Section { name: string; offset: number; bytes: number; type: 'grid' | 'bytes' | 'floats'; width: number; step: number; channels: number }
interface Header { sections: Section[]; wallRows: number; sheets: Omit<FallsSheet, 'lip' | 'profile' | 'river'>[]; ribbons: number[]; rims: { columns: number; open: boolean; length: number }[] }

export async function decodeFallsTerrain(packed: Uint8Array<ArrayBuffer>): Promise<FallsField> {
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const raw = new Uint8Array(await new Response(stream).arrayBuffer())
  const length = new DataView(raw.buffer).getUint32(0, true), body = 4 + length
  const header = JSON.parse(new TextDecoder().decode(raw.subarray(4, body))) as Header
  const find = (name: string) => {
    const section = header.sections.find(entry => entry.name === name)
    if (!section) throw new Error(`Worldsend Falls: terrain.bin has no ${name}`)
    return section
  }
  /** Each number is stored as its difference from what its three neighbours predict. */
  const grid = (name: string) => {
    const { offset, bytes, width, step } = find(name), n = bytes / 2, at = body + offset, steps = new Int32Array(n), out = new Float32Array(n)
    for (let i = 0, x = 0; i < n; i++) {
      const up = i >= width ? steps[i - width] : 0, z = raw[at + i] | raw[at + n + i] << 8
      steps[i] = (x ? steps[i - 1] + up - (i >= width ? steps[i - width - 1] : 0) : up) + ((z >> 1) ^ -(z & 1)) << 16 >> 16
      out[i] = steps[i] * step
      if (++x === width) x = 0
    }
    return out
  }
  /** Heights over 4 km pass the signed range. */
  const unsigned = (values: Float32Array, step: number) => { for (let i = 0; i < values.length; i++) if (values[i] < 0) values[i] += 65536 * step; return values }
  const channels = (name: string) => {
    const { offset, bytes, width, channels: count } = find(name), n = bytes / count, out = new Uint8Array(bytes)
    for (let c = 0, at = body + offset; c < count; c++) for (let i = 0, a = 0; i < n; i++, at++) { a = (i % width ? a : 0) + raw[at] & 255; out[i * count + c] = a }
    return out
  }
  const floats = (name: string) => { const { offset, bytes } = find(name); return new Float32Array(raw.buffer.slice(body + offset, body + offset + bytes)) }
  return {
    sd: grid('sd'), fallA: grid('fallA'), fallB: grid('fallB'), low: grid('low'), bed: unsigned(grid('bed'), find('bed').step), level: unsigned(grid('level'), find('level').step),
    flow: channels('flow'), // The second falls' stream starts at 20,000, past the signed range.
    streamU: grid('streamU').map(u => u < -8000 ? u + 32768 : u), streamT: grid('streamT'),
    rims: floats('rims'), walls: grid('walls'), wallRows: header.wallRows, loops: header.rims,
    sheets: header.sheets.map((sheet, i) => ({ ...sheet, lip: floats(`lip${i}`), profile: floats(`profile${i}`), river: floats(`river${i}`) })),
    rocks: floats('rocks'), ribbonColumns: header.ribbons, ribbons: floats('ribbons'),
    textures: { noise: channels('noise'), canopy: channels('canopy'), rock: channels('rock'), fall: channels('fall') },
  }
}

/** Reads a square grid of `n` samples per side over the whole map, clamped at its sides. */
export function readGrid(values: Float32Array, n: number, x: number, z: number) {
  const scale = n / (2 * fallsExtent), u = Math.min(n - 1.001, Math.max(0, (x + fallsExtent) * scale - .5)), v = Math.min(n - 1.001, Math.max(0, (z + fallsExtent) * scale - .5))
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * n + i
  return (values[k] * (1 - a) + values[k + 1] * a) * (1 - b) + (values[k + n] * (1 - a) + values[k + n + 1] * a) * b
}
