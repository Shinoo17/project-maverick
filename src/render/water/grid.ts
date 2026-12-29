// Camera-centred polar mesh adapted from Ultra Water's OceanSurface.js.
// The outer rings return to the level surface before the static map takes over.
import { BufferAttribute, BufferGeometry, DataTexture, FloatType, Mesh, RGBAFormat, ShaderMaterial, Vector3 } from 'three'
import { oceanSize } from './OceanSim'
import { basinShader } from './basin'
import { surfHeightShader } from './surf'

const radius = 620
const maxAltitude = 300

export function buildWaveGrid(angular: number) {
  const step = 2 * Math.PI / angular
  const positions = [0, 0, 0], indices: number[] = []
  let last = 0
  for (let r = .25; ; r += Math.max(.14, step * r)) {
    const first = positions.length / 3
    for (let a = 0; a < angular; a++) {
      positions.push(r * Math.cos(a * step), 0, r * Math.sin(a * step))
      const b = (a + 1) % angular
      if (!last) indices.push(0, first + b, first + a)
      else indices.push(last + a, last + b, first + a, last + b, first + b, first + a)
    }
    if (r > radius + 5) break
    last = first
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setIndex(indices)
  return geometry
}

export interface WaveDomain {
  west: number
  north: number
  east: number
  south: number
  step: number
}

// Copy the existing terrain lattice once. Reuse its shoreline,
// river channel and canyon lighting without probing terrain on every frame.
export function waveField(tiles: BufferGeometry[], domain: WaveDomain) {
  const { west, north, east, south, step } = domain
  const width = (east - west) / step + 1, height = (south - north) / step + 1
  const texture = new DataTexture(new Float32Array(width * height * 4), width, height, RGBAFormat, FloatType)
  fillField(texture, tiles, domain)
  return texture
}

function fillField(texture: DataTexture, tiles: BufferGeometry[], { west, north, step }: WaveDomain) {
  const { width, height } = texture.image, data = texture.image.data as Float32Array
  for (const tile of tiles) {
    const { position, zone, sun } = tile.attributes
    for (let i = 0; i < position.count; i++) {
      const x = (position.getX(i) - west) / step, z = (position.getZ(i) - north) / step
      // Crimson's edge stretches away beyond the playable square.
      if (x < 0 || z < 0 || x >= width || z >= height) continue
      const k = 4 * (z * width + x)
      if (zone) {
        data[k] = zone.getX(i)
        data[k+1] = zone.getY(i)
        data[k+2] = zone.getZ(i)
        data[k+3] = zone.getW(i)
      } else {
        data[k] = position.getY(i)
        data[k+1] = sun.getX(i)
      }
    }
  }
  texture.needsUpdate = true
}

const fieldShader = /* glsl */ `
#ifdef ALPS
// The lakes have no lattice of their own: the map's shader knows the shore (alps/alpsScene.js).
vec4 waveZone(vec2 p) { return vec4(-lakeShore(p),0.,0.,0.); }
#else
uniform sampler2D uWaveField;
uniform vec3 uWaveDomain;
vec4 waveZone(vec2 p) {
  vec2 cell = (p - uWaveDomain.xy) / uWaveDomain.z;
  ivec2 size = textureSize(uWaveField, 0);
  if(any(lessThan(cell, vec2(0.))) || any(greaterThanEqual(cell, vec2(size-1)))) {
    #ifdef CRIMSON
      return vec4(0.);
    #else
      return vec4(-3000.,1.,0.,0.);
    #endif
  }
  // Match the diagonal of the map triangles, especially at steep banks.
  ivec2 i = ivec2(cell);
  vec2 f = fract(cell);
  bool upper = f.x + f.y > 1.;
  vec4 corner = texelFetch(uWaveField, upper ? i+1 : i, 0);
  vec2 w = upper ? 1.-f.yx : f;
  return corner * (1.-w.x-w.y) + w.x * texelFetch(uWaveField,i+ivec2(1,0),0)
       + w.y * texelFetch(uWaveField,i+ivec2(0,1),0);
}
#endif
`

// Leave a strip wider than each shader's shoreline noise on the original
// map. Both meshes meet on a flat strip, including the outermost ring.
const boundsShader = /* glsl */ `
${basinShader}
uniform float uWaveEdge;
float waveMargin(vec2 p, vec4 zone) {
  #ifdef CRIMSON
    // The outer canyon skirt no longer follows the regular bed lattice.
    return min(-zone.x * 9. - 10., uWaveEdge - max(abs(p.x),abs(p.y)));
  #elif defined(ALPS)
    return -zone.x - 14.;
  #else
    float channel = zone.w > 0. ? zone.w - abs(p.y-zone.z) : 0.;
    return max(-zone.x, channel) - 32.;
  #endif
}
const float gridRadius = ${radius.toFixed(1)};
`

export const gridFragment = /* glsl */ `
${boundsShader}
#ifdef WAVE_GRID
  ${fieldShader}
  varying vec3 vWaveCoord;
  vec4 gridZone(vec2 p) {
    vec4 zone = waveZone(p);
    if(waveMargin(p, zone) < -1. || distance(p, cameraPosition.xz) > gridRadius+1.) discard;
    return zone;
  }
#else
  uniform bool uGridActive;
  void cutGrid(vec2 p, vec4 zone) {
    if(uGridActive && distance(p,cameraPosition.xz) < gridRadius && waveMargin(p,zone) > 0.) discard;
  }
#endif
`

/** How far the drawn water follows the waves at a place, before the shore counts. What floats on it (buoys.ts) asks
 * the same, so it never leaves the surface. */
export const waveReachShader = /* glsl */ `
uniform vec3 uWaveAircraft;
uniform vec4 uBelow;
float waveReach(vec2 p, float r, float eyeHeight) {
  float blend = (1.-smoothstep(310.,560.,r)) * (1.-smoothstep(160.,${maxAltitude.toFixed(1)},eyeHeight));
  // Keep a dry pocket around a low lens. Where the lens may go under, it meets a level sea.
  // As the lens settles towards the surface, calm a wider patch around it.
  float low = uBelow.w > 0. ? 1.-smoothstep(1.2,5.5,abs(eyeHeight)) : 0.;
  blend *= mix(smoothstep(1., 13., r), smoothstep(2., 46., r), low);
  // Contact and spray use the level surface. Soften the water directly underneath
  // the skimming aircraft, independently of the wake graphics setting.
  return blend * max(smoothstep(2.,9.,uWaveAircraft.y),
               smoothstep(11.,29.,distance(p,uWaveAircraft.xz)));
}
`

export const gridVertex = /* glsl */ `
${fieldShader}
${boundsShader}
uniform sampler2D uDisp0, uDisp1, uDisp2;
uniform vec3 uWaveLength;
uniform float uGridStep;
// The other maps have no surf, and some declare these with their own shore.
#if defined(ISLAND) || (!defined(CRIMSON) && !defined(ALPS))
uniform sampler2D uSurface;
uniform float uWaveTime, uWaveHeight;
#endif
#ifndef ALPS
uniform float uWaterLevel;
#endif
${waveReachShader}
${surfHeightShader}
varying vec3 vWorld, vWaveCoord;
varying float vDepth;
void main() {
  vec2 p = cameraPosition.xz + position.xz;
  float r = length(position.xz);
  vec4 zone = waveZone(p);
  float margin = waveMargin(p, zone);
  float reach = waveReach(p,r,cameraPosition.y - uWaterLevel);
  float blend = smoothstep(5.,55.,margin) * reach;
  vec3 d = vec3(0.);
  if(blend > 0.) {
    float cell = max(.14, r * uGridStep);
    vec3 lod = max(vec3(0.), log2(cell * ${oceanSize.toFixed(1)} / uWaveLength) + .65);
    vec3 share = waveShare(p);
    d = textureLod(uDisp0, p / uWaveLength.x, lod.x).xyz * share.x
      + textureLod(uDisp1, p / uWaveLength.y, lod.y).xyz * share.y
      + textureLod(uDisp2, p / uWaveLength.z, lod.z).xyz;
  }
  vWaveCoord = vec3(p, blend);
  vWorld = vec3(p.x, uWaterLevel, p.y) + d * blend;
  // Breakers stand up where the open waves have died down, and lie flat again at the edge of the mesh.
  #ifdef SURF
    #ifdef ISLAND
      float shore = margin > 0. && r < 300. ? surfShore(p).x : 999.;
    #else
      float shore = -zone.x;
    #endif
    if(margin > 0.) vWorld.y += surfHeight(p,shore) * openWater(p) * reach * smoothstep(0.,9.,margin) * (1.-smoothstep(170.,300.,r));
  #endif
  vec4 eye = viewMatrix * vec4(vWorld, 1.);
  vDepth = -eye.z;
  gl_Position = projectionMatrix * eye;
}
`

/** `head`: declarations of the map that the vertex shader needs (Alps Valley: its shore). */
export function createWaveGrid(terrain: ShaderMaterial, map: { tiles: BufferGeometry[]; domain: WaveDomain } | { head: string }) {
  const angular = terrain.defines.LOW_DETAIL ? 160 : 288
  const field = 'tiles' in map ? waveField(map.tiles, map.domain) : null
  // StrictMode may construct the grid twice for one terrain material.
  const active = terrain.uniforms.uGridActive ??= { value: false }
  if ('tiles' in map) terrain.uniforms.uWaveEdge = { value: map.domain.east - map.domain.step }
  const material = new ShaderMaterial({
    defines: { ...terrain.defines, WAVE_GRID: 1 },
    vertexShader: ('head' in map ? map.head : '') + gridVertex, fragmentShader: terrain.fragmentShader, glslVersion: terrain.glslVersion,
    uniforms: {
      ...terrain.uniforms,
      ...('tiles' in map ? { uWaveField: { value: field }, uWaveDomain: { value: new Vector3(map.domain.west, map.domain.north, map.domain.step) } } : {}),
      uGridStep: { value: 2 * Math.PI / angular },
    },
    // The same offset as the water around it (Alps Valley and Worldsend Falls lift theirs off the bed).
    // Seen at a flat angle, a different one is a step in depth, and it showed as a dark ring at the edge.
    polygonOffset: true, polygonOffsetFactor: terrain.polygonOffset ? terrain.polygonOffsetFactor : 1, polygonOffsetUnits: terrain.polygonOffset ? terrain.polygonOffsetUnits : 1,
  })
  const mesh = new Mesh(buildWaveGrid(angular), material)
  mesh.frustumCulled = false
  mesh.visible = false
  return {
    mesh,
    /** `altitude`: the camera's height above the water. */
    update(altitude: number) {
      mesh.visible = active.value = terrain.uniforms.uWaveReady.value && altitude > 0 && altitude < maxAltitude
    },
    /** Copies the tiles again, after their light was baked anew. */
    relight() { if (field && 'tiles' in map) fillField(field, map.tiles, map.domain) },
    dispose() {
      active.value = false
      field?.dispose()
      mesh.geometry.dispose()
      material.dispose()
    },
  }
}
