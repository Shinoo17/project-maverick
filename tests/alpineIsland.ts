/* Alpine Island for the tests: its ground from the file the game ships, and its turned runway. */
import { readFile } from 'node:fs/promises'
import { atBase, islandAirfield, islandRunway } from '../src/content/maps/islandLayout'
import { installIsland } from '../src/content/maps/islandWorld'
import { onRect } from '../src/game/arcadeCore/landing'

export const groundIsland = async () => installIsland(new Uint8Array(await readFile('public/alpine-island/height.png')))

/** Unit vector down the runway, the way a takeoff runs, in (x, z), and the yaw about +Y that points a jet along it. */
export const down = { x: Math.cos(islandRunway.angle), z: Math.sin(islandRunway.angle), yaw: -islandRunway.angle }
/** A place by its distance past the takeoff threshold and to the right of the centre line. */
export const byRunway = (past: number, right = 0) => atBase(past - islandRunway.length / 2, right)
/** The other way round: metres past the threshold and right of the centre line. */
export function onRunway({ x, z }: { x: number; z: number }) {
  const { runway } = islandAirfield, own = onRect(runway, x, z)
  return { past: own.x - runway.x0, right: own.z - (runway.z0 + runway.z1) / 2 }
}

/** The base's flat-roofed hall with open ground around it: `half` its narrow half side, `across` the unit vector over it. */
export const hall = { x: 2949.877, z: 4630.251, ground: islandRunway.height, height: 18, half: 23, across: { x: -down.z, z: down.x } }
/** A place `across` metres from the middle of the hall, `up` metres over the ground. */
export const byHall = (across: number, up = 0) => ({ x: hall.x + across * hall.across.x, y: hall.ground + up, z: hall.z + across * hall.across.z })
