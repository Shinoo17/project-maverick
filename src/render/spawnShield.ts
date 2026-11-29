/*
The spawn shield's look on an aircraft (docs/game-design/23-match-loop.md, M2; doc 09 asks for a
visual cue while respawn protection holds): a faint ice-blue shell around the airframe, bright at
its rim and clear across the middle, so the jet inside stays readable. It breathes while the
protection holds and flickers through its last half second, so the end never comes as a surprise.

The same shell sits on the player's jet and on the enemy's. On the enemy it lives inside the model's
distance-scaled group (targetVisibility.ts), so it grows with the model and still reads far away;
the target box adds SHIELD for the same state (gunnerySymbols.ts).

Driven from the render loop with the protection's seconds left, read from the live match each frame:
a fire press can end the protection early (match.ts mayFire), so a timer kept here would lie.
*/
import { AdditiveBlending, Color, IcosahedronGeometry, Mesh, ShaderMaterial } from 'three'
import { getAircraft } from '../content/aircraft'
import { hitboxes } from '../content/hitboxes'
import { boundingRadius } from '../game/combat/collision'

/** Provisional, waiting on playtest. */
const SHIELD = {
  color: '#9ad7e8',
  /** Shell radius over the hitbox's bounding radius. */
  scale: 1.05,
  /** Rim opacity, and how much of it the breathing takes away, at `breatheHz`. `own`: the player's share of it. */
  opacity: 0.32, breathe: 0.35, breatheHz: 1.6, own: 0.45,
  /** The last seconds flicker at `flickerHz`. */
  flicker: 0.5, flickerHz: 12,
} as const

const geometry = new IcosahedronGeometry(1, 6)

/** `strength` scales the opacity: the player's own shell fills much of the chase view, so it runs fainter. */
export const OWN_SHIELD = SHIELD.own

export function createSpawnShield(aircraftId: string, strength = 1) {
  const material = new ShaderMaterial({
    uniforms: { color: { value: new Color(SHIELD.color) }, opacity: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 color;
      uniform float opacity;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 3.0);
        gl_FragColor = vec4(color, opacity * (0.02 + rim));
      }`,
    transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
  })
  const mesh = new Mesh(geometry, material)
  mesh.scale.setScalar(boundingRadius(hitboxes[getAircraft(aircraftId).hitboxProfileId]) * SHIELD.scale)
  mesh.visible = false
  // Drawn after the airframe, so the additive rim lays over it.
  mesh.renderOrder = 2
  mesh.frustumCulled = false

  /** `left`: seconds of protection left (0 or less hides it); `clock`: simulation seconds. */
  function update(left: number, clock: number) {
    mesh.visible = left > 0
    if (!mesh.visible) return
    const breathing = 1 - SHIELD.breathe * (0.5 + 0.5 * Math.sin(clock * Math.PI * 2 * SHIELD.breatheHz))
    const flicker = left < SHIELD.flicker && Math.sin(clock * Math.PI * 2 * SHIELD.flickerHz) < 0 ? 0.25 : 1
    material.uniforms.opacity.value = SHIELD.opacity * strength * breathing * flicker
  }
  return { mesh, update }
}
