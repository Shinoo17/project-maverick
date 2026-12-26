/*
The eye's exposure over the whole picture. It works from what is known of the scene, the sun in view and
the cloud around the camera, and never from the picture itself: reading that back would stall the graphics
card, and a meter would pump with every bright cloud. An eclipse gets no help from it either. The dark
of an eclipse is meant to be seen, so exposure only ever rises in a cloud, by day.

The renderer applies it with the film curve (`toneMappingExposure`). The HUD is drawn apart and keeps its light.
*/
import { MathUtils } from 'three'

const { smoothstep, degToRad } = MathUtils
const cosine = (degrees: number) => Math.cos(degToRad(degrees))
const away = cosine(48), at = cosine(9)
/** How much darker the picture gets for a look straight at an open sun, and how much brighter inside a dense cloud. */
export const STARE = .13, IN_CLOUD = .1

export interface Glare {
  /** Cosine of the angle between the view and the sun. */
  toSun: number
  /** Sunlight that reaches the eye, 0–1: past hills and clouds, and past the moon. */
  open: number
  /** Cloud around the camera, 0–1. */
  cloud: number
  /** Light of the day, 0–1, less what an eclipse takes. */
  day: number
}

/** The exposure the eye settles at. */
export const restingExposure = ({ toSun, open, cloud, day }: Glare, strength = 1) =>
  1 + strength * (IN_CLOUD * cloud * day * (1 - open) - STARE * open * smoothstep(toSun, away, at))

/** Follows it without a jump and without swinging past: a critically damped spring, the same at any frame rate. */
export class EyeExposure {
  value = 1
  private speed = 0

  /** `seconds`: until 95 % of a change is done. Getting used to the dark takes a little longer than to the light. */
  step(target: number, dt: number, seconds: number, atOnce = false) {
    if (atOnce) { this.value = target; this.speed = 0 }
    else if (dt > 0) {
      const rate = 4.74 / (seconds * (target > this.value ? 1.25 : .75)), off = this.value - target
      const pull = (this.speed + rate * off) * dt, left = Math.exp(-rate * dt)
      this.speed = (this.speed - rate * pull) * left
      this.value = target + (off + pull) * left
    }
    return this.value
  }
}
