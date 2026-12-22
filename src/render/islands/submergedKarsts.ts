import { Group, Mesh, Vector3, type BufferGeometry, type Matrix4, type MeshStandardMaterial, type Plane } from 'three'
import { outcrops } from '../../content/maps/karsts'
import type { WaterMap } from '../../game/flight/water'

/*
The underwater view (water/underwater.ts) is its own small scene around the wreck, so the
karsts of the flight scene never reach it. The island layer (limestone.ts) offers the best rock
it has loaded for each shape: the overview at once, then the detail and LOD1 rocks. Their bases
reach below the seabed (scripts/prepare-andaman.mjs), so the copies stand on the bed.
*/
type Rock = { geometry: BufferGeometry, material: MeshStandardMaterial, matrixWorld: Matrix4 }
const library = new Map<string, { rock: Rock, rank: number }>()
let revision = 0

/** rank: 0 overview, 1 detail, 2 LOD1. A better rank replaces the shape's rock. */
export function offerRock(name: string, rock: Rock, rank: number) {
  const held = library.get(name)
  if (held && held.rank >= rank) return
  library.set(name, { rock, rank })
  revision++
}
/** Forget rocks whose geometry is about to be disposed. */
export function withdrawRocks(rocks: Rock[]) {
  for (const [name, { rock }] of library) {
    if (rocks.includes(rock)) { library.delete(name); revision++ }
  }
}

// Plain lit rock. The underwater volume pass adds the water in front of it.
function underwaterMaterial(source: MeshStandardMaterial, surface: Plane) {
  const m = source.clone()
  m.clippingPlanes = [surface]
  return m
}

// The bed ends about 90 m from the wreck.
const reach = 110

export function submergedKarsts(surface: Plane) {
  const group = new Group()
  group.name = 'Submerged karsts'
  const materials = new Map<MeshStandardMaterial, MeshStandardMaterial>()
  const size = new Vector3()
  let built = -1, at: Vector3 | undefined
  function clear() {
    group.clear()
    for (const m of materials.values()) m.dispose()
    materials.clear()
  }
  return {
    group,
    update(map: WaterMap, end: Vector3) {
      if (built === revision && at?.equals(end)) return
      clear()
      built = revision
      at = end.clone()
      if (!map.islands) return
      for (const rock of outcrops) {
        const u = rock.x - end.x, v = rock.z - end.z
        if (Math.abs(u) > rock.dx + reach || Math.abs(v) > rock.dz + reach) continue
        const source = library.get(rock.asset)?.rock
        if (!source) continue
        let material = materials.get(source.material)
        if (!material) materials.set(source.material, material = underwaterMaterial(source.material, surface))
        const mesh = new Mesh(source.geometry, material)
        mesh.matrixAutoUpdate = false
        mesh.matrix.makeRotationY(rock.yaw).scale(size.setScalar(rock.scale)).setPosition(u, -end.y, v)
          .multiply(source.matrixWorld)
        group.add(mesh)
      }
    },
    dispose: clear,
  }
}
