export interface AlpsGate { n: string; x: number; z: number; dx: number; dz: number; g: number; top: number; pas: number }
export type AlpsSolid =
  | { t: 0; x: number; z: number; dx: number; dz: number; a0: number; a1: number; y0: number; y1: number; hb: number; gate: string }
  | { t: 2; a: [number, number, number]; b: [number, number, number]; r: number; gate: string }
export interface AlpsStructures { position: number[]; normal: number[]; color: number[]; kind: number[]; prims: AlpsSolid[] }
export function buildAlpsStructures(gates: readonly AlpsGate[], getHeight: (x: number, z: number) => number): AlpsStructures
