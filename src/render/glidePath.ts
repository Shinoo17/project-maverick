/*
The glide path guide (docs/game-design/24-takeoff-landing.md, TL-D2): a row of open frames in the
sky down a 3° path to the touchdown zone, from GLIDE.firstGate out to GLIDE.length metres. Shown
only while the jet is set up to land (gear down and locked near the runway, landing.ts
landingConfigured) and in the air; it leads to whichever end of the runway the jet is nearer.
Fly through the frames with the flight path marker on the far end of the runway. Drawn only: the
simulation never reads it.
*/
import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments } from 'three'
import type { AircraftState } from '../game/state/WorldState'
import { landingConfigured, gearClearance, offRect, onRect, runwayAlongX } from '../game/arcadeCore/landing'

export const GLIDE = {
  /** Path angle (deg) above the runway. */
  slopeDeg: 3,
  /** Touchdown aim point, metres in from the threshold. */
  aimPoint: 300,
  /** Frames every `spacing` m, from `firstGate` m before the aim point out to `length` m. */
  spacing: 400, firstGate: 200, length: 4400,
  /** Frame size (m): the jet's span with room to spare, and its height. */
  width: 46, height: 26,
  /** The row stops before the first frame with ground above the field closer than this (m) under its bottom edge:
   * a frame never leads into a hill (both ends of Alpine Island's runway look at a ridge 2 km out, Saltwind's east one at the canyon rim). */
  terrainClearance: 25,
}

/** The map's ground height (m) at (x, z), for a frame at height y (under or over an arch). */
export type GroundHeight = (x: number, z: number, y: number) => number

export function createGlidePath(ground: GroundHeight) {
  const gates = Math.floor((GLIDE.length - GLIDE.firstGate) / GLIDE.spacing) + 1
  // One rectangle (four segments) per gate, in gate-local x (across) and y (up); placed per update.
  const positions = new Float32Array(gates * 8 * 3)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  const material = new LineBasicMaterial({ color: 0x62ff84, transparent: true, opacity: 0.75, depthWrite: false, fog: false })
  const mesh = new LineSegments(geometry, material)
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.renderOrder = 10
  let placed: string | null = null

  return {
    mesh,
    /** Shows or hides the guide for `state` and, when the end to approach changes, moves the frames. */
    update(state: AircraftState | null) {
      const field = state?.airfield
      const show = !!state && !!field && state.alive && !state.landing?.onGround && landingConfigured(state)
      mesh.visible = show
      if (!show || !field) return
      const { runway } = field
      // Along the runway (`along`) and across it (`across`): its own X or Z, whichever is its length.
      // Approach the end the jet is on the side of.
      const alongX = runwayAlongX(runway)
      const [lo, hi] = alongX ? [runway.x0, runway.x1] : [runway.z0, runway.z1]
      const across = alongX ? (runway.z0 + runway.z1) / 2 : (runway.x0 + runway.x1) / 2
      const own = onRect(runway, state.position.x, state.position.z)
      const fromLow = (alongX ? own.x : own.z) < (lo + hi) / 2
      const key = `${state.aircraftId} ${alongX} ${fromLow}`
      if (placed === key) return
      placed = key
      const touch = fromLow ? lo + GLIDE.aimPoint : hi - GLIDE.aimPoint
      const outward = fromLow ? -1 : 1
      // The wheels on the path: the frame centres sit the wheel clearance higher, where the jet's centre flies.
      const base = field.height + gearClearance(state.aircraftId).wheels
      const tan = Math.tan(GLIDE.slopeDeg * Math.PI / 180), w = GLIDE.width / 2, h = GLIDE.height / 2
      const at = (a: number, c: number) => { const p = alongX ? offRect(runway, a, c) : offRect(runway, c, a); return [p.x, p.z] as const }
      let i = 0, drawn = 0
      const put = (a: number, c: number, py: number) => { const [px, pz] = at(a, c); positions[i++] = px; positions[i++] = py; positions[i++] = pz }
      for (let gate = 0; gate < gates; gate++) {
        const distance = GLIDE.firstGate + gate * GLIDE.spacing
        const a = touch + outward * distance, y = base + distance * tan
        // Ground no higher than the field (the runway, the sea) never stops it: the near frames hang that low by design.
        if ([-w, 0, w].some(dc => { const [gx, gz] = at(a, across + dc); const g = ground(gx, gz, y); return g > field.height + 1 && g > y - h - GLIDE.terrainClearance })) break
        drawn++
        const corners = [[across - w, y - h], [across + w, y - h], [across + w, y + h], [across - w, y + h]] as const
        for (let c = 0; c < 4; c++) {
          const [ac, ay] = corners[c], [bc, by] = corners[(c + 1) % 4]
          put(a, ac, ay); put(a, bc, by)
        }
      }
      geometry.setDrawRange(0, drawn * 8)
      geometry.attributes.position.needsUpdate = true
    },
    reset() { placed = null; mesh.visible = false },
    dispose() { geometry.dispose(); material.dispose() },
  }
}
