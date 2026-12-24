import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial } from 'three'
import { randomStream } from '../vfx/effects'

// The spray is independent of combat particles. A pair of fixed buffers holds
// the youngest sheets of mist and drops, with drag and gravity on the GPU.
const capacity = 6144
export function createSpray() {
  const plane = new PlaneGeometry(2, 2)
  const geometry = new InstancedBufferGeometry()
  geometry.setIndex(plane.index)
  geometry.setAttribute('position', plane.attributes.position)
  const origin = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage)
  const impulse = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage)
  geometry.setAttribute('birth', origin)
  geometry.setAttribute('kick', impulse)
  const surface = new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(DynamicDrawUsage)
  geometry.setAttribute('surface', surface)
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { clock: { value: 0 }, light: { value: 1 }, detail: { value: true } },
    vertexShader: `
      uniform float clock;
      attribute vec4 birth, kick;
      attribute float surface;
      varying vec2 point;
      varying vec4 params;
      void main(){
        float t = clock-birth.z;
        bool mist=kick.w>0.;
        float life=mist ? 1.22 : .82;
        if(t<0. || t>life){ gl_Position=vec4(2.,2.,2.,1.); return; }
        float drag=mist ? 2.6 : .8;
        float travel=(1.-exp(-drag*t))/drag;
        vec3 p=vec3(birth.x,surface+.13,birth.y)+kick.xyz*travel;
        p.y-=(mist ? 3.8 : 9.81)*(t-travel)/drag;
        vec4 eye=viewMatrix*vec4(p,1.);
        float size=abs(kick.w);
        vec2 motion=(mat3(viewMatrix)*(kick.xyz*exp(-drag*t)-vec3(0.,9.81*travel,0.))).xy;
        vec2 dir=normalize(motion+vec2(.0001));
        vec2 radii=mist ? vec2(.8+2.2*t,1.3+3.*t)*size : vec2(.024,.055+.006*length(motion))*size;
        eye.xy+=mat2(dir.y,-dir.x,dir.x,dir.y)*(position.xy*radii);
        point=position.xy;
        float opacity=birth.w*(1.-smoothstep(.05,life,t))*smoothstep(1.,6.,-eye.z);
        params=vec4(opacity, kick.w, t, fract(birth.x*.17+birth.y*.41));
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: `
      varying vec2 point;
      varying vec4 params;
      uniform float light;
      uniform bool detail;
      float hash(vec2 p) {
        vec3 q=fract(p.xyx*.1031); q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      void main(){
        float r=dot(point,point);
        if(r>1.) discard;
        float a=params.x*(1.-smoothstep(.03,1.,r));
        if(params.y>0.){
          vec2 q=point*vec2(4.,2.)+params.w*48.-vec2(0.,params.z*2.);
          float n=noise(q)*.6+noise(q*3.7)*.4;
          if(detail) n+=(noise(q*14.)-.5)*.48;
          a*=.41*smoothstep(.19,.88,n-.21*r);
        }
        gl_FragColor=vec4(mix(vec3(.51,.73,.77),vec3(1.22,1.31,1.33),.52+.38*point.y)*light,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 4
  const rng = randomStream(145)
  let next = 0, last = -Infinity
  function clear() {
    next = geometry.instanceCount = 0
    last = -Infinity
    mesh.visible = false
  }
  clear()
  /** `level`: height of the water surface there. */
  function emit(x: number, level: number, z: number, now: number, vx: number, vy: number, vz: number, power: number, mist: boolean) {
    origin.setXYZW(next, x, z, now, power)
    surface.setX(next, level)
    impulse.setXYZW(next, vx, vy, vz, (mist ? 1 : -1) * rng.between(.62, 1.32))
    geometry.instanceCount = Math.max(geometry.instanceCount, next + 1)
    next = (next + 1) % capacity
    last = now
    origin.needsUpdate = impulse.needsUpdate = surface.needsUpdate = true
  }
  function update(clock: number, light: number, detail: boolean) {
    if (clock - last > 1.22) { clear(); return }
    mesh.visible = true
    material.uniforms.clock.value = clock
    material.uniforms.light.value = light
    material.uniforms.detail.value = detail
  }
  return { mesh, emit, update, clear, dispose() { geometry.dispose(); material.dispose() } }
}
