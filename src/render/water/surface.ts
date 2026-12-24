import { DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three'
import { waterLevel } from '../../game/flight/terrain'
import { waterAt, type WaterMap } from '../../game/flight/water'
import type { AircraftState, Vec3 } from '../../game/state/WorldState'
import { randomStream, type EffectLayers } from '../vfx/effects'
import { Sprite } from '../vfx/atlas'
import { tint } from '../vfx/particles'
import { ExhaustResponse, flightExhaustConditions, nozzleShapes, type ExhaustNozzles } from '../exhaust/profile'
import type { EffectQuality } from '../graphicsSettings'
import { jetFootprint, wakeResponse } from './response'
import { createRipples, rippleUniforms } from './ripples'
import { createSpray } from './spray'
import type { WaterImpact } from './impact'

const foam = tint(.89, 1, 1), mistColor = tint(.6, .84, .93)
const capacity = 4608
const both = [-1, 1] as const
const nozzle = () => ({ origin: new Vector3(), axis: new Vector3(), up: new Vector3(), width: 0, height: 0 })
const smooth = MathUtils.smoothstep

interface TrailOptions {
  sides?: readonly number[]
  plume?: number
  lod?: number
  width?: number
  jetAxis?: Vector3
  flat?: boolean
  map?: WaterMap
  /** Height of the water surface. The positions given are heights above it. */
  level?: number
}

/** Water-plane stamps expand sideways from their world-space points of origin.
 * One draw call, including concentric waves at impact. */
export function createSurface(layers: EffectLayers, uniforms = rippleUniforms()) {
  const ripples = createRipples(uniforms)
  const spray = createSpray()
  const engines = new Map<string, { time: number; response: ExhaustResponse }>()
  const shapes = { left: nozzle(), right: nozzle() }
  let quality: EffectQuality = 'high', light = 1
  const plane = new PlaneGeometry(2, 2)
  const geometry = new InstancedBufferGeometry()
  geometry.setIndex(plane.index)
  geometry.setAttribute('position', plane.attributes.position)
  const path = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage)
  const detail = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage)
  geometry.setAttribute('path', path)
  geometry.setAttribute('detail', detail)
  const levels = new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(DynamicDrawUsage)
  geometry.setAttribute('surface', levels)
  geometry.instanceCount = 0
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide,
    uniforms: { clock: { value: 0 }, light: { value: 1 } },
    vertexShader: `
      attribute vec4 path, detail;
      attribute float surface;
      uniform float clock;
      varying vec2 point, world;
      varying float alpha, ring;
      void main() {
        float age = clock-detail.x;
        if(age<0. || age>4.){gl_Position=vec4(2.,2.,2.,1.);return;}
        ring = detail.w;
        alpha = detail.z*(1.-smoothstep(.12,4.,age))/(1.+.64*age);
        point = position.xy;
        vec2 d = path.zw;
        float width = (ring<0. ? -ring : 1.8) + age*(ring<0. ? 1.3 : 3.4);
        vec2 p = path.xy + d*(detail.y*(.45+14.*age/(1.+.65*age))+point.x*width)
          + vec2(-d.y,d.x)*point.y*(5.+age*2.);
        if(ring > 0.) {
          p = path.xy + point*(5.+age*10.)*ring;
          if(ring < 1.) alpha *= 1.-smoothstep(.1,.85,age);
        }
        world = p;
        vec4 eye = viewMatrix*vec4(p.x,surface+.13,p.y,1.);
        gl_Position = projectionMatrix*eye;
      }`,
    fragmentShader: `
      varying vec2 point, world;
      varying float alpha, ring;
      uniform float light, clock;
      float hash(vec2 p){vec3 a=fract(p.xyx*.1031);a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
      float noise(vec2 p){
        vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      void main(){
        if(alpha<.001) discard;
        vec2 flow=world+vec2(.38,.19)*clock;
        float patchiness=noise(flow*.18);
        float swash=noise(flow*.69);
        float n=.36*swash+.36*noise(flow*3.3)+.28*noise(world*13.);
        float r=length(point);
        float band=abs(point.x+.54*(swash-.5)+.55*(patchiness-.5))+.72*(n-.5);
        float a=(1.-smoothstep(.07,.73,band))*(1.-smoothstep(.4,1.,abs(point.y)));
        a*=.22+.78*smoothstep(.13,.69,patchiness);
        if(ring>0.) a=1.-smoothstep(.012,.07,abs(r-.83+.045*n));
        vec3 froth=mix(vec3(.17,.48,.52),vec3(.97,1.12,1.10),smoothstep(.24,.72,n));
        gl_FragColor=vec4(froth*light,a*alpha*smoothstep(.21,.75,n));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  material.forceSinglePass = true
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 3
  let next = 0, last = -Infinity
  const random = randomStream(73)
  const tracks = new Map<string, { at: Vector3; clock: number }>()
  /** `p.y` is the water surface. */
  function stamp(now: number, p: Vec3, dx: number, dz: number, side: number, power: number, width = 0, ringScale = 1) {
    path.setXYZW(next, p.x, p.z, dx, dz)
    levels.setX(next, p.y)
    detail.setXYZW(next, now, side, power, width ? -width : side ? 0 : ringScale)
    geometry.instanceCount = Math.max(geometry.instanceCount, next + 1)
    next = (next + 1) % capacity
    last = now
    path.needsUpdate = detail.needsUpdate = levels.needsUpdate = true
  }
  function splashParticle(p: Vec3, velocity: Vector3, now: number, power: number, jet: boolean) {
    layers.smoke.spawn({
      sprite: jet ? Sprite.streak : Sprite.smoke, position: { x: p.x, y: p.y + .15, z: p.z }, velocity,
      drag: .9, lift: -13, life: jet ? .9 : 1.22, color: [foam, mistColor], alpha: power * (jet ? .92 : .56),
      size: jet ? [.24, .09] : [1.4, 5.2], stretch: jet ? .072 : 0,
      fadeIn: 0, rotation: jet ? 0 : random.between(0, 6.28),
    }, now)
  }
  function splash(hit: WaterImpact) {
    const { start, hard } = hit, origin = hit.origin.clone().setY(hit.base)
    if (quality !== 'off') for (let i = 0; i < 3; i++) stamp(start + i * .24, origin, 1, 0, 0, 1 - i * .2)
    for (let i = 0; i < (hard ? 420 : 210) * (quality === 'high' ? 1 : .35); i++) {
      const angle = random.between(0, 6.28), r = random.between(4, 24)
      const velocity = new Vector3(Math.cos(angle) * r, random.between(6, hard ? 34 : 17), Math.sin(angle) * r)
      splashParticle(origin, velocity.addScaledVector(hit.forward, hard ? 4 : 13), start + random.between(0, .16), 1, i % 3 !== 0)
    }
  }
  /** A compact jet for each round, a tall column and a spreading skirt for
   * a missile. Keep the central spray visible at gun range even on low settings. */
  function weaponSplash(point: Vec3, now: number, missile: boolean) {
    const high = quality === 'high'
    const count = missile ? (high ? 144 : 54) : (high ? 10 : 4)
    if (quality !== 'off') {
      stamp(now, point, 1, 0, 0, .95, 0, missile ? 1.25 : .22)
      if (missile) stamp(now + .21, point, 1, 0, 0, .7)
    }
    for (let i = 0; i < count; i++) {
      const angle = random.between(0, Math.PI * 2)
      const radial = random.between(.1, 1)
      const speed = radial * (missile ? 27 : 5)
      const rise = (1 - .65 * radial) * random.between(.6, 1) * (missile ? 64 : 20)
      const velocity = new Vector3(Math.cos(angle) * speed, rise, Math.sin(angle) * speed)
      const birth = now + (i ? random.between(0, missile ? .14 : .035) : 0)
      const mist = i % 3 === 0
      layers.smoke.spawn({
        sprite: mist ? Sprite.smoke : Sprite.streak, position: { x: point.x, y: point.y + .15, z: point.z }, velocity,
        drag: mist ? 1.6 : .8, lift: mist ? -5 : -13, life: missile ? (mist ? 1.9 : 1.35) : (mist ? .64 : .46),
        color: [foam, mistColor], alpha: mist ? .64 : .94, fadeIn: 0,
        size: mist ? (missile ? [3, 11] : [.85, 2.8]) : (missile ? [.48, .15] : [.18, .06]),
        minPx: mist ? 3 : 1, stretch: mist ? 0 : .09, rotation: mist ? angle : 0,
      }, birth)
      if (high && !mist) spray.emit(point.x, point.y, point.z, birth, velocity.x, rise * .75, velocity.z, .92, false)
    }
  }

  // Resample by metres, not frames. A discontinuity (reset, crossing a bank,
  // or moving a nozzle sharply) must not draw a line across intervening land.
  function trail(id: string, p: Vector3, now: number, strength: number, options: TrailOptions = {}) {
    const { sides = both, plume = strength, lod = 1, width = 0, jetAxis, flat, map, level = 0 } = options
    if (quality === 'off' || (strength < .003 && plume < .003)) { tracks.delete(id); return }
    const previous = tracks.get(id)
    const spacing = (quality === 'high' ? 3 : 5) / Math.max(.25, lod)
    if (!previous || now - previous.clock > .25 || p.distanceTo(previous.at) > 110) {
      tracks.set(id, { at: p.clone(), clock: now })
      return
    }
    const delta = p.clone().sub(previous.at).setY(0), distance = delta.length()
    if (distance < spacing - 1e-6) return
    const dx = -delta.z / distance, dz = delta.x / distance
    // Keep the unused fraction for the next frame. Rounding up per frame
    // would double the density at some refresh rates.
    const steps = Math.floor((distance + 1e-6) / spacing)
    const stride = spacing / distance
    const fine = quality === 'high' && lod > .65
    const count = plume < .025 ? 0 : fine ? 4 + Math.round(10 * plume) : 3
    const jet = !!jetAxis
    for (let i = 1; i <= steps; i++) {
      const mid = previous.at.clone().lerp(p, i * stride)
      if (map && !waterAt(map, mid.x, mid.z)) continue
      const birth = MathUtils.lerp(previous.clock, now, i * stride)
      for (const side of sides) {
        const spread = sides.length === 2 ? 3.1 : 0
        const x = mid.x + spread * side * dx, z = mid.z + spread * side * dz
        if (strength > .003) stamp(birth, { x, y: level, z }, dx, dz, jet ? 0 : side, strength, width)
        for (let j = 0; j < count; j++) {
          const mist = j < (fine ? 3 : 1)
          const along = random.between(-.5, .5) * stride
          const across = random.between(-.5, .5) * (jet ? width : 1)
          const outward = (jet ? random.between(-1, 1) + side * .28 : side * random.between(.32, 1))
            * (jet ? (flat ? 22 : 16) : 38) * Math.sqrt(plume)
          const rise = (jet ? (flat ? 21 : 26) : 20) * plume * random.between(.26, 1.14)
          const push = jet ? random.between(5, 24) * plume : 0
          spray.emit(x + delta.x * along + dx * across, level, z + delta.z * along + dz * across, birth,
            dx * outward + (jetAxis?.x ?? 0) * push, rise, dz * outward + (jetAxis?.z ?? 0) * push,
            Math.min(1, plume) * (mist ? (fine ? .67 : 1) : .87), mist)
        }
      }
    }
    previous.at.lerp(p, steps * stride)
    previous.clock = MathUtils.lerp(previous.clock, now, steps * stride)
  }

  function flyby(state: AircraftState, position: Vector3, now: number, nozzles?: ExhaustNozzles, distance = 0) {
    const own = state.control === 'pilot'
    // From here on, heights are above the water.
    const level = waterLevel(state, position.x, position.z), p = position.clone()
    p.y -= level
    if (!state.alive || p.y >= 100 || state.landing?.onGround || !waterAt(state, p.x, p.z)) return 0
    const speed = Math.hypot(state.velocity.x, state.velocity.z)
    const wake = wakeResponse(p.y, speed)
    const close = 1 - smooth(p.y, 3, 11)
    const sound = wake.spray * close
    // Sound and chase framing are independent of graphics quality.
    const draw = quality !== 'off'
    if (!draw && !close) return 0
    const lod = 1 - smooth(distance, 200, 1800)
    const particles = 1 - smooth(distance, 350, 1000)
    const aft = new Vector3(-4, 0, 0).applyQuaternion(state.orientation).add(p)
    if (draw && own && wake.ripple > 0) ripples.add(aft, now, wake.ripple)
    if (p.y >= 40) return 0
    if (draw) trail(state.id, aft, now, wake.foam * lod * .71, { plume: wake.spray * particles, lod, map: state, level })
    let touch = 0
    for (const sign of both) {
      const tip = new Vector3(-5, -.95, sign * 6.8).applyQuaternion(state.orientation).add(p)
      const proximity = (1 - smooth(tip.y, 0, 3)) * Math.min(1, speed / 110)
      const id = state.id + ':tip' + sign
      if (proximity && waterAt(state, tip.x, tip.z)) {
        const skim = 1 - smooth(tip.y, 0, 1)
        if (draw) trail(id, tip, now, proximity * (.2 + .8 * skim) * lod,
          { sides: [sign], plume: skim * particles, lod, width: .64, map: state, level })
        touch = Math.max(touch, skim)
      } else tracks.delete(id)
    }
    if (distance > 1000) return Math.max(sound, touch)
    let engine = engines.get(state.id)
    if (!engine) {
      engine = { time: now, response: new ExhaustResponse() }
      engines.set(state.id, engine)
    }
    const conditions = flightExhaustConditions(state)
    conditions.nozzles = nozzles
    const dt = now - engine.time
    if (dt > .35) engine.response.reset()
    engine.response.update(conditions, dt, false)
    engine.time = now
    nozzleShapes(conditions, shapes)
    const { power, burner } = engine.response
    let wash = 0
    for (const sign of both) {
      const shape = sign === -1 ? shapes.left : shapes.right
      const jet = jetFootprint(shape, p, state.orientation, power, burner, wake.boost)
      const id = state.id + ':wash' + sign
      if (jet.intensity < .005 || !waterAt(state, jet.point.x, jet.point.z)) { tracks.delete(id); continue }
      const width = (jet.flat ? 2.25 : 1.54) + jet.width * .45
      const drive = jet.intensity * lod
      if (draw && own) ripples.jets[sign === -1 ? 0 : 1].set(jet.point.x, jet.point.z, width * 1.7, drive)
      const mist = drive * particles * (1 - smooth(p.y, 12, 25))
      if (draw) trail(id, jet.point, now, .67 * drive,
        { sides: [sign], plume: mist, lod, width, jetAxis: jet.axis, flat: jet.flat, map: state, level })
      wash = Math.max(wash, mist)
    }
    return Math.min(1, Math.max(touch, sound + .48 * wash * close))
  }

  function update(now: number) {
    material.uniforms.clock.value = now
    material.uniforms.light.value = light
    mesh.visible = now - last < 4
    if (!mesh.visible) geometry.instanceCount = next = 0
    spray.update(now, light, quality === 'high')
    ripples.update(now)
  }
  function clearVisuals() {
    tracks.clear()
    spray.clear()
    ripples.reset()
    next = geometry.instanceCount = 0
    last = -Infinity
    mesh.visible = false
  }
  function reset() {
    clearVisuals()
    engines.clear()
  }
  function begin(setting: EffectQuality, brightness: number) {
    if (quality !== setting) clearVisuals()
    quality = setting
    light = brightness
    for (const jet of ripples.jets) jet.w = 0
  }
  return { mesh, sprayMesh: spray.mesh, begin, update, reset, splash, weaponSplash, flyby, trail,
    dispose() { geometry.dispose(); material.dispose(); spray.dispose() } }
}
