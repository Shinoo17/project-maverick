// Typed boundary for the original simulation, from example/rainny/js. Only `sideWind` was added.
export interface DropOptions {
  airspeed: number
  flowCenter: [number, number]
  flowSpread: number
  airflow: number
  turbulence: number
  crosswind: number
  /** The scene's wind on the glass, about -1.5 to 1.5; without it the drops sway on their own. */
  sideWind?: number
  drag: number
  adhesion: number
  gravity: number
  maxDrops: number
  trailRate: number
  impactStreaks: boolean
  evaporation: number
  raining: boolean
  rainIntensity: number
  rainChance: number
  rainLimit: number
  dropletsRate: number
  dropletsSize: [number, number]
  minR: number
  maxR: number
  trailScaleRange: [number, number]
  collisionRadius: number
  dropletsCleaningRadiusMultiplier: number
}

export class RaindropSim {
  constructor(width: number, height: number, scale: number, alpha: HTMLImageElement, color: HTMLImageElement, options?: Partial<DropOptions>)
  readonly canvas: HTMLCanvasElement
  readonly wet: HTMLCanvasElement
  readonly width: number
  readonly height: number
  readonly scale: number
  readonly speedN: number
  readonly options: DropOptions
  readonly drops: object[]
  createDrop(options: { x: number; y: number; r: number; moving: boolean; vy: number; shrink: number }): object | null
  field(x: number, y: number, time: number): [number, number]
  update(dt: number): void
  resize(width: number, height: number, scale: number): void
}
