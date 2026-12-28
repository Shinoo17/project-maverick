import { beforeAll, describe, expect, it } from 'vitest'
import { createGlidePath, GLIDE } from '../src/render/glidePath'
import { islandAirfield as field, islandRunway } from '../src/content/maps/islandLayout'
import { islandElevation } from '../src/content/maps/islandWorld'
import { createLandingState, gearClearance } from '../src/game/arcadeCore/landing'
import type { AircraftState } from '../src/game/state/WorldState'
import { byRunway, groundIsland, onRunway } from './alpineIsland'

beforeAll(groundIsland)

const jet = (past: number, y: number, gear: number, onGround = false) => ({
  id: 'aircraft-1', aircraftId: 'f22', alive: true, island: true, airfield: field, position: { ...byRunway(past), y },
  landing: { ...createLandingState(onGround), gearDown: gear > 0, gear },
}) as unknown as AircraftState

describe('glide path guide', () => {
  it('shows only set up to land, in the air', () => {
    const guide = createGlidePath(islandElevation)
    guide.update(jet(-3000, 250, 1)); expect(guide.mesh.visible).toBe(true)
    guide.update(jet(-3000, 250, 0.5)); expect(guide.mesh.visible).toBe(false)
    guide.update(jet(-9000, 250, 1)); expect(guide.mesh.visible).toBe(false)
    guide.update(jet(60, field.height + 3, 1, true)); expect(guide.mesh.visible).toBe(false)
    guide.update(null); expect(guide.mesh.visible).toBe(false)
  })

  it('frames sit on a 3° path to the aim point of the nearer end, along a runway that lies at an angle', () => {
    const guide = createGlidePath(islandElevation), p = guide.mesh.geometry.attributes.position
    const centre = (gate: number) => { let x = 0, y = 0, z = 0; for (let k = gate * 8; k < gate * 8 + 8; k++) { x += p.getX(k) / 8; y += p.getY(k) / 8; z += p.getZ(k) / 8 } return { x, y, z, ...onRunway({ x, z }) } }
    const base = field.height + gearClearance('f22').wheels, tan = Math.tan(GLIDE.slopeDeg * Math.PI / 180)
    guide.update(jet(-3000, 250, 1))
    expect(centre(0).past).toBeCloseTo(GLIDE.aimPoint - GLIDE.firstGate, 2)
    expect(centre(0).right).toBeCloseTo(0, 2)
    expect(centre(0).y).toBeCloseTo(base + GLIDE.firstGate * tan, 3)
    expect(centre(3).y - centre(2).y).toBeCloseTo(GLIDE.spacing * tan, 3)
    // Each frame stands square across the runway.
    const corners = [0, 1, 2, 3].map(k => onRunway({ x: p.getX(k), z: p.getZ(k) }))
    for (const corner of corners) { expect(corner.past).toBeCloseTo(centre(0).past, 2); expect(Math.abs(corner.right)).toBeCloseTo(GLIDE.width / 2, 2) }
    // From the far side the frames lead back, to the other end.
    const rows = [guide.mesh.geometry.drawRange.count / 8]
    guide.update(jet(islandRunway.length + 3000, 250, 1))
    expect(centre(0).past).toBeCloseTo(islandRunway.length - GLIDE.aimPoint + GLIDE.firstGate, 2)
    rows.push(guide.mesh.geometry.drawRange.count / 8)
    // A ridge stands 2 km out at both ends: the row stops short of it, every frame clear of the ground.
    for (const drawn of rows) { expect(drawn).toBeGreaterThanOrEqual(4); expect(drawn).toBeLessThan(Math.floor((GLIDE.length - GLIDE.firstGate) / GLIDE.spacing) + 1) }
    for (let gate = 0; gate < rows[1]; gate++) { const { x, y, z } = centre(gate), ground = islandElevation(x, z); if (ground > field.height + 1) expect(y - GLIDE.height / 2 - ground).toBeGreaterThan(GLIDE.terrainClearance) }
  })
})
