import { fbm, noise } from './terrainNoise'

// Saltwind's canyon runs down +X. All offsets are measured on a cross section
// perpendicular to the flight path (+u on the left). Distances are in metres.
export const CANYON = {
  start: 3500, end: 21000,
  top: 280, topNoise: 100,
  mesaHalfWidth: 1250, mesaSlope: 640,
  tunnels: [[7600, 8260], [14850, 15570]] as readonly (readonly [number, number])[],
  ceiling: 200,
} as const

// The river turns around the solar island before joining the straight approach.
export const mouthArc = { x: 3980, radius: 1970 }
export function mouthDistance(x: number, z: number) {
  return Math.abs(Math.hypot(x - mouthArc.x, z + mouthArc.radius) - mouthArc.radius)
}

export interface Bridge {
  x: number
  deck: number
  piers: readonly [number, number]
  colour: string
  /** Rise from springing point to crown. Zero for the two low viaducts. */
  rise: number
}
export const BRIDGE = { deckDepth: 32, deckThickness: 9, pierRadius: 10, deckHalfSpan: 620 } as const
export const bridges: readonly Bridge[] = [
  { x: 3640, deck: 236, piers: [-376, 376], rise: 164, colour: '#e6441e' },
  { x: 6200, deck: 170, piers: [-176, 176], rise: 0, colour: '#ba5432' },
  { x: 11700, deck: 228, piers: [-308, 308], rise: 130, colour: '#d73e21' },
  { x: 16500, deck: 180, piers: [-158, 158], rise: 0, colour: '#b76638' },
  { x: 19900, deck: 252, piers: [-346, 346], rise: 160, colour: '#ee5725' },
]

// Alternate inside and outside lines. A pilot can cut past a stack or
// take the wider opening on the opposite side without crossing a pier.
export const spires = [
  { x: 5040, u: 96, radius: 32, height: 176 },
  { x: 9480, u: -96, radius: 36, height: 219 },
  { x: 10800, u: 96, radius: 30, height: 154 },
  { x: 13400, u: -96, radius: 37, height: 244 },
  { x: 18200, u: 96, radius: 36, height: 206 },
] as const

/** Clearance the hit test keeps from rock and structure, like the 3 m the cores keep from the ground. */
export const ROCK_MARGIN = 3

const smooth = (edge0: number, edge1: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}
// Half cosine sweeps meet with zero slope and leave a straight sightline
// to the first arch. No superposed high-frequency turns at tunnel mouths.
const bends = [[3430, 0], [5880, 430], [9370, -456], [12800, 508], [16550, -584], [20150, 390], [23300, -380]]
const STEP = 25
const FIRST = CANYON.start - 1500, LAST = CANYON.end + 1500
export function centreZ(x: number) {
  if (x <= bends[0][0]) return bends[0][1]
  for (let i = 1; i < bends.length; i++) {
    const [to, end] = bends[i]
    if (x > to) continue
    const [from, start] = bends[i - 1]
    return start + (end - start) * (.5 - .5 * Math.cos(Math.PI * (x - from) / (to - from)))
  }
  return bends[bends.length - 1][1]
}

export function floorRadius(x: number) {
  return 254 + 42 * Math.sin((x - 2600) / 880) + 16 * Math.cos(x / 344)
    + 68 * (1 - smooth(3600, 4650, x)) + 60 * smooth(19200, 21000, x)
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

/** Furthest the mesa reaches from the centreline (m), outline noise included. */
const MESA_REACH = CANYON.mesaHalfWidth + 330 + CANYON.mesaSlope
/** The ground's bounding box around the mesa (m): outside it the ground is flat at y = 0. */
export const canyonBounds = {
  minX: CANYON.start - 700, maxX: CANYON.end + 700,
  minZ: -760 - MESA_REACH - 100, maxZ: 760 + MESA_REACH + 100,
}

// A harder cap above a fractured sandstone face and a sloping scree apron.
function terraces(t: number) {
  return .18 * smooth(0, .32, t) + .19 * smooth(.25, .38, t)
    + .08 * smooth(.38, .59, t) + .45 * smooth(.55, .71, t) + .10 * smooth(.83, .94, t)
}

export function mesaTop(x: number, z: number) {
  const ledge = smooth(.32, .68, fbm(x / 1150, z / 860))
  return CANYON.top + CANYON.topNoise * (.77 * ledge + .23 * fbm(x / 210, z / 190))
}

export function terrainHeight(x: number, z: number) {
  const b = canyonBounds
  if (x <= b.minX || x >= b.maxX || z <= b.minZ || z >= b.maxZ) return 0
  if (Math.abs(z - centreZ(x)) * .86 > MESA_REACH) return 0
  const nearest = toCentreline(x, z)
  // Let the inside wall follow the lake bend, blending back to the straight
  // course before the first bridge. Keep the outer mesa and flight line fixed.
  let distance = nearest.distance
  if (x < CANYON.start && z < 0) {
    const bend = Math.min(distance, mouthDistance(x, z))
    distance = bend + (distance - bend) * smooth(CANYON.start - 300, CANYON.start, x)
  }
  const inset = distance - floorRadius(nearest.x)
  if (inset < -80) return 0
  const fractures = fbm(x / 212, z / 192) - .5
  const flutes = noise(x / 72, z / 75) - .5
  const wear = fractures * 115 + flutes * 36
  const outer = CANYON.mesaHalfWidth + 490 * (fbm(x / 900 + 40, z / 900) - .5)
  const back = terraces((outer + CANYON.mesaSlope - nearest.distance + wear) / CANYON.mesaSlope)
  if (!back) return 0
  const toe = CANYON.start - 650 + 369 * fbm(31, z / 510) + 400 * smooth(790, 1650, Math.abs(z))
  const front = terraces((x - toe + wear) / 475)
  const rear = terraces((CANYON.end + 485 - x - wear) / 745)
  const face = terraces((inset + wear) / 228)
  return mesaTop(x, z) * Math.min(front, rear, face, back)
}

export const ROOF_HALF_WIDTH = 585

// The rock overhang drops at the shoulders, never across the central lane.
export function vaultHeight(x: number, u: number) {
  const shoulder = Math.min(1, Math.abs(u) / 380)
  return CANYON.ceiling - 91 * shoulder ** 2 - 14 * noise(x / 130, u / 95)
}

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
export const bridgeSolids = bridges.map(bridge => {
  const d = centreDirection(bridge.x), centre = gorgePoint(bridge.x, 0)
  return {
    bridge, beams: archMembers(bridge),
    deck: { kind: 'box' as const, x: centre.x, y: bridge.deck + BRIDGE.deckThickness / 2, z: centre.z, dx: d.x, dz: d.z, along: BRIDGE.deckDepth, across: 2 * BRIDGE.deckHalfSpan, height: BRIDGE.deckThickness },
    piers: bridge.piers.map(u => ({ kind: 'cylinder' as const, ...gorgePoint(bridge.x, u), radius: BRIDGE.pierRadius, bottom: -5, top: bridge.deck })),
  }
})
export const spireSolids: readonly (Solid & { kind: 'cylinder' })[] = spires.map(spire => ({ kind: 'cylinder', ...gorgePoint(spire.x, spire.u), radius: spire.radius, bottom: -5, top: spire.height }))
// Each beam is defined in the bridge plane. Drawing and contact tests
// use the same segments, so the spaces between the supports remain open.
export interface Beam { u0: number; y0: number; u1: number; y1: number; width: number; depth: number }
function archMembers(bridge: Bridge) {
  const beams: Beam[] = []
  if (!bridge.rise) return beams
  const span = bridge.piers[1], segments = 36
  const y = (u: number) => bridge.deck - 13 - bridge.rise * (u / span) ** 2
  for (let i = 0; i < segments; i++) {
    const u0 = span * (2 * i / segments - 1), u1 = span * (2 * (i + 1) / segments - 1)
    beams.push({ u0, y0: y(u0), u1, y1: y(u1), width: 12, depth: 26 })
    if (i % 2 === 0 && i > 0) {
      beams.push({ u0, y0: y(u0), u1: u0, y1: bridge.deck, width: 3.5, depth: 22 })
    }
  }
  return beams
}

function hitsArch(x: number, y: number, z: number) {
  for (const { deck, beams } of bridgeSolids) {
    if (!beams.length || Math.abs(x - deck.x) > BRIDGE.deckHalfSpan || y > deck.y) continue
    const rx = x - deck.x, rz = z - deck.z
    const along = Math.abs(rx * deck.dx + rz * deck.dz)
    if (along > BRIDGE.deckDepth / 2 + ROCK_MARGIN) continue
    const u = -rx * deck.dz + rz * deck.dx
    for (const b of beams) {
      if (along > b.depth / 2 + ROCK_MARGIN) continue
      const du = b.u1 - b.u0, dy = b.y1 - b.y0
      const t = Math.max(0, Math.min(1, ((u - b.u0) * du + (y - b.y0) * dy) / (du * du + dy * dy)))
      if ((u - b.u0 - du * t) ** 2 + (y - b.y0 - dy * t) ** 2 <= (b.width / 2 + ROCK_MARGIN) ** 2) return true
    }
  }
  return false
}

// Wide scree foot, two weathered shelves and a cap. The centre passage
// stays open even where the foot meets the river.
export function stackRadius(radius: number, t: number) {
  return radius * (1.39 - .42 * smooth(0, .20, t) - .17 * smooth(.29, .37, t)
    - .13 * smooth(.54, .61, t) + .09 * smooth(.84, .92, t))
}

const solids: readonly Solid[] = bridgeSolids.flatMap(entry => [entry.deck, ...entry.piers])

function insideSolid(solid: Solid, x: number, y: number, z: number, margin: number) {
  if (solid.kind === 'cylinder') return y >= solid.bottom - margin && y <= solid.top + margin && Math.hypot(x - solid.x, z - solid.z) <= solid.radius + margin
  const rx = x - solid.x, rz = z - solid.z
  const a = rx * solid.dx + rz * solid.dz, c = -rx * solid.dz + rz * solid.dx
  return Math.abs(a) <= solid.along / 2 + margin && Math.abs(c) <= solid.across / 2 + margin && Math.abs(y - solid.y) <= solid.height / 2 + margin
}

/** Whether a point is inside rock or structure: the ground or mesa, a tunnel's roof, a bridge or a spire. */
export function hitsRock(x: number, y: number, z: number) {
  if (y > CANYON.top + CANYON.topNoise + 4 + ROCK_MARGIN) return false
  if (y <= terrainHeight(x, z) + ROCK_MARGIN) return true
  if (x < canyonBounds.minX || x > canyonBounds.maxX) return false
  if (tunnelAt(x, z) !== null && y <= mesaTop(x, z) + 4 + ROCK_MARGIN) {
    const p = toCentreline(x, z)
    if (y >= vaultHeight(p.x, Math.sign(z - centreZ(x)) * p.distance) - ROCK_MARGIN) return true
  }
  if (hitsArch(x, y, z)) return true
  for (const s of spireSolids) {
    if (y > s.top + ROCK_MARGIN || Math.abs(x - s.x) > s.radius * 1.39 + ROCK_MARGIN) continue
    const radius = stackRadius(s.radius, (y - s.bottom) / (s.top - s.bottom))
    if (Math.hypot(x - s.x, z - s.z) <= radius + ROCK_MARGIN) return true
  }
  return solids.some(solid => insideSolid(solid, x, y, z, ROCK_MARGIN))
}
