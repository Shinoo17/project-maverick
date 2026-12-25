import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import type { DataTexture } from 'three'
import type { FlightWeather } from '../weather/FlightWeather'
import { createDome } from '../weather/dome'
import { Groves } from './Groves'
import { Landmarks } from './Landmarks'
import { Canyon } from './Canyon'
import { Landscape, surfaceTexture } from './Landscape'

/** Every map shares the sky, lights, clouds, precipitation and fog. */
export function RangeAtmosphere({ surface, weather }: { surface?: DataTexture; weather: FlightWeather }) {
  const texture = useMemo(() => surface ?? surfaceTexture(), [surface])
  useEffect(() => () => { if (!surface) texture.dispose() }, [surface, texture])
  const dome = useMemo(() => createDome(weather, texture), [texture, weather])
  useEffect(() => () => { dome.geometry.dispose(); dome.material.dispose() }, [dome])
  return <>
    <primitive object={weather.fog.color} attach="background" />
    <primitive object={weather.fog} attach="fog" />
    <primitive object={weather.ambient} />
    <primitive object={weather.light} />
    <primitive object={weather.rain} />
    <primitive object={weather.layer.overlay} />
    <primitive object={weather.layer.lightning.mesh} />
    <primitive object={weather.layer.flakes} />
    <primitive object={dome} />
  </>
}

export function TrainingRange({ weather }: { weather: FlightWeather }) {
  const low = useThree(state => state.viewport.dpr < 1)
  const texture = useMemo(surfaceTexture, [])
  useEffect(() => () => texture.dispose(), [texture])
  return <>
    <RangeAtmosphere surface={texture} weather={weather} />
    <Landscape low={low} texture={texture} weather={weather} />
    <Landmarks weather={weather} />
    <Groves low={low} weather={weather} />
    <Canyon low={low} texture={texture} />
    {/* The rings (the practice line and the courses) follow the flight: render/range/CourseRings.tsx. */}
  </>
}
