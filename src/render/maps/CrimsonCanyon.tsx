import { WavePatch } from '../water/WavePatch'
import { CrimsonScatter } from './CrimsonScatter'
import { useEffect, useMemo, useState } from 'react'
import { BufferAttribute, BufferGeometry, DoubleSide, ShaderMaterial, type Vector3 } from 'three'
import {
  crimsonExtent, crimsonStep, crimsonVertex, tributaries, tributaryAt, tunnelLimits, tunnelSection, vaults, vaultSection,
} from '../../content/maps/crimson'
import { RangeAtmosphere } from '../range/TrainingRange'
import { surfaceTexture } from '../range/Landscape'
import type { FlightWeather } from '../weather/FlightWeather'
import { crimsonFragment, crimsonVertexShader } from './crimsonShader'

const waveDomain = { west: -5100, north: -5100, east: 5100, south: 5100, step: crimsonStep }

const side = 2*crimsonExtent/crimsonStep+1

// Render extra foothills beyond the boundary so the edge is never a cut through rock. The outermost
// row runs on past the horizon of the highest Playground flight.
function plateau() {
  const n = side
  const pos = new Float32Array(n*n*3)
  const index = new Uint32Array((n-1)*(n-1)*6)
  const axis = (i: number) => {
    const v = i*crimsonStep-crimsonExtent
    if (i === 0 || i === n-1) return Math.sign(v)*60000
    return v + Math.sign(v)*Math.pow(Math.max(0, Math.abs(v)-5100)/500,3)*9400
  }
  let k = 0
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j*n+i, b = a+n
    pos[3*a] = axis(i); pos[3*a+1] = crimsonVertex(i,j); pos[3*a+2] = axis(j)
    if (i === n-1 || j === n-1) continue
    index[k++] = a; index[k++] = b; index[k++] = a+1
    index[k++] = b; index[k++] = b+1; index[k++] = a+1
  }
  const mesh = new BufferGeometry()
  mesh.setAttribute('position',new BufferAttribute(pos,3))
  mesh.setAttribute('sun',new BufferAttribute(new Float32Array(n*n),1))
  mesh.setIndex(new BufferAttribute(index,1))
  mesh.computeVertexNormals()
  return mesh
}

/**
Bakes sunlight on the plateau: walks the grid away from the light, row by row, and lowers the
shadow of the row before it by the light's slope. Yields between rows, so a moving sun costs little a frame.
*/
function* lightPlateau(mesh: BufferGeometry, sun: Vector3) {
  const n = side, pos = mesh.attributes.position.array, light = mesh.attributes.sun.array as Float32Array
  const alongX = Math.abs(sun.x) > Math.abs(sun.z)
  const lead = alongX ? sun.x : sun.z, across = alongX ? sun.z : sun.x
  const step = Math.sign(lead) || 1, lean = across/Math.max(1e-6,Math.abs(lead)), drop = crimsonStep*sun.y/Math.max(1e-6,Math.abs(lead))
  const whole = Math.floor(lean), part = lean-whole
  const kx = sun.x/sun.y, kz = sun.z/sun.y
  // One row at a time; shadows of the row nearer the light, by place across it.
  let before = new Float32Array(n).fill(-1000), row = new Float32Array(n)
  for (let r = 0; r < n; r++) {
    const m = step > 0 ? n-1-r : r
    for (let c = 0; c < n; c++) {
      const a = alongX ? c*n+m : m*n+c
      const x = pos[3*a], y = pos[3*a+1], z = pos[3*a+2]
      const left = before[c+whole] ?? -1000, right = before[c+whole+1] ?? -1000
      let shadow = left+(right-left)*part-drop
      // The arch itself also shades the path below its roof.
      for (const arch of vaults) {
        const dx = x-arch.x, dz = z-arch.z
        if (Math.abs(dx) > 1100 || Math.abs(dz) > 1100) continue
        const fall = arch.opening+arch.thickness*.6-y
        if (fall <= 0) continue
        const u = arch.alongX ? dx+fall*kx : dz+fall*kz
        if (Math.abs(u) > arch.span) continue
        const v = arch.alongX ? dz+fall*kz : dx+fall*kx
        const section = vaultSection(arch,u)
        shadow = Math.max(shadow,y+2*(section.depth-Math.abs(v-section.offset)))
      }
      const creek = tributaryAt(x)
      const s = Math.abs(x)
      if (s > creek.entry-350 && s < creek.exit+350 && y < creek.clearance) {
        const u = z-creek.z(s)
        if (Math.abs(u) < creek.span) {
          const { start, end } = tunnelLimits(creek,u)
          const cover = Math.min(s-start,end-s,creek.span-Math.abs(u))
          shadow = Math.max(shadow, y+cover+65)
        }
      }
      row[c] = Math.max(y,shadow)
      light[a] = Math.min(1,Math.max(0,.6+(y-shadow)/130))
    }
    ;[before, row] = [row, before]
    if (r%16 === 15) yield
  }
  mesh.attributes.sun.needsUpdate = true
}

/** The great arches and the river tunnels; the Studio builds one at a time. */
export function archesAndTunnels(arches = vaults, creeks: readonly (typeof tributaries)[number][] = tributaries) {
  const pos: number[] = [], index: number[] = [], light: number[] = []
  const steps = 128, sides = 40
  for (const arch of arches) {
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
  for (const creek of creeks) {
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
      uniforms: { ...weather.uniforms, uSurface: { value: surface } },
    })
    const land = plateau()
    return { surface, material, land, rock: archesAndTunnels() }
  }, [weather])
  useEffect(() => () => {
    scene.land.dispose(); scene.rock.dispose(); scene.material.dispose(); scene.surface.dispose()
  }, [scene])
  // The waves copy the light on the river from the land, after each bake.
  const [light, setLight] = useState(0)
  const tiles = useMemo(() => [scene.land], [scene])
  useEffect(() => weather.followSun(function* (sun) {
    yield* lightPlateau(scene.land, sun)
    yield true
    setLight(count => count+1)
  }), [scene, weather])
  return <>
    <RangeAtmosphere surface={scene.surface} weather={weather} />
    {light > 0 && <WavePatch terrain={scene.material} tiles={tiles} domain={waveDomain} light={light} />}
    <mesh geometry={scene.land} material={scene.material} />
    <mesh geometry={scene.rock} material={scene.material} />
    <CrimsonScatter />
  </>
}
