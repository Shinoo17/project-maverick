/*
The conifers of Alpine Island: tiles of 256 m, `cells` × `cells` trees in each. The CPU
lists the tiles in view, near ones with three tiers a tree and far ones with a single cone; the map's
vertex shader stands each tree on its ground, or leaves it out where there is no wood.
*/
import { BufferAttribute, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Vector3 } from 'three'

export const TREE_TILE = 256

/** Where a tree stands, and three numbers of its own (0-1). `cells`: as in treeTiles. */
export const treeSpot = (cells: number) => /* glsl */`
in vec2 treeTile,cell;
float h21(vec2 p){ uvec2 q=uvec2(ivec2(p)+32768); uint n=q.x*1597334677u^q.y*3812015801u; n=(n^(n>>15))*2246822519u; n^=n>>13; return float(n&0xffffffu)/16777215.; }
vec2 treeSpot(out vec3 r){ vec2 c=treeTile*${(cells / TREE_TILE).toFixed(6)}+cell; r=vec3(h21(c),h21(c+7919.),h21(c+104729.)); return treeTile+(cell+.5+(r.xy-.5)*.95)*${(TREE_TILE / cells).toFixed(6)}; }
`

/** A list of instances written anew each frame. */
export function instances(geometry: InstancedBufferGeometry, name: string, width: number, room: number) {
  const items = new InstancedBufferAttribute(new Float32Array(room * width), width)
  items.setUsage(DynamicDrawUsage); geometry.setAttribute(name, items); geometry.instanceCount = 0
  let count = 0
  return {
    geometry,
    start() { count = 0 },
    /** False when the list is full. */
    put(...values: number[]) { if (count >= room) return false; items.array.set(values, width * count++); return true },
    finish() { geometry.instanceCount = count; items.clearUpdateRanges(); items.addUpdateRange(0, count * width); items.needsUpdate = true },
  }
}

/** A cone for each cell: with three tiers, or a single one for far away. */
export function treeTiles(tiers: boolean, room: number, cells: number) {
  const points: number[] = [], normals: number[] = [], n = new Vector3()
  const cone = (foot: number, top: number, r: number, sides: number) => {
    for (let i = 0; i < sides; i++) {
      const a = i / sides * 2 * Math.PI, b = (i + 1) / sides * 2 * Math.PI, middle = (a + b) / 2
      for (const [x, y, z] of [[Math.cos(b) * r, foot, Math.sin(b) * r], [Math.cos(a) * r, foot, Math.sin(a) * r], [0, top, 0]]) {
        points.push(x, y, z)
        n.set(y < top ? x / r : Math.cos(middle), .75, y < top ? z / r : Math.sin(middle)).normalize(); normals.push(n.x, n.y, n.z)
      }
    }
  }
  if (tiers) { cone(.06, .55, .22, 6); cone(.32, .80, .165, 6); cone(.60, 1, .105, 5) } else cone(.02, 1, .2, 4)
  const count = points.length / 3, trees = cells * cells, position = new Float32Array(count * 3 * trees), normal = new Float32Array(count * 3 * trees), cell = new Float32Array(count * 2 * trees)
  for (let t = 0; t < trees; t++) {
    position.set(points, t * count * 3); normal.set(normals, t * count * 3)
    for (let v = 0; v < count; v++) cell.set([t % cells, Math.floor(t / cells)], (t * count + v) * 2)
  }
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(position, 3)); geometry.setAttribute('normal', new BufferAttribute(normal, 3)); geometry.setAttribute('cell', new BufferAttribute(cell, 2))
  return instances(geometry, 'treeTile', 2, room)
}
