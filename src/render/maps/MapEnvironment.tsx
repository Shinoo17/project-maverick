import { CrimsonCanyon } from './CrimsonCanyon'
import type { FlightWeather } from '../weather/FlightWeather'
/*
The world a flight is drawn in, chosen by map id. Each scene kind (content/maps/types.ts)
has one component; a new kind adds its component in this folder and a case here.
*/
import { Suspense, useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { defaultFlightMapId, findMap } from '../../content/maps'
import { TrainingRange } from '../range/TrainingRange'
import { AlpsValley } from './alps/AlpsValley'
import { WorldsendFalls } from './falls/WorldsendFalls'
import { AlpineIsland } from './island/AlpineIsland'
import { DevGridMap } from './DevGridMap'

export function MapEnvironment({ mapId, weather }: { mapId: string; weather: FlightWeather }) {
  const flight = (findMap(mapId) ?? findMap(defaultFlightMapId))?.flight
  // Paused, the canvas draws on demand: draw the new map once it is in.
  const invalidate = useThree(state => state.invalidate)
  useEffect(() => { invalidate() }, [mapId, invalidate])
  if (flight?.scene === 'crimson') return <CrimsonCanyon weather={weather} />
  if (flight?.scene === 'alps') return <Suspense fallback={null}><AlpsValley weather={weather} /></Suspense>
  if (flight?.scene === 'falls') return <Suspense fallback={null}><WorldsendFalls weather={weather} /></Suspense>
  if (flight?.scene === 'island') return <Suspense fallback={null}><AlpineIsland weather={weather} /></Suspense>
  if (flight?.scene === 'dev-grid') return <DevGridMap weather={weather} palette={flight.palette} />
  return <TrainingRange weather={weather} />
}
