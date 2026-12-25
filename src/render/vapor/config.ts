import type { QualityPreset, VaporQuality } from '../graphicsSettings'
import type { VaporSettings } from './conditions'

// Automatic flight turbulence, as a fraction. Vapor Lab has its own manual slider.
export const maxFlightTurbulence = .12

// Sample counts include both sides. Zero removes a layer from the GPU buffer entirely.
// Order matches example/vapor.html and the layer indices in mistShader.ts.
export const vaporLayers = [
  ['Leading-edge vapor',             2.6,    0,  240,  460,  640],
  ['LEX / chine vortices',           15,   160,  320,  560,  800],
  ['Wing surface condensation',       6,   280,  520,  800, 1100],
  ['Wingtip vortices',               64,   320,  600,  920, 1280],
  ['Horizontal stabilizer vapor',    4.4,   96,  176,  260,  340],
  ['Vertical stabilizer vortices',   14,    96,  180,  280,  380],
  ['Vortex breakdown',               27,     0,  200,  380,  550],
  ['Separated-flow vapor',           13,     0,    0,  420,  600],
  ['Transient vapor cloud',           9,     0,  240,  440,  650],
  ['Aerodynamic wake',              119,     0,    0,  540,  900],
] as const
const column = { low: 2, medium: 3, high: 4, ultra: 5 } as const
export const layerCount = (quality: VaporQuality, i: number) => quality === 'off' ? 0 : vaporLayers[i][column[quality]]

export const vaporFields = [
  ['rh', 'Relative humidity', 0, 100, '%'],
  ['alt', 'Altitude', 0, 15000, ' m'],
  ['aoa', 'Angle of attack', -15, 70, '°'],
  ['speed', 'Airspeed', 100, 2500, ' km/h'],
  ['temp', 'Temperature', -60, 40, ' °C'],
  ['beta', 'Sideslip angle', -30, 30, '°'],
  ['density', 'Vapor density', 0, 200, '%'],
  ['turb', 'Turbulence', 0, 100, '%'],
] as const
export type VaporInputs = Record<typeof vaporFields[number][0], number>
export const vaporPresets = [
  ['Dry Atmospheric Conditions', 16, 2300, 8, 680, 17, 0, 100, 5],
  ['Humid Tropical Atmosphere', 97, 350, 11, 610, 33, 0, 120, 24],
  ['High-Altitude Flight', 76, 12800, 6, 1650, -54, 0, 115, 7],
  ['High-AoA Maneuver', 86, 1500, 18, 720, 18, 0, 100, 18],
  ['Extreme High-Alpha Demonstration', 94, 750, 56, 435, 22, 0, 145, 74],
  ['Asymmetric Vortex Demonstration', 91, 1400, 25, 640, 19, 21, 125, 37],
  ['Transonic Condensation Demonstration', 95, 850, 5, 1200, 14, 0, 146, 23],
] as const
export function presetInputs(index: number): VaporInputs {
  const [, rh, alt, aoa, speed, temp, beta, density, turb] = vaporPresets[index]
  return { rh, alt, aoa, speed, temp, beta, density, turb }
}

export const vaporOverlays = [
  'Airflow streamlines', 'Vortex core trajectories', 'Particle emission locations',
  'Relative airflow direction', 'Aircraft velocity vector', 'Angle of attack',
  'Local condensation intensity', 'World-space wake',
] as const

export function createVaporLab(quality: QualityPreset) {
  return {
    quality, preset: 3, inputs: presetInputs(3), paused: false, rate: 1,
    layers: vaporLayers.map(() => ({ enabled: true, weight: 100 })),
    debug: vaporOverlays.map(() => false),
    yaw: .85, elevation: .55, distance: 22,
  }
}
export type VaporLabState = ReturnType<typeof createVaporLab>
/** How the vapor is drawn, whatever makes it: the Studio puts this on a real flight too. */
export interface VaporLook extends Pick<VaporLabState, 'quality' | 'layers' | 'debug'> {
  settings: VaporSettings
  /** The game's Mach collar, which is not one of the ten layers. */
  cone: boolean
}
