import { describe, expect, it } from 'vitest'
import { createGlidePath, GLIDE } from '../src/render/glidePath'
import { airfieldSurface as field, islandElevation } from '../src/content/maps/archipelago'
import { createLandingState, gearClearance } from '../src/game/arcadeCore/landing'
import type { AircraftState } from '../src/game/state/WorldState'

const jet = (z: number, y: number, gear: number, onGround = false) => ({
  id: 'aircraft-1', aircraftId: 'f22', alive: true, islands: true, airfield: field, position: { x: field.start.x, y, z },
  landing: { ...createLandingState(onGround), gearDown: gear > 0, gear },
}) as unknown as AircraftState

describe('glide path guide', () => {
  it('shows only set up to land, in the air', () => {
    const guide = createGlidePath(islandElevation)
    guide.update(jet(field.runway.z0 - 3000, 200, 1)); expect(guide.mesh.visible).toBe(true)
    guide.update(jet(field.runway.z0 - 3000, 200, 0.5)); expect(guide.mesh.visible).toBe(false)
    guide.update(jet(field.runway.z0 - 9000, 200, 1)); expect(guide.mesh.visible).toBe(false)
    guide.update(jet(field.start.z, 11, 1, true)); expect(guide.mesh.visible).toBe(false)
    guide.update(null); expect(guide.mesh.visible).toBe(false)
  })

  it('frames sit on a 3° path to the aim point of the nearer end', () => {
    const guide = createGlidePath(islandElevation)
    const centreY = (gate: number) => { const p = guide.mesh.geometry.attributes.position; let y = 0; for (let k = 0; k < 8; k++) y += p.getY(gate * 8 + k); return y / 8 }
    const gateZ = (gate: number) => guide.mesh.geometry.attributes.position.getZ(gate * 8)
    const base = field.height + gearClearance('f22').wheels, tan = Math.tan(GLIDE.slopeDeg * Math.PI / 180)
    guide.update(jet(field.runway.z0 - 3000, 200, 1))
    expect(gateZ(0)).toBeCloseTo(field.runway.z0 + GLIDE.aimPoint - GLIDE.firstGate, 3)
    expect(centreY(0)).toBeCloseTo(base + GLIDE.firstGate * tan, 3)
    expect(centreY(3) - centreY(2)).toBeCloseTo(GLIDE.spacing * tan, 3)
    // From the south the frames lead north, to the other end.
    guide.update(jet(field.runway.z1 + 3000, 200, 1))
    expect(gateZ(0)).toBeCloseTo(field.runway.z1 - GLIDE.aimPoint + GLIDE.firstGate, 3)
    // That way a karst stands 4 km out: the row stops short of it, every frame clear of the ground.
    const drawn = guide.mesh.geometry.drawRange.count / 8
    expect(drawn).toBeGreaterThan(5)
    expect(drawn).toBeLessThan(Math.floor((GLIDE.length - GLIDE.firstGate) / GLIDE.spacing) + 1)
    for (let gate = 0; gate < drawn; gate++) { const ground = islandElevation(field.start.x, gateZ(gate), centreY(gate)); if (ground > field.height + 1) expect(centreY(gate) - GLIDE.height / 2 - ground).toBeGreaterThan(GLIDE.terrainClearance) }
  })
})
