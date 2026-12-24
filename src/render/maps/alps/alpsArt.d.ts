import type { AlpsField } from '../../../content/maps/alpsTerrain'

export interface AlpsArt { ground: Uint8Array; normals: Uint8Array; detail: Uint8Array; cliff: Uint8Array; canopy: Uint8Array }
export function createAlpsArt(field: AlpsField): Promise<AlpsArt>
