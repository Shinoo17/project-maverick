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
import { landingConfigured, gearClearance } from '../game/arcadeCore/landing'
import { islandElevation } from '../content/maps/archipelago'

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
   * a frame never leads into a hill (Sea & Islands' south approach meets a karst 4 km out). */
  terrainClearance: 25,
}

export function createGlidePath() {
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
      // The runway runs north–south (Z): approach the end the jet is on the side of.
      const centre = (runway.z0 + runway.z1) / 2
      const fromNorth = state.position.z < centre
      const key = `${fromNorth}`
      if (placed === key) return
      placed = key
      const x = (runway.x0 + runway.x1) / 2
      const touch = fromNorth ? runway.z0 + GLIDE.aimPoint : runway.z1 - GLIDE.aimPoint
      const outward = fromNorth ? -1 : 1
      // The wheels on the path: the frame centres sit the wheel clearance higher, where the jet's centre flies.
      const base = field.height + gearClearance(state.aircraftId).wheels
      const tan = Math.tan(GLIDE.slopeDeg * Math.PI / 180), w = GLIDE.width / 2, h = GLIDE.height / 2
      const ground = (gx: number, gz: number, gy: number) => state.islands ? islandElevation(gx, gz, gy) : 0
      let i = 0, drawn = 0
      const put = (px: number, py: number, pz: number) => { positions[i++] = px; positions[i++] = py; positions[i++] = pz }
      for (let gate = 0; gate < gates; gate++) {
        const distance = GLIDE.firstGate + gate * GLIDE.spacing
        const z = touch + outward * distance, y = base + distance * tan
        // Ground no higher than the field (the runway, the sea) never stops it: the near frames hang that low by design.
        if ([-w, 0, w].some(dx => { const g = ground(x + dx, z, y); return g > field.height + 1 && g > y - h - GLIDE.terrainClearance })) break
        drawn++
        const corners = [[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]] as const
        for (let c = 0; c < 4; c++) {
          const [ax, ay] = corners[c], [bx, by] = corners[(c + 1) % 4]
          put(ax, ay, z); put(bx, by, z)
        }
      }
      geometry.setDrawRange(0, drawn * 8)
      geometry.attributes.position.needsUpdate = true
    },
    reset() { placed = null; mesh.visible = false },
    dispose() { geometry.dispose(); material.dispose() },
  }
}
