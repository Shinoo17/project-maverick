import { BufferAttribute, BufferGeometry, Group, Mesh, ShaderMaterial, type IUniform } from 'three'
import { bedStep, mapName, waterDepth } from '../../game/flight/seabed'
import type { WaterMap } from '../../game/flight/water'
import { mediumShader } from './medium'
import { bedShader } from './shallows'

const cells = 96
/** The bed is made anew each time the eye has crossed one of these squares, metres. */
const SNAP = 16
/** Spacing of the wide mesh round the fine one. */
const wideStep = 8
/** Half the width of the whole bed. The water hides it long before its edge. */
export const bedReach = cells * wideStep / 2

/** A square height mesh that moves over the bed in steps and works out only the points that are new. */
function lattice(step: number, hole: number) {
  const n = cells + 1, geometry = new BufferGeometry(), position = new Float32Array(n * n * 3), normal = new Float32Array(n * n * 3), index: number[] = []
  const inside = (i: number) => Math.abs((i + .5 - cells / 2) * step) < hole
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i
    position[3 * k] = (i - cells / 2) * step; position[3 * k + 2] = (j - cells / 2) * step
    if (i === cells || j === cells || inside(i) && inside(j)) continue
    // The diagonal of bedHeight (flight/seabed.ts), so what stands on the bed stands on this mesh.
    index.push(k, k + n, k + 1, k + n, k + n + 1, k + 1)
  }
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  geometry.setAttribute('normal', new BufferAttribute(normal, 3))
  geometry.setIndex(index)
  let depth = new Float32Array(n * n), spare = new Float32Array(n * n), at: { map: string; x: number; z: number } | undefined
  return {
    geometry,
    /** `x`, `z`: the middle, on the grid of `step`. */
    move(map: WaterMap, x: number, z: number) {
      const name = mapName(map)
      const di = at?.map === name ? (x - at.x) / step : n, dj = at?.map === name ? (z - at.z) / step : n
      if (!di && !dj) return
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const a = i + di, b = j + dj
        spare[j * n + i] = a >= 0 && a < n && b >= 0 && b < n ? depth[b * n + a] : waterDepth(map, x + (i - cells / 2) * step, z + (j - cells / 2) * step)
      }
      ;[depth, spare] = [spare, depth]
      at = { map: name, x, z }
      const edge = (v: number) => Math.min(cells, Math.max(0, v))
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const k = j * n + i, l = edge(i - 1), r = edge(i + 1), u = edge(j - 1), d = edge(j + 1)
        const nx = (depth[j * n + r] - depth[j * n + l]) / ((r - l) * step), nz = (depth[d * n + i] - depth[u * n + i]) / ((d - u) * step), long = Math.hypot(nx, 1, nz)
        position[3 * k + 1] = -depth[k]
        normal[3 * k] = nx / long; normal[3 * k + 1] = 1 / long; normal[3 * k + 2] = nz / long
      }
      geometry.attributes.position.needsUpdate = geometry.attributes.normal.needsUpdate = true
    },
  }
}

/** Bare bed in daylight. The water in front of it is added by the volume pass, like for
 * everything else down here (underwater.ts). Alpha is opacity, falling to 0 at the edge. */
export function createSeabed(shared: Record<string, IUniform>) {
  const material = new ShaderMaterial({
    uniforms: { ...shared, uBedMid: { value: [0, 0] } },
    vertexShader: `
      varying vec3 p, n;
      uniform vec2 uBedMid;
      varying vec2 local;
      void main(){
        p = (modelMatrix*vec4(position,1.)).xyz;
        local = p.xz-uBedMid;
        n = normal;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `
      varying vec3 p, n;
      varying vec2 local;
      uniform float uWaveTime;
      ${mediumShader}
      ${bedShader}
      void main(){
        if(p.y>-.03) discard;
        vec2 q=p.xz;
        float metres=-p.y, fw=max(.004,length(fwidth(q))*.7), steep=smoothstep(.12,.55,1.-n.y);
        // Sand ribs lie across the swell, bend around the hollows and stop at the reef.
        float lod=max(0.,log2(fw)), bend=bedTile(q/37.,max(0.,lod+2.8)).x, broad=bedPattern(q,lod).x*uSea*uReef;
        float phase=dot(q,vec2(2.9,1.15))+9.*bend, ribs=(1.-smoothstep(.12,.8,fw))*(1.-.9*broad)*(1.-steep);
        vec3 normal=normalize(n);
        normal.xz-=vec2(.93,.37)*.17*cos(phase)*ribs*(.4+.8*bend);
        // Lumps of rock and crust: the slope of the pattern itself.
        float e=max(.06,fw), l0=max(0.,log2(fw*256./7.3)), l1=max(0.,log2(fw*256./2.1));
        vec2 a=bedTile(q/7.3,l0), ax=bedTile((q+vec2(e,0.))/7.3,l0), az=bedTile((q+vec2(0.,e))/7.3,l0);
        vec2 b=bedTile(q/2.1,l1), bx=bedTile((q+vec2(.05,0.))/2.1,l1), bz=bedTile((q+vec2(0.,.05))/2.1,l1);
        float rough=mix(.10,1.,max(broad*coralDepth(metres),steep))*(1.-smoothstep(.2,1.2,fw));
        normal.xz-=rough*(.55*vec2(ax.x-a.x,az.x-a.x)/e+.05*vec2(bx.y-b.y,bz.y-b.y)/.05);
        normal=normalize(normal);
        vec3 sand=uSea>.5?vec3(.56,.51,.39):vec3(.34,.32,.25), weed=uSea>.5?vec3(.13,.18,.07):vec3(.10,.13,.06);
        vec3 c=bedColor(q,metres,steep,fw,uSea,sand,weed);
        c*=1.+(.3*bedTile(q/.83,max(0.,log2(fw*256./.83))).y-.15)*(1.-smoothstep(.02,.12,fw));
        float sun=max(0.,dot(normal,uSunBelow));
        c*=skyLevel()*(.36+.16*normal.y)+uDay*uSunlight*uLight*.92*sun;
        float edge=1.-smoothstep(${(bedReach * .66).toFixed(1)},${(bedReach * .95).toFixed(1)},length(local));
        gl_FragColor=vec4(c*edge,edge);
      }`,
  })
  const near = lattice(bedStep, 0), wide = lattice(wideStep, cells * bedStep / 2 - wideStep)
  const mesh = new Mesh(near.geometry, material), around = new Mesh(wide.geometry, material), group = new Group()
  // The wide mesh cuts corners: under the edge of the fine one it stays out of sight.
  around.position.y = -.25
  mesh.name = 'Seabed'
  mesh.frustumCulled = around.frustumCulled = false
  group.add(mesh, around)
  return {
    group, mesh,
    /** `at`: what the eye is over. `origin`: the world place of the scene's zero. */
    update(map: WaterMap, at: { x: number; z: number }, origin: { x: number; z: number }) {
      const x = Math.round(at.x / SNAP) * SNAP, z = Math.round(at.z / SNAP) * SNAP
      near.move(map, x, z); wide.move(map, x, z)
      mesh.position.set(x - origin.x, 0, z - origin.z)
      around.position.set(x - origin.x, -.25, z - origin.z)
      material.uniforms.uBedMid.value = [x, z]
    },
    dispose() {
      near.geometry.dispose(); wide.geometry.dispose()
      material.dispose()
    },
  }
}
