// Optional re-import. The game ships the baked data and needs no example directory.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs'
import { deflateRawSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const source = join(root, 'example/Andaman_Karsts')
const web = join(source, 'Web/public/assets')
const output = join(root, 'public/andaman')
for (const dir of ['textures', 'lod1', 'detail-lite']) mkdirSync(join(output, dir), { recursive: true })
for (const file of readdirSync(join(web, 'textures'))) {
  if (file.endsWith('.webp')) copyFileSync(join(web, 'textures', file), join(output, 'textures', file))
}
copyFileSync(join(web, 'overview.glb'), join(output, 'overview.glb'))

// Keep the original meshopt bytes. The two web GLBs each store rock first
// and foliage second, with different vertex quantization scales per file.
function readModel(dir, file) {
  const bytes = readFileSync(join(web, dir, file))
  const end = 20 + bytes.readUInt32LE(12)
  const doc = JSON.parse(bytes.subarray(20, end))
  const primitives = doc.meshes[0].primitives
  if (primitives.length !== 2 || primitives[0].indices !== 4 || primitives[1].indices !== 9 ||
      doc.bufferViews.length !== 4 || !doc.nodes[1].scale) throw new Error('Unexpected Andaman layout: ' + file)
  return { doc, bin: bytes.subarray(end+8) }
}

// LOD2 arrives first with the permanent LOD1 canopy. A subsequent close
// request transfers just the denser cliff. There is no second set of trees.
function writeModel(dir, file, rock, canopy) {
  const doc = structuredClone(rock.doc)
  doc.meshes[0].primitives.length = 1
  doc.accessors.length = 5
  doc.bufferViews.length = 2
  const chunks = []
  let compressed = 0, decoded = 0
  if (canopy) {
    doc.nodes[0].children.push(2)
    doc.nodes.push({ mesh: 1, scale: canopy.doc.nodes[1].scale })
    doc.meshes.push({ name: 'Canopy', primitives: [canopy.doc.meshes[0].primitives[1]] })
    doc.accessors.push(...canopy.doc.accessors.slice(5))
    doc.bufferViews.push(...structuredClone(canopy.doc.bufferViews.slice(2)))
  } else {
    doc.materials.length = 1
    doc.images.length = doc.textures.length = 2
  }
  for (const [i, view] of doc.bufferViews.entries()) {
    const ext = view.extensions.EXT_meshopt_compression
    const bytes = (i < 2 ? rock : canopy).bin.subarray(ext.byteOffset, ext.byteOffset + ext.byteLength)
    if (bytes.length !== ext.byteLength) throw new Error('Truncated buffer: ' + file)
    const pad = Buffer.alloc((-bytes.length) & 3)
    chunks.push(bytes, pad)
    ext.byteOffset = compressed
    view.byteOffset = decoded
    compressed += bytes.length + pad.length
    decoded += (view.byteLength + 3) & ~3
  }
  doc.buffers[0].byteLength = compressed
  doc.buffers[1].byteLength = decoded
  const json = Buffer.from(JSON.stringify(doc))
  const padding = Buffer.alloc((-json.length) & 3, 32)
  const length = json.length + padding.length
  const header = Buffer.alloc(20), body = Buffer.alloc(8)
  header.write('glTF')
  header.writeUInt32LE(2,4)
  header.writeUInt32LE(28 + length + compressed,8)
  header.writeUInt32LE(length,12)
  header.write('JSON',16)
  body.writeUInt32LE(compressed)
  body.write('BIN',4)
  writeFileSync(join(output,dir,file), Buffer.concat([header,json,padding,body,...chunks]))
}

// Rasterise the supplied concave proxies once in local XZ. Store all solid
// intervals in each column, so tunnels and overhangs survive at every LOD.
function bake(name) {
  const glb = readFileSync(join(source, 'Collision', name + '_collision.glb'))
  const end = 20 + glb.readUInt32LE(12)
  const { accessors, bufferViews } = JSON.parse(glb.subarray(20, end))
  function view(i, ArrayType, size) {
    const a = accessors[i], v = bufferViews[a.bufferView]
    return new ArrayType(glb.buffer, glb.byteOffset + end + 8 + (v.byteOffset ?? 0), a.count * size)
  }
  const p = view(0, Float32Array, 3), f = view(1, Uint32Array, 1)
  const { min, max } = accessors[0]
  const step = { S: .5, M: 1, L: 2 }[name[0]]
  const left = Math.floor(min[0]), back = Math.floor(min[2])
  const width = Math.ceil((max[0]-left)/step), depth = Math.ceil((max[2]-back)/step)
  const columns = Array.from({ length: width * depth }, () => [])
  for (let i = 0; i < f.length; i += 3) {
    const a = 3*f[i], b = 3*f[i+1], c = 3*f[i+2]
    const bx = p[b]-p[a], bz = p[b+2]-p[a+2], cx = p[c]-p[a], cz = p[c+2]-p[a+2]
    const det = bx*cz-bz*cx
    if (!det) continue
    const x0 = Math.floor((Math.min(p[a],p[b],p[c])-left)/step)
    const x1 = Math.min(width-1, Math.floor((Math.max(p[a],p[b],p[c])-left)/step))
    const z0 = Math.floor((Math.min(p[a+2],p[b+2],p[c+2])-back)/step)
    const z1 = Math.min(depth-1, Math.floor((Math.max(p[a+2],p[b+2],p[c+2])-back)/step))
    for (let j = z0; j <= z1; j++) for (let k = x0; k <= x1; k++) {
      const dx = left + (k+.5)*step - p[a], dz = back + (j+.5)*step - p[a+2]
      const u = (dx*cz-dz*cx)/det, v = (dz*bx-dx*bz)/det
      if (u < 0 || v < 0 || u+v > 1) continue
      const y = p[a+1] + u*(p[b+1]-p[a+1]) + v*(p[c+1]-p[a+1])
      if (y > 0) columns[j*width+k].push(y)
    }
  }
  const bytes = []
  const height = Math.ceil(max[1])
  for (const col of columns) {
    col.sort((a,b) => a-b)
    // An unpaired crossing means solid rock continues below sea level.
    if (col.length % 2) col.unshift(0)
    bytes.push(col.length, ...col.map(y => Math.round(y * 255 / height)))
  }
  return { name, left, back, width, depth, height, step,
    data: deflateRawSync(Buffer.from(bytes), { level: 9 }).toString('base64') }
}

const shapes = {}
for (const file of readdirSync(join(web, 'lod1')).sort()) {
  if (!file.endsWith('.glb')) continue
  const close = readModel('lod1', file)
  writeModel('detail-lite', file, readModel('detail-lite', file), close)
  writeModel('lod1', file, close)
  shapes[file.slice(0,3)] = bake(file.slice(0,-4))
}
writeFileSync(join(root,'src/content/maps/andaman.json'), JSON.stringify(shapes, null, 2) + '\n')
