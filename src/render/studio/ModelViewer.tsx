/*
The stage of the Studio's Models page: one piece of the catalogue (modelCatalog.ts) on a metre grid,
under one sun and a clear sky. It draws only when something changes.
*/
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { GridHelper, MathUtils, Mesh, MeshStandardMaterial, SRGBColorSpace, Vector3, type Material, type PerspectiveCamera } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { clearSky, SkyEnvironment } from '../aircraft/skyEnvironment'
import { HitboxWireframe } from '../HitboxWireframe'
import { modelFacts, shownBox, type CatalogEntry, type LoadedModel, type ModelFacts, type ModelMotion } from './modelCatalog'

export const modelSides = { angle: [.75, .42, .75], nose: [1, .05, 0], tail: [-1, .05, 0], side: [0, .05, 1], top: [.001, 1, 0], under: [.001, -1, 0] } as const
export type ModelSide = keyof typeof modelSides
export const modelBackdrops = { dark: '#0b1115', sky: '#8fb2cf', light: '#d5dadd' } as const
export interface ModelLook {
  /** Writing a new object turns the camera again, even to the side it had. */
  side: { name: ModelSide }
  backdrop: keyof typeof modelBackdrops
  /** Degrees. */
  sunHeading: number
  sunHeight: number
  wireframe: boolean
  hitboxes: boolean
  grid: boolean
  person: boolean
  turning: boolean
  motions: Record<string, boolean>
}
export type ModelState = { status: 'loading' } | { status: 'failed'; reason: string } | { status: 'ready'; facts: ModelFacts; motions: ModelMotion[]; hitboxes: boolean }

const materialsOf = (model: LoadedModel) => {
  const all = new Set<Material>()
  model.object.traverse(object => { if (object instanceof Mesh) for (const material of [object.material].flat() as Material[]) all.add(material) })
  return [...all]
}
/** Grid cells of 1, 10, 100 m: about ten to thirty across the model. */
export const gridCell = (size: number) => 10 ** Math.max(0, Math.round(Math.log10(size / 12)))

function Shown({ model, look }: { model: LoadedModel; look: ModelLook }) {
  const camera = useThree(state => state.camera) as PerspectiveCamera, controls = useThree(state => state.controls) as unknown as { target: Vector3; update(): void } | null
  const gl = useThree(state => state.gl), aspect = useThree(state => state.size.width / Math.max(1, state.size.height)), invalidate = useThree(state => state.invalidate)
  const { box, centre, radius } = useMemo(() => {
    const box = shownBox(model.object)
    return { box, centre: box.getCenter(new Vector3()), radius: Math.max(.05, box.getSize(new Vector3()).length() / 2) }
  }, [model])
  const wide = Math.max(box.max.x - box.min.x, box.max.z - box.min.z, 1)
  // The floor goes down with the wheels: measured again once the moving parts stand still.
  const [floor, setFloor] = useState(box.min.y), settling = useRef(false)
  useEffect(() => { settling.current = true; invalidate() }, [look.motions, invalidate])
  const grid = useMemo(() => {
    const cell = gridCell(wide), cells = Math.ceil(wide * 1.6 / cell / 2) * 2, helper = new GridHelper(cells * cell, cells, '#4d6a77', '#2c3d46')
    helper.position.set(centre.x, 0, centre.z)
    return helper
  }, [wide, centre])
  useEffect(() => () => grid.dispose(), [grid])

  const shape = useRef(aspect); shape.current = aspect
  useEffect(() => {
    if (!controls) return
    const half = Math.tan(MathUtils.degToRad(camera.fov / 2)) * Math.min(1, shape.current)
    const away = radius / Math.sin(Math.atan(half)) * .95, [x, y, z] = modelSides[look.side.name]
    camera.position.set(x, y, z).normalize().multiplyScalar(away).add(centre)
    camera.near = radius / 200; camera.far = radius * 60; camera.updateProjectionMatrix()
    controls.target.copy(centre); controls.update()
    invalidate()
  }, [camera, controls, centre, radius, look.side, invalidate])

  useEffect(() => {
    // Metal shows only what it reflects; the maps give no reflection to plain painted things.
    const sky = new SkyEnvironment(gl)
    sky.update(clearSky)
    for (const material of materialsOf(model)) if (material instanceof MeshStandardMaterial && (material.metalness > .3 || material.metalnessMap)) { material.envMap = sky.texture; material.needsUpdate = true }
    invalidate()
    return () => {
      for (const material of materialsOf(model)) if (material instanceof MeshStandardMaterial) material.envMap = null
      sky.dispose()
    }
  }, [model, gl, invalidate])
  useEffect(() => {
    for (const material of materialsOf(model)) if ('wireframe' in material) material.wireframe = look.wireframe
    invalidate()
  }, [model, look.wireframe, invalidate])
  useEffect(() => { invalidate() }, [look, invalidate])
  useFrame((_, dt) => {
    if (model.animate?.(dt, look.motions)) invalidate()
    else if (settling.current) { settling.current = false; setFloor(shownBox(model.object).min.y) }
  })

  const heading = MathUtils.degToRad(look.sunHeading), height = MathUtils.degToRad(look.sunHeight)
  return <>
    <directionalLight intensity={3} color="#fff3df" position={[Math.cos(heading) * Math.cos(height) * 100, Math.sin(height) * 100, Math.sin(heading) * Math.cos(height) * 100]} />
    <primitive object={model.object} />
    {look.grid && <group position-y={floor}><primitive object={grid} /></group>}
    {look.hitboxes && model.hitboxProfileId && <HitboxWireframe profileId={model.hitboxProfileId} />}
    {look.person && <mesh position={[centre.x, floor + .9, box.max.z + .8]}><capsuleGeometry args={[.25, 1.3, 4, 12]} /><meshStandardMaterial color="#ffb74a" emissive="#5a3500" /></mesh>}
  </>
}

function Stage({ entry, look, onState }: { entry: CatalogEntry; look: ModelLook; onState: (state: ModelState) => void }) {
  const gl = useThree(state => state.gl), [model, setModel] = useState<LoadedModel | null>(null)
  useEffect(() => {
    let live = true, loaded: LoadedModel | undefined
    const ktx2 = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).setWorkerLimit(2).detectSupport(gl)
    onState({ status: 'loading' })
    entry.load(new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder)).then(result => {
      if (!live) { result.dispose(); return }
      loaded = result
      setModel(result)
      onState({ status: 'ready', facts: modelFacts(result.object), motions: result.motions, hitboxes: !!result.hitboxProfileId })
    }).catch(error => { if (live) onState({ status: 'failed', reason: error instanceof Error ? error.message : String(error) }) }).finally(() => ktx2.dispose())
    return () => { live = false; setModel(null); loaded?.dispose() }
  }, [entry, gl, onState])
  return <>
    <color attach="background" args={[modelBackdrops[look.backdrop]]} />
    <hemisphereLight args={['#c5d8ea', '#6f6250', 1.1]} />
    <OrbitControls makeDefault enableDamping={false} autoRotate={look.turning} autoRotateSpeed={1.2} />
    {model && <Shown key={entry.id} model={model} look={look} />}
  </>
}

class Guard extends Component<{ onError: (error: Error) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error) { this.props.onError(error) }
  render() { return this.state.failed ? null : this.props.children }
}

export function ModelViewer({ entry, look, label, onState }: { entry: CatalogEntry; look: ModelLook; label: string; onState: (state: ModelState) => void }) {
  const fail = useCallback((error: Error) => onState({ status: 'failed', reason: error.message }), [onState])
  return <Guard onError={fail}><Canvas frameloop="demand" dpr={[1, 2]} camera={{ fov: 38 }} gl={{ antialias: true, outputColorSpace: SRGBColorSpace }} role="img" aria-label={label}>
    <Stage entry={entry} look={look} onState={onState} />
  </Canvas></Guard>
}
