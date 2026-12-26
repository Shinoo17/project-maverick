/*
Worldsend Falls in the flight scene. The sky, lights and weather are the shared ones (RangeAtmosphere);
the land draws no haze of its own, so the cloud layer lays it on (overlayShader in weather/clouds/glsl.ts).
*/
import { use, useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { Group, PerspectiveCamera } from 'three'
import { loadFalls, type FallsWorld } from '../../../content/maps/fallsWorld'
import { RangeAtmosphere } from '../../range/TrainingRange'
import type { FlightWeather } from '../../weather/FlightWeather'
import { createFallsArt, createFallsScene, type FallsArt, type FallsScene } from './fallsScene'

/** The plateau and its mountains stay in view across the whole map, as on Alps Valley. */
const LENS = { near: 1.5, far: 90000 }

let assets: Promise<{ world: FallsWorld; art: FallsArt }> | null = null
/** The land and what the GPU needs of it. The flight and the scene both wait for it. */
export function loadFallsAssets() {
  assets ??= loadFalls().then(world => ({ world, art: createFallsArt(world) })).catch(error => { assets = null; throw error })
  return assets
}

export function WorldsendFalls({ weather }: { weather: FlightWeather }) {
  const { world, art } = use(loadFallsAssets())
  const gl = useThree(state => state.gl), camera = useThree(state => state.camera) as PerspectiveCamera
  const invalidate = useThree(state => state.invalidate)
  const dpr = useThree(state => state.viewport.dpr)
  const quality = dpr < 1 ? 'low' : dpr > 1 ? 'high' : 'medium'
  const root = useRef<Group>(null), scene = useRef<FallsScene | null>(null), clock = useRef(0)

  // Built in the effect, not memoised: the baked shadows would not survive StrictMode's extra cleanup.
  useEffect(() => {
    const falls = scene.current = createFallsScene(gl, world, art, { weather: weather.uniforms, layer: weather.layer })
    root.current!.add(falls.group)
    const unfollow = weather.followSun(falls.setSun)
    return () => { unfollow(); falls.group.removeFromParent(); falls.dispose(); scene.current = null }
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
    <RangeAtmosphere weather={weather} />
    <group ref={root} dispose={null} />
  </>
}
