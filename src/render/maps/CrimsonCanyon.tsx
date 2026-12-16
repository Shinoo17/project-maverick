import { WavePatch } from '../water/WavePatch'
import { CrimsonScatter } from './CrimsonScatter'
import { useEffect, useMemo } from 'react'
import { BufferAttribute, BufferGeometry, DoubleSide, ShaderMaterial, Vector3 } from 'three'
import {
  crimsonExtent, crimsonStep, crimsonVertex, tributaries, tributaryAt, tunnelLimits, tunnelSection, vaults, vaultSection,
} from '../../content/maps/crimson'
import { RangeAtmosphere } from '../range/TrainingRange'
import { surfaceTexture } from '../range/Landscape'
import { SUN_POSITION, type FlightWeather } from '../weather/FlightWeather'
import { crimsonFragment, crimsonVertexShader } from './crimsonShader'

const waveDomain = { west: -5100, north: -5100, east: 5100, south: 5100, step: crimsonStep }

// Bake sunlight from the next ridge, looking along the shared (1,6,3) sun vector.
// Render extra foothills beyond the boundary so the edge is never a cut through rock.
function plateau() {
  const n = 2*crimsonExtent/crimsonStep+1
  const pos = new Float32Array(n*n*3), light = new Float32Array(n*n)
  const index = new Uint32Array((n-1)*(n-1)*6)
  const axis = (i: number) => {
    const v = i*crimsonStep-crimsonExtent
    return v + Math.sign(v)*Math.pow(Math.max(0, Math.abs(v)-5100)/500,3)*9400
  }
  let k = 0
  const shade = new Float32Array(n*n)
  for (let j = n-1; j >= 0; j--) for (let i = 0; i < n; i++) {
    const a = j*n+i, b = a+n
    const y = crimsonVertex(i,j)
    pos[3*a] = axis(i); pos[3*a+1] = y; pos[3*a+2] = axis(j)
    let shadow = i+1 < n && j+3 < n ? shade[a+3*n+1] - 6*crimsonStep : -1000
    // The arch itself also shades the path below its roof.
    for (const arch of vaults) {
      const x = pos[3*a]-arch.x, z = pos[3*a+2]-arch.z
      if (Math.abs(x) > 1100 || Math.abs(z) > 1100) continue
      const drop = arch.opening+arch.thickness*.6-y
      if (drop <= 0) continue
      const u = arch.alongX ? x+drop/6 : z+drop/2
      if (Math.abs(u) > arch.span) continue
      const v = arch.alongX ? z+drop/2 : x+drop/6
      const section = vaultSection(arch,u)
      shadow = Math.max(shadow,y+2*(section.depth-Math.abs(v-section.offset)))
    }
    const creek = tributaryAt(pos[3*a])
    const s = Math.abs(pos[3*a])
    if (s > creek.entry-350 && s < creek.exit+350 && y < creek.clearance) {
      const u = pos[3*a+2]-creek.z(s)
      if (Math.abs(u) < creek.span) {
        const { start, end } = tunnelLimits(creek,u)
        const cover = Math.min(s-start,end-s,creek.span-Math.abs(u))
        shadow = Math.max(shadow, y+cover+65)
      }
    }
    shade[a] = Math.max(y,shadow)
    light[a] = Math.min(1,Math.max(0,.6+(y-shadow)/130))
    if (i === n-1 || j === n-1) continue
    index[k++] = a; index[k++] = b; index[k++] = a+1
    index[k++] = b; index[k++] = b+1; index[k++] = a+1
  }
  const mesh = new BufferGeometry()
  mesh.setAttribute('position',new BufferAttribute(pos,3))
  mesh.setAttribute('sun',new BufferAttribute(light,1))
  mesh.setIndex(new BufferAttribute(index,1))
  mesh.computeVertexNormals()
  return mesh
}

function archesAndTunnels() {
  const pos: number[] = [], index: number[] = [], light: number[] = []
  const steps = 128, sides = 40
  for (const arch of vaults) {
    const start = light.length
    for (let i = 0; i <= steps; i++) {
      const u = arch.span*(2*i/steps-1)
      const section = vaultSection(arch,u)
      for (let j = 0; j < sides; j++) {
        const angle = 2*Math.PI*j/sides
        const v = section.offset + Math.cos(angle)*section.depth
        const y = section.centre + Math.sin(angle)*section.radius
        pos.push(arch.x+(arch.alongX ? u : v),y,arch.z+(arch.alongX ? v : u))
        light.push(Math.min(1, Math.max(0, .65+Math.sin(angle))))
        const a = start+i*sides+j, b = start+i*sides+(j+1)%sides
        if (i < steps) index.push(a,b,a+sides,b,b+sides,a+sides)
        if ((i === 0 || i === steps) && j > 0 && j < sides-1) index.push(start+i*sides,a,b)
      }
    }
  }
  // Join the underside to the top of the ridge at the irregular mouth of
  // each tunnel. Cosine spacing puts more samples on the steep lips.
  const rows = 80, columns = 96
  for (const creek of tributaries) {
    const first = light.length
    for (let i = 0; i <= rows; i++) {
      const u = creek.span*(2*i/rows-1)
      const { start, end } = tunnelLimits(creek,u)
      for (let j = 0; j < 2*columns; j++) {
        const run = .5-.5*Math.cos(Math.PI*j/columns)
        const s = start+(end-start)*run
        const { bottom, top } = tunnelSection(creek,s,u,run)
        const underside = j < columns
        pos.push(creek.sign*s,underside ? bottom : top,creek.z(s)+u)
        light.push(underside ? .36*Math.exp(-12*Math.min(run,1-run)) : 1)
        if (i === rows) continue
        const a = first+i*2*columns+j, b = first+i*2*columns+(j+1)%(2*columns)
        index.push(a,b,a+2*columns,b,b+2*columns,a+2*columns)
      }
    }
  }
  const mesh = new BufferGeometry()
  mesh.setAttribute('position',new BufferAttribute(new Float32Array(pos),3))
  mesh.setAttribute('sun',new BufferAttribute(new Float32Array(light),1))
  mesh.setIndex(index)
  mesh.computeVertexNormals()
  return mesh
}

export function CrimsonCanyon({ weather }: { weather: FlightWeather }) {
  const scene = useMemo(() => {
    const surface = surfaceTexture()
    const material = new ShaderMaterial({
      defines: { CRIMSON: 1 }, side: DoubleSide, vertexShader: crimsonVertexShader, fragmentShader: crimsonFragment,
      uniforms: { ...weather.uniforms, uSurface: { value: surface }, uSun: { value: new Vector3(...SUN_POSITION).normalize() } },
    })
    const land = plateau()
    return { surface, material, land, tiles: [land], rock: archesAndTunnels() }
  }, [weather])
  useEffect(() => () => {
    scene.land.dispose(); scene.rock.dispose(); scene.material.dispose(); scene.surface.dispose()
  }, [scene])
  return <>
    <RangeAtmosphere surface={scene.surface} weather={weather} />
    <WavePatch terrain={scene.material} tiles={scene.tiles} domain={waveDomain} />
    <mesh geometry={scene.land} material={scene.material} />
    <mesh geometry={scene.rock} material={scene.material} />
    <CrimsonScatter />
  </>
}
