import { MathUtils } from 'three'
import { arcadeSpeed, simulationSpeed } from '../../game/flight/speedLimits'
import { dewPoint, saturationPressure, speedOfSound } from './atmosphere'
import type { VaporConditions } from './conditions'
import type { VaporInputs } from './config'

const { clamp, smoothstep, DEG2RAD, RAD2DEG } = MathUtils

// In the lab RH and temperature are local readings, independent of altitude.
export function labConditions(p: VaporInputs): VaporConditions {
  const humidity = p.rh / 100, dew = dewPoint(p.temp, humidity)
  const mach = p.speed / 3.6 / speedOfSound(p.temp)
  return {
    altitude: p.alt, temperatureC: p.temp, humidity, depression: p.temp - dew,
    water: Math.min(1, Math.sqrt(saturationPressure(dew) / saturationPressure(25))),
    speed: simulationSpeed(p.speed), aoa: p.aoa, sideslip: p.beta * DEG2RAD, g: 1,
    mach, dynamicPressure: .7 * pressureAt(p.alt) * mach * mach,
  }
}

const pressureAt = (alt: number) => 101325 * (1 - 2.25577e-5 * Math.min(alt, 11000)) ** 5.25588 *
  Math.exp(-Math.max(0, alt - 11000) / 6342)

export function moistAir(c: VaporConditions) {
  const temperature = c.temperatureC + 273.15, pressure = pressureAt(c.altitude)
  const vapor = Math.min(100 * saturationPressure(c.temperatureC) * c.humidity, pressure * .95)
  const rho = (pressure - vapor) / (287.05 * temperature) + vapor / (461.5 * temperature)
  const q = .5 * rho * (arcadeSpeed(c.speed) / 3.6) ** 2
  return { temperature, pressure, vapor, rho, q }
}

// Isentropic expansion under local suction. Two banks of ten, port then starboard.
export function mistTargets(c: VaporConditions, turbulence: number, pulse: number, time: number, out: Float32Array, low = false) {
  const trans = Math.exp(-(((c.mach - .99) / .125) ** 2))
  const alpha = Math.abs(c.aoa), lift = Math.sin(Math.min(86, alpha) * DEG2RAD)
  const beta = c.sideslip * RAD2DEG, imbalance = clamp(beta * .029 + (c.rollRate ?? 0) * .18 - (c.yawRate ?? 0) * .25, -.88, .88)
  // Keep ordinary cruise clear even at the game's inflated HUD airspeed.
  const maneuver = Math.max(smoothstep(alpha, 3, 10), smoothstep(Math.abs(c.g - 1), .45, 3), trans * smoothstep(c.mach, .88, .96))
  out.fill(0)
  if (maneuver < .001 || c.speed <= 2 || alpha >= 115 || c.humidity <= 0) return
  const { temperature, pressure, vapor, rho, q } = moistAir(c)
  const available = maneuver * smoothstep(c.humidity, 0, .43) * clamp(Math.sqrt(rho / 1.22), .32, 1.2) *
    smoothstep(c.speed, 2, 18) * (1 - smoothstep(alpha, 70, 115))
  if (available < .001) return
  function mist(cp: number) {
    const drop = clamp(q * cp / pressure, 0, .66), ratio = 1 - drop
    const local = temperature * ratio ** (2 / 7)
    const excess = vapor * ratio - 100 * saturationPressure(local - 273.15)
    return -Math.expm1(-Math.max(0, excess) * 1160 / (461.5 * local)) * -Math.expm1(-drop * 29) * available
  }
  for (let i = 0; i <= 10; i += 10) {
    const gain = i ? 1 + imbalance : 1 - imbalance
    const suction = (.095 + 1.45 * lift + .025 * Math.abs(c.g - 1) + .34 * trans) * gain
    const core = mist(suction * 1.18) * gain ** .65
    const wing = mist(suction * .67) * gain ** .7
    const tail = mist(suction * .8) * gain
    out[i + 1] = out[i + 3] = core
    out[i + 2] = wing
    out[i + 4] = tail
    out[i + 5] = tail * (.25 + .64 * lift + Math.abs(beta) * .02)
    if (low) continue
    const sep = smoothstep(alpha, 21, 58)
    out[i] = core
    out[i + 6] = core * Math.min(1, .14 + .52 * smoothstep(alpha, 6, 48) + turbulence * .5)
    out[i + 7] = wing * sep
    out[i + 8] = mist((trans * .6 + lift * .48) * gain) * (.84 * trans * (.6 + .4 * Math.sin(time * 4.7)) + pulse + .13 * sep)
    out[i + 9] = core * (.44 + .56 * lift)
  }
}
