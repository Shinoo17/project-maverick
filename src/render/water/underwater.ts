import {
  BufferGeometry, DepthTexture, HalfFloatType, DirectionalLight, Float32BufferAttribute, HemisphereLight, MathUtils,
  Mesh, MeshStandardMaterial, Plane, PlaneGeometry, Points, Scene, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget,
  type Group, type Material, type PerspectiveCamera, type WebGLRenderer,
} from 'three'
import { randomStream } from '../vfx/effects'
import type { transmissionUniforms } from './transmission'
import { createSeabed } from './seabed'
import { submergedKarsts } from '../islands/submergedKarsts'
import type { WaterImpact } from './impact'

// The flight maps stop at y=0. A separate, enclosed underwater
// view keeps sky, rain, distant terrain and engine effects out of the shot.
const screen = `
  varying vec2 v;
  varying vec3 ray;
  void main(){
    v=uv;
    ray=vec3(position.xy/vec2(projectionMatrix[0][0],projectionMatrix[1][1]),-1.)*mat3(viewMatrix);
    gl_Position=vec4(position.xy,1.,1.);
  }
`
const light = `
  varying vec2 v;
  uniform float clock, aspect;
  float hash(vec2 p){
    vec3 a=fract(p.xyx*.1031); a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
  }
  float noise(vec2 p){
    vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
  }
  // A few uneven openings in the waves cast broad shafts at different
  // distances. Each layer moves with the viewing ray and the eye position.
  float beam(vec3 p, vec2 centre, vec2 extent, float time) {
    vec2 q=(p.xz+p.y*vec2(.22,.36)-centre)/extent;
    float drift=noise(q*.85+time);
    float r=length(q+vec2(.22,-.16)*(drift-.5));
    return (1.-smoothstep(.08,1.25,r))*(.48+.52*drift);
  }
  varying vec3 ray;
  uniform vec3 origin;
  void main(){
    vec3 dir=normalize(ray);
    vec3 eye=cameraPosition-origin;
    float t=clock*.15;
    float depth=max(0.,-eye.y);
    float sky=smoothstep(-.8,.34,dir.y);
    float fog=noise(dir.xz*3.+dir.y*1.8+eye.xz*.017);
    vec3 c=mix(vec3(.001,.016,.037),vec3(.007,.235,.285),sky*sky*(.74+.35*fog));
    vec3 path=dir/max(.55,length(dir.xz));
    vec3 a=eye+path*21., b=eye+path*36., farPoint=eye+path*61.;
    float shafts=beam(b,vec2(4.,-7.),vec2(9.,4.),t)
      +.52*beam(farPoint,vec2(27.,11.),vec2(15.,6.),-t)
      +.36*beam(a,vec2(-9.,5.),vec2(7.,3.),t);
    // Distant sunlit water breaks into a few soft bands behind the
    // nearer shafts. Their separation increases towards the dark water.
    float fall=1.-v.y;
    float u=((v.x-.36)*aspect-.33*fall)/(1.+.66*fall);
    u+=.035*sin(eye.x*.08+eye.z*.05)+.015*noise(vec2(u*8.,t));
    float gaps=.73*(1.-smoothstep(.006,.084,abs(u+.24)))
      +.42*(1.-smoothstep(.0,.044,abs(u+.12)))
      +.63*(1.-smoothstep(.01,.14,abs(u-.19)));
    float haze=noise(vec2(u*31.+t,fall*.8+t))*.37+.63;
    float radiance=pow(max(.0,1.+dir.y),2.5)*exp(-depth*.067);
    c+=vec3(.094,.265,.25)*(shafts*.66+gaps*haze)*radiance;
    // The wave normals break up the boundary of Snell's window. Grazing
    // directions reflect deep water instead of showing a second sky.
    vec2 q=eye.xz + dir.xz*max(.22,depth)/max(.08,dir.y);
    float swell=noise(q*.33+vec2(t,-t));
    vec2 slope=vec2(noise(q*1.6+swell+t),noise(q.yx*1.9-swell-t))-.5;
    vec3 normal=normalize(vec3(.33*slope.x,1.,.33*slope.y));
    float incidence=dot(dir,normal);
    float windowLight=smoothstep(.615,.708,incidence);
    float skyY=sqrt(max(0.,1.-1.33*1.33*(1.-incidence*incidence)));
    vec3 skyLight=mix(vec3(.57,.85,1.),vec3(.16,.56,.93),skyY);
    float sunPatch=pow(max(0.,dot(dir,normalize(vec3(.12,1.,.36)))),65.);
    float mirror=smoothstep(.0,.32,dir.y);
    c+=vec3(.026,.13,.15)*mirror*(.35+swell+.6*slope.y);
    c=mix(c,skyLight+vec3(.9,1.,.91)*sunPatch,windowLight*.83);
    c*=exp(-depth*vec3(.11,.059,.041))*(1.-.35*dot(v-.5,v-.5));
    gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`

// Signed height on the actual near plane, including pitch, roll and FOV.
// The map surface is level at y=0. Keep a few centimetres for the curved
// edge of water on the lens and use the same bounds to skip dry/wet passes.
const lip = .024
export function lensCoverage(camera: PerspectiveCamera) {
  camera.updateMatrixWorld()
  const m = camera.matrixWorld.elements, p = camera.projectionMatrix.elements
  const y = camera.position.y - camera.near * m[9]
  const span = camera.near * (Math.abs(m[1] / p[0]) + Math.abs(m[5] / p[5])) + lip
  return MathUtils.clamp(.5 - y / (2 * span), 0, 1)
}

const waterline = `
  varying vec2 v;
  varying vec3 ray;
  uniform sampler2D below, sceneDepth;
  uniform vec4 lens;
  uniform float clock, motion, fade;
  void main() {
    vec3 nearPoint=cameraPosition+ray*lens.x;
    vec2 q=nearPoint.xz;
    float wave=.009*sin(dot(q,vec2(11.,6.))+clock*2.4)
              +.004*sin(dot(q,vec2(-17.,24.))-clock*3.1)
              +.002*sin(dot(q,vec2(42.,-31.))+clock*4.);
    float d=wave*motion-nearPoint.y;
    float width=max(.0001,fwidth(d));
    float px=d/width;
    if(px < -2.5) discard;
    // A narrow dark meniscus with a highlight on its wet side. Bend only
    // rays close to the edge, keeping the hull aligned across the split.
    float rim=exp(-abs(px)*.48);
    vec2 uv=v+motion*(vec2(sin(37.*v.y+clock*1.9),cos(29.*v.x-clock*1.6))*.0009
                    +vec2(wave*.16,.004)*rim);
    vec4 source=texture2D(below,uv);
    vec3 c=source.rgb;
    float z=texture2D(sceneDepth,uv).r;
    // Only the hull needs extinction here. The seabed already fades into
    // the light field and still writes depth at the far edge of the mesh.
    if(z<1. && source.a>.5){
      float path=lens.w/(2.*z-1.+lens.z)*length(ray);
      vec3 dir=normalize(ray);
      float elevation=smoothstep(-.65,.6,dir.y);
      vec3 haze=mix(vec3(.002,.046,.068),vec3(.025,.235,.266),elevation);
      haze*=exp(-max(0.,d)*vec3(.073,.033,.021));
      vec3 transmit=exp(-vec3(.026,.011,.008)*path);
      c=mix(haze,c,transmit);
    }
    c*=1.-.58*rim;
    c+=vec3(.11,.21,.22)*exp(-abs(px-2.6)*1.25);
    // Fade after depth shading so the bed keeps its alpha tag throughout.
    c=mix(c,vec3(.002,.035,.062),fade);
    gl_FragColor=vec4(c,smoothstep(-2.5,-.2,px));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`

export function createUnderwater(model: Group) {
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
  const sun = new DirectionalLight(0xc9ffff, 3.2)
  scene.add(model, new HemisphereLight(0xbceafa, 0x5894aa, 2.45), sun, sun.target)
  const clock = { value: 0 }, aspect = { value: 1 }, fade = { value: 0 }
  const plane = new PlaneGeometry(2, 2)
  const backdrop = new Mesh(plane, new ShaderMaterial({
    uniforms: { clock, aspect, origin: { value: scene.position } }, vertexShader: screen, fragmentShader: light, depthWrite: false,
  }))
  backdrop.frustumCulled = false
  backdrop.renderOrder = -1
  const bed = createSeabed(clock, model.position)
  // Nearby karsts continue below the surface down to the bed.
  const rocks = submergedKarsts(surface)
  scene.add(backdrop, bed.mesh, rocks.group)

  const random = randomStream(381)
  const seeds = new Float32Array(1150 * 3)
  for (let i = 0; i < seeds.length; i++) seeds[i] = random.next()
  const particles = new BufferGeometry()
  particles.setAttribute('position', new Float32BufferAttribute(seeds, 3))
  const bubbles = new Points(particles, new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { clock, centre: { value: model.position } },
    vertexShader: `
      uniform float clock; uniform vec3 centre;
      varying float alpha, bubble;
      void main(){
        vec3 s=position;
        bubble=step(.62,s.z);
        float age=fract(s.y+clock*(.19+.09*s.x));
        float a=s.x*6.283;
        vec3 p=(s-.5)*vec3(42.,30.,42.);
        p.y+=clock*.32-8.;
        if(bubble>.5){
          p=centre+vec3(cos(a)*(1.+10.*(s.z-.62)+age*2.),age*29.,sin(a)*4.);
          p.x+=.46*sin(5.*age+clock+s.y*23.);
        }
        vec4 view=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*view;
        gl_PointSize=clamp((bubble>.5 ? 41.+142.*pow(s.y,5.) : 19.)/max(1.,-view.z),1.,14.);
        alpha=(bubble>.5 ? (1.-age)*.77 : .26)*smoothstep(0.,5.,-view.z)*(1.-smoothstep(-2.,.2,p.y));
      }`,
    fragmentShader: `
      varying float alpha, bubble;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float r=length(p);
        float shell=.1+.65*smoothstep(.45,.88,r)+.8*exp(-22.*dot(p+.39,p+.39));
        gl_FragColor=vec4(.72,.96,1.,alpha*(1.-smoothstep(.7,1.,r))*mix(1.,shell,bubble));
      }`,
  }))
  bubbles.frustumCulled = false
  scene.add(bubbles)
  const size = new Vector2()
  const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthTexture: new DepthTexture(1, 1) })
  const overlay = new Scene()
  const lens = { value: new Vector4() }, motion = { value: 1 }
  const line = new Mesh(plane, new ShaderMaterial({
    uniforms: { clock, lens, motion, fade, below: { value: target.texture }, sceneDepth: { value: target.depthTexture } },
    vertexShader: screen, fragmentShader: waterline, transparent: true, depthWrite: false, depthTest: false,
  }))
  line.frustumCulled = false
  overlay.add(line)
  return {
    scene, active: false, coverage: 0,
    clear() {
      this.active = false
      this.coverage = 0
    },
    update(hit: WaterImpact, aircraft: Group, now: number, camera: PerspectiveCamera, reduced: boolean) {
      this.coverage = lensCoverage(camera)
      motion.value = reduced ? .2 : 1
      this.active = true
      clock.value = now - hit.start
      aspect.value = camera.aspect
      fade.value = MathUtils.smoothstep(clock.value / hit.duration, .88, 1) * .91
      model.position.copy(aircraft.position).sub(hit.end)
      model.quaternion.copy(aircraft.quaternion)
      scene.position.copy(hit.end)
      bed.update(hit)
      rocks.update(hit.terrain, hit.end)
      sun.position.copy(hit.side).multiplyScalar(-15).setY(18)
      sun.intensity = 3.2 * Math.exp(.045 * Math.min(0, model.position.y))
      backdrop.visible = bubbles.visible = this.coverage > 0
    },
    cross(renderer: WebGLRenderer, camera: PerspectiveCamera, transmission: ReturnType<typeof transmissionUniforms>, drawAir?: () => void) {
      const { uHullView, uHullColor, uHullDepth } = transmission
      const y = camera.position.y
      const previous = renderer.getRenderTarget(), auto = renderer.autoClear
      renderer.getDrawingBufferSize(size)
      target.setSize(size.x, size.y)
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
          // Keep the air-side surface just beyond the near clip at the lip.
          camera.position.y = this.coverage > 0 ? Math.max(.002, y + lip) : y
          camera.updateMatrixWorld()
          drawAir()
          camera.position.y = y
          camera.updateMatrixWorld()
        }
        if (this.coverage > 0) {
          renderer.autoClear = this.coverage === 1
          lens.value.set(camera.near, 0, projection[10], projection[14])
          renderer.render(overlay, camera)
        }
      } finally {
        uHullView.value.set(0,0,0,0)
        uHullColor.value = uHullDepth.value = null
        camera.position.y = y
        camera.updateMatrixWorld()
        renderer.autoClear = auto
        renderer.setRenderTarget(previous)
      }
    },
    dispose() {
      bed.dispose()
      rocks.dispose()
      target.dispose()
      line.material.dispose()
      materials.forEach(m => m.dispose())
      plane.dispose()
      backdrop.material.dispose()
      particles.dispose()
      bubbles.material.dispose()
    },
  }
}
export type UnderwaterView = ReturnType<typeof createUnderwater>
