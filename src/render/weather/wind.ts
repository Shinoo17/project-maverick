import { MathUtils, Vector2, Vector3 } from 'three'

/** Where the wind blows to, in world x/z. One heading for the whole flight: waves, foam streaks,
 * gusts, clouds and their shadows, and rain all follow it. */
const heading = MathUtils.degToRad(200)
export const windToward = { x: Math.cos(heading), z: Math.sin(heading) }

/** Metres covered by one tile of the cloud sheet (range/shaders.ts). */
const cloudTile = 16500

export class Wind {
  readonly uniforms = {
    /** Direction in x and y (world x and z), metres per second in z. */
    uWind: { value: new Vector3(windToward.x, windToward.z, 0) },
    /** Texture offsets that carry a pattern downwind: gusts in metres, clouds in tiles. */
    uGustDrift: { value: new Vector2() },
    uCloudDrift: { value: new Vector2() },
  }

  /** Integrates the speed, so a change of weather bends the drift instead of making it jump. */
  update(speed: number, dt: number, reset: boolean) {
    const { uWind, uGustDrift, uCloudDrift } = this.uniforms
    uWind.value.z = speed
    if (reset) { uGustDrift.value.set(0, 0); uCloudDrift.value.set(0, 0) }
    uGustDrift.value.x -= windToward.x * speed * dt
    uGustDrift.value.y -= windToward.z * speed * dt
    const clouds = .82 * speed * dt / cloudTile
    uCloudDrift.value.x -= windToward.x * clouds
    uCloudDrift.value.y -= windToward.z * clouds
  }

  /** Metres per second of rain drift towards the right of a view, given its right-hand vector. */
  across(right: { x: number; z: number }) {
    return .35 * this.uniforms.uWind.value.z * (right.x * windToward.x + right.z * windToward.z)
  }
}
