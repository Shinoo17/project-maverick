import { WavePatch } from '../water/WavePatch'
import type { FlightWeather } from '../weather/FlightWeather'
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BufferAttribute, BufferGeometry, DataTexture, LinearFilter, LinearMipmapLinearFilter,
  Mesh, RepeatWrapping, ShaderMaterial, Vector4,
} from 'three'
import { bridgeSolids, CANYON, spireSolids } from '../../content/maps/canyon'
import { CELL, landscape, region, riverCentre, riverWidth, solar, TILE } from '../../content/maps/saltwind'
import { hash } from '../../content/maps/terrainNoise'
import { groundFragment, groundVertex } from './shaders'

const waveDomain = { ...region, step: CELL }

// One small, seamless mip chain. RG are the slopes of the same height field,
// B is fractal noise for soil, shoreline and foam, A is fine grain.
export function surfaceTexture() {
  const size = 256, n = size * size
  const data = new Uint8Array(n * 4), field = new Float32Array(n)
  for (let period = 8; period <= size; period *= 2) {
    const mask = period - 1
    const sample = (x: number, y: number) => hash((x & mask) + period, y & mask)
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const sx = i * period / size, sy = j * period / size
      const x = Math.floor(sx), y = Math.floor(sy), dx = sx - x, dy = sy - y
      const a = dx * dx * (3 - 2 * dx), b = dy * dy * (3 - 2 * dy)
      const lo = sample(x, y) * (1 - a) + sample(x + 1, y) * a
      const hi = sample(x, y + 1) * (1 - a) + sample(x + 1, y + 1) * a
      field[j * size + i] += (lo + (hi - lo) * b - .5) * (8 / period) ** .73
    }
  }
  const byte = (v: number) => Math.min(255, Math.max(0, 128 + 255 * v))
  const at = (x: number, y: number) => field[(y & 255) * size + (x & 255)]
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = (j * size + i) * 4
    data[k] = byte(2.3 * (at(i + 1, j) - at(i - 1, j)))
    data[k + 1] = byte(2.3 * (at(i, j + 1) - at(i, j - 1)))
    data[k + 2] = byte(.72 * at(i, j))
    data[k + 3] = hash(i, j) * 255
  }
  const texture = new DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = texture.needsUpdate = true
  return texture
}

const side = TILE / CELL
function buildTile(x0: number, z0: number) {
  const length = (side + 1) ** 2
  const positions = new Float32Array(length * 3), slopes = new Float32Array(length * 2)
  const zones = new Float32Array(length * 4), indices = new Uint16Array(side * side * 6)
  let k = 0
  for (let j = 0; j <= side; j++) for (let i = 0; i <= side; i++) {
    const x = x0 + i * CELL, z = z0 + j * CELL
    const a = j * (side + 1) + i, b = a + side + 1
    const { height, shore, green } = landscape(x, z)
    positions[3 * a] = x; positions[3 * a + 1] = height; positions[3 * a + 2] = z
    zones[4 * a] = shore; zones[4 * a + 1] = green; zones[4 * a + 2] = riverCentre(x); zones[4 * a + 3] = riverWidth(x)
    // Central differences across tile boundaries keep the lighting seamless.
    slopes[2 * a] = (landscape(x - CELL, z).height - landscape(x + CELL, z).height) / (2 * CELL)
    slopes[2 * a + 1] = (landscape(x, z - CELL).height - landscape(x, z + CELL).height) / (2 * CELL)
    if (i === side || j === side) continue
    indices[k++] = a; indices[k++] = b; indices[k++] = a + 1
    indices[k++] = b; indices[k++] = b + 1; indices[k++] = a + 1
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setAttribute('slope', new BufferAttribute(slopes, 2))
  geometry.setAttribute('zone', new BufferAttribute(zones, 4))
  geometry.setIndex(new BufferAttribute(indices, 1))
  geometry.computeBoundingSphere()
  return geometry
}

// A single outer skirt, sharing the shoreline tiles' shader. Extending just the
// four outer edges leaves no coplanar ocean under the land and no far z-fighting.
function seaSkirt() {
  const pos: number[] = [], zones: number[] = [], index: number[] = []
  const { west, east, north, south } = region
  for (const z of [-1e7, north, south, 1e7]) for (const x of [-1e7, west, east, 1e7]) {
    pos.push(x, 0, z); zones.push(-3000, 0, 0, 0)
  }
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
    if (i === 1 && j === 1) continue
    const a = j * 4 + i
    index.push(a, a + 4, a + 1, a + 4, a + 5, a + 1)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('zone', new BufferAttribute(new Float32Array(zones), 4))
  g.setAttribute('slope', new BufferAttribute(new Float32Array(32), 2))
  g.setIndex(index)
  return g
}

export function Landscape({ low, texture, weather }: { low: boolean; texture: DataTexture; weather: FlightWeather }) {
  const group = useRef<Mesh[]>([])
  const tiles = useMemo(() => {
    const result: BufferGeometry[] = []
    for (let x = region.west; x < region.east; x += TILE) {
      for (let z = region.north; z < region.south; z += TILE) result.push(buildTile(x, z))
    }
    return result
  }, [])
  const skirt = useMemo(seaSkirt, [])
  const material = useMemo(() => new ShaderMaterial({
    defines: { ...(low ? { LOW_DETAIL: 1 } : {}), BRIDGES: bridgeSolids.length, STACKS: spireSolids.length },
    vertexShader: groundVertex, fragmentShader: groundFragment,
    uniforms: {
      ...weather.uniforms, uSurface: { value: texture },
      uBridges: { value: bridgeSolids.map(() => new Vector4()) },
      uStacks: { value: spireSolids.map(s => new Vector4(s.x, s.z, s.radius, s.top)) },
      uPortals: { value: new Vector4(...CANYON.tunnels.flat()) },
      uSolar: { value: new Vector4(solar.x, solar.z, 350, 420) },
    },
  }), [low, texture, weather])
  // Shadows of the bridge decks: their footprints, projected along the light.
  useEffect(() => weather.followSun(sun => {
    material.uniforms.uBridges.value.forEach((at: Vector4, i: number) => {
      const d = bridgeSolids[i].deck
      at.set(d.x - sun.x / sun.y * d.y, d.z - sun.z / sun.y * d.y, d.dx, d.dz)
    })
  }), [weather, material])
  useFrame(({ camera }) => {
    for (const mesh of group.current) {
      const sphere = mesh.geometry.boundingSphere!
      mesh.visible = camera.position.distanceToSquared(sphere.center) < (camera.far + sphere.radius) ** 2
    }
  })
  useEffect(() => () => material.dispose(), [material])
  useEffect(() => () => {
    tiles.forEach(tile => tile.dispose()); skirt.dispose()
  }, [tiles, skirt])
  return <group dispose={null}>
    <WavePatch terrain={material} tiles={tiles} domain={waveDomain} />
    {tiles.map((geometry, i) => <mesh key={i} geometry={geometry} material={material} ref={mesh => { if (mesh) group.current[i] = mesh }} />)}
    <mesh geometry={skirt} material={material} />
  </group>
}
