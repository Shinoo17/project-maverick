/*
Units the player reads speed and altitude in. The game itself always works in km/h (the HUD
speed) and metres; these only convert a number on its way to the screen.
Horizontal distances (target range, radar, EDGE) stay in metres and kilometres.
*/
export const speedUnits = ['kmh', 'knots', 'mph'] as const
export type SpeedUnit = typeof speedUnits[number]
export const altitudeUnits = ['m', 'ft'] as const
export type AltitudeUnit = typeof altitudeUnits[number]
export interface Units { speedUnit: SpeedUnit; altitudeUnit: AltitudeUnit }
export const defaultUnits: Readonly<Units> = { speedUnit: 'kmh', altitudeUnit: 'm' }

export const speedLabels: Readonly<Record<SpeedUnit, string>> = { kmh: 'km/h', knots: 'kt', mph: 'mph' }
export const altitudeLabels: Readonly<Record<AltitudeUnit, string>> = { m: 'm', ft: 'ft' }

const kmhPer: Readonly<Record<SpeedUnit, number>> = { kmh: 1, knots: 1.852, mph: 1.609344 }
const metresPer: Readonly<Record<AltitudeUnit, number>> = { m: 1, ft: 0.3048 }

export const speedIn = (unit: SpeedUnit, kmh: number) => kmh / kmhPer[unit]
export const altitudeIn = (unit: AltitudeUnit, metres: number) => metres / metresPer[unit]
/** Climb rate from m/s: metres per second, or feet per minute in steps of 100 (single feet only flicker). */
export const climbIn = (unit: AltitudeUnit, metresPerSecond: number) =>
  unit === 'm' ? metresPerSecond : Math.round(altitudeIn(unit, metresPerSecond) * 60 / 100) * 100
/** A speed named in a hint, with its unit: a round number in km/h is rounded to 5 in the others. */
export const hintSpeed = (unit: SpeedUnit, kmh: number) => unit === 'kmh' ? kmh : Math.round(speedIn(unit, kmh) / 5) * 5
