import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { InstancedMesh, Matrix4, PerspectiveCamera, Texture, TextureLoader } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { outcrops, strait } from '../src/content/maps/karsts'
import { configureKarsts, limestoneLayer, overviewUrl } from '../src/render/islands/limestone'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function setup() {
  // Decode the actual GLBs, supplying only the browser image and file transports.
  vi.stubGlobal('self', globalThis)
  vi.stubGlobal('document', { baseURI: 'https://example.test/' })
  const textures = vi.spyOn(TextureLoader.prototype,'loadAsync').mockImplementation(async () => new Texture())
  const load = vi.spyOn(GLTFLoader.prototype,'loadAsync').mockImplementation(function (this: GLTFLoader, url) {
    const data = readFileSync('public'+url)
    return this.parseAsync(new Uint8Array(data).buffer,url.slice(0,url.lastIndexOf('/')+1))
  })
  const { scene } = await configureKarsts(new GLTFLoader()).loadAsync(overviewUrl)
  expect(new Set(scene.children.map(node => node.name))).toEqual(new Set(outcrops.map(p => p.asset)))
  const layer = limestoneLayer(scene, () => {})
  const camera = new PerspectiveCamera(69,1220/690,.5,14000)
  camera.position.set(-3950,172,4070)
  camera.lookAt(-2850,164,4070)
  const matrix = new Matrix4()
  function frame(low = false) {
    layer.update(camera,low)
    let visible = 0, detailed = 0, near = 0, draws = 0
    const cliffs = new Map<string,string>(), trees = new Map<string,string>()
    layer.group.traverseVisible(mesh => {
      if (!(mesh instanceof InstancedMesh) || !mesh.count) return
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i,matrix)
        const key = matrix.elements[12]+','+matrix.elements[14]
        if (mesh.material.alphaTest) trees.set(key,mesh.uuid+matrix.elements.join(','))
        else cliffs.set(key,mesh.name)
      }
      if (mesh.material.alphaTest) return
      visible += mesh.count
      draws++
      if (mesh.material.map) detailed += mesh.count
      if (mesh.name === 'lod1') near += mesh.count
    })
    return { visible, detailed, near, draws, cliffs, trees }
  }
  const pending = () => Promise.all(load.mock.results.map(result => result.value))
  async function warm() {
    for (let i = 0; i < 45; i++) {
      const before = load.mock.calls.length
      frame()
      if (load.mock.calls.length === before) break
      expect(load.mock.calls.length-before).toBeLessThanOrEqual(2)
      await pending()
    }
    expect(load).toHaveBeenCalledTimes(45)
  }
  return { camera, frame, warm, layer, pending, load, textures }
}

it('batches Andaman meshes, retaining the fallback while detail requests are in flight', async () => {
  const { camera, frame, layer, pending, load, textures } = await setup()
  const first = frame()
  expect(first.visible).toBeGreaterThan(100)
  expect(first.draws).toBeLessThanOrEqual(22)
  expect(first.detailed).toBe(0)
  expect(load).toHaveBeenCalledTimes(3)
  expect(frame().cliffs).toEqual(first.cliffs)
  for (let i = 0; i < 8; i++) {
    await pending()
    const next = frame()
    expect(next.visible).toBe(first.visible)
    expect(next.cliffs.size).toBe(first.visible)
    expect(next.trees.size).toBe(next.detailed)
    expect(next.detailed).toBeLessThanOrEqual(12)
    expect(next.near).toBeLessThanOrEqual(2)
  }
  expect(frame().near).toBe(2)
  expect(frame().detailed).toBeGreaterThan(2)
  // Calcite, porosity and monsoon load once for every file; each shape's own normal and AO maps once per file.
  const urls = textures.mock.calls.map(([url]) => String(url))
  const own = urls.filter(url => /_(Normal|AO)\.webp$/.test(url))
  expect(urls.length - own.length).toBe(3)
  expect(new Set(own).size).toBe(own.length)
  expect(own.length).toBeGreaterThan(0)
  const low = frame(true)
  expect(low.near).toBeLessThanOrEqual(1)
  expect(low.detailed).toBeLessThanOrEqual(6)
  camera.position.set(15000,1000,0)
  camera.lookAt(16000,1000,0)
  expect(frame().draws).toBe(0)
  layer.dispose()
  await pending()
  expect(layer.group.children).toHaveLength(0)
})

it.each([
  { low: false, width: 1280, height: 720 },
  { low: false, width: 2560, height: 1440 },
  { low: true, width: 1024, height: 768 },
])('shows Moon Gate in LOD1 around 5 km at $width × $height (low=$low)', async ({ low, width, height }) => {
  const distance = 5000
  const { camera, frame, warm, layer } = await setup()
  await warm()
  camera.aspect = width/height
  camera.updateProjectionMatrix()
  const gate = strait.x+','+strait.z
  function approach(metres: number) {
    camera.position.set(strait.x-metres,172,strait.z)
    return frame(low)
  }
  const mid = approach(distance*1.6)
  expect(mid.cliffs.get(gate)).toBe('detail')
  expect(mid.trees.has(gate)).toBe(true)
  expect(approach(distance*1.05).cliffs.get(gate)).toBe('detail')
  expect(approach(distance*.95).cliffs.get(gate)).toBe('lod1')
  for (let i = 0; i < 60; i++) {
    const view = approach(distance*(i%2 ? .9 : 1.1))
    expect(view.cliffs.get(gate)).toBe('lod1')
    expect(view.trees.get(gate)).toBe(mid.trees.get(gate))
  }
  expect(approach(distance*1.6).cliffs.get(gate)).toBe('detail')
  layer.dispose()
})

it('uses the projected size when zooming through the 8% and 18% thresholds', async () => {
  const { camera, frame, warm, layer } = await setup()
  await warm()
  const gate = strait.x+','+strait.z
  camera.position.set(strait.x-6000,172,strait.z)
  function zoom(value: number) {
    camera.zoom = value
    camera.updateProjectionMatrix()
    return frame().cliffs.get(gate)
  }
  // Moon Gate spans about 14.8% of the viewport at 6 km with unit zoom.
  expect(zoom(.3)).toBe('overview')
  expect(zoom(.5)).toBe('overview')
  expect(zoom(.6)).toBe('detail')
  expect(zoom(1.15)).toBe('detail')
  expect(zoom(1.3)).toBe('lod1')
  layer.dispose()
})

it('prefetches before visibility and needs no new loads on repeated high-speed runs', async () => {
  const { camera, frame, warm, load, layer } = await setup()
  camera.position.set(-720,400,-4300)
  camera.lookAt(-720,400,0)
  await warm()
  const before = load.mock.calls.length
  // Fly at 480 m/s at 60 Hz along the strait twice, well past the old
  // 480-frame eviction timer. Both gates must be detailed on approach.
  for (let lap = 0; lap < 2; lap++) {
    const close = new Set<string>()
    for (let d = -900; d <= 4300; d += 8) {
      camera.position.set(strait.x+d,160,strait.z)
      camera.lookAt(strait.x+d+400,160,strait.z)
      const view = frame()
      if (view.near > 2 || view.detailed > 12) throw new Error('Exceeded LOD budget')
      for (const [id,level] of view.cliffs) if (level === 'lod1') close.add(id)
    }
    expect(close.has(strait.x+','+strait.z)).toBe(true)
    expect(close.has((strait.x+1140*strait.scale)+','+strait.z)).toBe(true)
    expect(load).toHaveBeenCalledTimes(before)
  }
  layer.dispose()
})

it('holds the single low-preset slot when the two strait walls trade apparent size', async () => {
  const { camera, frame, warm, layer } = await setup()
  await warm()
  const x = strait.x+560*strait.scale
  const walls = [Math.fround(x)+','+Math.fround(strait.z-98*strait.scale),Math.fround(x)+','+Math.fround(strait.z+98*strait.scale)]
  const chosen = (offset: number) => {
    camera.position.set(x-450,170,strait.z+offset)
    camera.lookAt(x,170,strait.z)
    const view = frame(true)
    return walls.find(id => view.cliffs.get(id) === 'lod1')
  }
  const west = chosen(-180)
  expect(west).toBe(walls[0])
  for (let i = 0; i < 60; i++) expect(chosen(i%2 ? 30 : -30)).toBe(west)
  expect(chosen(240)).toBe(walls[1])
  layer.dispose()
})
