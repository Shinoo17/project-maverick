import { Vector4 } from 'three'
import type { Vec3 } from '../../game/state/WorldState'

// The nearest track bends with the aircraft. Keep knots in world space so
// turning away or climbing doesn't spin the whole wake around with the jet.
const segments = 10
export function rippleUniforms() {
  return {
    uWakeCount: { value: 0 },
    // The flight's clock, which the path is stamped with; the water's own can run apart from it (Studio).
    uWakeSeconds: { value: 0 },
    uWakePath: { value: Array.from({ length: segments + 1 }, () => new Vector4()) },
    uWakeBounds: { value: new Vector4() },
    uWash: { value: [new Vector4(0,0,0,0), new Vector4(0,0,0,0)] },
  }
}

export function createRipples(uniforms: ReturnType<typeof rippleUniforms>) {
  const { uWakeCount, uWakeSeconds, uWakePath, uWakeBounds, uWash } = uniforms
  const path = uWakePath.value
  let count = 0, saved = -Infinity
  function reset() {
    count = uWakeCount.value = 0
    saved = -Infinity
    for (const wet of uWash.value) wet.w = 0
  }
  function add(p: Vec3, now: number, power: number) {
    if (count && (now - path[0].z > .3 || Math.hypot(p.x - path[0].x, p.z - path[0].y) > 100)) reset()
    if (now - saved >= .28) {
      count = Math.min(segments, count + 1)
      for (let i = count; i > 1; i--) path[i].copy(path[i - 1])
      path[1].set(p.x, p.z, now, power)
      saved = now
    }
    path[0].set(p.x, p.z, now, power)
  }
  function update(now: number) {
    while (count && now - path[count].z > 3.3) count--
    uWakeCount.value = count
    uWakeSeconds.value = now
    if (!count) return
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
    for (let i = 0; i <= count; i++) {
      const v = path[i]
      x0 = Math.min(x0, v.x); z0 = Math.min(z0, v.y)
      x1 = Math.max(x1, v.x); z1 = Math.max(z1, v.y)
    }
    uWakeBounds.value.set(x0 - 75, z0 - 75, x1 + 75, z1 + 75)
  }
  return { add, reset, update, jets: uWash.value }
}

export const rippleShader = /* glsl */ `
uniform int uWakeCount;
uniform float uWakeSeconds;
uniform vec4 uWakePath[${segments + 1}], uWakeBounds, uWash[2];
float wakeSlope(vec2 p, float fw, vec2 chop, inout vec2 tilt) {
  if(uWakeCount==0 || any(lessThan(p,uWakeBounds.xy)) || any(greaterThan(p,uWakeBounds.zw))) return 0.;
  float best=1.e9, age=0., drive=0.;
  vec2 offset=vec2(0.);
  for(int i=0;i<${segments};i++) {
    if(i>=uWakeCount) break;
    vec4 a=uWakePath[i], b=uWakePath[i+1];
    vec2 v=b.xy-a.xy;
    float t=clamp(dot(p-a.xy,v)/max(.001,dot(v,v)),0.,1.);
    vec4 q=mix(a,b,t);
    vec2 d=p-q.xy;
    if(dot(d,d)<best) {
      best=dot(d,d); offset=d; age=max(0.,uWakeSeconds-q.z); drive=q.w;
    }
  }
  float dist=sqrt(best);
  float width=8.+age*15.;
  float field=drive*(1.-smoothstep(1.4,3.2,age))*(1.-smoothstep(width,width*1.65,dist));
  float ridge=dist-3.1-age*12.;
  float swell=sin(2.7*ridge+chop.y*2.)/(1.+.15*ridge*ridge);
  tilt+=field*(chop*.27+offset/max(1.,dist)*swell*.17)*(1.-smoothstep(.35,2.,fw));
  float wash=0.;
  for(int i=0;i<2;i++){
    vec4 jet=uWash[i];
    vec2 d=p-jet.xy;
    float r=length(d)/max(.1,jet.z);
    float w=jet.w*(1.-smoothstep(.12,1.,r));
    tilt+=w*(chop*.4+d/max(.1,length(d))*.28*sin(14.*r-16.*uSeconds));
    wash+=w;
  }
  return min(1.,.35*field+wash);
}
`
