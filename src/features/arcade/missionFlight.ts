/*
The example flight on the map page. The 3D map, the strip along the bottom and the score table
all read the same clock, so they always show the same moment without passing it around.
*/
import { useEffect, useRef } from 'react'
import { huggingRate, type StageChart } from '../../content/arcade/missions'

const flightSeconds = 22
/** Where the flight stands with reduced motion. */
const stillAt = 0.3
/** Share of the route flown, 0 to 1. */
export const flightProgress = (now: number, still: boolean) => still ? stillAt : now / 1000 / flightSeconds % 1

/** A jet seen from above, nose along +x. */
export const jetShape = 'M15 0L4 3L-5 13L-9 13L-5 3L-10 3L-13 7L-15 7L-13 0L-15 -7L-13 -7L-10 -3L-5 -3L-9 -13L-5 -13L4 -3Z'

/** The flight at a share of the route: height above the sea and above the ground, points per second, radar contact. */
export function flightAt(profile: NonNullable<StageChart['profile']>, seen: number[] | undefined, progress: number) {
  const last = profile.flight.length - 1, at = Math.min(last - 1, Math.floor(progress * last)), part = progress * last - at
  const read = (values: number[]) => values[at] + (values[at + 1] - values[at]) * part
  const height = read(profile.flight), above = Math.max(0, height - read(profile.ground))
  return { height, above, rate: huggingRate(above), seen: seen?.[Math.round(progress * last)] === 1 }
}

/** Runs `draw` on an element every frame with the flight's progress; once when still. */
export function useFlightFrame<T extends HTMLElement>(still: boolean, draw: (element: T, progress: number) => void) {
  const ref = useRef<T>(null), latest = useRef(draw)
  useEffect(() => { latest.current = draw })
  useEffect(() => {
    let frame = 0
    const step = (now: number) => {
      if (ref.current) latest.current(ref.current, flightProgress(now, still))
      if (!still) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [still])
  return ref
}
