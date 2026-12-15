// Typed boundary for the original simulation, kept verbatim from example/rainny/js.
export interface DropOptions {
  airspeed: number
  flowCenter: [number, number]
  flowSpread: number
  airflow: number
  turbulence: number
  crosswind: number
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
