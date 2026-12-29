/*
How fast each aircraft feels, as plain numbers for the chase camera (render/ArcadeCamera.ts) and
the streaks of air (render/speedStreaks.ts).

One number runs all of it: `speedRush`, 0–1, from the jet's speed and its own `SpeedFeel`.
- How far it can go is set by the jet's top speed on a logarithmic ladder, so a Mach 6 jet flat out
  feels faster than a Mach 3 jet flat out, and that one faster than a fighter.
- How much of that shows is the share of the jet's own speed range in use. At the same 600 m/s a
  fighter is near its limit and strains, and a Mach 6 jet is only cruising.

Nothing happens under `RUSH_FROM`: slow flight and post-stall manoeuvres keep their picture.
The feel is only a picture. The flight model and the controls never read it.
*/
import { MathUtils } from 'three'

export interface SpeedFeel {
  /** The jet's top speed in level flight (true m/s). It places the jet on the ladder; it does not set how fast it flies. */
  topSpeedMps: number
  /** Character: scales the feel of speed itself. 1 = plain. */
  rush: number
  /** Character: scales how hard speeding up and slowing down move the camera. 1 = plain. */
  punch: number
}

/** True m/s where the feel of speed begins: just above the cruise of 230. */
export const RUSH_FROM = 240
/** True m/s of the fastest jet planned (about Mach 6 up high): the top of the ladder. */
export const RUSH_TOP = 2050

/** Height (m) under which a low pass feels fastest, and over which it adds nothing. */
const LOW_FROM = 15, LOW_TO = 90

const { clamp, smoothstep } = MathUtils
const ladder = (topSpeedMps: number) => clamp(Math.log(topSpeedMps / RUSH_FROM) / Math.log(RUSH_TOP / RUSH_FROM), 0, 1)

/** The feel of speed at `speed` (true m/s), 0–1. */
export function speedRush(feel: SpeedFeel, speed: number): number {
  const share = clamp((speed - RUSH_FROM) / (feel.topSpeedMps - RUSH_FROM), 0, 1)
  return Math.min(1, feel.rush * ladder(feel.topSpeedMps) * share)
}

/**
 * How much the streaks of air show, 0–1: the rush, and a little for hard work at fighting speed
 * (a hard pull, the afterburner), where the rush itself is still near nothing. Skimming the ground
 * or the water adds more: that is where speed is felt most. `height`: metres over it.
 */
export function streakShare(rush: number, speed: number, g: number, afterburner: number, height = Infinity): number {
  const work = .14 * smoothstep(g, 4, 8) + .16 * clamp(afterburner, 0, 1) + .36 * (1 - smoothstep(Math.min(height, LOW_TO), LOW_FROM, LOW_TO))
  return Math.min(1, rush + work * smoothstep(speed, 150, 260))
}
