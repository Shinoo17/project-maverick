import { MathUtils, type Vector3 } from 'three'
import { trainingMap } from '../../content/maps'
import { islandElevation } from '../../content/maps/archipelago'
import { alpsElevation, alpsHalfWidth } from '../../content/maps/alpsWorld'
import { crimsonCeiling, crimsonElevation, crimsonHalfWidth } from '../../content/maps/crimson'
import { fallsElevation, fallsHalfWidth } from '../../content/maps/fallsWorld'
import type { AircraftState } from '../state/WorldState'

/** The solid ground a bot looks out for: its height, the square it keeps inside and its ceiling. */
export interface BotTerrain {
  elevation: (x: number, z: number) => number
  halfWidth: number
  ceiling: (self: AircraftState) => number
}
const openCeiling = (self: AircraftState) => self.ceiling ?? trainingMap.radius
export const crimsonTerrain: BotTerrain = {
  elevation: crimsonElevation, halfWidth: crimsonHalfWidth,
  ceiling: self => self.crimson === 'match' ? crimsonCeiling : openCeiling(self),
}
/** Sea & Islands: the ridges and karsts, and the fight kept over the islands (the bots' usual 5–6 km edge). */
export const islandTerrain: BotTerrain = { elevation: (x, z) => islandElevation(x, z), halfWidth: 6000, ceiling: openCeiling }
export const alpsTerrain: BotTerrain = { elevation: alpsElevation, halfWidth: alpsHalfWidth, ceiling: openCeiling }
export const fallsTerrain: BotTerrain = { elevation: fallsElevation, halfWidth: fallsHalfWidth, ceiling: openCeiling }

// The normal pilot assumes open sky. Over terrain look through a fan of possible
// turns, allowing for the distance travelled while rolling into each turn.
export function avoidCliffs(self: AircraftState, direction: Vector3, terrain: BotTerrain = crimsonTerrain) {
  const p = self.position, v = self.velocity
  const speed = Math.max(100, Math.hypot(v.x,v.z))
  const course = Math.atan2(v.z,v.x)
  const desired = Math.atan2(direction.z,direction.x)
  const ceiling = terrain.ceiling(self)
  const rise = Math.max(0,v.y)
  const maxPitch = MathUtils.clamp((ceiling-210-p.y-rise*1.8)/450,-.65,.65)
  const minPitch = Math.min(maxPitch, MathUtils.clamp((390-p.y-Math.min(v.y,0)*1.8)/420,-.6,.7))
  const pitch = MathUtils.clamp(direction.y,minPitch,maxPitch)
  let best = Infinity, yaw = desired, climb = pitch
  for (const degrees of [0,25,-25,50,-50,80,-80,115,-115,145,-145]) {
    const angle = degrees === 0 ? desired : course+degrees*Math.PI/180
    const delta = Math.atan2(Math.sin(angle-course),Math.cos(angle-course))
    let x = p.x, z = p.z, cost = 1-Math.cos(angle-desired)+.18*(1-Math.cos(delta))
    let slope = pitch
    for (let j = 1; j <= 12; j++) {
      const t = j*.38
      const turn = Math.min(Math.abs(delta),Math.max(0,t-.55)*.63)
      const a = course + Math.sign(delta)*turn
      x += Math.cos(a)*speed*.38; z += Math.sin(a)*speed*.38
      const edge = Math.max(Math.abs(x),Math.abs(z)) - (terrain.halfWidth-300)
      // Check a corridor as well as its centre. A single point can miss a
      // thin spur while the aircraft is rolling or reversing bank.
      const halfWidth = Math.min(120,t*speed*.20)
      const dx = Math.sin(a)*halfWidth, dz = Math.cos(a)*halfWidth
      const floor = Math.max(terrain.elevation(x,z),terrain.elevation(x+dx,z-dz),
        terrain.elevation(x-dx,z+dz)) + 155
      const margin = floor-p.y-Math.min(t,1.2)*v.y
      const need = margin/Math.max(100,(t-1)*speed)
      slope = Math.max(slope,Math.min(need,maxPitch))
      cost += (Math.max(0,edge)+Math.max(0,margin-maxPitch*Math.max(0,t-1)*speed))/(65*j)
      if (cost >= best) break
    }
    cost += .95*(slope-pitch)
    if (cost < best) { best = cost; yaw = angle; climb = slope }
    if (best < .001) break
  }
  if (yaw === desired && climb === direction.y) return false
  const horizontal = Math.sqrt(1-climb*climb)
  direction.set(horizontal*Math.cos(yaw),climb,horizontal*Math.sin(yaw))
  return true
}
