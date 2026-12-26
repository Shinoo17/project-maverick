/*
Lightning, ported from example/Strata-Weather.html: strokes inside the cloud, between clouds and to
the ground. The flash lights the clouds, the fog and the snow around it. The strokes come from a
seeded generator that starts again with the flight, so a restart shows the same storm.
*/
import { BufferGeometry, CustomBlending, DoubleSide, Float32BufferAttribute, GLSL3, Mesh, OneFactor, RawShaderMaterial, Vector3, type IUniform, type Matrix4 } from 'three'
import { cloudBase } from './glsl'

const vertexShader = cloudBase + /* glsl */ `
in vec3 position;in vec3 side;in float power;
uniform mat4 projectionMatrix,viewMatrix;out vec2 rel;
void main(){
 float d=length(position-eye);
 vec3 p=position+axis[0]*side.x*d*.0035+axis[1]*side.y*d*.0035;
 rel=vec2(side.z,power);gl_Position=projectionMatrix*viewMatrix*vec4(p*1000.,1.);
}`
// The clouds in front of a stroke hide it: this is drawn with the opaque scene, before them.
const fragmentShader = cloudBase + /* glsl */ `
in vec2 rel;out vec4 color;
void main(){float a=abs(rel.x);float i=exp(-a*5.)*.89+exp(-a*24.)*12.;color=vec4(boltRGB*spark*i*rel.y*(1.-smoothstep(.8,1.,a)),0.);}`

type Kind = 'inside' | 'between' | 'ground'
/** A stroke as its thunder needs it (audio/weatherSound.ts): `position` in metres, `power` about 0.8–1.4, `inside` = hidden in the cloud. */
export interface Stroke { id: number; position: Vector3; power: number; inside: boolean; /** Heard at once, not after its distance. */ now?: boolean }
/** Called up by hand in the Studio: light inside the cloud without a sound, thunder without light, or a stroke to the ground with both. */
export type Summons = 'flash' | 'thunder' | 'strike'
export interface Storm {
  /** 0 = no lightning. Strikes a minute at full storm. */
  storm: number; rate: number; power: number
  /** Cloud base and thickness on this map, km. */
  base: number; thick: number
  /** Ground height in km. */
  ground: (x: number, z: number) => number
}

export class Lightning {
  readonly mesh: Mesh<BufferGeometry, RawShaderMaterial>
  private seed = 1
  private next = 4
  /** The latest stroke. Ids only go up, through resets too. */
  stroke: Stroke | null = null
  private summoned: Summons | null = null
  private event: { age: number; power: number; duration: number; third: boolean; kind: Kind } | null = null

  constructor(private readonly u: Record<string, IUniform>) {
    this.mesh = new Mesh(new BufferGeometry(), new RawShaderMaterial({
      glslVersion: GLSL3, uniforms: u, vertexShader, fragmentShader, side: DoubleSide, forceSinglePass: true,
      depthWrite: false, transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor,
    }))
    this.mesh.frustumCulled = this.mesh.visible = false
    this.mesh.renderOrder = 1001
    this.mesh.userData.behindClouds = true
    this.reset()
  }

  get active() { return !!this.event }

  reset() { this.seed = 40503; this.next = 4; this.event = null; this.mesh.visible = false; this.u.spark.value = 0 }

  private random = () => { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0; return this.seed / 4294967296 }

  /** For the next `update`, in any weather. Light waits for the sky's clock to run. */
  summon(what: Summons) { this.summoned = what }

  /** Returns true on the frame a stroke starts: the clouds' history no longer fits. */
  update(s: Storm, dt: number, eye: Vector3, camera: Matrix4) {
    let struck = false
    if (s.storm > .55 && s.rate > 0 && dt > 0 && (this.next -= dt) <= 0) {
      this.strike(s, eye, camera)
      struck = true
      this.next = (.45 + this.random() * 1.1) * 60 / (s.rate * s.storm)
    }
    const { summoned } = this
    if (summoned === 'thunder') {
      this.summoned = null
      const heading = Math.random() * Math.PI * 2, distance = 2800 + Math.random() * 4200
      this.stroke = { id: (this.stroke?.id ?? 0) + 1, position: new Vector3(eye.x * 1000 + Math.sin(heading) * distance, s.base * 1000, eye.z * 1000 + Math.cos(heading) * distance), power: 1, inside: false, now: true }
    } else if (summoned && dt > 0) {
      this.summoned = null
      this.strike(s, eye, camera, summoned)
      struck = true
    }
    let flash = 0
    const event = this.event
    this.mesh.visible = false
    if (event) {
      const t = event.age / event.duration, pulse = (at: number) => t < at ? 0 : Math.exp(-(t - at) * 15)
      flash = (pulse(0) + pulse(.26) * .76 + (event.third ? .65 * pulse(.55) : 0)) * event.power * s.power
      event.age += dt
      this.mesh.visible = event.kind !== 'inside' && t < .76
      if (t >= 1) this.event = null
    }
    this.u.spark.value = flash
    return struck
  }

  private strike({ base, thick, ground }: Storm, eye: Vector3, camera: Matrix4, by?: 'flash' | 'strike') {
    const r = this.random, ahead = new Vector3().setFromMatrixColumn(camera, 2).negate()
    const kind: Kind = by ? by === 'flash' ? 'inside' : 'ground' : r() < .43 ? 'inside' : r() < .4 ? 'between' : 'ground'
    // Around the way the camera looks, far enough to stay clear of the aircraft. One called up by hand stays well in view.
    const heading = Math.atan2(ahead.x, -ahead.z) + (r() - .5) * (by ? .7 : 1.5), distance = 2.8 + r() * 4.2
    const from = new Vector3(eye.x + Math.sin(heading) * distance, base + thick * (.08 + .12 * r()), eye.z - Math.cos(heading) * distance)
    const to = from.clone().add(new Vector3((r() - .5) * 1.35, 0, (r() - .5) * 1.4))
    if (kind === 'ground') { to.y = ground(to.x, to.z) - .025; from.y = Math.max(from.y, to.y + 1) }
    else if (kind === 'between') { to.addScaledVector(new Vector3(Math.cos(heading), 0, Math.sin(heading)), (r() > .5 ? 1 : -1) * (2 + r() * 3)); to.y -= .15 + r() * .65 }
    else to.y += .45
    this.u.boltPos.value.copy(from); this.u.boltEnd.value.copy(to)
    this.u.boltRGB.value.set(.51 + .31 * r(), .67 + .21 * r(), 1)
    this.event = { age: 0, power: .78 + r() * .6, duration: .32 + r() * .43, third: r() > .48, kind }
    if (by !== 'flash') this.stroke = { id: (this.stroke?.id ?? 0) + 1, position: from.clone().lerp(to, .5).multiplyScalar(1000), power: this.event.power, inside: kind === 'inside' }

    const points: number[] = [], sides: number[] = [], power: number[] = [], view = camera.clone().invert(), t = new Vector3()
    const branch = (a: Vector3, b: Vector3, steps: number, strength: number, spread: number, depth: number) => {
      let last = a
      for (let j = 1; j <= steps; j++) {
        const at = a.clone().lerp(b, j / steps)
        if (j < steps) at.add(new Vector3(r() - .5, r() - .5, r() - .5).multiplyScalar(spread))
        t.copy(at).sub(last).transformDirection(view)
        const m = Math.hypot(t.x, t.y) || 1
        for (const k of [0, 1, 2, 2, 1, 3]) {
          const v = k < 2 ? last : at, sign = k % 2 ? 1 : -1
          points.push(v.x, v.y, v.z); sides.push(-sign * t.y / m, sign * t.x / m, sign); power.push(strength)
        }
        if (depth && j < steps && r() < .13) {
          branch(at, at.clone().add(new Vector3((r() - .5) * 1.6, -.15 - r() * .86, r() - .5).multiplyScalar(depth * .55)), 11, strength * .31, spread * .54, depth - 1)
        }
        last = at
      }
    }
    if (kind !== 'inside') branch(from, to, 45, 1, .13, 2)
    this.mesh.geometry.dispose()
    this.mesh.geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3))
      .setAttribute('side', new Float32BufferAttribute(sides, 3)).setAttribute('power', new Float32BufferAttribute(power, 1))
  }

  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose() }
}
