/*
The canyon's meshes (shape and hit test: src/content/maps/canyon.ts). Built once from the same
height function the simulation tests against, so what you see is what you hit.

  mesa     one height grid over the mesa's box, faceted (flat shading) like broken rock: banded
           sandstone on the walls, desert ochre on the flat top. Ground-level points sink 2 m so
           the range's own ground (y = 0, the gorge floor) draws over them.
  tunnels  each a roof slab square to the centreline: a dark underside at CANYON.ceiling, a top
           on the mesa, and the two portal faces; amber bars mark the portal's upper edge and
           lamps run along the ceiling.
  bridges  a coloured deck with a dark girder under it, on piers banded red and white so they
           read against the rock at speed; a lamp on each pier under the deck.
  spires   tapered rock columns, banded with the walls' strata, an orange band near the top.
*/
import { useEffect, useMemo } from 'react'
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import { BRIDGE, bridgeSolids, CANYON, canyonBounds, centreDirection, centreZ, mesaTop, ROOF_HALF_WIDTH, spireSolids, terrainHeight } from '../../content/maps/canyon'

const CELL = 25
const SUNK = -2
const sandstone = [new Color('#7e4329'), new Color('#a8603a'), new Color('#c48a5c'), new Color('#d9b48a')]
const topColour = new Color('#b8a07a'), underside = new Color('#4a3428')

function strata(y: number, out: Color) {
  // Bands every ~14 m, wandering a little so they read as layers, not stripes.
  const band = (Math.sin(y * 0.45) * 0.5 + 0.5) * 0.6 + (Math.sin(y * 0.11 + 1.7) * 0.5 + 0.5) * 0.4
  const i = Math.min(2, Math.floor(band * 3)), t = band * 3 - i
  return out.copy(sandstone[i]).lerp(sandstone[i + 1], t)
}

function buildMesa() {
  const b = canyonBounds
  const cols = Math.ceil((b.maxX - b.minX) / CELL) + 1, rows = Math.ceil((b.maxZ - b.minZ) / CELL) + 1
  const heights = new Float32Array(cols * rows)
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) heights[r * cols + c] = terrainHeight(b.minX + c * CELL, b.minZ + r * CELL)
  // Only cells with rock in them are drawn: the rest of the box is open ground.
  const used = new Int32Array(cols * rows).fill(-1)
  const positions: number[] = [], index: number[] = []
  const vertex = (r: number, c: number) => {
    const k = r * cols + c
    if (used[k] < 0) {
      used[k] = positions.length / 3
      const h = heights[k]
      positions.push(b.minX + c * CELL, h > 0.5 ? h : SUNK, b.minZ + r * CELL)
    }
    return used[k]
  }
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const k = r * cols + c
    if (heights[k] <= 0.5 && heights[k + 1] <= 0.5 && heights[k + cols] <= 0.5 && heights[k + cols + 1] <= 0.5) continue
    const a = vertex(r, c), bb = vertex(r, c + 1), cc = vertex(r + 1, c), d = vertex(r + 1, c + 1)
    index.push(a, cc, bb, bb, cc, d)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  const normals = geometry.getAttribute('normal'), colours = new Float32Array(positions.length), colour = new Color()
  for (let i = 0; i < positions.length / 3; i++) {
    const y = positions[i * 3 + 1], flat = normals.getY(i)
    strata(y, colour)
    // Flat ground on the top and at the foot takes the desert's colour.
    colour.lerp(topColour, Math.min(1, Math.max(0, (flat - 0.8) / 0.12)))
    colours.set([colour.r, colour.g, colour.b], i * 3)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3))
  return geometry
}

const ALONG = 20, ACROSS = 20
/** A tunnel's roof: underside, top and both portal faces, square to the centreline. */
function buildRoof([from, to]: readonly [number, number]) {
  const positions: number[] = [], colours: number[] = [], index: number[] = []
  const steps = Math.ceil((to - from) / ALONG), lanes = Math.ceil(2 * ROOF_HALF_WIDTH / ACROSS)
  const colour = new Color()
  const point = (i: number, j: number) => {
    const x = from + (to - from) * i / steps, dir = centreDirection(x), u = -ROOF_HALF_WIDTH + 2 * ROOF_HALF_WIDTH * j / lanes
    // The centreline's left-hand normal (−dir.z, dir.x) on the ground.
    return { x: x - dir.z * u, z: centreZ(x) + dir.x * u }
  }
  const grid = (y: (p: { x: number; z: number }) => number, tint: (y: number) => Color, down: boolean) => {
    const base = positions.length / 3
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= lanes; j++) {
      const p = point(i, j), h = y(p)
      positions.push(p.x, h, p.z); const c = tint(h); colours.push(c.r, c.g, c.b)
    }
    for (let i = 0; i < steps; i++) for (let j = 0; j < lanes; j++) {
      const a = base + i * (lanes + 1) + j, b = a + 1, c = a + lanes + 1, d = c + 1
      // j runs to the centreline's left, i along it: (a, b, c) faces up.
      if (down) index.push(a, c, b, b, c, d); else index.push(a, b, c, b, d, c)
    }
  }
  grid(() => CANYON.ceiling, () => underside, true)
  grid(p => mesaTop(p.x, p.z) + 4, h => strata(h, colour).lerp(topColour, 0.7), false)
  // The portals: rock from the ceiling up to the top, at each end.
  for (const [i, outward] of [[0, -1], [steps, 1]] as const) {
    const base = positions.length / 3
    for (let j = 0; j <= lanes; j++) {
      const p = point(i, j)
      for (const h of [CANYON.ceiling, mesaTop(p.x, p.z) + 4]) { positions.push(p.x, h, p.z); const c = strata(h, colour); colours.push(c.r, c.g, c.b) }
    }
    for (let j = 0; j < lanes; j++) {
      const a = base + j * 2, b = a + 1, c = a + 2, d = a + 3
      if (outward > 0) index.push(a, b, c, b, d, c); else index.push(a, c, b, b, c, d)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

/** Lamps along each tunnel's ceiling (three rows) and the amber bars over its portals. */
function buildLights() {
  const lamps: Matrix4[] = [], bars: Matrix4[] = []
  const q = new Quaternion(), up = new Vector3(0, 1, 0)
  for (const [from, to] of CANYON.tunnels) {
    for (let x = from + 25; x < to; x += 50) {
      const dir = centreDirection(x)
      q.setFromAxisAngle(up, Math.atan2(-dir.z, dir.x))
      for (const u of [-110, 0, 110]) lamps.push(new Matrix4().compose(new Vector3(x - dir.z * u, CANYON.ceiling - 0.6, centreZ(x) + dir.x * u), q, new Vector3(8, 1, 2)))
    }
    for (const x of [from, to]) {
      const dir = centreDirection(x)
      q.setFromAxisAngle(up, Math.atan2(-dir.z, dir.x))
      bars.push(new Matrix4().compose(new Vector3(x, CANYON.ceiling + 2, centreZ(x)), q, new Vector3(4, 4, 2 * (CANYON.halfWidth + CANYON.wallRun))))
    }
  }
  const box = new BoxGeometry(1, 1, 1)
  const make = (list: Matrix4[], colour: string) => {
    const mesh = new InstancedMesh(box, new MeshBasicMaterial({ color: colour, toneMapped: false }), list.length)
    list.forEach((m, i) => mesh.setMatrixAt(i, m))
    mesh.frustumCulled = false
    return mesh
  }
  return { lamps: make(lamps, '#fff1cc'), bars: make(bars, '#ffae2e'), box }
}

/** One instanced mesh of `geometry` per colour, from a list of placed parts. */
function instanced(geometry: BufferGeometry, parts: { matrix: Matrix4; colour: string }[], material: MeshStandardMaterial | MeshBasicMaterial) {
  const mesh = new InstancedMesh(geometry, material, parts.length)
  const colour = new Color()
  parts.forEach((part, i) => { mesh.setMatrixAt(i, part.matrix); mesh.setColorAt(i, colour.set(part.colour)) })
  mesh.frustumCulled = false
  return mesh
}

const PIER_BAND = 20
/** Bridge decks, girders, banded piers and their lamps, and the rock spires (shapes: canyon.ts). */
function buildStructures() {
  const box = new BoxGeometry(1, 1, 1), cylinder = new CylinderGeometry(1, 1, 1, 12), spire = new CylinderGeometry(0.97, 1, 1, 7)
  const boxes: { matrix: Matrix4; colour: string }[] = [], pierParts: { matrix: Matrix4; colour: string }[] = [], spireParts: { matrix: Matrix4; colour: string }[] = [], lamps: { matrix: Matrix4; colour: string }[] = []
  const q = new Quaternion(), up = new Vector3(0, 1, 0), none = new Quaternion(), colour = new Color()
  for (const { bridge, deck, piers } of bridgeSolids) {
    q.setFromAxisAngle(up, Math.atan2(-deck.dz, deck.dx))
    boxes.push({ matrix: new Matrix4().compose(new Vector3(deck.x, deck.y, deck.z), q, new Vector3(deck.along, deck.height, deck.across)), colour: bridge.colour })
    // A girder under the deck, narrower, and rails along both edges.
    boxes.push({ matrix: new Matrix4().compose(new Vector3(deck.x, bridge.deck - 3, deck.z), q, new Vector3(deck.along * 0.55, 6, deck.across)), colour: '#3c3f44' })
    for (const side of [-1, 1]) {
      const at = new Vector3(deck.x + deck.dx * side * (deck.along / 2 - 1), bridge.deck + BRIDGE.deckThickness + 1.5, deck.z + deck.dz * side * (deck.along / 2 - 1))
      boxes.push({ matrix: new Matrix4().compose(at, q, new Vector3(1.2, 3, deck.across)), colour: '#f1f1ec' })
    }
    for (const pier of piers) {
      for (let y = 0, i = 0; y < bridge.deck; y += PIER_BAND, i++) {
        const height = Math.min(PIER_BAND, bridge.deck - y)
        pierParts.push({ matrix: new Matrix4().compose(new Vector3(pier.x, y + height / 2, pier.z), none, new Vector3(pier.radius, height, pier.radius)), colour: i % 2 ? '#d6422f' : '#f1f1ec' })
      }
      lamps.push({ matrix: new Matrix4().compose(new Vector3(pier.x, bridge.deck - 8, pier.z), none, new Vector3(pier.radius * 2.3, 2, pier.radius * 2.3)), colour: '#ffd27a' })
    }
  }
  for (const s of spireSolids) {
    for (let y = 0; y < s.top; y += 16) {
      const height = Math.min(16, s.top - y), t = y / s.top
      // Tapers from the foot to 62% at the top, segment by segment.
      const radius = s.radius * (1 - 0.38 * t)
      const band = y >= s.top - 40 && y < s.top - 24
      spireParts.push({ matrix: new Matrix4().compose(new Vector3(s.x, y + height / 2, s.z), none, new Vector3(radius, height, radius)), colour: band ? '#f08a24' : `#${strata(y, colour).getHexString()}` })
    }
  }
  const lit = () => new MeshStandardMaterial({ roughness: 0.8, flatShading: true })
  return {
    meshes: [instanced(box, boxes, lit()), instanced(cylinder, pierParts, lit()), instanced(spire, spireParts, lit()), instanced(cylinder, lamps, new MeshBasicMaterial({ toneMapped: false }))],
    geometries: [box, cylinder, spire],
  }
}

export function Canyon() {
  const mesa = useMemo(buildMesa, [])
  const roofs = useMemo(() => CANYON.tunnels.map(buildRoof), [])
  const lights = useMemo(buildLights, [])
  const structures = useMemo(buildStructures, [])
  useEffect(() => () => {
    mesa.dispose(); roofs.forEach(roof => roof.dispose()); lights.box.dispose()
    for (const mesh of [lights.lamps, lights.bars]) (mesh.material as MeshBasicMaterial).dispose()
    structures.geometries.forEach(geometry => geometry.dispose())
    structures.meshes.forEach(mesh => (mesh.material as MeshBasicMaterial).dispose())
  }, [mesa, roofs, lights, structures])
  return <group>
    <mesh geometry={mesa} frustumCulled={false}><meshStandardMaterial vertexColors flatShading roughness={0.95} /></mesh>
    {roofs.map((roof, i) => <mesh key={i} geometry={roof} frustumCulled={false}><meshStandardMaterial vertexColors flatShading roughness={0.95} /></mesh>)}
    <primitive object={lights.lamps} />
    <primitive object={lights.bars} />
    {structures.meshes.map((mesh, i) => <primitive key={i} object={mesh} />)}
  </group>
}
