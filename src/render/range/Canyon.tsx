// Saltwind's terrain, vaults, steel arches and rock stacks share the course's collision data.
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { DataTexture, Mesh, BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import { noise } from '../../content/maps/terrainNoise'
import { bridgeSolids, CANYON, canyonBounds, centreDirection, gorgePoint, mesaTop, ROOF_HALF_WIDTH, spireSolids, stackRadius, terrainHeight, vaultHeight } from '../../content/maps/canyon'

const CELL = 25
const SUNK = -2

// Keep the same z samples at patch boundaries. At distance skip three out
// of four columns along x only, preserving a watertight seam at every LOD.
function buildMesa() {
  const b = canyonBounds
  const cols = Math.ceil((b.maxX - b.minX) / CELL) + 1, rows = Math.ceil((b.maxZ - b.minZ) / CELL) + 1
  const heights = new Float32Array(cols * rows)
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) heights[r * cols + c] = terrainHeight(b.minX + c * CELL, b.minZ + r * CELL)
  const patches = []
  for (let start = 0; start < cols - 1; start += 80) {
    const end = Math.min(cols - 1, start + 80)
    const used = new Int32Array((end - start + 1) * rows).fill(-1)
    const positions: number[] = []
    const vertex = (r: number, c: number) => {
      const k = (c - start) * rows + r
      if (used[k] < 0) {
        used[k] = positions.length / 3
        const h = heights[r * cols + c]
        positions.push(b.minX + c * CELL, h > .5 ? h : SUNK, b.minZ + r * CELL)
      }
      return used[k]
    }
    function triangles(step: number) {
      const index: number[] = []
      for (let r = 0; r < rows - 1; r++) for (let c = start; c < end; c += step) {
        const k = r * cols + c, stride = Math.min(step, end - c)
        if (heights[k] <= .5 && heights[k + stride] <= .5 && heights[k + cols] <= .5 && heights[k + cols + stride] <= .5) continue
        const a = vertex(r, c), bb = vertex(r, c + stride), cc = vertex(r + 1, c), d = vertex(r + 1, c + stride)
        index.push(a, cc, bb, bb, cc, d)
      }
      return index
    }
    const near = new BufferGeometry(), far = new BufferGeometry()
    near.setIndex(triangles(1))
    far.setIndex(triangles(4))
    const position = new Float32BufferAttribute(positions, 3)
    near.setAttribute('position', position)
    far.setAttribute('position', position)
    near.computeVertexNormals()
    // The coarser index can reference foot vertices outside the near surface.
    far.computeVertexNormals()
    near.computeBoundingSphere()
    far.boundingSphere = near.boundingSphere
    patches.push({ near, far })
  }
  return patches
}

// Evaluate strata per fragment: interpolating colours between grid vertices
// produced vertical streaks and gave the walls the same tone as the flats.
export function rockMaterial(texture: DataTexture) {
  const material = new MeshStandardMaterial({ roughness: .96 })
  material.onBeforeCompile = shader => {
    shader.uniforms.uRock = { value: texture }
    shader.vertexShader = 'varying vec3 vRock, vRockNormal;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vRock = position; vRockNormal = normal;`)
    shader.fragmentShader = 'varying vec3 vRock, vRockNormal; uniform sampler2D uRock;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      vec3 p = vRock;
      // A projected seam bends across the cliff. Dark vertical clefts
      // break through the lighter cap and sandstone beds below it.
      vec3 face = normalize(vRockNormal);
      vec2 wall = vec2(p.x*.78+p.z*.73,p.y);
      float seam = texture2D(uRock,p.xz/1250.).b;
      vec4 flutes = texture2D(uRock,wall/vec2(325.,1430.));
      float fissure = texture2D(uRock,wall/vec2(88.,490.)).b;
      float grain = texture2D(uRock,(p.xz+p.y*vec2(.37,.77))/65.).b;
      float bed = p.y + seam*24. + flutes.b*6. + grain*1.3;
      vec4 layers = texture2D(uRock,vec2(wall.x,bed*6.)/670.);
      float strata = smoothstep(.35,.68,layers.b*.8+grain*.2);
      float cracks = smoothstep(.56,.8,flutes.b+.18*(grain-.5));
      float dust = smoothstep(.50,.93,face.y+.21*(seam-.5)+.14*(grain-.5));
      float lip = smoothstep(.64,.77,layers.b);
      vec3 iron = mix(vec3(.148,.036,.024),vec3(.435,.145,.070),.34*strata+.66*seam);
      vec3 cap = mix(vec3(.257,.119,.055),vec3(.56,.338,.16),grain*.38+seam*.62);
      vec3 rock = mix(iron,cap,dust*.94);
      float relief = mix(.64+.34*grain+.37*strata+.15*lip,.74+.31*grain+.24*seam,dust);
      rock *= relief*(1.-.53*cracks*(1.-dust))*(1.-.36*smoothstep(.54,.82,fissure)*(1.-dust));
      rock *= .68+.32*smoothstep(0.,112.,p.y);
      rock *= 1.-.48*smoothstep(.2,.9,-face.y);
      diffuseColor.rgb *= rock;`)
  }
  return material
}

function Mesa({ low, rock }: { low: boolean; rock: MeshStandardMaterial }) {
  const patches = useMemo(buildMesa, [])
  const meshes = useRef<Mesh[]>([])
  useFrame(({ camera }) => {
    patches.forEach(({ near, far }, i) => {
      const dist = camera.position.distanceTo(near.boundingSphere!.center)
      meshes.current[i].visible = dist < camera.far - 100
      meshes.current[i].geometry = dist < (low ? 2900 : 4200) ? near : far
    })
  })
  useEffect(() => () => {
    for (const { near, far } of patches) { near.dispose(); far.dispose() }
  }, [patches])
  return <group dispose={null}>{patches.map(({ near }, i) =>
    <mesh key={i} ref={m => { if (m) meshes.current[i] = m }} geometry={near} material={rock} />)}
  </group>
}

// Both portals follow the bend and the natural vault profile. Duplicate the
// perimeter vertices to preserve a sharp break at the sunlit lip.
export function buildRoof([from, to]: readonly [number, number]) {
  const positions: number[] = [], index: number[] = []
  const steps = Math.ceil((to - from) / 30), lanes = 48
  function point(i: number, j: number, top: boolean) {
    const x = from + (to - from) * i / steps, u = ROOF_HALF_WIDTH * (2 * j / lanes - 1)
    const p = gorgePoint(x, u)
    positions.push(p.x, top ? mesaTop(p.x, p.z) + 4 : vaultHeight(x, u), p.z)
  }
  for (const top of [false, true]) {
    const base = positions.length / 3
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= lanes; j++) point(i, j, top)
    for (let i = 0; i < steps; i++) for (let j = 0; j < lanes; j++) {
      const a = base + i * (lanes + 1) + j, b = a + 1, c = a + lanes + 1, d = c + 1
      if (top) index.push(a, b, c, b, d, c)
      else index.push(a, c, b, b, c, d)
    }
  }
  for (const i of [0, steps]) {
    const base = positions.length / 3
    for (let j = 0; j <= lanes; j++) { point(i, j, false); point(i, j, true) }
    for (let j = 0; j < lanes; j++) {
      const a = base + j * 2, b = a + 1, c = a + 2, d = a + 3
      if (i === steps) index.push(a, b, c, b, d, c)
      else index.push(a, c, b, b, c, d)
    }
  }
  return surface(positions, index)
}

function surface(positions: number[], index: number[]) {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

// Battered stacks cut from the same strata as the walls.
export function buildStacks(list = spireSolids) {
  const positions: number[] = [], index: number[] = []
  const sides = 22
  for (const s of list) {
    const base = positions.length / 3
    for (let j = 0; j <= 20; j++) {
      const t = j / 20, y = s.bottom + t * (s.top - s.bottom)
      for (let i = 0; i < sides; i++) {
        const angle = 2 * Math.PI * i / sides, dx = Math.sin(angle), dz = Math.cos(angle)
        const r = stackRadius(s.radius, t) * (.84 + .16 * noise(s.x + dx * 4, dz * 4 + t))
        positions.push(s.x + r * dx, y - 4 * noise(i, s.z), s.z + r * dz)
        if (j === 20) continue
        const a = base + j * sides + i, b = base + j * sides + (i + 1) % sides
        index.push(a, b, a + sides, b, b + sides, a + sides)
      }
    }
    const cap = positions.length / 3
    positions.push(s.x, s.top, s.z)
    for (let i = 0; i < sides; i++) index.push(cap, cap - sides + i, cap - sides + (i + 1) % sides)
  }
  return surface(positions, index)
}

type Part = { matrix: Matrix4; colour: string }
const up = new Vector3(0, 1, 0), along = new Vector3(1, 0, 0)

/** The bridges and the tunnel lamps; the Studio builds one bridge on its own. */
export function buildStructures(bridges = bridgeSolids, tunnels = CANYON.tunnels) {
  const box = new BoxGeometry(), column = new CylinderGeometry(.85, 1, 1, 12)
  const steel: Part[] = [], concrete: Part[] = [], lights: Part[] = []
  for (const { bridge, deck, piers, beams } of bridges) {
    const yaw = new Quaternion().setFromAxisAngle(up, Math.atan2(-deck.dz, deck.dx))
    const place = (u: number, y: number, forward = 0) =>
      new Vector3(deck.x - u * deck.dz + forward * deck.dx, y, deck.z + u * deck.dx + forward * deck.dz)
    const bar = (at: Vector3, depth: number, height: number, length: number, colour: string, rotation = yaw) => {
      steel.push({ matrix: new Matrix4().compose(at, rotation, new Vector3(depth, height, length)), colour })
    }
    const road = bridge.deck + deck.height
    bar(place(0, deck.y), deck.along, deck.height, deck.across, '#46434a')
    bar(place(0, road + .15), 1.3, .3, deck.across, '#f4c56c')
    for (const side of [-1, 1]) {
      bar(place(0, deck.y, side * 16), 2, deck.height, deck.across, bridge.colour)
      bar(place(0, road + 1, side * 15), 1.5, 2, deck.across, '#ecd6bb')
      bar(place(0, bridge.deck + 1, side * 14), 6, 3, deck.across, '#7f2a1e')
    }
    for (const b of beams) {
      const du = b.u1 - b.u0, dy = b.y1 - b.y0
      const tilt = yaw.clone().multiply(new Quaternion().setFromAxisAngle(along, -Math.atan2(dy, du)))
      const u = (b.u1 + b.u0) / 2, y = (b.y1 + b.y0) / 2
      const length = Math.hypot(du, dy) + 1
      bar(place(u, y), b.depth, b.width, length, du ? bridge.colour : '#9b3825', tilt)
      if (du) for (const side of [-1, 1]) {
        bar(place(u, y + 4, side * 13), 2, 2.5, length, '#ff8950', tilt)
      }
    }
    for (const pier of piers) {
      const h = pier.top - pier.bottom
      concrete.push({
        matrix: new Matrix4().compose(new Vector3(pier.x, pier.bottom + h / 2, pier.z), yaw, new Vector3(pier.radius, h, pier.radius)),
        colour: '#b29a80',
      })
      bar(new Vector3(pier.x, pier.top - 5, pier.z), 28, 10, 30, '#755446')
      lights.push({ matrix: new Matrix4().compose(new Vector3(pier.x, pier.top - 12, pier.z), yaw, new Vector3(23, 2, 20)), colour: '#ffbe65' })
    }
  }
  for (const [from, to] of tunnels) {
    for (let x = from + 10; x <= to - 8; x += 40) {
      const d = centreDirection(x)
      const yaw = new Quaternion().setFromAxisAngle(up, Math.atan2(-d.z, d.x))
      for (const u of [-124, 124]) {
        const p = gorgePoint(x, u)
        const at = new Vector3(p.x, vaultHeight(x, u) - 1.5, p.z)
        lights.push({ matrix: new Matrix4().compose(at, yaw, new Vector3(10, 3, 3)), colour: '#ffd695' })
      }
    }
  }
  const lit = new MeshStandardMaterial({ roughness: .76 })
  // The red oxide faces catch bounced light from the sunlit sandstone.
  lit.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * smoothstep(.15,.58,diffuseColor.r-diffuseColor.g) * .38
      #if NUM_HEMI_LIGHTS > 0
        * min(1.,hemisphereLights[0].skyColor.g*.8)
      #endif
      ;`)
  }
  const glow = new MeshBasicMaterial({ toneMapped: false })
  function batch(geometry: BufferGeometry, parts: Part[], material: MeshBasicMaterial | MeshStandardMaterial) {
    const mesh = new InstancedMesh(geometry, material, parts.length)
    const tint = new Color()
    parts.forEach(({ matrix, colour }, i) => { mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, tint.set(colour)) })
    return mesh
  }
  const meshes = [batch(box, steel, lit), batch(column, concrete, lit), batch(box, lights, glow)]
  return { meshes, dispose() {
    meshes.forEach(mesh => mesh.dispose())
    box.dispose(); column.dispose(); lit.dispose(); glow.dispose()
  } }
}

export function Canyon({ low, texture }: { low: boolean; texture: DataTexture }) {
  const details = useMemo(() => [...CANYON.tunnels.map(buildRoof), buildStacks()], [])
  const rock = useMemo(() => rockMaterial(texture), [texture])
  const structures = useMemo(() => buildStructures(), [])
  useEffect(() => () => {
    details.forEach(geometry => geometry.dispose())
    rock.dispose(); structures.dispose()
  }, [details, rock, structures])
  return <group dispose={null}>
    <Mesa low={low} rock={rock} />
    {details.map((geometry, i) => <mesh key={i} geometry={geometry} material={rock} />)}
    {structures.meshes.map((mesh, i) => <primitive key={i} object={mesh} />)}
  </group>
}
