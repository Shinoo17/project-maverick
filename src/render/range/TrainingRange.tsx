import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import { BackSide, Color, DataTexture, ShaderMaterial, Vector3 } from 'three'
import { SUN_POSITION, type FlightWeather } from '../weather/FlightWeather'
import { Groves } from './Groves'
import { Landmarks } from './Landmarks'
import { Canyon } from './Canyon'
import { Landscape, surfaceTexture } from './Landscape'
import { skyFragment, skyVertex } from './shaders'

/** Both map types share the sky, lights, precipitation and fog. */
export function RangeAtmosphere({ surface, weather }: { surface?: DataTexture; weather: FlightWeather }) {
  const texture = useMemo(() => surface ?? surfaceTexture(), [surface])
  useEffect(() => () => { if (!surface) texture.dispose() }, [surface, texture])
  const material = useMemo(() => new ShaderMaterial({
    vertexShader: skyVertex, fragmentShader: skyFragment, side: BackSide,
    depthTest: true, depthWrite: false, fog: false, toneMapped: false,
    uniforms: {
      ...weather.uniforms, uSurface: { value: texture },
      sunColor: { value: new Color('#fff2d8') }, sunDirection: { value: new Vector3(...SUN_POSITION).normalize() },
    },
  }), [texture, weather])
  useEffect(() => () => material.dispose(), [material])
  return <>
    <primitive object={weather.fog.color} attach="background" />
    <primitive object={weather.fog} attach="fog" />
    <primitive object={weather.ambient} />
    <primitive object={weather.light} />
    <primitive object={weather.rain} />
    <mesh renderOrder={1000} frustumCulled={false} material={material}><sphereGeometry args={[1000, 32, 16]} /></mesh>
  </>
}

export function TrainingRange({ weather }: { weather: FlightWeather }) {
  const low = useThree(state => state.viewport.dpr < 1)
  const texture = useMemo(surfaceTexture, [])
  useEffect(() => () => texture.dispose(), [texture])
  return <>
    <RangeAtmosphere surface={texture} weather={weather} />
    <Landscape low={low} texture={texture} weather={weather} sun={SUN_POSITION} />
    <Landmarks sunlight={weather.uniforms.uSunlight} />
    <Groves low={low} />
    <Canyon low={low} texture={texture} />
    {/* The rings (the practice line and the courses) follow the flight: render/range/CourseRings.tsx. */}
  </>
}
