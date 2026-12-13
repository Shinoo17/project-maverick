import { inflateSync } from 'three/addons/libs/fflate.module.js'
import shapes from './andaman.json'
import { hash } from './terrainNoise'

type Model = keyof typeof shapes
// Metres north (+X), east (+Z), uniform scale and yaw in radians about Y.
function place(id: Model, x: number, z: number, scale: number, yaw = hash(x,z)*Math.PI*2) {
  const shape = shapes[id]
  const a = Math.max(-shape.left, shape.width*shape.step + shape.left)
  const b = Math.max(-shape.back, shape.depth*shape.step + shape.back)
  const c = Math.cos(yaw), s = Math.sin(yaw)
  return { id, asset: shape.name, x, z, scale, yaw, c, s, a, b,
    dx: (Math.abs(c)*a + Math.abs(s)*b)*scale, dz: (Math.abs(c)*b + Math.abs(s)*a)*scale }
}
export type Karst = ReturnType<typeof place>
export const passageEast = (x: number) => 2660 + 427 * Math.cos((x - 500) / 820)

// Rotate the Blender guide as a unit so increasing guide Y runs north.
// The gates share a centreline, but the S walls lead into a climbing turn.
export const strait = { x: -2970, z: 4070, scale: 3.2 }
function along(id: Model, east: number, north: number, degrees = 0) {
  return place(id, strait.x + north*strait.scale, strait.z + east*strait.scale,
    strait.scale, -Math.PI/2 + degrees*Math.PI/180)
}
const gates = [
  along('L01',0,0), along('L04',-98,560), along('L05',98,560),
  along('L03',0,1140), along('M05',-18,1510,8),
]

// Several broken chains leave a wide slalom west of the narrower gate run.
const banks = [
  place('M06',-1490,1320,2.4), place('M02',-1120,1920,2.9),
  place('M01',-335,1350,2.4), place('L06',-170,2240,1.5),
  place('M07',390,1570,2), place('L02',710,2360,1.36),
  place('M01',1120,1990,2), place('M08',1650,1600,2.75),
  place('M06',1970,2120,2.15), place('M04',2430,1040,2.6),
  place('M03',2730,1620,2.3), place('L06',3390,1200,1.65),
  place('M07',3960,470,2.1), place('M02',4090,1570,2.65),
  place('M01',4570,1090,1.36), place('L02',2370,3090,1.4),
  place('M08',2990,2820,2.2), place('L06',3490,3490,1.63),
  place('M03',4040,3070,2.4), place('M04',4310,3910,2.9),
  place('M06',3760,4380,1.9), place('M07',2790,4460,2.6),
  place('M01',1390,3370,1.9), place('M02',1590,4620,2.1),
  place('M04',-2620,3040,2.4), place('M07',-3440,3410,2.45),
  place('M08',-3870,4580,2.52), place('L02',-3790,2150,1.75),
  place('M06',-3290,2460,2.1), place('M03',-2750,1580,2.65),
  place('M01',-4190,1640,2.1), place('M02',-1890,740,2.35),
]
// A few capes on the main island and at the ends of the sand islands.
const capes = [
  place('M04',3640,-470,2.3,.84), place('M01',3790,-340,1.6),
  place('M08',4440,-2120,1.9,1.33), place('M06',4180,-2690,1.6),
  place('M03',2300,-4380,2.4), place('M01',2120,-4500,1.35),
  place('M07',935,-4340,1.48), place('M06',1280,726,1.85),
  place('M03',-3160,-3500,1.41), place('S07',-3260,-3430,2.36),
  place('S05',-3810,-2050,3.1), place('S03',-3860,-2110,2.3),
]
const small: Model[] = ['S01','S03','S04','S05','S06','S07','S08']
function clusters() {
  const stacks = [...gates, ...banks, ...capes]
  for (const { x,z,dx,dz } of [...banks, ...capes]) {
    const radius = Math.max(dx,dz)
    for (let i = 0; i < (z < 0 ? 3 : 6); i++) {
      const angle = hash(x,z)*Math.PI + i*2.4 + hash(z+i,x)
      const d = radius*(.78 + .61*hash(x+i,z)) + (i < 2 ? 0 : 305*hash(z,x+i))
      const u = Math.round(x + d*Math.cos(angle)), v = Math.round(z + d*Math.sin(angle))
      const id = small[Math.floor(hash(x+i,z+21)*small.length)]
      const rock = place(id,u,v,1.6 + hash(z+i,x+2)*(i < 2 ? 3.4 : 1.95))
      const r = Math.max(rock.dx,rock.dz)
      if (Math.abs(v-passageEast(u)) < 260 + 1.55*r || Math.max(Math.abs(u),Math.abs(v))+r > 4950) continue
      if (Math.abs(u+720) < 210+r && v < 2100) continue
      if (v > 3670-r && u < 2270 && u > -4000) continue
      if (stacks.some(p => Math.hypot(p.x-u,p.z-v) < (Math.max(p.dx,p.dz)+r)*(i < 2 ? .61 : .93))) continue
      stacks.push(rock)
    }
  }
  return stacks
}
export const karsts = clusters()

// Low, tide-washed rocks between the coves south of the runway.
const shoals: Karst[] = []
for (const [x,z] of [[-963,-2930],[-939,-2730],[-906,-2280],[-982,-2030],[-918,-1800],
  [-906,-1230],[-967,-984],[-1006,-730],[-986,-530],[-931,-305],[-934,78]]) {
  for (let i = 0; i < 6; i++) {
    shoals.push(place('S02',x-72*hash(x,z+i)+19,z+188*(hash(z,i)-.5),i ? .64+hash(x+i,z) : 2.4))
  }
}
export const outcrops = [...karsts,...shoals]

// Broad phase shared by reef colour, canopy placement and height queries.
const bin = 400
const banksByCell = new Map<number,Karst[]>()
for (const rock of outcrops) {
  const {x,z,dx,dz} = rock
  for (let i = Math.floor((x-dx-350)/bin); i <= Math.floor((x+dx+350)/bin); i++) {
    for (let j = Math.floor((z-dz-350)/bin); j <= Math.floor((z+dz+350)/bin); j++) {
      const id = i*100+j
      if (!banksByCell.has(id)) banksByCell.set(id,[])
      banksByCell.get(id)!.push(rock)
    }
  }
}
const empty: Karst[] = []
export const nearbyRocks = (x: number,z: number) => banksByCell.get(Math.floor(x/bin)*100+Math.floor(z/bin)) ?? empty

// One lookup table per model, shared by every placement and visual LOD.
// Decode only when this map actually samples the shape.
function columns(id: Model) {
  const { data, width, depth } = shapes[id]
  const spans = inflateSync(Uint8Array.from(atob(data), ch => ch.charCodeAt(0)))
  const offsets = new Uint32Array(width*depth)
  for (let i = 0, k = 0; i < offsets.length; i++) {
    offsets[i] = k
    k += 1 + spans[k]
  }
  return { spans, offsets }
}
const cache: Partial<Record<Model, ReturnType<typeof columns>>> = {}

export function rockHeight(x: number, z: number, altitude = Infinity) {
  let height = 0
  for (const rock of nearbyRocks(x,z)) {
    const u = x-rock.x, v = z-rock.z
    if (Math.abs(u) > rock.dx || Math.abs(v) > rock.dz) continue
    const { id, scale, c, s } = rock, shape = shapes[id]
    const i = Math.floor(((u*c-v*s)/scale-shape.left)/shape.step)
    const j = Math.floor(((u*s+v*c)/scale-shape.back)/shape.step)
    if (i < 0 || i >= shape.width || j < 0 || j >= shape.depth) continue
    const { spans, offsets } = cache[id] ??= columns(id)
    const start = offsets[j*shape.width+i], unit = shape.height*scale/255
    for (let k = start + spans[start]; k > start; k -= 2) {
      if (spans[k-1]*unit > altitude) continue
      height = Math.max(height, spans[k]*unit)
      break
    }
  }
  return height
}
