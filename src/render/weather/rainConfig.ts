import type { DropOptions } from './rainny/RaindropSim'

/** Runtime values from example/rainny/js/main.js. Its GUI overrides the simulator's
 * below-screen default with a stagnation point in the centre of the glass. */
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

const presets = {
  rain:  { rainChance: .35, rainLimit: 6, dropletsRate: 50, minR: 20, maxR: 50, dropletsSize: [3, 5.5], trailScaleRange: [.25, .35], mix: .92, wet: .7 },
  storm: { rainChance: .40, rainLimit: 6, dropletsRate: 80, minR: 20, maxR: 55, dropletsSize: [3, 5.5], trailScaleRange: [.25, .40], mix: 1, wet: 1 },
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

/** What flying through a cloud leaves on the glass: a thin film and a sprinkle of beads much finer
 * than rain. Cloud water arrives as mist, so few beads grow heavy enough to run, and the airflow
 * carries those off quickly. `mist`: how thick the cloud is, 0–1. */
export function cloudWater(mist: number, speedMs: number) {
  // The finest beads sit inside the slow air next to the glass, so they feel far less than the airspeed.
  const { options } = rainParameters(0, 0, speedMs * .38)
  const flow = 1 / (1 + options.airspeed / 700)
  return {
    options: {
      ...options, raining: mist > .02, rainIntensity: .3 * mist,
      rainChance: .3 * mist, rainLimit: 3, minR: 22, maxR: 50,
      dropletsRate: 110 * mist, dropletsSize: [3.4, 7], trailScaleRange: [.2, .3],
      evaporation: mist > .02 ? 0 : .022 * (1 + options.airspeed / 300),
    } satisfies DropOptions as DropOptions,
    wetTarget: .5 * mist * flow,
  }
}

/** applyWeather() from the demo, interpolated for the game's timed changes.
 * Intensity is shared by both presets. Storm increases the wet film and drop rate. */
export function rainParameters(amount: number, storm: number, speedMs: number) {
  const c = rainConfig
  const { rain: a, storm: b } = presets
  const mix = (x: number, y: number) => x + (y - x) * storm
  const intensity = Math.min(1, Math.max(0, c.rainIntensity)) * amount
  const k = intensity > 0 ? (.3 + 1.5 * intensity) * amount : 0
  const airspeed = speedMs / KT_TO_MS
  const options: DropOptions = {
    airspeed, flowCenter: [c.flowCenterX, c.flowCenterY], flowSpread: c.flowSpread,
    airflow: c.airflow, turbulence: c.turbulence, crosswind: c.crosswind,
    drag: c.drag, adhesion: c.adhesion, gravity: c.gravity,
    maxDrops: c.maxDrops, trailRate: c.trailRate, impactStreaks: c.impactStreaks,
    collisionRadius: c.collisionRadius, dropletsCleaningRadiusMultiplier: c.dropletsCleaningRadiusMultiplier,
    evaporation: intensity > 0 ? 0 : c.evaporation * (1 + airspeed / 300),
    raining: intensity > 0, rainIntensity: intensity,
    rainChance: mix(a.rainChance, b.rainChance) * k,
    rainLimit: intensity > 0 ? Math.max(1, Math.round(mix(a.rainLimit, b.rainLimit) * k)) : 0,
    dropletsRate: mix(a.dropletsRate, b.dropletsRate) * k,
    dropletsSize: [a.dropletsSize[0], a.dropletsSize[1]],
    minR: a.minR, maxR: mix(a.maxR, b.maxR) + (intensity - .5) * 10,
    trailScaleRange: [a.trailScaleRange[0], mix(a.trailScaleRange[1], b.trailScaleRange[1])],
  }
  return {
    options,
    weatherMix: amount * mix(a.mix, b.mix) * (.85 + .15 * intensity),
    wetTarget: intensity > 0 ? amount * mix(a.wet, b.wet) * (.6 + .4 * intensity) / (1 + airspeed / 600) : 0,
    streaks: Math.min(RAIN_MAX, Math.floor(intensity * (60 + intensity * 6200))),
  }
}
