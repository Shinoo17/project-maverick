/*
Alpine Island in the flight scene. The sky, lights and weather are the shared ones (RangeAtmosphere);
the land draws no haze of its own, so the cloud layer lays it on (overlayShader in weather/clouds/glsl.ts).
*/
import { use, useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { Group, PerspectiveCamera } from 'three'
import { loadIsland, type IslandWorld } from '../../../content/maps/islandWorld'
import { RangeAtmosphere } from '../../range/TrainingRange'
import type { FlightWeather } from '../../weather/FlightWeather'
import { loadDataTexture, loadMountainArt } from '../mountainArt'
import { createIslandScene, type IslandArt, type IslandScene } from './islandScene'

/** The sea goes on to where the cloud layer fades the land into the sky (`landEnd` in clouds/glsl.ts).
 * The nearer plane moves out so the mountains' depths stay apart. */
const LENS = { near: 1.5, far: 90_000 }

let assets: Promise<{ world: IslandWorld; art: IslandArt }> | null = null
/** The ground and its pictures; the flight and the scene both wait for them, so neither starts without the other. */
export function loadIslandAssets() {
  assets ??= Promise.all([loadIsland(), loadMountainArt(), loadDataTexture('masks.webp', false), loadDataTexture('roads.png', false), loadDataTexture('water.webp', true)])
    .then(([world, mountain, masks, roads, foam]) => ({ world, art: { ...mountain, masks, roads, foam } })).catch(error => { assets = null; throw error })
  return assets
}

export function AlpineIsland({ weather }: { weather: FlightWeather }) {
  const { world, art } = use(loadIslandAssets())
  const gl = useThree(state => state.gl), camera = useThree(state => state.camera) as PerspectiveCamera
  const invalidate = useThree(state => state.invalidate)
  const dpr = useThree(state => state.viewport.dpr)
  const quality = dpr < 1 ? 'low' : dpr > 1 ? 'high' : 'medium'
  const root = useRef<Group>(null), scene = useRef<IslandScene | null>(null), clock = useRef(0)

  // Built in the effect, not memoised: the baked sunlight would not survive StrictMode's extra cleanup.
  useEffect(() => {
    const island = scene.current = createIslandScene(gl, world, art, weather.uniforms)
    root.current!.add(island.group)
    const unfollow = weather.followSun(island.setSun)
    return () => { unfollow(); island.group.removeFromParent(); island.dispose(); scene.current = null }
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
    scene.current?.update(camera as PerspectiveCamera, Math.min(.1, Math.max(0, now - clock.current)), weather.sun.y)
    clock.current = now
  }, .5)
  return <>
    <RangeAtmosphere weather={weather} />
    <group ref={root} dispose={null} />
  </>
}
