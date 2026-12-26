/** Runtime values from example/rainny/js/main.js. Its GUI overrides the simulator's
 * below-screen default with a stagnation point in the centre of the glass.
 * The amounts of water are in glassWater.ts. */
export const rainConfig = {
  rainIntensity: .6,
  flowCenterX: .5, flowCenterY: .5, flowSpread: .55,
  airflow: 1, turbulence: 1, crosswind: 1, drag: 1, adhesion: 1, gravity: .6,
  maxDrops: 1200, trailRate: 1, impactStreaks: true, evaporation: .06,
  collisionRadius: .45, dropletsCleaningRadiusMultiplier: .28,
  blurStrength: .25, fogStrength: .05, specular: .6, wetRefract: .012, vignette: .3,
  minRefraction: 256, maxRefraction: 512, brightness: 1.04,
  alphaMultiply: 4.6, alphaSubtract: 3, renderShadow: false,
}

export const KT_TO_MS = .514444
export const RAIN_MAX = 7000

/** The demo multiplies its spawn probability by sqrt(canvas area). Beyond the
 * 1280 × 800 reference screenshots this can reach 100% on a slow frame. Limit
 * the two glass maps, keeping the main scene and the HUD at full resolution. */
export function glassSize(width: number, height: number, pixelRatio: number) {
  const ratio = Math.min(pixelRatio, 1.5)
  const budget = 1280 * 800 * Math.min(1, ratio)
  const fit = Math.min(ratio, Math.sqrt(budget / (width * height)))
  return {
    width: Math.max(1, Math.floor(width * fit)),
    height: Math.max(1, Math.floor(height * fit)),
    scale: Math.max(Math.min(1, ratio), fit),
  }
}

/** Streaks of rain in the air around the camera, by the strength of the rain, 0–1. */
export const rainStreaks = (rain: number) => Math.min(RAIN_MAX, Math.floor(3000 * Math.max(0, rain) ** 1.1))
