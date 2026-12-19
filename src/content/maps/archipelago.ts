import type { AirfieldSurface } from '../../game/arcadeCore/landing'
import { nearbyRocks, rockHeight } from './karsts'
export { karsts } from './karsts'
import { fbm, noise } from './terrainNoise'

// Metres. North +X, east +Z. The outer five kilometres on each side are open water.
export const airfield = { x: -720, z: -1400, height: 8, length: 2800, width: 60 }
/** The airfield as the arcade core lands on it (landing.ts). The field is the flat strip
 * islandElevation levels to `airfield.height` (strip ≤ 25 below); the takeoff starts 60 m in from
 * the north threshold, rolling south (+Z). */
export const airfieldSurface: AirfieldSurface = {
  height: airfield.height,
  runway: { x0: airfield.x - airfield.width / 2, x1: airfield.x + airfield.width / 2, z0: airfield.z - airfield.length / 2, z1: airfield.z + airfield.length / 2 },
  field: { x0: airfield.x - 125, x1: airfield.x + 435, z0: airfield.z - 1530, z1: airfield.z + 1530 },
  start: { x: airfield.x, z: airfield.z - airfield.length / 2 + 60, headingDeg: 180 },
}
export const station = { x: 880, z: -120, height: 236 }
export const harbour = { x: 160, z: -3680, height: 5 }
export const gridStep = 20
export const shoreLimit = 5400 // includes the outer reef
const stride = 2 * shoreLimit / gridStep + 1

function ramp(a: number, b: number, v: number) {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const ellipse = (x: number, z: number, a: number, b: number) =>
  (1 - Math.sqrt((x / a) ** 2 + (z / b) ** 2)) * Math.min(a, b)

export function stationRoad(x: number) {
  const t = (x + 320) / 1200
  return station.z - 225 * (1 - t) + 164 * Math.sin(t * 4 * Math.PI)
}

// Broken ridge crests. Each segment tapers independently down both flanks.
// Spurs branching towards the coast keep deep notches between neighbouring peaks.
const ridges = [
  [560,-3250,320, 1540,-2690,895, 810],
  [1540,-2690,895, 1980,-1830,1160, 1070],
  [1980,-1830,1160, 2360,-1250,870, 1080],
  [2360,-1250,870, 3070,-970,955, 1070],
  [3070,-970,955, 3560,-240,430, 760],
  [1540,-2690,895, 460,-2500,435, 500],
  [460,-2500,435, 105,-2130,130, 405],
  [460,-2500,435, 320,-3090,165, 320],
  [1980,-1830,1160, 790,-1650,525, 750],
  [790,-1650,525, 230,-1230,275, 410],
  [790,-1650,525, 370,-1820,205, 340],
  [2360,-1250,870, 1190,-600,590, 635],
  [1190,-600,590, 360,140,170, 530],
  [1190,-600,590, 1820,380,315, 520],
  [2760,-3810,535, 3310,-2930,922, 930],
  [3310,-2930,922, 3820,-2180,685, 880],
  [3820,-2180,685, 3070,-970,955, 820],
  [3310,-2930,922, 2590,-2650,440, 460],
  [1540,-2690,895, 1410,-3930,360, 690],
  [1420,-3780,366, 2170,-3460,560, 620],
].map(([x,z,h,ex,ez,eh,width]) => ({
  x,z,h,dx: ex-x, dz: ez-z, dh: eh-h, width, length2: (ex-x)**2 + (ez-z)**2,
}))

function mountains(x: number, z: number, shore: number, grain: number) {
  if (shore <= 0) return 0
  const u = x + 495*(fbm(x/950+14,z/820)-.5) + grain*122
  const v = z + 430*(fbm(x/680,z/910+23)-.5)
  let crest = 0
  for (const r of ridges) {
    const dx = u-r.x, dz = v-r.z
    const t = Math.min(1, Math.max(0,(dx*r.dx+dz*r.dz)/r.length2))
    const distance = Math.sqrt((dx-t*r.dx)**2 + (dz-t*r.dz)**2)
    crest = Math.max(crest, (r.h + t*r.dh)*(1-distance/r.width))
  }
  const fold = 1 - Math.abs(2*fbm((u+v*.46)/470,(v-u*.32)/330)-1)
  const crags = Math.abs(noise((u+v)/124,v/173)-.5)
  const relief = crest*.93 + 94*fold*fold + 76*grain + 119*crags
  const high = Math.max(0, relief) * (.89 + .132*fold)
  return 9*ramp(0,85,shore) + high*ramp(35,590,shore)
}

function sample(x: number, z: number) {
  const grain = fbm(x / 390, z / 390) - .5
  const u = x + 180 * grain, v = z + 145 * (fbm(z / 460 + 19, x / 460) - .5)
  const ridge = fbm(x / 850 + 17, z / 1050)
  const main = Math.max(
    ellipse(u - 920, v + 1540, 1700, 2200), ellipse(u - 1980, v + 1960, 1890, 2380),
    ellipse(u - 455, v + 2840, 785, 928), ellipse(u - 1150, v + 220, 935, 996),
    ellipse(u - 3020, v + 1890, 1390, 2110), ellipse(u - 2040, v + 3410, 1240, 1140),
    ellipse(u - 1090, v + 3620, 510, 890), ellipse(u - 3900,v + 2070,710,625),
  ) + 475 * (ridge - .5) + 115*grain
  const dx = x - airfield.x, dz = z - airfield.z
  const strip = Math.max(Math.abs(dx - 155) - 260, Math.abs(dz) - 1510)
  const port = Math.max(Math.abs(x - harbour.x) - 115, Math.abs(z - harbour.z) - 105)
  const end = Math.max(0, Math.abs(dz) - 1400)
  const beach = 257 - Math.hypot(Math.max(0, Math.abs(dx - 155) - 95), end)
  const headlands = 168 * grain + 144 * (ridge - .5) + 42 * Math.sin(z / 179)
  let shore = Math.max(main, beach + headlands, 73 - strip, 80 - port + grain * 70)
  let height = mountains(x,z,shore,grain)
  const summit = Math.hypot(x - station.x, z - station.z)
  height = station.height + (height - station.height) * ramp(145, 475, summit)
  height = airfield.height + (height - airfield.height) * ramp(25, 455, strip)
  height = harbour.height + (height - harbour.height) * ramp(10, 205, port)

  // A crescent enclosing a pool, and a narrow sand cay on a shared shallow shelf.
  let shelf = 0
  if (x < -900 && z < 1150) {
    const a = u + 2750, b = v + 2940
    const crescent = Math.min(ellipse(a, b, 660, 858), -ellipse(a - 100, b - 218, 468, 689), Math.max(95 - b, -a - 90))
    const cay = ellipse(u + 3650 - .38 * (v + 1530), v + 1530, 164, 560) * 2.1
    if (Math.max(crescent, cay) > shore) {
      shore = Math.max(crescent, cay)
      height = (5.8 + 4.5 * grain) * ramp(0, 125, shore)
    }
    shelf = Math.max(ellipse(a, b, 1030, 1270), ellipse(u + 3650, v + 1530, 675, 970))
  }

  // Keep the shelves submerged. In particular, no generated land should
  // close the Moon Gate, the inner lagoon or the curved strait.
  let seabed = shore
  for (const rock of nearbyRocks(x,z)) {
    const dx = x-rock.x, dz = z-rock.z
    const a = rock.a*rock.scale, b = rock.b*rock.scale
    const u = Math.max(0,Math.abs(dx*rock.c-dz*rock.s) - .54*a)
    const v = Math.max(0,Math.abs(dx*rock.s+dz*rock.c) - .54*b)
    const margin = Math.min(a,b)
    const foot = .19*margin - Math.sqrt(u*u+v*v) + grain*Math.min(74,margin*.75)
    seabed = Math.max(seabed, Math.min(-52,3*foot-58))
  }
  const cliff = shore > 0 && rockHeight(x,z) > height ? 1 : 0
  // The reef drives water colour and the submerged shelf. All visible water is level at y = 0.
  const depth = Math.min(1, -seabed / 1020)
  const lagoon = ramp(0, 270, shelf)
  const optical = depth * (1 - .68 * lagoon) * (.95 + .35 * noise(x / 400, z / 400))
  const edge = ramp(4900, shoreLimit, Math.max(Math.abs(x), Math.abs(z)))
  return { height: shore <= 0 ? 0 : height, shore, depth: Math.max(0, optical + (1 - optical) * edge), cliff }
}

// Allocate the shared lattice only when this map is visited. A headless session
// evaluates just the corners it flies over. GPU and simulation split each cell alike.
const channels = 4
let data: Float32Array | undefined
function index(x: number, z: number) {
  return ((x + shoreLimit) / gridStep + (z + shoreLimit) / gridStep * stride) * channels
}
export function islandVertex(x: number, z: number) {
  if (Math.abs(x) > shoreLimit || Math.abs(z) > shoreLimit) return { height: 0, shore: -2000, depth: 1, cliff: 0 }
  const field = data ??= new Float32Array(stride * stride * channels).fill(NaN)
  const i = index(x, z)
  if (Number.isNaN(field[i])) {
    const s = sample(x, z)
    field[i] = s.height; field[i + 1] = s.shore; field[i + 2] = s.depth; field[i + 3] = s.cliff
  }
  return { height: field[i], shore: field[i + 1], depth: field[i + 2], cliff: field[i + 3] }
}

export function islandElevation(x: number, z: number, altitude = Infinity) {
  return Math.max(rockHeight(x,z,altitude), islandField(x,z,'height'))
}

export function islandField(x: number, z: number, channel: 'height' | 'depth') {
  if (Math.abs(x) >= shoreLimit || Math.abs(z) >= shoreLimit) return channel === 'height' ? 0 : 1
  const a = Math.floor(x / gridStep) * gridStep, b = Math.floor(z / gridStep) * gridStep
  const u = (x - a) / gridStep, v = (z - b) / gridStep
  const right = islandVertex(a + gridStep, b)[channel], left = islandVertex(a, b + gridStep)[channel]
  if (u + v <= 1) return right * u + left * v + (1 - u - v) * islandVertex(a, b)[channel]
  return right * (1 - v) + left * (1 - u) + (u + v - 1) * islandVertex(a + gridStep, b + gridStep)[channel]
}

// Shared simplified footprints. Hangars face south towards the apron.
export const buildings = [
  ...[-1980, -1870, -1760, -1110, -1000, -890].map(z =>
    ({ kind: 'hangar', x: -416, z, y: airfield.height, dx: 17, dz: 24, h: 16 })),
  { kind: 'tower', x: -438, z: -1410, y: airfield.height, dx: 7, dz: 7, h: 35 },
  ...[-1, 0, 1].map(i => ({ kind: 'dish', x: station.x + (i === 0 ? 40 : -30), z: station.z + 80 * i,
    y: station.height, dx: 14, dz: 14, h: 29 })),
  { kind: 'hq', x: -372, z: -1470, y: airfield.height, dx: 17, dz: 42, h: 15 },
  { kind: 'hq', x: -372, z: -1330, y: airfield.height, dx: 15, dz: 28, h: 10 },
  { kind: 'hq', x: 819, z: -110, y: station.height, dx: 9, dz: 18, h: 6 },
  ...[90, 160, 230].map(x => ({ kind: 'warehouse', x, z: -3690, y: harbour.height, dx: 23, dz: 33, h: 12 })),
]

export function hitsIsland(x: number, y: number, z: number, margin = 3) {
  if (y <= islandElevation(x, z, y + margin) + margin) return true
  return hitsBuilding(x, y, z, margin)
}
/** The base's buildings alone: over the airfield the ground itself is the landing gear's (landing.ts). */
export function hitsBuilding(x: number, y: number, z: number, margin = 3) {
  return buildings.some(b => y <= b.y + b.h + margin && Math.abs(x - b.x) <= b.dx && Math.abs(z - b.z) <= b.dz)
}
