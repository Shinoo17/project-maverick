import {
  BoxGeometry, BufferAttribute, Color, CylinderGeometry, DoubleSide, IcosahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry,
  MathUtils, Matrix4, Mesh, Quaternion, ShaderMaterial, TorusGeometry, Vector3, type BufferGeometry, type IUniform,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { buoysOf, type BuoyKind } from '../../content/maps/buoys'
import { coastline } from '../../content/maps/saltwind'
import { hash } from '../../content/maps/terrainNoise'
import { waterDepth } from '../../game/flight/seabed'
import type { WaterMap } from '../../game/flight/water'
import { waveReachShader } from './grid'
import { mediumShader } from './medium'
import { oceanSize } from './OceanSim'

/*
Buoys that ride the waves. The GPU reads the very textures that raise the water's mesh (grid.ts), at the
buoy's anchor, so a buoy heaves, drifts and leans with the water that is drawn around it, in any weather,
and nothing has to be read back. Two meshes share that motion: one in the air view, and one in the view
below the surface (underwater.ts), with the chain and the sinker it lies to.
*/

/** Metres to which they are drawn: a pixel or two. */
const REACH = 4200
const parts = { hull: 0, steel: 1, lamp: 2, chain: 3, sinker: 4, band: 5 }
const looks: Record<BuoyKind, { hull: Color; band: Color; lamp: Color; every: number }> = {
  port: { hull: new Color(0x8e1410), band: new Color(0x8e1410), lamp: new Color(1, .06, .03), every: 4 },
  starboard: { hull: new Color(0x0a5a2e), band: new Color(0x0a5a2e), lamp: new Color(.05, 1, .3), every: 4 },
  special: { hull: new Color(0xd29a08), band: new Color(0xd29a08), lamp: new Color(1, .72, .08), every: 5 },
  fairway: { hull: new Color(0x8e1410), band: new Color(0xe8e6de), lamp: new Color(1, .95, .85), every: 10 },
}

function shape(below: boolean) {
  const pieces: BufferGeometry[] = []
  const add = (geometry: BufferGeometry, part: number, x = 0, y = 0, z = 0) => {
    const g = (geometry.index ? geometry.toNonIndexed() : geometry).translate(x, y, z)
    g.deleteAttribute('uv')
    g.setAttribute('part', new BufferAttribute(new Float32Array(g.attributes.position.count).fill(part), 1))
    pieces.push(g)
  }
  const up = new Vector3(0, 1, 0)
  const bar = (a: Vector3, b: Vector3, r: number, part = parts.steel) => {
    const along = b.clone().sub(a), middle = a.clone().add(b).multiplyScalar(.5)
    add(new CylinderGeometry(r, r, along.length(), 6).applyMatrix4(new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(up, along.normalize()))), part, middle.x, middle.y, middle.z)
  }
  // The float: a drum with rounded shoulders, a rubber fender round it, and a tail tube that keeps it upright.
  add(new CylinderGeometry(1.45, 1.45, .8, 28), parts.hull, 0, .05, 0)
  add(new CylinderGeometry(1.05, 1.45, .24, 28), parts.hull, 0, .57, 0)
  add(new CylinderGeometry(1.45, .7, .7, 28), parts.hull, 0, -.7, 0)
  add(new TorusGeometry(1.47, .085, 8, 32).rotateX(Math.PI / 2), parts.steel, 0, .32, 0)
  add(new CylinderGeometry(.3, .34, 1.5, 12), parts.steel, 0, -1.7, 0)
  for (let i = 0; i < 2; i++) add(new TorusGeometry(.16, .035, 6, 12), parts.steel, i ? 1.05 : -1.05, .82, 0)
  // The tower, with its daymark between the legs.
  const leg = (i: number, y: number) => {
    const a = i * Math.PI / 2 + Math.PI / 4, r = .86 - .15 * y
    return new Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
  }
  for (let i = 0; i < 4; i++) {
    bar(leg(i, .6), leg(i, 3.7), .05)
    bar(leg(i, 1.55), leg(i + 1, 1.55), .03)
    bar(leg(i, .65), leg(i + 1, 1.55), .025)
    bar(leg(i, 3.7), leg(i + 1, 3.7), .04)
  }
  for (const turn of [0, Math.PI / 2]) add(new BoxGeometry(1.02, 1.75, .05).rotateY(turn + Math.PI / 4), parts.band, 0, 2.55, 0)
  add(new CylinderGeometry(.42, .42, .07, 14), parts.steel, 0, 3.75, 0)
  add(new CylinderGeometry(.15, .19, .26, 12), parts.steel, 0, 3.9, 0)
  add(new IcosahedronGeometry(.17, 2), parts.lamp, 0, 4.18, 0)
  add(new CylinderGeometry(.02, .2, .1, 12), parts.steel, 0, 4.38, 0)
  if (below) {
    // y runs from 0 at the buoy to 1 at the sinker.
    add(new CylinderGeometry(.055, .055, 1, 6, 48, true).translate(0, .5, 0), parts.chain)
    add(new BoxGeometry(1.9, 1.1, 1.9), parts.sinker, 0, .4, 0)
  }
  return mergeGeometries(pieces)
}

const vertex = /* glsl */ `
attribute float part;
attribute vec4 anchor, look;  // x, z, height of the water, metres of water; phase, seconds between flashes, sea, turn
attribute vec3 hullHue, bandHue, lampHue;
uniform sampler2D uDisp0, uDisp1, uDisp2, uSlope0, uSlope1, uSlope2;
uniform vec3 uWaveLength;
uniform bool uWaveReady;
uniform float uWaveTime, uWaveHeight, uSeconds;
${waveReachShader}
varying vec3 vNormalW, vHue, vAt;
varying float vPart, vWet, vFlash, vGrain;
void main() {
  // Below the surface heights count from the water.
  #ifdef BELOW
    float level = 0.;
  #else
    float level = anchor.z;
  #endif
  vec2 p = anchor.xy;
  float r = distance(p,cameraPosition.xz);
  float reach = waveReach(p,r,cameraPosition.y-level);
  vec3 d = vec3(0.); vec2 s = vec2(0.);
  if(uWaveReady && reach > 0.) {
    vec3 share = mix(vec3(.28,.9,1.),vec3(1.),look.z);
    // As fine as the mesh around it, and no finer than the float is wide.
    vec3 lod = max(vec3(0.),log2(max(1.1,r*.0218)*${oceanSize.toFixed(1)}/uWaveLength)+.65);
    d = (textureLod(uDisp0,p/uWaveLength.x,lod.x).xyz*share.x+textureLod(uDisp1,p/uWaveLength.y,lod.y).xyz*share.y+textureLod(uDisp2,p/uWaveLength.z,lod.z).xyz)*reach;
    s = (textureLod(uSlope0,p/uWaveLength.x,lod.x+.6).xy*share.x+textureLod(uSlope1,p/uWaveLength.y,lod.y+.6).xy*share.y)*reach;
  }
  // A weight on a tail tube: it follows the slope late and swings a little of its own.
  float swing = .025+.10*min(1.,uWaveHeight), t = uSeconds;
  vec2 lean = -.8*s+swing*vec2(sin(t*1.21+look.x*6.3),sin(t*.97+look.x*11.))*mix(.3,1.,reach);
  d.y += .035*sin(t*1.6+look.x*17.)-.06;
  vec3 top = normalize(vec3(lean.x,1.,lean.y));
  float turn = look.w+.22*sin(t*.13+look.x*9.);
  vec3 ahead = normalize(vec3(cos(turn),0.,sin(turn))-top*dot(vec3(cos(turn),0.,sin(turn)),top)), side = cross(ahead,top);
  vec3 middle = vec3(p.x,level,p.y)+d, at, n;
  vFlash = 0.;
  if(part > 2.5 && part < 4.5) {
    // The chain hangs from the tail tube and lies on the bed for its last metres.
    vec3 from = middle-top*2.35, to = vec3(p.x+cos(look.w)*(3.+.35*anchor.w),level-anchor.w,p.y+sin(look.w)*(3.+.35*anchor.w));
    if(part < 3.5) {
      float u = position.y, sag = u*u*(3.-2.*u);
      vec3 q = vec3(mix(from.x,to.x,u*u),mix(from.y,to.y+.1,1.-pow(1.-u,1.6)),mix(from.z,to.z,u*u));
      at = q+vec3(position.x,0.,position.z)*(1.+.7*abs(sin(u*anchor.w*9.)));
    } else at = to+position;
    n = normal;
  } else {
    vec3 body = position;
    if(part > 1.5 && part < 2.5) {
      vFlash = 1.-smoothstep(.35,.6,abs(mod(t+look.x*look.y,look.y)-.6));
      // From far off a lit lamp still covers a pixel.
      vec3 heart = vec3(0.,4.18,0.);
      body = heart+(position-heart)*(1.+vFlash*min(9.,r*.0065));
    }
    at = middle+ahead*body.x+top*body.y+side*body.z;
    n = ahead*normal.x+top*normal.y+side*normal.z;
  }
  vPart = part; vNormalW = n; vAt = at; vWet = at.y-level-d.y; vGrain = position.y*7.+atan(position.z,position.x)*5.;
  vHue = part > 4.5 ? bandHue : part > 1.5 && part < 2.5 ? lampHue : hullHue;
  gl_Position = projectionMatrix*viewMatrix*vec4(at,1.);
}
`
const fragment = /* glsl */ `
varying vec3 vNormalW, vHue, vAt;
varying float vPart, vWet, vFlash, vGrain;
uniform vec3 uSun, uHaze, zenith;
${mediumShader}
void main() {
  #ifdef BELOW
    if(vAt.y > -.01) discard;
  #endif
  vec3 V = normalize(cameraPosition-vAt), n = normalize(vNormalW);
  n *= sign(dot(n,V)+1e-4);
  float streak = .5+.5*sin(vGrain*3.1)*sin(vGrain*1.7+2.);
  vec3 c = vHue;
  if(vPart > .5 && vPart < 1.5) c = vec3(.055,.06,.065);
  if(vPart > 2.5 && vPart < 3.5) c = vec3(.10,.075,.05);
  if(vPart > 3.5 && vPart < 4.5) c = vec3(.26,.25,.21);
  // Salt and rust above the waterline, growth from a hand over it and down.
  c *= 1.-.22*streak*smoothstep(1.2,.2,vWet);
  float grown = smoothstep(.12,-.28,vWet+.12*streak)*step(vPart,1.5);
  c = mix(c,mix(vec3(.045,.06,.02),vec3(.11,.12,.045),streak),.88*grown);
  #ifdef BELOW
    c *= skyLevel()*(.42+.2*n.y)+uDay*uSunlight*uLight*.9*max(0.,dot(n,uSunBelow));
  #else
    vec3 sky = mix(uHaze*.55,zenith,.5+.5*n.y)+vec3(.10,.13,.15)*uDay*(.4+.6*uLight);
    float wet = 1.-smoothstep(.1,.5,vWet), sun = uDay*uSunlight*uLight;
    vec3 H = normalize(uSun+V);
    c = c*(sky*(.8+.2*n.y)+vec3(1.,.93,.80)*2.1*sun*max(0.,dot(n,uSun)))
      + vec3(1.,.94,.82)*sun*pow(max(0.,dot(n,H)),mix(38.,160.,wet))*mix(.12,.6,wet)*step(vPart,5.5);
  #endif
  if(vPart > 1.5 && vPart < 2.5) c = vHue*(.12*uDay+vFlash*mix(5.,1.8,uDay));
  gl_FragColor = vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

/** Share of the long swell at a place on the sea, as openWater() has it (basin.ts). */
const openShare = (map: WaterMap, x: number, z: number) =>
  map.island ? 1 : MathUtils.smoothstep(Math.hypot((x - coastline.x) / coastline.rx, z / coastline.rz), .86, 1.04)

/** `weather`: the flight's shared uniforms. `medium`: the water's own, for the mesh below the surface. */
export function createBuoys(map: WaterMap, weather: Record<string, IUniform>, medium: Record<string, IUniform>) {
  const list = buoysOf(map), uniforms = { ...weather, ...medium }
  const make = (below: boolean) => {
    const geometry = new InstancedBufferGeometry(), body = shape(below)
    for (const name of ['position', 'normal', 'part']) geometry.setAttribute(name, body.attributes[name])
    const material = new ShaderMaterial({ defines: below ? { BELOW: 1 } : {}, uniforms, vertexShader: vertex, fragmentShader: fragment, side: DoubleSide })
    const mesh = new Mesh(geometry, material)
    mesh.name = below ? 'Buoys below' : 'Buoys'
    mesh.frustumCulled = false
    mesh.visible = false
    return mesh
  }
  const above = make(false), below = make(true), both = [above, below]
  // Drawn once wherever the camera is, so their shader is ready before they are met.
  let drawn = 0
  // On the first frame, not when made: the depth comes from the map's file.
  function lay() {
    const column = (size: number, of: (buoy: typeof list[number], i: number) => number[]) => new InstancedBufferAttribute(Float32Array.from(list.flatMap(of)), size)
    const columns = {
      anchor: column(4, b => [b.x, b.z, b.level, waterDepth(map, b.x, b.z)]),
      look: column(4, (b, i) => [hash(i, 17), looks[b.kind].every, b.sea ? openShare(map, b.x, b.z) : 0, 6.283 * hash(i, 5)]),
      hullHue: column(3, b => looks[b.kind].hull.toArray()), bandHue: column(3, b => looks[b.kind].band.toArray()), lampHue: column(3, b => looks[b.kind].lamp.toArray()),
    }
    for (const mesh of both) {
      const geometry = mesh.geometry as InstancedBufferGeometry
      for (const [name, data] of Object.entries(columns)) geometry.setAttribute(name, data)
      geometry.instanceCount = list.length
    }
  }
  return {
    above, below, list,
    /** `level`: the water the waves are drawn on, at the camera's height `y`. */
    update(eye: { x: number; y: number; z: number }, level: number) {
      const near = list.some(b => Math.hypot(b.x - eye.x, eye.y - b.level, b.z - eye.z) < REACH)
      if (!list.length) return
      if (!drawn++) lay()
      above.visible = near || drawn < 3
      // Below, only those that float on the water the lens is in or over.
      below.visible = near && list.some(b => Math.abs(b.level - level) < .5 && Math.hypot(b.x - eye.x, b.z - eye.z) < 400)
    },
    dispose() { for (const mesh of both) { mesh.geometry.dispose(); (mesh.material as ShaderMaterial).dispose() } },
  }
}
export type Buoys = ReturnType<typeof createBuoys>
