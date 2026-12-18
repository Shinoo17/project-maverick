// Optional re-import. The game ships the copied assets and the baked collision,
// and needs no example directory to run.
//
// Source: the Andaman Deep Base web kit in example/Andaman_DeepBase (public/assets).
// Output: public/andaman/
//   overview.glb                 all 22 shapes, untextured, one draw each
//   textures/                    calcite (rock colour), porosity (roughness), monsoon (canopy)
//   detail/<shape>.glb           LOD2 rock + LOD2 canopy, with <shape>_Normal.webp and _AO.webp
//   lod1/<shape>.glb             LOD1 rock + LOD1 canopy (the 3D crowns), with _Normal and _AO
// and src/content/maps/andaman.json, the solid columns of every LOD1 rock.
//
// The GLBs are copied byte for byte: they refer to ../textures/*.webp and to
// their own _Normal/_AO maps next to them, so keep this layout together.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { deflateRawSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const web = join(root, 'example/Andaman_DeepBase/public/assets')
const output = join(root, 'public/andaman')
if (!existsSync(web)) throw new Error('Missing ' + web)

// Start clean so that files of an earlier kit (detail-lite, evergreen.webp) do not linger.
rmSync(output, { recursive: true, force: true })
for (const dir of ['textures', 'detail', 'lod1']) mkdirSync(join(output, dir), { recursive: true })
copyFileSync(join(web, 'overview.glb'), join(output, 'overview.glb'))
// normal.webp belongs to detail-lite only, which the game does not use.
for (const file of ['calcite.webp', 'porosity.webp', 'monsoon.webp']) copyFileSync(join(web, 'textures', file), join(output, 'textures', file))
for (const dir of ['detail', 'lod1']) {
  for (const file of readdirSync(join(web, dir))) {
    if (/\.(glb|webp)$/.test(file)) copyFileSync(join(web, dir, file), join(output, dir, file))
  }
}

function readGlb(file) {
  const bytes = readFileSync(file)
  const end = 20 + bytes.readUInt32LE(12)
  return { doc: JSON.parse(bytes.subarray(20, end)), bin: bytes.subarray(end + 8) }
}
function decode({ doc, bin }, viewIndex) {
  const ext = doc.bufferViews[viewIndex].extensions.EXT_meshopt_compression
  const out = new Uint8Array(ext.count * ext.byteStride)
  MeshoptDecoder.decodeGltfBuffer(out, ext.count, ext.byteStride, bin.subarray(ext.byteOffset, ext.byteOffset + ext.byteLength), ext.mode, ext.filter)
  return { data: new DataView(out.buffer), stride: ext.byteStride }
}

// The rock (the first primitive) of the LOD1 file, in metres. The child node's
// uniform scale dequantizes the int16 positions.
function rockMesh(name) {
  const glb = readGlb(join(web, 'lod1', name + '.glb'))
  const { doc } = glb
  const primitive = doc.meshes[0].primitives[0]
  const position = doc.accessors[primitive.attributes.POSITION], index = doc.accessors[primitive.indices]
  if (position.componentType !== 5122 || index.componentType !== 5123 || doc.materials[primitive.material].name !== 'Calcite') {
    throw new Error('Unexpected Andaman layout: ' + name)
  }
  const scale = doc.nodes.find(node => node.mesh === 0).scale?.[0] ?? 1
  const vertices = decode(glb, position.bufferView), indices = decode(glb, index.bufferView)
  const p = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i++) for (let k = 0; k < 3; k++) {
    p[3 * i + k] = vertices.data.getInt16(i * vertices.stride + (position.byteOffset ?? 0) + 2 * k, true) * scale
  }
  const f = new Uint32Array(index.count)
  for (let i = 0; i < index.count; i++) f[i] = indices.data.getUint16(i * 2 + (index.byteOffset ?? 0), true)
  return { p, f }
}

// Rasterise the LOD1 rock once in local XZ, the mesh the player sees up close.
// Store every solid interval in each column, so that arches and overhangs survive.
function bake(name) {
  const { p, f } = rockMesh(name)
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], p[i + k]); max[k] = Math.max(max[k], p[i + k])
  }
  const step = { S: .5, M: 1, L: 2 }[name[0]]
  const left = Math.floor(min[0]), back = Math.floor(min[2])
  const width = Math.ceil((max[0] - left) / step), depth = Math.ceil((max[2] - back) / step)
  const columns = Array.from({ length: width * depth }, () => [])
  for (let i = 0; i < f.length; i += 3) {
    const a = 3 * f[i], b = 3 * f[i + 1], c = 3 * f[i + 2]
    const bx = p[b] - p[a], bz = p[b + 2] - p[a + 2], cx = p[c] - p[a], cz = p[c + 2] - p[a + 2]
    const det = bx * cz - bz * cx
    if (!det) continue
    const x0 = Math.max(0, Math.floor((Math.min(p[a], p[b], p[c]) - left) / step))
    const x1 = Math.min(width - 1, Math.floor((Math.max(p[a], p[b], p[c]) - left) / step))
    const z0 = Math.max(0, Math.floor((Math.min(p[a + 2], p[b + 2], p[c + 2]) - back) / step))
    const z1 = Math.min(depth - 1, Math.floor((Math.max(p[a + 2], p[b + 2], p[c + 2]) - back) / step))
    for (let j = z0; j <= z1; j++) for (let k = x0; k <= x1; k++) {
      const dx = left + (k + .5) * step - p[a], dz = back + (j + .5) * step - p[a + 2]
      const u = (dx * cz - dz * cx) / det, v = (dz * bx - dx * bz) / det
      if (u < 0 || v < 0 || u + v > 1) continue
      const y = p[a + 1] + u * (p[b + 1] - p[a + 1]) + v * (p[c + 1] - p[a + 1])
      if (y > 0) columns[j * width + k].push(y)
    }
  }
  const bytes = []
  const height = Math.ceil(max[1])
  for (const col of columns) {
    col.sort((a, b) => a - b)
    // A ray through a shared edge counts it twice. Merge crossings closer than 5 cm.
    const crossings = col.filter((y, i) => i === 0 || y - col[i - 1] > .05)
    // An unpaired crossing means solid rock continues below sea level.
    if (crossings.length % 2) crossings.unshift(0)
    bytes.push(crossings.length, ...crossings.map(y => Math.round(y * 255 / height)))
  }
  return { name, left, back, width, depth, height, step,
    data: deflateRawSync(Buffer.from(bytes), { level: 9 }).toString('base64') }
}

await MeshoptDecoder.ready
const shapes = {}
for (const file of readdirSync(join(web, 'lod1')).sort()) {
  if (file.endsWith('.glb')) shapes[file.slice(0, 3)] = bake(file.slice(0, -4))
}
writeFileSync(join(root, 'src/content/maps/andaman.json'), JSON.stringify(shapes, null, 2) + '\n')
console.log('Andaman assets in', output, '·', Object.keys(shapes).length, 'collision shapes')
