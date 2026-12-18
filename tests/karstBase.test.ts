import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { BoxGeometry, Matrix4, MeshStandardMaterial, Plane, Vector3 } from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { outcrops } from '../src/content/maps/karsts'
import { waterDepth } from '../src/game/flight/seabed'
import type { WaterMap } from '../src/game/flight/water'
import { offerRock, submergedKarsts, withdrawRocks } from '../src/render/islands/submergedKarsts'

const islands: WaterMap = { islands: true }

// The rock (first primitive) of a shipped GLB in metres: int16 positions times the node scale.
function rockVertices(file: string) {
  const bytes = readFileSync(file), end = 20 + bytes.readUInt32LE(12)
  const doc = JSON.parse(bytes.subarray(20, end).toString()), bin = bytes.subarray(end + 8)
  const position = doc.accessors[doc.meshes[0].primitives[0].attributes.POSITION]
  const ext = doc.bufferViews[position.bufferView].extensions.EXT_meshopt_compression
  const out = new Uint8Array(ext.count * ext.byteStride)
  MeshoptDecoder.decodeGltfBuffer(out, ext.count, ext.byteStride,
    bin.subarray(ext.byteOffset, ext.byteOffset + ext.byteLength), ext.mode, ext.filter)
  const view = new DataView(out.buffer), scale = doc.nodes.find((n: { mesh?: number }) => n.mesh === 0).scale?.[0] ?? 1
  const points: number[][] = []
  for (let i = 0; i < position.count; i++) {
    points.push([0, 1, 2].map(k => view.getInt16(i * ext.byteStride + (position.byteOffset ?? 0) + 2 * k, true) * scale))
  }
  return points
}

it('every karst base reaches below the seabed around it', async () => {
  await MeshoptDecoder.ready
  for (const asset of new Set(outcrops.map(rock => rock.asset))) {
    for (const level of ['detail', 'lod1']) {
      const points = rockVertices(`public/andaman/${level}/${asset}.glb`)
      const bottom = Math.min(...points.map(p => p[1]))
      const base = points.filter(p => p[1] < 0)
      for (const rock of outcrops.filter(r => r.asset === asset)) {
        let deepest = 0
        for (const [x, , z] of base) {
          deepest = Math.max(deepest, waterDepth(islands,
            rock.x + (x * rock.c + z * rock.s) * rock.scale, rock.z + (z * rock.c - x * rock.s) * rock.scale))
        }
        expect(bottom * rock.scale, `${level} ${asset} at ${rock.x.toFixed(0)}, ${rock.z.toFixed(0)}`).toBeLessThan(-deepest - 1)
      }
    }
  }
})

it('places the nearby karsts in the underwater view, clipped at the surface', () => {
  const surface = new Plane(new Vector3(0, -1, 0), 0)
  const view = submergedKarsts(surface)
  const shoal = outcrops.find(rock => rock.asset === 'S02_Tidepool')!
  const rock = { geometry: new BoxGeometry(), material: new MeshStandardMaterial(), matrixWorld: new Matrix4().makeScale(2, 2, 2) }
  const end = new Vector3(shoal.x + 30, 0, shoal.z - 20)
  view.update(islands, end)
  expect(view.group.children).toHaveLength(0)

  offerRock('S02_Tidepool', rock, 2)
  view.update(islands, end)
  const near = outcrops.filter(r => r.asset === 'S02_Tidepool' && Math.abs(r.x - end.x) <= r.dx + 110 && Math.abs(r.z - end.z) <= r.dz + 110)
  expect(view.group.children).toHaveLength(near.length)
  const mesh = view.group.children.find(child => {
    const p = new Vector3().setFromMatrixPosition(child.matrix)
    return Math.abs(p.x + 30) < 1e-6 && Math.abs(p.z - 20) < 1e-6
  }) as unknown as { matrix: Matrix4, material: MeshStandardMaterial }
  expect(mesh).toBeDefined()
  expect(mesh.material.clippingPlanes).toEqual([surface])
  expect(new Vector3().setFromMatrixScale(mesh.matrix).x).toBeCloseTo(2 * shoal.scale)

  view.update({}, end.clone().setX(end.x + 1))
  expect(view.group.children).toHaveLength(0)
  view.update(islands, end)
  withdrawRocks([rock])
  view.update(islands, end)
  expect(view.group.children).toHaveLength(0)
  view.dispose()
})
