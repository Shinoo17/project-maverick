import { readFlight } from '../../game/flight/readout'
import { arcadeSpeed, simulationSpeed } from '../../game/flight/speedLimits'
import type { AircraftState } from '../../game/state/WorldState'
import { airDensity, flatRangeAtmosphere, machNumber, relativeHumidity, sampleAir, type VaporAtmosphere } from './atmosphere'

export interface VaporConditions {
  /** Simulation airspeed, m/s. */
  speed: number
  /** Signed AoA, degrees. */
  aoa: number
  g: number
  /** Radians. */
  sideslip: number
  rollRate?: number
  yawRate?: number
  mach: number
  /** ½ρV² from HUD speed, Pa. */
  dynamicPressure: number
  altitude: number
  humidity: number
  temperatureC: number
  /** Dew-point depression, K. */
  depression: number
  /** Water available to condense, 0–1. */
  water: number
}
export interface VaporSettings { density: number; noise: number; turbulence: number; fade: number; airflow: number }
/** Fade is the release time constant: real vapor clears in a fraction of a second. */
export const defaultVaporSettings: VaporSettings = { density: 1, noise: 1, turbulence: 1, fade: 0.12, airflow: 1 }

export type VaporFlightSample = Pick<VaporConditions, 'speed' | 'aoa' | 'g' | 'sideslip' | 'rollRate' | 'yawRate'>

/*
Mach and dynamic pressure use the HUD's arcade speed, not simulation m/s. The simulation tops out
near 259 m/s (M 0.76), so no flight would ever reach the vapor-cone band; the
arcade scale puts afterburner top speed at about M 1.1.
*/
export function vaporConditions(flight: VaporFlightSample, altitude: number, atmosphere: VaporAtmosphere = flatRangeAtmosphere): VaporConditions {
  const air = sampleAir(atmosphere, altitude), speed = arcadeSpeed(flight.speed) / 3.6
  return {
    ...flight, altitude, humidity: relativeHumidity(atmosphere, altitude),
    mach: machNumber(speed, altitude, atmosphere),
    dynamicPressure: .5 * airDensity(altitude) * speed * speed,
    temperatureC: air.temperatureC, depression: air.depression, water: air.water,
  }
}

/** No airflow, so no vapor: an aircraft lying in the water. */
export const stillAir = (atmosphere: VaporAtmosphere) => vaporConditions({ speed: 0, aoa: 0, g: 1, sideslip: 0, rollRate: 0, yawRate: 0 }, 0, atmosphere)

// Use signed aerodynamic incidence, not the nose–velocity angle (which also counts yaw).
// Velocity is in simulation metres/second, not the HUD's scaled arcade speed.
export function flightVaporConditions(state: AircraftState, atmosphere: VaporAtmosphere = flatRangeAtmosphere): VaporConditions {
  const flight = readFlight(state)
  return vaporConditions({
    // The sim speed the HUD reading stands for: the core decides the HUD scale (the arcade core reads true km/h).
    speed: Math.abs(flight.hudSpeed - arcadeSpeed(flight.airspeed)) < 1e-6 ? flight.airspeed : simulationSpeed(flight.hudSpeed),
    aoa: flight.alphaDeg,
    sideslip: flight.betaDeg * Math.PI / 180,
    g: flight.g, rollRate: state.rates.roll, yawRate: state.rates.yaw,
  }, state.position.y, atmosphere)
}
