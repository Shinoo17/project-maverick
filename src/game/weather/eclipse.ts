/*
An eclipse of the sun, in any weather and at any hour: total, unless another kind is asked for. The moon slides in front of the sun when the
player asks for one, waits there, and slides off when they have seen enough. Plain numbers on simulation
time, like transition.ts, with a time of its own: a paused flight holds the moon where it is.
*/

/** Seconds of flight from the moon's first touch to a covered sun, and again from there to a free one.
 * The default: a mission may give its own (`eclipseSeconds` of FlightScene). */
export const ECLIPSE_SECONDS = 20
/** In the Playground: slow enough that nobody sees the bite grow. */
export const PLAYGROUND_ECLIPSE_SECONDS = 40

/** The moon's size in radii of the sun, for a total eclipse. */
export const MOON_RADIUS = 1.03

/**
`radius`: the moon's, in radii of the sun. Far from the Earth it is too small to cover it, and leaves a ring.
`miss`: how far past the middle of the sun it goes, in the same unit.
*/
const kinds = {
  total: { radius: MOON_RADIUS, miss: 0 },
  annular: { radius: .94, miss: 0 },
  partial: { radius: MOON_RADIUS, miss: .62 },
} as const
export type EclipseKind = keyof typeof kinds
/** In the order of the Studio's choice (`SkyLook.eclipseKind`). */
export const eclipseKinds = ['total', 'annular', 'partial'] as const satisfies readonly EclipseKind[]

/** Where the moon is on its way past the sun: -1 before it, 0 in front of it, 1 past it. */
export class MoonPassage {
  at = 1
  kind: EclipseKind = 'total'

  /** `atOnce`: nobody saw the sky before this moment. `seconds`: for one way; a new value goes on from where the moon is. */
  step(wanted: boolean, dt: number, atOnce = false, seconds = ECLIPSE_SECONDS) {
    if (atOnce || seconds <= 0) this.at = wanted ? 0 : 1
    else if (dt > 0) {
      const way = dt / seconds
      if (wanted) {
        // A new eclipse begins on the near side, wherever the last one ended.
        if (this.at === 1) this.at = -1
        this.at = this.at < 0 ? Math.min(0, this.at + way) : Math.max(0, this.at - way)
      } else this.at = this.at < 0 ? Math.max(-1, this.at - way) : Math.min(1, this.at + way)
    }
    return this
  }

  get away() { return Math.abs(this.at) === 1 }
  /** The moon's radius, in radii of the sun. */
  get radius() { return kinds[this.kind].radius }
  /** From the middle of the sun to the middle of the moon, along the moon's path and across it, in radii of the sun. */
  get along() { return this.at * (1 + this.radius) }
  get across() { return kinds[this.kind].miss }
  /** Share of the sun's disc that still shows, 0–1. */
  get sunlit() { return sunlitShare(Math.hypot(this.along, this.across), this.radius) }
}

/** The sun's disc less the part of the moon that lies over it. */
export function sunlitShare(distance: number, radius = MOON_RADIUS) {
  const d = distance, m = radius
  if (d >= 1 + m) return 1
  // One lies wholly inside the other.
  if (d <= Math.abs(m - 1)) return Math.max(0, 1 - m * m)
  const sun = Math.acos(Math.min(1, Math.max(-1, (d * d + 1 - m * m) / (2 * d))))
  const moon = Math.acos(Math.min(1, Math.max(-1, (d * d + m * m - 1) / (2 * d * m))))
  const kite = .5 * Math.sqrt(Math.max(0, (1 + m - d) * (d + 1 - m) * (d - 1 + m) * (d + 1 + m)))
  return Math.min(1, Math.max(0, 1 - (sun + m * m * moon - kite) / Math.PI))
}
