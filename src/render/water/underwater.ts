import {
  DepthTexture, DirectionalLight, Group, HalfFloatType, HemisphereLight, MathUtils, Mesh, MeshStandardMaterial, Plane, PlaneGeometry,
  Scene, ShaderMaterial, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget,
  type IUniform, type Material, type Object3D, type PerspectiveCamera, type Texture, type WebGLRenderer,
} from 'three'
import type { EffectQuality } from '../graphicsSettings'
import type { transmissionUniforms } from './transmission'
import { createSeabed } from './seabed'
import { createBubbles } from './bubbles'
import { createReef } from './reef'
import { createFish } from './fish'
import { LiveCaustics } from './caustics'
import { bedShader } from './shallows'
import { daylight, lapLevel, lapShader, mediumShader, mediumUniforms, setMedium, sunBelow, undersideShader } from './medium'
import type { WaterImpact } from './impact'
import { diveFloor, mapName, waterDepth } from '../../game/flight/seabed'
import { waterLevel } from '../../game/flight/terrain'
import type { WaterMap } from '../../game/flight/water'

/*
The flight maps stop at the water. A separate, enclosed underwater view keeps sky, rain, distant terrain
and engine effects out of the shot. It draws in two steps:

1. The bed with its rocks, corals, weed and fish, the buoys' chains and a sunken hull in plain daylight,
   with depth, into a target. The air view shows the same target through the surface (transmission.ts).
2. A full-screen volume pass: the water between the eye and that depth, shafts of light, focused
   sunlight on whatever they reach, the wreck's shadow, and the surface from below. The same pass
   splits the picture along the waterline while the lens is going under.

Two callers: `update` for the shot of a sinking aircraft, and `look` for every other view near the water,
from the air down to the bed and, with the Studio's own camera, from below.
*/

// Signed height on the actual near plane, including pitch, roll and FOV. The surface is level at y=0
// here, whatever the height of the lake (WaterImpact.base), and waves lap over the lens by `level`. `margin` allows for the water's slope across the glass.
const lip = .024
export function lensCoverage(camera: PerspectiveCamera, level = 0, margin = lip) {
  camera.updateMatrixWorld()
  const m = camera.matrixWorld.elements, p = camera.projectionMatrix.elements
  const y = camera.position.y - level - camera.near * m[9]
  const span = camera.near * (Math.abs(m[1] / p[0]) + Math.abs(m[5] / p[5])) + margin
  return MathUtils.clamp(.5 - y / (2 * span), 0, 1)
}

const screen = `
  varying vec2 v;
  varying vec3 ray;
  void main(){
    v=uv;
    ray=vec3(position.xy/vec2(projectionMatrix[0][0],projectionMatrix[1][1]),-1.)*mat3(viewMatrix);
    gl_Position=vec4(position.xy,1.,1.);
  }
`
const volume = `
  varying vec2 v;
  varying vec3 ray;
  uniform sampler2D below, sceneDepth;
  uniform vec4 lens;
  uniform vec3 origin, wreck, wreckNose;
  uniform float clock, motion, fade, dunk, pupil;
  ${lapShader}
  ${mediumShader}
  ${undersideShader}
  ${bedShader}
  float hash(vec2 p){
    vec3 a=fract(p.xyx*.1031); a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
  }
  float noise(vec2 p){
    vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
  }
  // Where the sunlight that reaches a point came through the surface.
  vec2 entryOf(vec3 p){ return p.xz-uSunBelow.xz/uSunBelow.y*p.y; }
  // Soft shadow of the wreck, down along the sunlight.
  float wreckShade(vec3 p){
    vec3 d=p-wreck;
    float drop=-d.y;
    vec2 q=d.xz+uSunBelow.xz/uSunBelow.y*drop;
    float along=dot(q,wreckNose.xz), across=dot(q,vec2(-wreckNose.z,wreckNose.x));
    float soft=drop*.16;
    float r=length(vec2(along/(6.5+soft),across/(3.8+soft)));
    return 1.-.82*(1.-smoothstep(.55,1.25,r))*smoothstep(1.2,4.5,drop)*exp(-.035*drop);
  }
  // The same light in the water itself: slow, broad openings with finer sheets inside.
  float shaftAt(vec2 q){
    if(uLiveNet>.5) return clamp(textureLod(uCaustics,q/34.,3.1).a*textureLod(uCaustics,q.yx/83.+.2,3.4).a-.74,0.,2.)*.8;
    vec2 flow=vec2(.33,.19)*uWaveTime;
    float broad=textureLod(uCaustics,(q+flow*.6)/150.,3.6).r;
    float sheet=min(textureLod(uCaustics,(q+flow)/46.,2.2).r,textureLod(uCaustics,(q.yx*1.13-flow)/39.+.37,2.2).r);
    return smoothstep(.12,.36,broad)*smoothstep(.10,.36,sheet);
  }
  // From the eye to what is drawn 'step' pixels away. Two pixels apart, the edges of the triangles and the samples
  // of one pixel do not show in the slope; the nearer of both neighbours keeps it off the far side of an edge.
  vec3 seenAt(vec2 uv, vec2 step){
    return (ray+dFdx(ray)*step.x+dFdy(ray)*step.y)*lens.w/(2.*textureLod(sceneDepth,uv+step/vec2(textureSize(sceneDepth,0)),0.).r-1.+lens.z);
  }
  vec3 slopeAt(vec2 uv, vec2 step, vec3 here){
    vec3 a=seenAt(uv,step)-here, b=here-seenAt(uv,-step);
    return dot(a,a)<dot(b,b)?a:b;
  }
  void main() {
    vec3 glass=cameraPosition+ray*lens.x;
    float d=lapping(glass.xz-origin.xz,clock)-glass.y;
    float width=max(.00001,fwidth(d));
    float px=d/width;
    if(px < -2.5) discard;
    // A thick meniscus climbs the glass. It bends the picture close to its edge.
    float rim=exp(-max(0.,d)/.0052), wet=max(0.,dunk);
    float swirl=motion*(.0006+.0014*exp(-1.5*wet)*step(0.,dunk));
    vec2 uv=v+swirl*vec2(sin(23.*v.y+clock*3.1+3.*sin(7.*v.x+clock)),cos(19.*v.x-clock*2.6+3.*sin(6.*v.y-clock)));
    uv.y-=.022*rim*motion;
    uv=clamp(uv,.001,.999);
    vec3 dir=normalize(ray), eye=cameraPosition;
    eye.y=min(eye.y,-.01);
    float depth=-eye.y;
    vec4 source=texture2D(below,uv);
    float z=texture2D(sceneDepth,uv).r;
    float pixel=2.*length(dFdy(dir));
    float ceiling=dir.y>.004 ? depth/dir.y : 400.;
    float range=min(ceiling,260.);
    // Open water, closed off above by the surface.
    vec3 open=scattered(depth,dir,range);
    if(dir.y>.004 && ceiling<260.) open+=underside(eye,dir,ceiling,pixel)*exp(-uExtinction*ceiling);
    vec3 c=open;
    float reach=260.;
    if(z<1. && source.a>.002){
      float path=lens.w/(2.*z-1.+lens.z)*length(ray);
      vec3 p=eye+dir*path;
      float under=max(0.,-p.y);
      vec3 here=seenAt(uv,vec2(0.)), n=cross(slopeAt(uv,vec2(2.,0.),here),slopeAt(uv,vec2(0.,2.),here));
      n*=sign(-dot(n,dir))/max(1e-6,length(n));
      float lit=uSunlight*smoothstep(-.2,.8,dot(n,uSunBelow));
      float shade=wreckShade(p);
      float net=causticNet(entryOf(p),under,path*pixel);
      float glow=lit*.82*net*smoothstep(.1,1.2,under)*exp(-.018*under)*(1.-smoothstep(45.,110.,path));
      vec3 surface=source.rgb*exp(-uDaylight*under)*(1.+glow*shade)*mix(1.,shade,.35+.45*uSunlight);
      c=surface*exp(-uExtinction*path)+scattered(depth,dir,path)*source.a+open*(1.-source.a);
      reach=mix(reach,path,source.a);
    }
    #if SHAFTS > 0
      if(uSunlight>.01){
        // March through the lit water in front of whatever the ray meets.
        float far=min(reach,64.), jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+clock*7.3);
        float sum=0., mirrored=.8*(1.-smoothstep(.45,.75,dir.y));
        for(int i=0;i<SHAFTS;i++){
          float a=(float(i)+.2+.6*jitter)/float(SHAFTS), b=a*a*far, stretch=2.*a*far/float(SHAFTS);
          vec3 p=eye+dir*b;
          // Past the surface the ray sees the shafts again, in the mirror.
          float seen=b<ceiling ? 1. : mirrored;
          p.y=-abs(p.y);
          sum+=seen*shaftAt(entryOf(p))*wreckShade(p)*exp(-.042*b+.034*p.y)*stretch*smoothstep(0.,1.5,b);
        }
        float mu=max(0.,dot(dir,uSunBelow));
        // Water scatters mostly forwards: the shafts are brightest towards the sun. They dress the picture and never
        // dazzle: thinner the deeper the eye, with a soft limit, and the opened pupil lifts them less than the rest.
        float beam=sum*(.0085+.034*pow(mu,4.))*mix(1.,.8,smoothstep(5.,30.,depth));
        c+=vec3(.30,.78,.90)*uDay*uSunlight*uLight*beam/(1.+3.*beam)/sqrt(pupil);
      }
    #endif
    // Foam beads ride the line while the glass is half wet.
    float bead=noise(vec2(dot(glass.xz-origin.xz,vec2(37.,41.)),clock*1.3));
    c*=1.-.62*rim*(1.-.5*bead);
    c+=vec3(.20,.30,.32)*skyLevel()*exp(-abs(d-.0075)/.0016)*(.5+bead);
    c*=1.-.22*dot(v-.5,v-.5);
    c*=pupil;
    // The picture closes in before a match respawn, or behind the menu.
    c=mix(c,bodyColor()*.03,fade);
    gl_FragColor=vec4(c,smoothstep(-2.5,-.2,px));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`

const samples = 4
/** Heights of the eye over the water, metres: where the air view starts to show what lies in it, and is sure to. */
export const PEEK_TOP = 90, PEEK_FULL = 62
/** Deeper water shows nothing of its bed from the air. */
const PEEK_DEPTH = 26
/** The Studio's camera readies the view below from this height on, before the lens touches the water. */
const DIVE_TOP = 9
/** Closest thing the lens shows at the water and under it. The mountain maps keep 1.5 m in the air, and the sea
 * just before the lens would be missing from a picture that is half under. */
const NEAR_BELOW = .5
function drawClose(camera: PerspectiveCamera, y: number) {
  const { near } = camera
  if (y > 2.5 || near <= NEAR_BELOW) return () => {}
  camera.near = NEAR_BELOW
  camera.updateProjectionMatrix()
  return () => { camera.near = near; camera.updateProjectionMatrix() }
}

/** `weather`: the flight's shared uniforms (FlightWeather), so both sides of the surface agree. */
export function createUnderwater(model: Group, weather: Record<string, IUniform>) {
  const scene = new Scene()
  // Clip the submerged copy against the map's world-space surface, independent
  // of how much of the lens is wet. The air view shares the original materials.
  const surface = new Plane(new Vector3(0, -1, 0), 0)
  const materials: Material[] = []
  function submergedMaterial(original: Material) {
    const m = original.clone()
    m.clippingPlanes = [surface]
    if (m instanceof MeshStandardMaterial) {
      m.color.multiplyScalar(1.08)
      m.metalness = .14
      m.roughness = .55
      m.emissive.set(0)
    }
    materials.push(m)
    return m
  }
  model.traverse(node => {
    if (!(node instanceof Mesh)) return
    node.material = Array.isArray(node.material) ? node.material.map(submergedMaterial) : submergedMaterial(node.material)
  })
  // The water takes the reds out later, so the light down here starts nearly white.
  const sun = new DirectionalLight(0xfff6e4, 3.2), sky = new HemisphereLight(0xd8f1ff, 0x6f97a3, 2.2)
  scene.add(model, sky, sun, sun.target)

  const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples })
  target.depthTexture = new DepthTexture(1, 1, UnsignedIntType)
  const medium = mediumUniforms()
  // `origin`: a fixed place that the lapping water and the bubbles count from, so they do not jump with the scene.
  const origin = new Vector3()
  const shared = {
    ...weather, ...medium,
    clock: { value: 0 }, origin: { value: origin }, lens: { value: new Vector4() }, uLap: { value: 0 }, fade: { value: 0 },
    sceneDepth: { value: target.depthTexture },
  }
  const { clock, lens, uLap, fade } = shared
  const bed = createSeabed(shared)
  const reef = createReef(clock)
  const fish = createFish(shared)
  const caustics = new LiveCaustics()
  scene.add(bed.group, reef.group, fish.group)

  const overlay = new Scene()
  const bubbles = createBubbles(shared, model.position)
  const { dunk, screenSize } = bubbles.uniforms
  // How far the camera has opened up in the dark of deep water.
  const pupil = { value: 1 }
  const motion = { value: 1 }, wreck = { value: new Vector3() }, splash = { value: new Vector4() }
  const plane = new PlaneGeometry(2, 2)
  const line = new Mesh(plane, new ShaderMaterial({
    defines: { SHAFTS: 14 },
    uniforms: { ...shared, motion, pupil, wreck, wreckNose: bubbles.uniforms.wreckNose, dunk, uSplash: splash, below: { value: target.texture } },
    vertexShader: screen, fragmentShader: volume, transparent: true, depthWrite: false, depthTest: false,
  }))
  line.frustumCulled = false
  overlay.add(line, bubbles.points)
  let quality: EffectQuality | undefined, warmed = false
  let level = 0, margin = lip, dunkedAt = -1, base = 0
  let shot: WaterImpact | undefined, looking: WaterMap | undefined, wet = false
  const sounded = { x: 1e9, z: 0, map: '', shallow: false }
  const eye = new Vector3(), forward = new Vector3()
  const share = () => quality === 'high' ? 1 : .45
  const corals = () => (weather.uReef?.value as number | undefined) ?? 0

  /** Water near a place whose bed the air view can show. Looked up again every few metres. */
  function shallowNear(map: WaterMap, x: number, z: number, at: number) {
    const name = mapName(map)
    if (name === sounded.map && Math.hypot(x - sounded.x, z - sounded.z) < 12) return sounded.shallow
    Object.assign(sounded, { x, z, map: name, shallow: false })
    for (const [r, n] of [[0, 1], [50, 6], [130, 8]]) for (let i = 0; i < n; i++) {
      const px = x + r * Math.cos(i * 6.283 / n), pz = z + r * Math.sin(i * 6.283 / n), depth = waterDepth(map, px, pz)
      if (depth > .4 && depth < PEEK_DEPTH && Math.abs(waterLevel(map, px, pz) - at) < .4) return sounded.shallow = true
    }
    return false
  }

  /** How wet the lens is, and since when. `camera` with heights from the water. */
  function meet(camera: PerspectiveCamera, seconds: number) {
    level = lapLevel(camera.position.x - origin.x, camera.position.z - origin.z, seconds, uLap.value)
    margin = lip + .85 * uLap.value
    const restore = drawClose(camera, camera.position.y), coverage = lensCoverage(camera, level, margin)
    restore()
    if (coverage < .2) dunkedAt = -1
    else if (coverage > .6 && dunkedAt < 0) {
      dunkedAt = seconds
      bubbles.uniforms.dunkAt.value.copy(camera.position)
    }
    dunk.value = dunkedAt < 0 ? -1 : seconds - dunkedAt
    return coverage
  }

  return {
    scene, medium, active: false, coverage: 0,
    /** The shot of a sinking aircraft, whose air stands still. */
    get sinking() { return !!shot },
    clear() {
      this.active = false
      this.coverage = 0
      shot = looking = undefined
      wet = false
      dunkedAt = dunk.value = -1
      if (weather.uBelow) weather.uBelow.value.w = 0
    },
    setQuality(water: EffectQuality, multisampled: boolean) {
      const count = multisampled ? samples : 0
      if (target.samples !== count) {
        target.samples = count
        target.dispose()
      }
      if (water === quality) return
      quality = water
      const steps = water === 'high' ? 14 : water === 'low' ? 7 : 0
      if (line.material.defines.SHAFTS !== steps) {
        line.material.defines.SHAFTS = steps
        line.material.needsUpdate = true
      }
      bubbles.uniforms.share.value = water === 'high' ? 1 : .45
    },
    /** `aircraft` and `camera` in the shot's own heights, above and below its water at y=0. */
    update(hit: WaterImpact, aircraft: Group, now: number, camera: PerspectiveCamera, reduced: boolean) {
      if (shot !== hit) {
        shot = hit
        looking = undefined
        dunkedAt = -1
        setMedium(medium, hit.terrain, hit.end)
        medium.uBedBelow.value = hit.depth
        model.visible = true
        pupil.value = 1
        bubbles.uniforms.wrecked.value = 1
      }
      base = hit.base
      wet = true
      if (weather.uBelow) weather.uBelow.value.w = 1
      const seconds = clock.value = now - hit.start
      motion.value = reduced ? .2 : 1
      // Waves slap the glass harder in rough weather. The water is still level at the splash itself,
      // where the lens may already be in it.
      uLap.value = (reduced ? .01 : .065 + .15 * (weather.uWaveHeight?.value ?? 0)) * MathUtils.smoothstep(seconds, .2, 1.4)
      scene.position.copy(hit.end)
      origin.copy(hit.end)
      this.coverage = meet(camera, seconds)
      this.active = true
      const left = hit.duration - seconds
      fade.value = (hit.match ? .94 : .55) * (1 - MathUtils.smoothstep(left, 0, hit.match ? .55 : 1.1))

      model.position.copy(aircraft.position).sub(hit.end)
      model.quaternion.copy(aircraft.quaternion)
      wreck.value.copy(aircraft.position)
      const nose = bubbles.uniforms.wreckNose.value.set(1, 0, 0).applyQuaternion(aircraft.quaternion)
      const flat = Math.hypot(nose.x, nose.z)
      if (flat > .05) nose.multiplyScalar(1 / flat)
      bubbles.uniforms.wreckFall.value = 2 * MathUtils.smoothstep(seconds, 1, 4)
      bubbles.uniforms.entry.value.copy(hit.origin).setY(0)
      bubbles.uniforms.depthOfEntry.value = Math.min(.6 * hit.depth, 3.2 + 6 * hit.severity)
      splash.value.set(hit.origin.x, hit.origin.z, Math.max(0, seconds), Math.exp(-.34 * Math.max(0, seconds)))
      bed.update(hit.terrain, hit.end, hit.end)
      camera.getWorldDirection(forward)
      reef.update(hit.terrain, camera.position, forward, hit.end, share(), corals())
      fish.update(hit.terrain, camera.position, hit.end, share())
      bubbles.points.visible = this.coverage > 0
    },
    /**
     * Any other view: what lies in the water near the camera, seen through the surface, and with `lens` (the Studio's
     * own camera) the dive itself. `camera` in the world, `at`: the level of the water the waves are drawn on.
     */
    look(map: WaterMap, camera: PerspectiveCamera, at: number, now: number, reduced: boolean, diving: boolean) {
      const { x, z } = camera.position, y = camera.position.y - at
      // The rivers of Sierra Verde run downhill: only its level waters have a view from below.
      const dive = diving && y < DIVE_TOP && Math.abs(waterLevel(map, x, z) - at) < .4 && (map.falls ? diveFloor(map, x, z) !== null : waterDepth(map, x, z) > .4)
      const peek = quality === 'high' && !map.falls && y > 0 && y < PEEK_TOP && shallowNear(map, x, z, at)
      if (!dive && !peek) { if (this.active) this.clear(); return }
      if (shot || !looking || Math.hypot(origin.x - x, origin.z - z) > 3000 || Math.abs(base - at) > .4) {
        shot = undefined
        dunkedAt = -1
        origin.set(Math.round(x / 16) * 16, 0, Math.round(z / 16) * 16)
        model.visible = false
        bubbles.uniforms.wrecked.value = 0
        // Far above, so it throws no shadow.
        wreck.value.set(0, 1e5, 0)
        splash.value.set(0, 0, 1e3, 0)
        fade.value = 0
        medium.uBedBelow.value = waterDepth(map, x, z)
      }
      looking = map
      base = at
      wet = dive
      this.active = true
      if (weather.uBelow) weather.uBelow.value.w = dive ? 1 : 0
      setMedium(medium, map, camera.position)
      medium.uBedBelow.value += .08 * (waterDepth(map, x, z) - medium.uBedBelow.value)
      clock.value = now
      pupil.value = Math.exp(.024 * MathUtils.clamp(-y - 4, 0, 55))
      motion.value = reduced ? .2 : 1
      uLap.value = reduced ? .01 : .065 + .15 * (weather.uWaveHeight?.value ?? 0)
      eye.set(x, y, z)
      camera.getWorldDirection(forward)
      camera.position.y = y
      this.coverage = dive ? meet(camera, now) : 0
      camera.position.y = y + at
      if (!dive) dunkedAt = dunk.value = -1
      // The scene moves along in whole steps of the bed's mesh, near enough for its numbers to stay exact.
      scene.position.set(Math.round(x / 16) * 16, 0, Math.round(z / 16) * 16)
      bed.update(map, eye, scene.position)
      reef.update(map, eye, forward, scene.position, share(), corals())
      fish.update(map, eye, scene.position, share())
      bubbles.points.visible = this.coverage > 0
    },
    /** Compile everything during loading, not on the frame the lens goes under. */
    /** `present` runs what goes to the canvas. */
    warm(renderer: WebGLRenderer, camera: PerspectiveCamera, present: (draw: () => void) => void) {
      if (warmed) return
      warmed = true
      const previous = renderer.getRenderTarget(), clipping = renderer.localClippingEnabled, auto = renderer.autoClear
      const hidden: Object3D[] = []
      scene.traverse(node => { if (!node.visible) hidden.push(node) })
      for (const node of hidden) node.visible = true
      const dry = bubbles.points.visible
      try {
        // In the air every pixel of this pass is discarded, but drawing it makes the driver build the pipeline.
        bubbles.points.visible = true
        present(() => {
          renderer.autoClear = false
          renderer.render(overlay, camera)
          renderer.autoClear = auto
        })
        target.setSize(8, 8)
        renderer.setRenderTarget(target)
        renderer.localClippingEnabled = true
        renderer.render(scene, camera)
      } finally {
        for (const node of hidden) node.visible = false
        bubbles.points.visible = dry
        renderer.autoClear = auto
        renderer.localClippingEnabled = clipping
        renderer.setRenderTarget(previous)
      }
    },
    cross(renderer: WebGLRenderer, camera: PerspectiveCamera, transmission: ReturnType<typeof transmissionUniforms>, drawAir?: () => void) {
      const { uHullView, uHullColor, uHullDepth, uLiveNet } = transmission
      const y = camera.position.y - base
      camera.position.y = y
      const restore = wet ? drawClose(camera, y) : () => {}
      camera.updateMatrixWorld()
      const previous = renderer.getRenderTarget(), auto = renderer.autoClear
      renderer.getDrawingBufferSize(size)
      // Seen from the air through moving water, two thirds of the pixels look the same.
      const scale = wet ? 1 : .66
      target.setSize(Math.max(1, Math.round(size.x * scale)), Math.max(1, Math.round(size.y * scale)))
      screenSize.value.copy(size)
      const light = daylight(weather)
      sun.position.copy(sunBelow).multiplyScalar(40)
      sun.intensity = 3.2 * light.sun
      sky.intensity = 2.2 * light.sky
      // From well above, waves stand clear of sea level. Keep the hull behind their crests.
      surface.constant = this.coverage > 0 ? 0 : 2.2 * (weather.uWaveHeight?.value ?? 0) * MathUtils.smoothstep(y, 1, 4)
      // The light of this moment's waves, for every shader that reads the bed's texture.
      const still = weather.uCaustics?.value as Texture | undefined
      const map = shot?.terrain ?? looking
      const live = still && quality === 'high' && !map?.falls && weather.uSunlight.value > .01 ? caustics.update(renderer, weather, still) : null
      if (live) {
        weather.uCaustics.value = live
        uLiveNet.value = 1 - MathUtils.smoothstep(y, PEEK_FULL - 20, PEEK_FULL)
      }
      // The drawn bed gives way to the painted one farther up, so nothing pops when it is left out.
      const reachAt = transmission.uBelow.value, rise = 1 - MathUtils.smoothstep(y, PEEK_FULL, PEEK_TOP)
      reachAt.x = 150 * rise; reachAt.y = Math.max(1, 240 * rise)
      try {
        // The same pass supplies the aircraft behind the surface and the
        // full underwater image while the lens straddles the waterline.
        renderer.setRenderTarget(target)
        const clipping = renderer.localClippingEnabled
        renderer.localClippingEnabled = true
        try { renderer.render(scene, camera) }
        finally { renderer.localClippingEnabled = clipping }
        renderer.setRenderTarget(previous)
        const projection = camera.projectionMatrix.elements
        if (this.coverage < 1 && drawAir) {
          uHullView.value.set(1 / size.x, 1 / size.y, projection[10], projection[14])
          uHullColor.value = target.texture
          uHullDepth.value = target.depthTexture
          // The drawn sea is level near the lens, but the lapping water is not. Ride the air view on it, so the
          // sea starts right behind the line, and ease that in before the lens is wet.
          const low = wet ? 1 - MathUtils.smoothstep(y, .45, 1.5) : 0
          camera.position.y = base + Math.max(low ? .002 : y, y + low * (margin - level))
          camera.updateMatrixWorld()
          drawAir()
          camera.position.y = y
          camera.updateMatrixWorld()
        }
        if (this.coverage > 0) {
          renderer.autoClear = this.coverage === 1
          lens.value.set(camera.near, 0, projection[10], projection[14])
          bubbles.uniforms.lensScale.value.set(1 / projection[0], 1 / projection[5])
          renderer.render(overlay, camera)
        }
      } finally {
        uHullView.value.set(0,0,0,0)
        uHullColor.value = uHullDepth.value = null
        if (live) { weather.uCaustics.value = still; uLiveNet.value = 0 }
        camera.position.y = base + y
        restore()
        camera.updateMatrixWorld()
        renderer.autoClear = auto
        renderer.setRenderTarget(previous)
      }
    },
    dispose() {
      bed.dispose()
      reef.dispose()
      fish.dispose()
      caustics.dispose()
      bubbles.dispose()
      target.dispose()
      line.material.dispose()
      materials.forEach(m => m.dispose())
      plane.dispose()
    },
  }
}
const size = new Vector2()
export type UnderwaterView = ReturnType<typeof createUnderwater>
