/*
Alps Valley in the flight scene. Clear weather only for now: no clouds, haze or rain, so unlike
the other maps it does not mount RangeAtmosphere. The jet keeps the shared daylight, turned to
this map's morning sun.
*/
import { use, useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { Group, PerspectiveCamera } from 'three'
import { loadAlps, type AlpsWorld } from '../../../content/maps/alpsWorld'
import type { FlightWeather } from '../../weather/FlightWeather'
import { createAlpsArt, type AlpsArt } from './alpsArt'
import { createAlpsScene, type AlpsScene } from './alpsScene'

/** Mountains stay in view across the whole map. The nearer plane moves out so their depths stay apart. */
const LENS = { near: 1.5, far: 90000 }

let assets: Promise<{ world: AlpsWorld; art: AlpsArt }> | null = null
/** The ground and its textures; the flight and the scene both wait for it, so neither starts without the other. */
export function loadAlpsAssets() {
  assets ??= loadAlps().then(async world => ({ world, art: await createAlpsArt(world) })).catch(error => { assets = null; throw error })
  return assets
}

export function AlpsValley({ weather }: { weather: FlightWeather }) {
  const { world, art } = use(loadAlpsAssets())
  const gl = useThree(state => state.gl), camera = useThree(state => state.camera) as PerspectiveCamera
  const invalidate = useThree(state => state.invalidate)
  const dpr = useThree(state => state.viewport.dpr)
  const quality = dpr < 1 ? 'low' : dpr > 1 ? 'high' : 'medium'
  const root = useRef<Group>(null), scene = useRef<AlpsScene | null>(null), clock = useRef(0)

  // Built in the effect, not memoised: the baked sunlight would not survive StrictMode's extra cleanup.
  useEffect(() => {
    const alps = scene.current = createAlpsScene(gl, world, art, { weather: weather.uniforms, sun: weather.sun })
    root.current!.add(alps.group)
    return () => { alps.group.removeFromParent(); alps.dispose(); scene.current = null }
  }, [gl, world, art, weather])
  useEffect(() => { scene.current?.setQuality(quality); invalidate() }, [quality, gl, world, art, weather, invalidate])
  useEffect(() => {
    const { near, far } = camera
    Object.assign(camera, LENS); camera.updateProjectionMatrix()
    return () => { Object.assign(camera, { near, far }); camera.updateProjectionMatrix() }
  }, [camera])
  // After the chase camera moves, before FlightEffects draws at priority 1.
  useFrame(({ camera }) => {
    const now = weather.uniforms.uSeconds.value
    scene.current?.update(camera as PerspectiveCamera, Math.min(.1, Math.max(0, now - clock.current)))
    clock.current = now
  }, .5)
  return <>
    {/* A plain colour, which the vapor composite needs; the sky is drawn over it. */}
    <color attach="background" args={['#8fa8c4']} />
    <primitive object={weather.ambient} />
    <primitive object={weather.light} />
    <group ref={root} dispose={null} />
  </>
}
