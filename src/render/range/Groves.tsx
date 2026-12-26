import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, UniformsLib, UniformsUtils } from 'three'
import { landscape, region, riverCentre, riverWidth, solar, TILE } from '../../content/maps/saltwind'
import { hash } from '../../content/maps/terrainNoise'
import { centreZ } from '../../content/maps/canyon'
import type { FlightWeather } from '../weather/FlightWeather'

// Batch small crowns by tile. Opaque crowns use no alpha
// textures or shadow maps. Sink roots into slopes, taper out before culling.
const vertex = /* glsl */ `
attribute vec4 offset;
uniform float extent;
uniform vec2 uRefine;
uniform vec3 uSun, uSunTint, uAirTint;
uniform float uSunlight;
varying vec3 tint;
#include <fog_pars_vertex>
void main() {
  float distanceM = distance(position,cameraPosition);
  float scale = (1. - smoothstep(extent*.54,extent,distanceM));
  vec3 pos = position + offset.xyz * scale;
  vec4 mvPosition = viewMatrix * vec4(pos,1.);
  gl_Position = projectionMatrix * mvPosition;
  float sun = clamp(.68 + .045*offset.z + offset.y*.038, .28,1.3);
  tint = mix(vec3(.023,.055,.029),vec3(.105,.154,.048),offset.w*.01)*sun*uAirTint;
  // Leaves against the sun let some of it through.
  tint += vec3(.085,.105,.028)*(.3+.05*max(0.,offset.y))*uSunTint*uSunlight*uRefine.x*pow(clamp(dot(normalize(pos-cameraPosition),uSun),0.,1.),3.);
  #include <fog_vertex>
}
`
const fragment = /* glsl */ `
varying vec3 tint;
#include <fog_pars_fragment>
void main() {
  gl_FragColor = vec4(tint,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

function forestTile(x0: number, z0: number) {
  const trees: number[] = []
  let seed = 0
  const rand = () => hash(x0 + seed++, z0 + 198)
  function grove(cx: number, cz: number, size: number, radius: number) {
    for (let j = 0; j < size; j++) {
      const a = rand() * Math.PI * 2, r = radius * Math.sqrt(rand())
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r
      if (Math.abs(z) < 290 && x > -600 && x < 2000) continue
      if (x > 2580 && x < 21800 && Math.abs(z - centreZ(x)) < 2140) continue
      if ((x - solar.x) ** 2 + (z - solar.z) ** 2 < 435 ** 2) continue
      const s = landscape(x, z)
      if (x > 1400 && x < 24200 && Math.abs(z - riverCentre(x)) < riverWidth(x) + 30) continue
      if (s.shore < 53 || s.height > 920 || s.green < .36) continue
      if (Math.abs(landscape(x + 8, z + 8).height - s.height) > 5) continue
      trees.push(x, s.height, z, 10 + rand() * 16)
    }
  }
  for (let i = 0; i < 54; i++) {
    const cx = x0 + rand() * TILE, cz = z0 + rand() * TILE
    const s = landscape(cx, cz)
    if (s.shore < -80 || s.height > 900 || s.green < .37) continue
    grove(cx, cz, 12 + Math.floor(rand() * 27), 54 + rand() * 118)
  }
  // Follow the lake rim and the farm lanes in smaller stands.
  if (x0 >= -TILE && x0 < TILE && z0 >= -2 * TILE && z0 < TILE) {
    for (let i = 0; i < 210; i++) {
      const x = x0 + rand() * TILE, z = z0 + rand() * TILE
      const s = landscape(x, z)
      if (s.shore > 50 && s.shore < 365) grove(x, z, 19, 84)
      if (z > 1690 && z < 4100 && i % 4 === 0) grove(x, z, 16, 66)
    }
  }
  if (!trees.length) return null
  const count = trees.length / 4
  const positions = new Float32Array(count * 15)
  const offsets = new Int8Array(count * 20)
  const indices = new Uint16Array(count * 12)
  for (let i = 0; i < count; i++) {
    const h = trees[4*i+3], first = i*5
    for (let j = 0; j <= 4; j++) {
      const k = first + j, angle = j*Math.PI/2 + h
      positions[k*3] = trees[4*i]; positions[k*3+1] = trees[4*i+1]; positions[k*3+2] = trees[4*i+2]
      offsets[k*4] = j === 4 ? 0 : Math.round(Math.sin(angle)*h*.42)
      offsets[k*4+1] = j === 4 ? Math.round(h) : -3
      offsets[k*4+2] = j === 4 ? 0 : Math.round(Math.cos(angle)*h*.42)
      offsets[k*4+3] = Math.floor(h*8)%100
      if (j === 4) break
      indices[i*12+j*3] = k
      indices[i*12+j*3+1] = first+(j+1)%4
      indices[i*12+j*3+2] = first+4
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions,3))
  geometry.setAttribute('offset', new BufferAttribute(offsets,4))
  geometry.setIndex(new BufferAttribute(indices,1))
  geometry.computeBoundingSphere()
  geometry.boundingSphere!.radius += 30
  return geometry
}

export function Groves({ low, weather }: { low: boolean; weather: FlightWeather }) {
  const extent = low ? 2900 : 5000
  const meshes = useRef<Mesh[]>([])
  const material = useMemo(() => new ShaderMaterial({
    vertexShader: vertex, fragmentShader: fragment, fog: true,
    uniforms: { ...UniformsUtils.clone(UniformsLib.fog), extent: { value: 5000 }, uAirTint: weather.uniforms.uAirTint, uSun: weather.uniforms.uSun, uSunTint: weather.uniforms.uSunTint, uSunlight: weather.uniforms.uSunlight, uRefine: weather.uniforms.uRefine },
  }), [weather])
  const tiles = useMemo(() => {
    const forest: BufferGeometry[] = []
    for (let x = region.west; x < region.east; x += TILE) {
      for (let z = region.north; z < region.south; z += TILE) {
        const tile = forestTile(x, z)
        if (!tile) continue
        forest.push(tile)
      }
    }
    return forest
  }, [])
  useFrame(({ camera }) => {
    material.uniforms.extent.value = extent
    for (const mesh of meshes.current) {
      const s = mesh.geometry.boundingSphere!
      mesh.visible = camera.position.distanceToSquared(s.center) < (extent + s.radius) ** 2
    }
  })
  useEffect(() => () => {
    tiles.forEach(tile => tile.dispose()); material.dispose()
  }, [material, tiles])
  return <group dispose={null}>{tiles.map((tile, i) =>
    <mesh key={i} ref={m => { if (m) meshes.current[i] = m }} geometry={tile} material={material} />)}
  </group>
}
