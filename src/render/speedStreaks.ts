import { DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Mesh, Quaternion, ShaderMaterial, Vector2, Vector3 } from 'three'

/*
Streaks of air rushing past the chase camera: the sense of speed where the ground is too far to
give any. How much shows comes from game/camera/speedFeel.ts.

Made to be easy on the stomach:
- The streaks hang in the air, not on the screen. They run along the real flight path and turn with
  the world, so the eye reads the same motion as from the terrain.
- The middle of the picture, with the target and the sight, stays clear. They show toward the edges.
- They fade while the view itself turns fast: sweeping lines on top of a pan are what makes people sick.
- Their own speed stops growing long before the jet's does (`flowSpeed`). Above that a faster jet
  gets longer and more streaks, not quicker ones, which would only flicker.
- Settings › Camera › Sense of speed scales them, and Reduced motion turns them off.

They live in a cube of air around the camera that repeats. A streak fades out before the cube's
edge, so its jump to the other side is never seen.
*/

const COUNT = 260
/** Side of the repeating cube of air (m). */
const CUBE = 160
/** Longest streak (m). */
const MAX_LENGTH = 38
const SEED = 1931

/** How fast the streaks run past (m/s) at a flight speed: the same up to 600, then ever less. */
export const flowSpeed = (speed: number) => speed <= 600 ? speed : 600 + 300 * (1 - Math.exp(-(speed - 600) / 900))

/** What is left of the streaks while the view turns at `rate` (deg/s). */
export const turnFade = (rate: number) => 1 - .9 * MathUtils.smoothstep(rate, 25, 70)

const vertexShader = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uFlow, uAlong;
uniform vec2 uSize;
uniform float uStreak, uShare;
varying vec4 vClip;
varying float vAlpha, vAlong;
varying float vAcross;
void main() {
  // The streak's middle, seen from the camera, in world axes.
  vec3 at = mod(aSeed.xyz * ${CUBE}. - uFlow, ${CUBE}.) - ${CUBE / 2}.;
  float away = length(at);
  float size = uStreak * mix(.6, 1., aSeed.w);
  mat3 turn = mat3(viewMatrix);
  vec3 head = turn * (at + uAlong * size * .5), tail = turn * (at - uAlong * size * .5);
  // Cut off at the lens: an end behind it has no place on the screen.
  const float LENS = -1.;
  bool gone = head.z > LENS && tail.z > LENS;
  if (!gone) {
    if (head.z > LENS) head = mix(tail, head, (LENS - tail.z) / (head.z - tail.z));
    if (tail.z > LENS) tail = mix(head, tail, (LENS - head.z) / (tail.z - head.z));
  }
  vec4 a = projectionMatrix * vec4(tail, 1.), b = projectionMatrix * vec4(head, 1.);
  vec4 p = mix(a, b, position.y);
  vec2 run = (b.xy / b.w - a.xy / a.w) * uSize;
  run = length(run) > 1e-4 ? normalize(run) : vec2(0., 1.);
  // About 5 cm wide, and never thinner than a pixel and a half, only fainter, or it would crawl.
  float width = .05 * projectionMatrix[1][1] * uSize.y * .5 / p.w, drawn = clamp(width, 1.5, 5.);
  p.xy += vec2(-run.y, run.x) * position.x * drawn / uSize * p.w;
  vClip = p; vAcross = position.x; vAlong = position.y;
  // Each comes in at its own share, so more speed means more of them and none pops in.
  float mine = smoothstep(0., .25, pow(uShare, .7) * 1.25 - aSeed.w);
  vAlpha = mine * min(1., width / drawn + .35)
    * smoothstep(7., 20., away) * (1. - smoothstep(${CUBE / 2 - 30}., ${CUBE / 2 - 4}., away));
  gl_Position = gone || vAlpha < .002 ? vec4(2., 2., 2., 1.) : p;
}
`

const fragmentShader = /* glsl */ `
uniform vec3 uTint;
uniform vec2 uSize;
uniform float uShare;
varying vec4 vClip;
varying float vAlpha, vAlong;
varying float vAcross;
void main() {
  // From the middle of the picture, in half heights: 1 is the top edge.
  vec2 at = vClip.xy / vClip.w * vec2(uSize.x / uSize.y, 1.);
  float edge = smoothstep(.45, 1.3, length(at));
  float ends = smoothstep(0., .3, vAlong) * (1. - smoothstep(.7, 1., vAlong));
  float alpha = vAlpha * edge * ends * (1. - vAcross * vAcross) * mix(.3, .6, uShare);
  if (alpha < .002) discard;
  gl_FragColor = vec4(uTint, alpha);
}
`

export function createSpeedStreaks() {
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const seeds = new Float32Array(COUNT * 4)
  let random = SEED
  for (let i = 0; i < seeds.length; i++) { random = random * 16807 % 2147483647; seeds[i] = random / 2147483647 }
  geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4))
  // One is always drawn, invisible: hidden, the shader would only be built, with a hitch, at the first rush.
  geometry.instanceCount = 1
  const uniforms = {
    uFlow: { value: new Vector3() }, uAlong: { value: new Vector3(0, 0, 1) }, uSize: { value: new Vector2(1, 1) },
    uStreak: { value: 1 }, uShare: { value: 0 }, uTint: { value: new Vector3(1, 1, 1) },
  }
  const mesh = new Mesh(geometry, new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, uniforms, vertexShader, fragmentShader }))
  mesh.frustumCulled = false
  mesh.renderOrder = 900
  const lastView = new Quaternion()
  let started = false, turning = 0
  return {
    mesh,
    /** What shows now, 0–1, after the fade for a turning view. */
    get share() { return uniforms.uShare.value },
    /** `share`: `streakShare`, 0 = none. `dt`: seconds of flight. `tint`: daylight on white air. Size in drawn pixels. */
    update(frame: { share: number; velocity: Vector3; view: Quaternion; dt: number; tint: Vector3; width: number; height: number }) {
      const { velocity, dt } = frame, speed = velocity.length()
      if (dt > 0) {
        const rate = started ? MathUtils.radToDeg(lastView.angleTo(frame.view)) / dt : 0
        turning += (Math.min(rate, 200) - turning) * (1 - Math.exp(-8 * dt))
        lastView.copy(frame.view); started = true
      }
      uniforms.uShare.value = MathUtils.clamp(frame.share, 0, 1) * turnFade(turning)
      geometry.instanceCount = uniforms.uShare.value > .003 ? COUNT : 1
      if (speed > 1) {
        const flow = flowSpeed(speed), at = uniforms.uFlow.value
        uniforms.uAlong.value.copy(velocity).divideScalar(speed)
        // The cube repeats, so only the rest counts: the number stays small however long the flight.
        at.addScaledVector(uniforms.uAlong.value, flow * dt)
        at.set(at.x % CUBE, at.y % CUBE, at.z % CUBE)
        uniforms.uStreak.value = Math.min(MAX_LENGTH, flow / 45 * (1 + frame.share))
      }
      uniforms.uTint.value.copy(frame.tint)
      uniforms.uSize.value.set(Math.max(1, frame.width), Math.max(1, frame.height))
    },
    reset() { started = false; turning = 0; uniforms.uShare.value = 0; geometry.instanceCount = 1 },
    dispose() { geometry.dispose(); mesh.material.dispose() },
  }
}
