/*
The cloud fields of example/Strata-Weather.html: a tileable 96³ volume of Perlin–Worley and
fractal noise in four channels, and a small blue-ish noise that spreads the ray steps. The seed and
the order of the random numbers match the example, so the clouds have the same shapes.
Runs in a worker (noise.worker.ts): it takes about a second.
*/
export const CLOUD_VOLUME = 96
export const CLOUD_JITTER = 128
export interface CloudNoise { volume: Uint8Array<ArrayBuffer>; jitter: Uint8Array<ArrayBuffer> }

export function cloudNoise(size = CLOUD_VOLUME): CloudNoise {
  let seed = 28204
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }
  // The example draws its terrain first.
  for (let i = 0; i < 65536; i++) random()

  const lattice = new Float32Array(32 ** 3 * 6)
  for (let i = 0; i < lattice.length; i += 6) {
    const a = random() * Math.PI * 2, b = random() * 2 - 1, r = Math.sqrt(1 - b * b)
    lattice[i] = Math.cos(a) * r; lattice[i + 1] = b; lattice[i + 2] = Math.sin(a) * r
    lattice[i + 3] = random(); lattice[i + 4] = random(); lattice[i + 5] = random()
  }
  const at = (x: number, y: number, z: number, mask: number) => ((x & mask) + 32 * ((y & mask) + 32 * (z & mask))) * 6
  const fade = (x: number) => x * x * x * (x * (x * 6 - 15) + 10)
  function perlin(x: number, y: number, z: number, n: number) {
    x *= n; y *= n; z *= n
    const a = x | 0, b = y | 0, c = z | 0
    x -= a; y -= b; z -= c
    const u = fade(x), v = fade(y), w = fade(z)
    let sum = 0
    for (let k = 0; k < 2; k++) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const l = at(a + i, b + j, c + k, n - 1)
      sum += ((x - i) * lattice[l] + (y - j) * lattice[l + 1] + (z - k) * lattice[l + 2]) * (i ? u : 1 - u) * (j ? v : 1 - v) * (k ? w : 1 - w)
    }
    return sum
  }
  function worley(x: number, y: number, z: number, n: number) {
    x *= n; y *= n; z *= n
    const a = x | 0, b = y | 0, c = z | 0
    x -= a; y -= b; z -= c
    let nearest = 2
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const l = at(a + i, b + j, c + k, n - 1)
      const dx = x - i - lattice[l + 3], dy = y - j - lattice[l + 4], dz = z - k - lattice[l + 5]
      nearest = Math.min(nearest, dx * dx + dy * dy + dz * dz)
    }
    return Math.max(0, 1 - Math.sqrt(nearest))
  }
  const byte = (v: number) => Math.max(0, Math.min(1, v)) * 255
  const volume = new Uint8Array(size ** 3 * 4)
  for (let k = 0, p = 0; k < size; k++) for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = i / size, y = j / size, z = k / size
    const a = worley(x, y, z, 4), b = worley(x, y, z, 8), c = worley(x, y, z, 16)
    const f = .5 + perlin(x, y, z, 4) * .77 + perlin(x, y, z, 8) * .37 + perlin(x, y, z, 16) * .18 + perlin(x, y, z, 32) * .085
    volume[p++] = byte(f * .62 + a * .25 + b * .1 + c * .03)
    volume[p++] = byte(a * .57 + b * .29 + c * .14)
    volume[p++] = byte(f)
    volume[p++] = byte(c)
  }

  // Ranks of a high-passed random field: neighbours differ, and every value is used equally often.
  const n = CLOUD_JITTER, white = Float32Array.from({ length: n * n }, random)
  const high = white.map((v, i) => v - .25 * (white[i ^ 1] + white[i ^ n] + white[(i + n * n - n) % white.length] + white[(i + 1) % white.length]))
  const jitter = new Uint8Array(n * n)
  Array.from(high.keys()).sort((i, j) => high[i] - high[j]).forEach((i, rank) => { jitter[i] = rank >> 6 })
  return { volume, jitter }
}

let loading: Promise<CloudNoise> | null = null
/** Made once a session, off the main thread. */
export function loadCloudNoise(): Promise<CloudNoise> {
  return loading ??= new Promise<CloudNoise>((resolve, reject) => {
    const worker = new Worker(new URL('./noise.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<CloudNoise>) => { resolve(data); worker.terminate() }
    worker.onerror = event => { reject(new Error(event.message)); worker.terminate() }
  }).catch(error => { loading = null; throw error })
}
