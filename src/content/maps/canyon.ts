/*
The canyon on the flat training range: a long winding gorge cut through a desert mesa, entered
straight ahead of the spawn. Two tunnels roof it over, five bridges span it on piers that stand
in the way, and rock spires stand on the floor. Pure data and functions, so the simulation's hit
test (GameRuntime) and the meshes (src/render/range/Canyon.tsx) read the same shape.

  ground   y = 0 everywhere, as before. The gorge floor IS that ground: the mesa is raised on it.
  mesa     a plateau CANYON.top (+ noise) high, its outline frayed by noise, sloping down to the
           ground at its edges. It stays below 500 m, the combat bot's lowest spawn, and below
           the 400 m spawn, so straight flight from the spawn passes over it.
  gorge    a floor CANYON.halfWidth either side of the centreline, walls rising over wallRun.
           The centreline starts straight along +x (the spawn's heading) and winds after.
  tunnels  stretches of the gorge under a roof: open from the floor to CANYON.ceiling, rock from
           there up to the mesa top.
  bridges  a deck across the gorge, square to the centreline, on piers from the floor.
  spires   rock columns on the floor, on the centreline.

Positions along the gorge are given as the centreline's x and an offset `u` to its left (−z side
when heading +x), so obstacles and the hard ring course (src/game/playground/course.ts) line up.
*/
export const CANYON = {
  /** Where the gorge runs, along x (m). The mesa begins to rise just before `start`. */
  start: 3500, end: 21000,
  /** Half the floor's width, and the horizontal run of the walls up to the mesa top (m). */
  halfWidth: 180, wallRun: 110,
  /** Mesa top above the ground before noise, and the noise's height (m). */
  top: 250, topNoise: 70,
  /** Half the mesa's width from the centreline, and the run of its outer slope (m). */
  mesaHalfWidth: 1200, mesaSlope: 600,
  /** Tunnel stretches along the centreline's x (m), and the height of their roof's underside. */
  tunnels: [[7400, 8400], [14800, 15900]] as readonly (readonly [number, number])[],
  ceiling: 140,
} as const

export interface Bridge {
  /** Along the centreline (its x). */
  x: number
  /** The deck's underside above the floor, and its thickness (m). */
  deck: number
  /** Pier offsets across the gorge (m, + to the centreline's left). */
  piers: readonly number[]
  colour: string
}
export const BRIDGE = { deckDepth: 26, deckThickness: 8, pierRadius: 9, deckHalfSpan: CANYON.halfWidth + CANYON.wallRun + 70 } as const
export const bridges: readonly Bridge[] = [
  { x: 4600, deck: 232, piers: [-100, 0, 100], colour: '#d6422f' },
  { x: 6000, deck: 80, piers: [-80, 80], colour: '#f2c230' },
  { x: 13600, deck: 162, piers: [-150, -50, 50, 150], colour: '#34c6d9' },
  { x: 17000, deck: 90, piers: [-150, -60, 60, 150], colour: '#f08a24' },
  { x: 18500, deck: 240, piers: [-135, -45, 45, 135], colour: '#8a5cd6' },
]
/** Rock spires on the centreline: x along it, radius and height (m). */
export const spires: readonly { x: number; radius: number; height: number }[] = [
  { x: 9400, radius: 18, height: 230 }, { x: 10400, radius: 20, height: 210 },
  { x: 11400, radius: 18, height: 240 }, { x: 12400, radius: 22, height: 220 },
  { x: 19600, radius: 20, height: 230 },
]

/** Clearance the hit test keeps from rock and structure, like the 3 m the cores keep from the ground. */
export const ROCK_MARGIN = 3

const smooth = (edge0: number, edge1: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}
// The centreline as a polyline, extended past both ends so the gorge cuts cleanly through the
// mesa's rising edges. Straight for the first 1.5 km, then two waves laid over each other.
const STEP = 25
const FIRST = CANYON.start - 1500, LAST = CANYON.end + 1500
export function centreZ(x: number) {
  const s = x - CANYON.start
  return smooth(CANYON.start + 300, CANYON.start + 1800, x) * (450 * Math.sin(2 * Math.PI * s / 7000) + 150 * Math.sin(2 * Math.PI * s / 3100 + 1.1) - 150 * Math.sin(1.1))
}
const line: { x: number; z: number }[] = []
for (let x = FIRST; x <= LAST; x += STEP) line.push({ x, z: centreZ(x) })

/** The centreline's unit direction at x (toward +x). */
export function centreDirection(x: number) {
  const slope = (centreZ(x + 1) - centreZ(x - 1)) / 2
  const length = Math.hypot(1, slope)
  return { x: 1 / length, z: slope / length }
}
/** The ground point `u` metres to the left of the centreline at x (square to it). */
export function gorgePoint(x: number, u: number) {
  const d = centreDirection(x)
  return { x: x - d.z * u, z: centreZ(x) + d.x * u }
}

/** Distance (m) on the ground from (x, z) to the centreline, and the x of the nearest point on it. */
export function toCentreline(x: number, z: number) {
  // The nearest point lies no further along x than the point is across.
  const reach = Math.abs(z - centreZ(x)) + STEP
  const from = Math.max(0, Math.floor((x - reach - FIRST) / STEP)), to = Math.min(line.length - 2, Math.ceil((x + reach - FIRST) / STEP))
  let best = Infinity, bestX = x
  for (let i = from; i <= to; i++) {
    const a = line[i], b = line[i + 1]
    const dx = b.x - a.x, dz = b.z - a.z
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)))
    const px = a.x + dx * t, pz = a.z + dz * t
    const d = (x - px) ** 2 + (z - pz) ** 2
    if (d < best) { best = d; bestX = px }
  }
  return { distance: Math.sqrt(best), x: bestX }
}

// Deterministic value noise (no Math.random), the same in the simulation and the meshes.
function hash(x: number, z: number) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(z | 0, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}
function noise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz)
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1)
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz
}
/** Three octaves, 0..1. */
function fbm(x: number, z: number) {
  return (noise(x, z) * 4 + noise(x * 2.1 + 17, z * 2.1 - 9) * 2 + noise(x * 4.3 - 31, z * 4.3 + 5)) / 7
}

/** Furthest the mesa reaches from the centreline (m), outline noise included. */
const MESA_REACH = CANYON.mesaHalfWidth + 250 + CANYON.mesaSlope
/** The ground's bounding box around the mesa (m): outside it the ground is flat at y = 0. */
export const canyonBounds = {
  minX: CANYON.start - 700, maxX: CANYON.end + 700,
  minZ: -760 - MESA_REACH - 100, maxZ: 760 + MESA_REACH + 100,
}

/** The mesa top's height at (x, z), before the gorge and the mesa's edges cut it down. */
export function mesaTop(x: number, z: number) {
  return CANYON.top + CANYON.topNoise * fbm(x / 650, z / 650)
}

/** Ground height (m) at (x, z): 0 off the mesa and on the gorge floor. */
export function terrainHeight(x: number, z: number) {
  const b = canyonBounds
  if (x <= b.minX || x >= b.maxX || z <= b.minZ || z >= b.maxZ) return 0
  // The line never slopes past ~35°, so the distance is at least 0.8 of the distance across.
  if (Math.abs(z - centreZ(x)) * 0.8 > MESA_REACH) return 0
  const along = smooth(CANYON.start - 600, CANYON.start + 150, x) * (1 - smooth(CANYON.end - 150, CANYON.end + 600, x))
  if (along <= 0) return 0
  const { distance } = toCentreline(x, z)
  const outer = CANYON.mesaHalfWidth + 500 * (fbm(x / 900 + 40, z / 900) - 0.5)
  const mesa = along * (1 - smooth(outer, outer + CANYON.mesaSlope, distance))
  if (mesa <= 0) return 0
  // The walls wander a little, so the gorge does not read as a machined channel.
  const wobble = 36 * (noise(x / 160 + 3, z / 160 - 7) - 0.5)
  const wall = smooth(CANYON.halfWidth, CANYON.halfWidth + CANYON.wallRun, distance + wobble)
  return mesaTop(x, z) * mesa * wall
}

/** Half the roof's width from the centreline: it reaches into both walls. */
export const ROOF_HALF_WIDTH = CANYON.halfWidth + CANYON.wallRun + 40

/** The tunnel stretch (the centreline's x range) the point (x, z) lies under, or null. The portals
 * stand square to the centreline, as the roof mesh is built. */
export function tunnelAt(x: number, z: number) {
  if (!CANYON.tunnels.some(([from, to]) => x >= from - ROOF_HALF_WIDTH && x <= to + ROOF_HALF_WIDTH)) return null
  const nearest = toCentreline(x, z)
  if (nearest.distance > ROOF_HALF_WIDTH) return null
  return CANYON.tunnels.find(([from, to]) => nearest.x >= from && nearest.x <= to) ?? null
}

/*
The bridges' and spires' solid shapes, in world space: boxes turned about the vertical (the
decks) and upright cylinders (piers and spires). Built once; the meshes draw the same list.
*/
export type Solid =
  | { kind: 'box'; x: number; y: number; z: number; /** Unit direction of the box's length (along the gorge). */ dx: number; dz: number; along: number; across: number; height: number }
  | { kind: 'cylinder'; x: number; z: number; radius: number; bottom: number; top: number }
export const bridgeSolids: readonly { bridge: Bridge; deck: Solid & { kind: 'box' }; piers: (Solid & { kind: 'cylinder' })[] }[] = bridges.map(bridge => {
  const d = centreDirection(bridge.x), centre = gorgePoint(bridge.x, 0)
  return {
    bridge,
    deck: { kind: 'box', x: centre.x, y: bridge.deck + BRIDGE.deckThickness / 2, z: centre.z, dx: d.x, dz: d.z, along: BRIDGE.deckDepth, across: 2 * BRIDGE.deckHalfSpan, height: BRIDGE.deckThickness },
    piers: bridge.piers.map(u => ({ kind: 'cylinder', ...gorgePoint(bridge.x, u), radius: BRIDGE.pierRadius, bottom: -5, top: bridge.deck })),
  }
})
export const spireSolids: readonly (Solid & { kind: 'cylinder' })[] = spires.map(spire => ({ kind: 'cylinder', ...gorgePoint(spire.x, 0), radius: spire.radius, bottom: -5, top: spire.height }))
const solids: readonly Solid[] = [...bridgeSolids.flatMap(entry => [entry.deck, ...entry.piers]), ...spireSolids]

function insideSolid(solid: Solid, x: number, y: number, z: number, margin: number) {
  if (solid.kind === 'cylinder') return y >= solid.bottom - margin && y <= solid.top + margin && Math.hypot(x - solid.x, z - solid.z) <= solid.radius + margin
  const rx = x - solid.x, rz = z - solid.z
  const a = rx * solid.dx + rz * solid.dz, c = -rx * solid.dz + rz * solid.dx
  return Math.abs(a) <= solid.along / 2 + margin && Math.abs(c) <= solid.across / 2 + margin && Math.abs(y - solid.y) <= solid.height / 2 + margin
}

/** Whether a point is inside rock or structure: the ground or mesa, a tunnel's roof, a bridge or a spire. */
export function hitsRock(x: number, y: number, z: number) {
  if (y > CANYON.top + CANYON.topNoise + ROCK_MARGIN) return false
  if (y <= terrainHeight(x, z) + ROCK_MARGIN) return true
  if (x < canyonBounds.minX || x > canyonBounds.maxX) return false
  if (tunnelAt(x, z) !== null && y >= CANYON.ceiling - ROCK_MARGIN && y <= mesaTop(x, z) + 4 + ROCK_MARGIN) return true
  return solids.some(solid => insideSolid(solid, x, y, z, ROCK_MARGIN))
}
