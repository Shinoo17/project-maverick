import type { AirfieldSurface } from '../../game/arcadeCore/landing'
import type { MapDefinition } from './types'
import { fbm, noise } from './terrainNoise'

// Metres, +X north, +Z east. Both flight ceilings leave the summit routes open.
export const crimsonHalfWidth = 5000
export const crimsonCeiling = 3000
export const redValley: AirfieldSurface = {
  height: 30,
  runway: { x0: -3630, x1: -3570, z0: -1250, z1: 1250 },
  field: { x0: -3700, x1: -3500, z0: -1360, z1: 1360 },
  start: { x: -3600, z: -1190, headingDeg: 180 },
}

export const crimsonApproach = { x: 425, y: 165, z: -3950 }
const west = [680, -680, 0, -340, 340].map((x, i) => ({
  x, y: [980, 1050, 1150, 900, 1000][i], z: i < 3 ? -4130 : -3710,
}))
export const crimson: MapDefinition = {
  id: 'crimson-canyon', status: 'ready', pveModes: ['tdm'],
  name: { en: 'Crimson Canyon', th: 'Crimson Canyon · หุบผาโลหิต' },
  info: { en: '10 × 10 km · river tunnels · high arches · Red Valley airfield', th: '10 × 10 กม. · อุโมงค์แม่น้ำ · ซุ้มหินยักษ์ · สนามบิน Red Valley' },
  flight: { scene: 'crimson' }, world: { crimson: true, airfield: redValley },
  match: { centre: { x: 0, z: 0 }, spawns: { ally: west, enemy: west.map(({ x,y,z }) => ({ x: -x, y, z: -z })) } },
}

// The three clear circles reserve space for the planned Control Point mode.
export const crimsonBasins = [
  { id: 'A', name: 'Echo Basin', x: 0, z: -2650, radius: 800, ceiling: 600 },
  { id: 'B', name: 'The Cathedral', x: 0, z: 0, radius: 800, ceiling: 600 },
  { id: 'C', name: 'Crimson Basin', x: 0, z: 2650, radius: 800, ceiling: 600 },
]

// Sweep channels through the plateau. Each route is a series of (north,east) points.
// Both outer arcs rejoin the basins, well inside the spawn pockets.
type Path = [number,number][]
export const highCanyon: Path = [[0,-2650],[1120,-3060],[1920,-2820],[2440,-1850],[2210,-1000],
  [2730,-350],[2700,490],[2240,1270],[2400,1960],[1740,2760],[940,2880],[0,2650]]
export const bloodRiver: Path = highCanyon.map(([x,z]) => [-x,-z])
const channels: { x: number; z: number; dx: number; dz: number; inv: number; width: number }[] = []
function cut(points: Path, width: number) {
  for (let i = 1; i < points.length; i++) {
    const [x,z] = points[i-1], dx = points[i][0]-x, dz = points[i][1]-z
    channels.push({ x,z,dx,dz,inv: 1/(dx*dx+dz*dz),width })
  }
}
for (const sign of [-1,1]) {
  cut([[0,2650*sign],[0,4150*sign]], 940)
  cut([[0,0],[0,1000*sign],[-440*sign,1320*sign],[-250*sign,1800*sign],[0,2650*sign]], 290)
  cut([[0,0],[1350*sign,0],[1950*sign,380*sign],[2700*sign,490*sign]], 225)
  cut([[0,650*sign],[720*sign,1030*sign],[680*sign,1580*sign],[0,2520*sign]], 155)
  cut([[2320*sign,-2850*sign],[3170*sign,-3220*sign],[3600*sign,-2870*sign],[3600*sign,2650*sign],[3020*sign,2300*sign]], 240)
  cut([[2700*sign,490*sign],[3600*sign,1450*sign],[3600*sign,-1600*sign],[2300*sign,-2000*sign]], 245)
  cut([[3600*sign,1450*sign],[3070*sign,2280*sign],[1760*sign,2750*sign]], 210)
}
cut(highCanyon, 270)
cut(bloodRiver, 270)

const clamp = (t: number) => Math.max(0, Math.min(1,t))
function smooth(t: number) { t = clamp(t); return t*t*(3-2*t) }
export const riverX = (z: number) => -425*Math.sin(z*Math.PI/2650) + 90*Math.sin(z/210)

// Distance s runs away from the main river, towards a spring on an outer loop.
// The two streams follow different bends. Fixed noise keeps replays and the mesh in sync.
function tributary(spec: {
  name: string; sign: 1 | -1; forkZ: number; source: number; width: number
  entry: number; exit: number; span: number; clearance: number
  slope: number; bend: number; scale: number
}) {
  const start = spec.sign*riverX(spec.forkZ)
  const z = (s: number) => spec.forkZ + spec.slope*(s-start) + spec.bend*Math.sin((s-start)/spec.scale)
  return { ...spec, start, z }
}
export const tributaries = [
  tributary({
    name: 'Echo Creek', sign: 1, forkZ: -2340, source: 2310, width: 59,
    entry: 1010, exit: 1930, span: 310, clearance: 278,
    slope: .40, bend: 78, scale: 345,
  }),
  tributary({
    name: 'Cathedral Wash', sign: -1, forkZ: 490, source: 2210, width: 43,
    entry: 920, exit: 1660, span: 248, clearance: 218,
    slope: .34, bend: 155, scale: 545,
  }),
] as const
type Tributary = typeof tributaries[number]
export const tributaryAt = (x: number) => x > 0 ? tributaries[0] : tributaries[1]

function streamBed(h: number, x: number, z: number, grain: number) {
  const creek = tributaryAt(x)
  const s = Math.abs(x), start = creek.start
  if (s < start-90 || s > creek.source+240) return h
  const side = z-creek.z(s)
  if (Math.abs(side) > 380) return h
  const r = Math.hypot(side, Math.max(0, start-s, s-creek.source))
  const pool = smooth((s-creek.source+245)/235)
  const bank = r - creek.width - 26*(grain-.5) - 90*pool
  const bed = -13 + (29+18*grain)*smooth((bank+17)/46)
  const talus = smooth((r-creek.span*.48-38*(grain-.5))/(creek.span*.39))
  return Math.min(h,bed + talus*Math.max(0,h-bed))
}

// The roof is a separate rock volume over the cut through the ridge. Both mouths
// recede unevenly into the cliff. u is the offset from the winding stream in metres.
export function tunnelLimits(creek: Tributary, u: number) {
  const t = u/creek.span
  return {
    start: creek.entry - 110*t*t + 100*(fbm(u/155,creek.entry)-.5) + 35*t,
    end: creek.exit + 75*t*t + 86*(fbm(u/110,creek.exit)-.5) - 48*t,
  }
}

export function tunnelSection(creek: Tributary, s: number, u: number, run: number) {
  // run = 0 at the first mouth, 1 at the far mouth.
  const t = u/creek.span, lip = Math.sqrt(Math.max(0,4*run*(1-run)))
  const grain = fbm(s/103,u/94)-.5
  const rock = fbm(s/390,u/210)
  const wall = t + .057*Math.sin(s/163) + .046*grain
  const soffit = creek.clearance*(1-2.16*wall*wall) + 74*grain + 53*(rock-.5)
  const reveal = 1-smooth(lip/.48)
  const crown = soffit + 240 + rock*270
  const bottom = Math.max(-50, soffit + (crown-soffit)*(1-Math.min(1,lip*2.1)) + reveal*48*lip)
  const top = Math.max(bottom, crown + lip*(510+640*rock+215*grain) - 1650*smooth((Math.abs(t)-.64)/.36))
  return { bottom, top }
}

function relief(x: number, z: number) {
  let d = Infinity
  for (const c of channels) {
    const u = x-c.x, v = z-c.z
    const t = clamp((u*c.dx+v*c.dz)*c.inv)
    const a = u-c.dx*t, b = v-c.dz*t
    d = Math.min(d, Math.sqrt(a*a+b*b)-c.width)
  }
  for (const b of crimsonBasins) d = Math.min(d, Math.sqrt(x*x+(z-b.z)**2) - (b.id === 'B' ? 1010 : 970))

  const grain = fbm(x/162,z/162), broad = fbm(x/595,z/595)
  const erosion = (grain-.5)*205 + (broad-.5)*208 + (noise(x/55,z/55)-.5)*38
  // Flaring ravines on the western approach and the north side of the Cathedral.
  // Their broader floors let the tall arches read from the air.
  const west = Math.hypot((x-425)*.93, (z+1320)*.65) - 404
  const north = Math.hypot((x-1350)*.64, z) - 374
  const wall = Math.min(d, west, north) + erosion
  // Alternating talus, sheer faces, ledges and broken caprock.
  const rise = .09*smooth((wall+108)/180) + .32*smooth((wall-40)/100)
    + .08*smooth((wall-110)/160) + .31*smooth((wall-182)/88) + .20*smooth((wall-283)/178)
  let summit = 1080 + 1030*broad + 320*(grain-.5)
  const ax = Math.abs(x), az = Math.abs(z)
  const crown = smooth((ax-3650)/580) + smooth((az-4200)/530)
  summit += 820*Math.min(1,crown) + 560*smooth((wall-290)/320)
  // Four saddles, with taller shoulders either side, between the outer and inner routes.
  const saddle = smooth((410-Math.abs(ax-1530))/240)*smooth((1550-az)/510)
  summit += (1120+240*grain-summit)*saddle
  const bank = Math.abs(x-riverX(z)) - (90+125*broad+38*grain)
  const bed = -15 + smooth((bank+32)/88)*(27+grain*19+broad*12)
  let h = bed + rise*Math.min(2350,summit)*smooth((bank+100)/140)
  // The two shoulders overlap the direct east-west line above the arches.
  // The first pilot faces the open side of the near shoulder, then has to turn.
  const spur = Math.hypot(x-80*Math.sign(z), (az-1430)*.79)
  h = Math.max(h, (1920+260*broad)*smooth((285+60*(grain-.5)-spur)/198) - 20)
  // Small sandstone stacks at the outer bends and narrow needles framing the shortcut.
  for (const sign of [-1,1]) {
    const r = Math.min(Math.hypot(x-2640*sign,z+1370*sign), Math.hypot(x-960*sign,z-1880*sign))
    if (r < 220) h = Math.max(h, (610+320*broad)*smooth((188+48*(grain-.5)-r)/138))
  }
  h = streamBed(h,x,z,grain)
  const apron = Math.max(Math.abs(x+3600)-120,az-1400)
  return h + (redValley.height-h)*smooth((120-apron)/120)
}

// Render and fly the very same triangles. Lazy sampling keeps startup and other maps cheap.
export const crimsonStep = 20, crimsonExtent = 5600
const n = 2*crimsonExtent/crimsonStep + 1
let heights: Float32Array | undefined
export function crimsonVertex(i: number, j: number) {
  heights ??= new Float32Array(n*n).fill(NaN)
  const k = j*n+i
  if (Number.isNaN(heights[k])) heights[k] = relief(i*crimsonStep-crimsonExtent,j*crimsonStep-crimsonExtent)
  return heights[k]
}
export function crimsonGround(x: number, z: number) {
  return Math.max(0, crimsonBed(x, z))
}

export function crimsonBed(x: number, z: number) {
  const a = (x+crimsonExtent)/crimsonStep, b = (z+crimsonExtent)/crimsonStep
  const i = Math.floor(a), j = Math.floor(b)
  if (i < 0 || j < 0 || i >= n-1 || j >= n-1) return 0
  const u = a-i, v = b-j, p = crimsonVertex(i+1,j), q = crimsonVertex(i,j+1)
  return u+v <= 1 ? crimsonVertex(i,j)*(1-u-v)+u*p+v*q
    : crimsonVertex(i+1,j+1)*(u+v-1)+(1-v)*p+(1-u)*q
}

// u crosses the opening, v follows the flight path. The great arches have
// individual span, skew, depth and weathering, and broad feet sunk into the walls.
export const vaults = [
  { x: 425, z: -1320, alongX: true, span: 710, depth: 153, opening: 620, thickness: 235, skew: -.11 },
  { x: -425, z: 1320, alongX: true, span: 510, depth: 108, opening: 310, thickness: 172, skew: .04 },
  { x: 1350, z: 0, alongX: false, span: 635, depth: 123, opening: 515, thickness: 182, skew: .14 },
  { x: -1350, z: 0, alongX: false, span: 410, depth: 82, opening: 205, thickness: 140, skew: -.04 },
  { x: -700, z: -1350, alongX: true, span: 270, depth: 75, opening: 155, thickness: 120, skew: .05 },
  { x: 700, z: 1350, alongX: true, span: 300, depth: 97, opening: 185, thickness: 148, skew: -.08 },
]
export type Vault = typeof vaults[number]
export function vaultSection(arch: Vault, u: number) {
  const t = u/arch.span, shoulder = t*t
  const irregular = fbm(u/132,arch.z+arch.x)-.5
  const chips = noise(u/29,arch.x)-.5
  const depth = arch.depth*(.85+shoulder+.48*irregular+.1*chips)
  const height = arch.opening*(1+arch.skew*t - shoulder*(.72+.28*shoulder))
  const base = height - 135*shoulder + irregular*arch.opening*.14 + chips*10 - 650*smooth((shoulder-.68)/.32)
  const radius = arch.thickness*(.5 + .74*shoulder + .32*irregular + .1*chips)
  return { depth, centre: base+radius, radius, offset: 28*Math.sin(t*4)+38*irregular+arch.skew*u }
}

export function crimsonElevation(x: number, z: number, y = Infinity) {
  let h = crimsonGround(x,z)
  for (const arch of vaults) {
    const u = arch.alongX ? x-arch.x : z-arch.z, v = arch.alongX ? z-arch.z : x-arch.x
    if (Math.abs(u) > arch.span || Math.abs(v) > arch.depth*2.2 + Math.abs(arch.skew*u) + 48) continue
    const section = vaultSection(arch,u)
    const r = (v-section.offset)/section.depth
    if (Math.abs(r) > 1) continue
    const dy = section.radius*Math.sqrt(1-r*r)
    if (y >= section.centre-dy) h = Math.max(h,section.centre+dy)
  }
  const creek = tributaryAt(x)
  const s = Math.abs(x)
  if (s > creek.entry-210 && s < creek.exit+210) {
    const u = z-creek.z(s)
    if (Math.abs(u) <= creek.span) {
      const { start, end } = tunnelLimits(creek,u)
      if (s >= start && s <= end) {
        const { bottom, top } = tunnelSection(creek,s,u,(s-start)/(end-start))
        if (y >= bottom) h = Math.max(h,top)
      }
    }
  }
  return h
}
export const hitsCrimson = (x: number, y: number, z: number, margin = 3) => y <= crimsonElevation(x, z, y + margin) + margin
