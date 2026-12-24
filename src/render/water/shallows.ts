import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping } from 'three'
import { hash } from '../../content/maps/terrainNoise'

const size = 256, cells = 9

/** One tile of light focused by waves: bright, uneven ridges between Voronoi cells. Baked once
 * per flight. Two drifting copies in the shader make the network shift like the real thing. */
export function causticTexture() {
  const data = new Uint8Array(size * size)
  const points: number[] = []
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    points.push(i + .12 + .76 * hash(i + 31, j + 7), j + .12 + .76 * hash(i + 5, j + 53))
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    // Bend the cell walls with waves that repeat with the tile.
    const a = x / size * 2 * Math.PI, b = y / size * 2 * Math.PI
    const u = x / size * cells + .22 * Math.sin(2 * b + 1.3 * Math.sin(a)) + .09 * Math.sin(5 * b + 2 * a)
    const v = y / size * cells + .22 * Math.sin(2 * a + 1.7 * Math.cos(b)) + .09 * Math.sin(5 * a - 3 * b)
    const cu = Math.floor(u), cv = Math.floor(v)
    let first = 9, second = 9
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const wi = (cu + i + 2 * cells) % cells, wj = (cv + j + 2 * cells) % cells
      const k = 2 * (wj * cells + wi)
      const d = Math.hypot(cu + i + points[k] - wi - u, cv + j + points[k + 1] - wj - v)
      if (d < first) { second = first; first = d } else if (d < second) second = d
    }
    const wall = Math.max(0, 1 - (second - first) * 1.55)
    data[y * size + x] = Math.min(255, 255 * (.12 * first + .3 * wall + .7 * wall ** 5))
  }
  const texture = new DataTexture(data, size, size, RedFormat)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = texture.needsUpdate = true
  return texture
}

// The seabed through clear shallow water, painted on the surface at the point where the refracted
// view ray lands. Depth follows the shelf profile of game/flight/seabed.ts without its relief.
export const shallowsShader = /* glsl */ `
uniform sampler2D uCaustics;
float bedDepth(float depth) {
  #ifdef CRIMSON
    // The shoreline blend also samples dry cliffs, where a negative depth would overflow exp().
    return max(0.,depth)/9.;
  #elif defined(TROPICAL)
    return 19.*sqrt(clamp(vZone.y,0.,1.));
  #elif defined(ALPS)
    // The map holds the real depth of its lakes.
    return lakeMetres;
  #else
    return 19.*sqrt(clamp(depth/1200.,0.,1.));
  #endif
}
vec3 shallows(vec3 body, vec2 p, float fw, float metres, float murk, vec3 V, vec2 tilt, float cloud) {
  if(metres > 13.) return body;
  vec3 ray = refract(-V,normalize(vec3(tilt.x*.5,1.,tilt.y*.5)),.752);
  float path = metres/max(.5,-ray.y);
  float clarity = exp(-(.17+.12*murk)*path)*(1.-smoothstep(9.,13.,metres));
  // During the sinking shot the real seabed shows through nearby.
  if(uHullView.x > 0.) clarity *= smoothstep(34.,62.,vDepth);
  if(clarity < .01) return body;
  vec2 q = p + ray.xz*path;
  float lod = max(0.,log2(fw*256.));
  vec4 broad = textureLod(uSurface,q/190.,max(0.,lod-log2(190.)));
  vec4 close = textureLod(uSurface,q.yx/37.,max(0.,lod-log2(37.)));
  float meadow = smoothstep(.53,.66,.68*broad.b+.32*close.b)*smoothstep(1.2,3.2,metres);
  vec3 sand = SHALLOW_SAND*(.72+.56*close.b);
  vec3 bed = mix(sand,SHALLOW_WEED*(.45+1.1*close.b),.85*meadow);
  #ifndef LOW_DETAIL
    // Sand ribs, then sunlight focused by the ripples. Both fade before they can shimmer.
    float ribs = sin(dot(q,vec2(1.7,3.9))+9.*close.b)*(1.-smoothstep(.12,.5,fw));
    bed *= 1.+.09*ribs*(1.-meadow);
    float cl = lod-log2(19.);
    vec2 flow = vec2(.31,.17)*uWaveTime;
    float focus = min(textureLod(uCaustics,(q+flow)/19.,max(0.,cl)).r,
                      textureLod(uCaustics,(q.yx*1.13-flow)/19.+.37,max(0.,cl)).r);
    float lit = uSunlight*smoothstep(.15,1.4,metres)*(1.-.5*smoothstep(4.,12.,metres))*(1.-smoothstep(1.,4.,fw));
    bed *= 1.+lit*(4.2*focus-.62);
  #endif
  bed *= exp(-(path+metres)*vec3(.21,.052,.045))*cloud;
  return mix(body,bed,clarity);
}
`
