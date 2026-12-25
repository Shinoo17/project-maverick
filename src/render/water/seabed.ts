import { Mesh, PlaneGeometry, ShaderMaterial, type IUniform } from 'three'
import { bedStep, waterDepth } from '../../game/flight/seabed'
import { mediumShader } from './medium'
import type { WaterImpact } from './impact'

const cells = 96
/** Half the width of the bed. It has faded out before its edge. */
export const bedReach = cells * bedStep / 2

/** Bare bed colour in daylight. The water in front of it is added by the volume pass, like for
 * everything else down here (underwater.ts). Alpha is opacity, falling to 0 at the edge. */
export function createSeabed(shared: Record<string, IUniform>) {
  const geometry = new PlaneGeometry(2 * bedReach, 2 * bedReach, cells, cells).rotateX(-Math.PI / 2)
  const tropical = { value: 1 }
  const material = new ShaderMaterial({
    uniforms: { ...shared, tropical },
    vertexShader: `
      varying vec3 p, n;
      varying vec2 local;
      void main(){
        p = (modelMatrix*vec4(position,1.)).xyz;
        local = position.xz;
        n = normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 p, n;
      varying vec2 local;
      uniform float tropical;
      ${mediumShader}
      float grain(vec2 p) {
        vec3 a=fract(p.xyx*.1031); a+=dot(a,a.yzx+33.33);
        return fract((a.x+a.y)*a.z);
      }
      float noise(vec2 p) {
        vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(grain(i),grain(i+vec2(1,0)),f.x),mix(grain(i+vec2(0,1)),grain(i+1.),f.x),f.y);
      }
      void main(){
        if(p.y>-.03) discard;
        // Keep the noise near the origin, where a float still resolves the grain.
        vec2 q=mod(p.xz,4096.);
        float range=length(p-cameraPosition), fw=length(fwidth(q));
        float broad=noise(q*.045), mid=noise(q*.19+7.), small=noise(q*.9);
        // Sand ribs lie across the swell and bend around the hollows.
        float bend=5.*mid+1.6*noise(q*.35);
        float phase=dot(q,vec2(2.9,1.15))+bend;
        float ribs=1.-smoothstep(.12,.8,fw);
        vec3 normal=normalize(n);
        normal.xz-=vec2(.93,.37)*.2*cos(phase)*ribs*(.35+.65*broad);
        normal.xz+=(vec2(noise(q*3.1),noise(q*3.1+31.))-.5)*.22*(1.-smoothstep(.1,.6,fw));
        normal=normalize(normal);
        vec3 sand=mix(vec3(.31,.30,.23),vec3(.56,.50,.37),tropical)*(.78+.34*broad+.2*(small-.5));
        sand*=1.+(.26*noise(q*17.)-.13)*(1.-smoothstep(.02,.12,fw));
        // Rubble in the troughs, growth on the steeper and older ground.
        float rubble=smoothstep(.55,.8,.5*mid+.35*small+.25*noise(q*2.7)+.6*(1.-n.y));
        float growth=smoothstep(.5,.72,.62*broad+.38*mid+.12*(small-.5));
        vec3 dark=mix(vec3(.10,.115,.075),vec3(.15,.17,.105),tropical)*(.6+.8*small);
        vec3 c=mix(sand,sand*vec3(.55,.52,.5),.55*rubble);
        c=mix(c,dark,.72*growth);
        float sun=max(0.,dot(normal,uSunBelow));
        c*=skyLevel()*(.42+.2*normal.y)+uDay*uSunlight*uLight*1.02*sun;
        float edge=1.-smoothstep(${(bedReach * .62).toFixed(1)},${(bedReach * .97).toFixed(1)},length(local));
        gl_FragColor=vec4(c*edge,edge);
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
      tropical.value = hit.terrain.islands ? 1 : 0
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
