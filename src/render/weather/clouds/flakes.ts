/*
Snow and blown dust, ported from example/Strata-Weather.html: three nested boxes of particles around
the eye that wrap in world space, so they stay put while the camera moves through them. Each flake is
drawn along its own motion on the screen. Rain has its own streaks (../rain.ts).
*/
import {
  Float32BufferAttribute, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, RawShaderMaterial, type IUniform,
} from 'three'
import { cloudBase } from './glsl'

const vertexShader = cloudBase + /* glsl */ `
in vec3 position;
in vec4 seed4;
out vec2 st;
flat out vec4 ink;
flat out float rangeDepth;
void main(){
 gl_Position=vec4(2.,2.,0.,1.);st=vec2(0.);ink=vec4(0.);rangeDepth=0.;
 float r=seed4.w;
 // Retain distinct falling rain and drifting snow while a front passes.
 float species=.03+.94*fract(r*43.385);
 // The liquid share falls as rain, which rain.ts draws. Here it only thins the flakes out.
 float dust=smoothstep(-.03,.03,sand-species);
 float flake=max(0.,smoothstep(-.03,.03,ice+sand-species)-dust);
 
 if(flake+dust<.5)return;
 float liquid=0.;
 float sizeGroup=float(gl_InstanceID%3);
 float radius=(sizeGroup<.5?.012:(sizeGroup<1.5?.032:.079));
 float rate=mix(.0063+.0033*r,.00063+.00082*r,flake);
 rate=mix(rate,.00026,dust);
 float drag=mix(.27,.94,flake+dust)*(.84+.31*seed4.x);
 float spin=r*61.26+clock*(1.05+2.45*seed4.y);
 float sw=(.00023+.00146*turb)*(1.-.85*liquid);
 vec3 flutter=sw*vec3(sin(spin),.44*cos(spin*1.41),cos(spin*.81));
 vec3 shift=particleFlow*drag+flutter-vec3(0.,clock*rate,0.);
 vec3 rel=mod(seed4.xyz*(2.*radius)+shift-eye+radius,2.*radius)-radius;
 float d=length(rel);
 vec3 cp=transpose(axis)*rel;
 st=position.xy;rangeDepth=d;
 if(cp.z>-.00062||d>radius||abs(cp.y)>-cp.z*focal*1.2||abs(cp.x)>-cp.z*focal*aspect*1.2)return;
 float y=eye.y+rel.y;
 float layer=mix(1.-smoothstep(base,base+thick*.66,y),1.-smoothstep(1.6,3.75,y-groundLow+.33),dust);
 float fade=(1.-smoothstep(radius*.69,radius,d))*smoothstep(.0008,.0031,d)*layer;
 if(fade<.002)return;
 vec3 speed=gust*drag-flightV-vec3(0.,rate,0.)+sw*vec3(cos(spin),-sin(spin*1.41),-sin(spin*.81))*2.;
 vec3 cv=transpose(axis)*speed;
 vec2 optical=(cv.xy-cp.xy*(cv.z/cp.z))/(max(.00062,-cp.z)*2.*focal*px.y);
 float vel=length(optical);
 vec2 along=vel>.002?optical/vel:vec2(0.,1.);
 vec2 side=vec2(along.y,-along.x);
 float width=(.65+1.18*r*r)*clamp(.012/d,.46,2.65)*clamp(.001/px.y,.78,1.36);
 width=mix(width,.66+.41*r,liquid);
 width=mix(width,.53+.39*r,dust);
 float tail=min(vel*(.0024+liquid*.0062),mix(14.,24.,liquid));
 float halfLength=width+tail;
 vec2 delta=side*position.x*width+along*position.y*halfLength;
 vec2 ndc=cp.xy/(-cp.z*focal*vec2(aspect,1.))+delta*(2.*px);
 gl_Position=vec4(ndc,0.,1.);
 vec3 tint=mix(vec3(.67,.79,.91),vec3(.92,.97,1.),flake);
 tint=mix(tint,mix(vec3(.31,.138,.046),vec3(1.,.82,.44),r),dust);
 tint*=.26+.72*daylight;tint+=boltRGB*att(eye+rel)*.31;
 float amount=rain*fade*(.53+.47*r);
 amount*=mix(.79,.52,liquid)*mix(1.,.56,dust)/(1.+tail*.057);
 ink=vec4(tint,amount);
}`
const fragmentShader = cloudBase + /* glsl */ `
in vec2 st;flat in vec4 ink;flat in float rangeDepth;out vec4 color;
void main(){
 if(rangeDepth>texelFetch(distanceMap,ivec2(gl_FragCoord.xy),0).r)discard;
 float soft=1.-smoothstep(.18,1.,dot(st,st));
 color=vec4(ink.rgb,ink.a*soft);
}`

/** Particles on Weather effects High and Low. */
export const flakeCounts = { off: 0, low: 14000, high: 37500 }

export function createFlakes(uniforms: Record<string, IUniform>) {
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3))
  geometry.setIndex([0, 1, 2, 2, 1, 3])
  const seeds = new Float32Array(flakeCounts.high * 4)
  let seed = 9176
  for (let i = 0; i < seeds.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; seeds[i] = seed / 4294967296 }
  geometry.setAttribute('seed4', new InstancedBufferAttribute(seeds, 4))
  geometry.instanceCount = 0
  const mesh = new Mesh(geometry, new RawShaderMaterial({ glslVersion: GLSL3, uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false, transparent: true }))
  mesh.frustumCulled = mesh.visible = false
  mesh.renderOrder = 1050
  return mesh
}
