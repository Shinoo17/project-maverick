import {
  CustomBlending, Mesh, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, SrcAlphaFactor, ZeroFactor, type Vector3,
} from 'three'
import { bedStep, waterDepth } from '../../game/flight/seabed'
import type { WaterImpact } from './impact'

export function createSeabed(clock: { value: number }, centre: Vector3) {
  const cells = 96, size = cells * bedStep
  const geometry = new PlaneGeometry(size, size, cells, cells).rotateX(-Math.PI / 2)
  const material = new ShaderMaterial({
    uniforms: { clock, centre: { value: centre } },
    blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor,
    // Alpha tags the bed, which already includes its own distance haze.
    blendSrcAlpha: ZeroFactor, blendDstAlpha: ZeroFactor,
    vertexShader: `
      varying vec3 p, n, eye;
      void main(){
        p = position + modelMatrix[3].xyz;
        n = normal;
        eye = p - cameraPosition;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 p, n, eye;
      uniform float clock;
      uniform vec3 centre;
      uniform mat4 modelMatrix;
      float grain(vec2 p) {
        vec3 a=fract(p.xyx*.1031); a+=dot(a,a.yzx+33.33);
        return fract((a.x+a.y)*a.z);
      }
      float patchNoise(vec2 p) {
        vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(grain(i),grain(i+vec2(1,0)),f.x),mix(grain(i+vec2(0,1)),grain(i+1.),f.x),f.y);
      }
      void main(){
        if(p.y>-.03) discard;
        vec2 q=p.xz;
        float range=length(eye);
        float patches=patchNoise(q*.15)+.45*patchNoise(q*.56)+.21*patchNoise(q*2.2);
        float rock=smoothstep(.85,1.23,patches+1.-n.y);
        float fine=1.-smoothstep(21.,58.,range);
        float ripple=sin(dot(q,vec2(3.,10.))+6.*patchNoise(q*.65));
        float textureLight=1.+fine*(.08*ripple+.22*(patchNoise(q*4.)-.5));
        vec3 sand=mix(vec3(.078,.29,.25),vec3(.013,.08,.084),rock)*textureLight;
        float t=clock*.48;
        vec2 a=q*1.6+patchNoise(q*.4+t*.2)*2.;
        float caustic=sin(a.x+sin(a.y+t))+sin(a.y*.91-t)+.6*cos(a.x+a.y+t);
        float glint=1.-smoothstep(.0,.26,abs(caustic));
        float sun=max(.0,dot(normalize(n),normalize(vec3(.22,1.,.36))));
        vec3 local=p-modelMatrix[3].xyz;
        float height=max(0.,centre.y-local.y);
        vec2 shadow=(local.xz-centre.xz+height*vec2(.22,.36))/(5.+height*.28);
        float shade=1.-.78*exp(-dot(shadow,shadow)-height*.075);
        vec3 c=sand*(.32+.68*sun+.46*glint*fine)*shade*exp(p.y*vec3(.049,.021,.014));
        float edge=1.-smoothstep(40.,84.,length(local.xz));
        vec3 fog=mix(vec3(.001,.016,.037),vec3(.006,.19,.24),pow(smoothstep(-.8,.34,eye.y/range),2.));
        c=mix(fog,c,exp(-.00035*range*range));
        // Let the distant light shafts show through the haze at the horizon.
        gl_FragColor=vec4(c,edge*(1.-smoothstep(32.,79.,range)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new Mesh(geometry, material)
  mesh.name = 'Seabed'
  mesh.frustumCulled = false
  let last: WaterImpact | undefined
  return {
    mesh,
    update(hit: WaterImpact) {
      if (last === hit) return
      last = hit
      // Snap to the same world grid that supports the wreck and camera.
      const x = Math.round(hit.end.x / bedStep) * bedStep, z = Math.round(hit.end.z / bedStep) * bedStep
      mesh.position.set(x - hit.end.x, 0, z - hit.end.z)
      const p = geometry.attributes.position
      for (let i = 0; i < p.count; i++) {
        p.setY(i, -waterDepth(hit.terrain, x + p.getX(i), z + p.getZ(i)))
      }
      p.needsUpdate = true
      geometry.computeVertexNormals()
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
