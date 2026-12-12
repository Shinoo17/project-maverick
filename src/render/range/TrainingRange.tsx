import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BackSide, Color, DataTexture, Mesh, ShaderMaterial, Vector3 } from 'three'
import { Groves } from './Groves'
import { Landmarks } from './Landmarks'
import { Canyon } from './Canyon'
import { Landscape, surfaceTexture } from './Landscape'
import { skyFragment, skyVertex } from './shaders'

// Must stay the vector CondensationVolume lights the vapor from.
export const SUN_POSITION = [100, 600, 300] as const
export const HAZE = '#c4d4de'
// Fog meets the dome's horizon colour just before the far plane, so the clipped ground edge vanishes.
export const FOG_DENSITY = 0.00016

function Sky({ texture }: { texture: DataTexture }) {
  const mesh = useRef<Mesh>(null)
  const material = useMemo(() => new ShaderMaterial({
    vertexShader: skyVertex, fragmentShader: skyFragment, side: BackSide,
    depthTest: true, depthWrite: false, fog: false, toneMapped: false,
    uniforms: {
      uSurface: { value: texture }, zenith: { value: new Color('#2366ac') }, horizon: { value: new Color(HAZE) },
      sunColor: { value: new Color('#fff2d8') }, sunDirection: { value: new Vector3(...SUN_POSITION).normalize() },
    },
  }), [texture])
  useEffect(() => () => material.dispose(), [material])
  useFrame(({ camera }) => { mesh.current?.position.copy(camera.position) })
  return <mesh ref={mesh} renderOrder={1000} frustumCulled={false} material={material}><sphereGeometry args={[1000, 32, 16]} /></mesh>
}

/** Sky dome, haze and sun: shared by every map for now, so the vapor and the aircraft are lit alike. */
export function RangeAtmosphere({ surface }: { surface?: DataTexture }) {
  const texture = useMemo(() => surface ?? surfaceTexture(), [surface])
  useEffect(() => () => { if (!surface) texture.dispose() }, [surface, texture])
  return <>
    <color attach="background" args={[HAZE]} />
    <fogExp2 attach="fog" args={[HAZE, FOG_DENSITY]} />
    <hemisphereLight args={['#dce9f7', '#857761', 1.5]} />
    <directionalLight position={SUN_POSITION} color="#fff3e0" intensity={3.1} />
    <Sky texture={texture} />
  </>
}

export function TrainingRange() {
  const low = useThree(state => state.viewport.dpr < 1)
  const texture = useMemo(surfaceTexture, [])
  useEffect(() => () => texture.dispose(), [texture])
  return <>
    <RangeAtmosphere surface={texture} />
    <Landscape low={low} texture={texture} haze={HAZE} density={FOG_DENSITY} sun={SUN_POSITION} />
    <Landmarks />
    <Groves low={low} />
    <Canyon low={low} texture={texture} />
    {/* The rings (the practice line and the courses) follow the flight: render/range/CourseRings.tsx. */}
  </>
}
