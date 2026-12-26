import { WavePatch } from '../water/WavePatch'
import { Suspense, useEffect, useMemo, useRef } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, type Group, ShaderMaterial, Vector2, Vector4 } from 'three'
import { airfield, gridStep, harbour, islandVertex, shoreLimit, station, stationRoad } from '../../content/maps/archipelago'
import type { FlightWeather } from '../weather/FlightWeather'
import { RangeAtmosphere } from '../range/TrainingRange'
import { surfaceTexture } from '../range/Landscape'
import { groundVertex } from '../range/shaders'
import { islandFragment } from './shader'
import { Airbase } from './Airbase'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { configureKarsts, limestoneLayer, overviewUrl } from './limestone'
import { forest } from './vegetation'

const waveDomain = { west: -shoreLimit, north: -shoreLimit, east: shoreLimit, south: shoreLimit, step: gridStep }

// Independent 1.2 km tiles for frustum culling. The extra outer row extends
// to the horizon without a second coplanar water mesh under the land.
const cells = 60
// Bake a skylight approximation once. Use two radii so that narrow gullies
// and the valleys between distant spurs both recede into shadow.
function skyExposure(x: number, z: number, y: number) {
  let blocked = 0
  for (const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    const near = (islandVertex(x+dx*60,z+dz*60).height-y)/60
    const far = (islandVertex(x+dx*240,z+dz*240).height-y)/240
    blocked += Math.min(1.5,Math.max(0,near,far))
  }
  return Math.max(.39,1.08 - .154*blocked)
}

// Open water is level. Use 80 m patches with a centre sample for reef
// colour, retaining every edge vertex where a full-detail tile may meet it.
function waterIndices() {
  const indices: number[] = [], row = cells+1
  for (let j = 0; j < cells; j += 4) for (let i = 0; i < cells; i += 4) {
    const a = j*row+i, b = a+4*row, centre = a+2*row+2
    function edge(start: number, step: number, boundary: boolean) {
      const stride = boundary ? 1 : 4
      for (let k = 0; k < 4; k += stride) indices.push(centre, start+k*step, start+(k+stride)*step)
    }
    edge(a,row,i === 0)
    edge(b,1,j+4 === cells)
    edge(b+4,-row,i+4 === cells)
    edge(a+4,-1,j === 0)
  }
  return new Uint16Array(indices)
}
const sea = waterIndices()

function tile(xs: number[], zs: number[], horizon = false) {
  const count = xs.length * zs.length
  const pos = new Float32Array(count * 3), zone = new Float32Array(count * 4)
  const exposure = new Float32Array(count)
  const slope = new Float32Array(count * 2)
  let offshore = !horizon
  for (let j = 0; j < zs.length; j++) for (let i = 0; i < xs.length; i++) {
    const x = xs[i], z = zs[j], a = j * xs.length + i
    const s = islandVertex(x, z)
    pos[3*a] = x; pos[3*a+1] = s.height; pos[3*a+2] = z
    zone[4*a] = s.shore; zone[4*a+1] = s.depth; zone[4*a+2] = s.cliff
    zone[4*a+3] = stationRoad(x)
    exposure[a] = s.height > 10 ? skyExposure(x,z,s.height) : 1
    if (s.shore > -80) {
      offshore = false
      slope[2*a] = (islandVertex(x - gridStep, z).height - islandVertex(x + gridStep, z).height) / (2 * gridStep)
      slope[2*a+1] = (islandVertex(x, z - gridStep).height - islandVertex(x, z + gridStep).height) / (2 * gridStep)
    }
  }
  const indices: number[] = []
  if (!offshore) {
    for (let j = 0; j < zs.length-1; j++) for (let i = 0; i < xs.length-1; i++) {
      if (horizon && i === 1 && j === 1) continue
      const a = j*xs.length+i, b = a+xs.length
      indices.push(a,b,a+1,b,b+1,a+1)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setAttribute('zone', new BufferAttribute(zone, 4))
  g.setAttribute('exposure', new BufferAttribute(exposure, 1))
  g.setAttribute('slope', new BufferAttribute(slope, 2))
  g.setIndex(new BufferAttribute(offshore ? sea : new Uint16Array(indices), 1))
  return g
}

export function SeaIslands({ weather }: { weather: FlightWeather }) {
  const low = useThree(s => s.viewport.dpr < 1), gl = useThree(s => s.gl)
  const texture = useMemo(surfaceTexture, [])
  const tiles = useMemo(() => {
    // Separate the horizon so it cannot inflate the bounds of coastal tiles.
    const edge = [-60000,-shoreLimit,shoreLimit,60000]
    const pieces = [tile(edge,edge,true)]
    const axis = (start: number) => Array.from({ length: cells+1 }, (_,i) => start+i*gridStep)
    for (let x = -shoreLimit; x < shoreLimit; x += cells * gridStep) {
      for (let z = -shoreLimit; z < shoreLimit; z += cells * gridStep) pieces.push(tile(axis(x), axis(z)))
    }
    return pieces
  }, [])
  const trees = useMemo(() => forest(low, weather.uniforms.uRefine), [low, weather])
  useFrame(({ camera }) => trees.update(camera.position))
  useEffect(() => () => trees.dispose(), [trees])
  useEffect(() => weather.followSun(sun => trees.castShade(gl, sun)), [weather, trees, gl])
  const material = useMemo(() => new ShaderMaterial({
    vertexShader: groundVertex, fragmentShader: islandFragment,
    defines: { TROPICAL: 1, ...(low ? { LOW_DETAIL: 1 } : {}) },
    uniforms: {
      ...weather.uniforms, uShade: { value: trees.shade }, uSurface: { value: texture },
      uStrip: { value: new Vector4(airfield.x, airfield.z, airfield.length / 2, airfield.width / 2) },
      uStation: { value: new Vector2(station.x, station.z) }, uPort: { value: new Vector2(harbour.x, harbour.z) },
    },
  }), [texture, weather, low, trees])
  useEffect(() => () => material.dispose(), [material])
  useEffect(() => () => { texture.dispose(); tiles.forEach(t => t.dispose()) }, [texture, tiles])
  return <>
    <RangeAtmosphere weather={weather} surface={texture} />
    <WavePatch terrain={material} tiles={tiles} domain={waveDomain} />
    <group dispose={null}>{tiles.map((geometry, i) => <mesh key={i} geometry={geometry} material={material} />)}</group>
    <Suspense fallback={null}><KarstLayer low={low} weather={weather} /></Suspense>
    <primitive object={trees.group} />
    <Suspense fallback={null}><Airbase /></Suspense>
  </>
}

function KarstLayer({ low, weather }: { low: boolean; weather: FlightWeather }) {
  const { scene } = useLoader(GLTFLoader, overviewUrl, configureKarsts)
  const invalidate = useThree(state => state.invalidate)
  const root = useRef<Group>(null)
  const layer = useRef<ReturnType<typeof limestoneLayer> | null>(null)
  useEffect(() => {
    const rocks = layer.current = limestoneLayer(scene, invalidate, weather.uniforms.uRefine)
    root.current!.add(rocks.group)
    invalidate()
    return () => {
      rocks.group.removeFromParent()
      rocks.dispose()
      layer.current = null
    }
  }, [scene, invalidate, weather])
  // After the chase camera moves, before FlightEffects draws at priority 1.
  useFrame(({camera, size}, dt) => layer.current?.update(camera,low,dt,size.height), .5)
  return <group ref={root} dispose={null} />
}
