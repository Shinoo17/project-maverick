import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three'
import { meadowTile, patternShader, reefTile } from '../../content/maps/bedPattern'
import { hash } from '../../content/maps/terrainNoise'
import { causticSpan } from './caustics'

const size = 256, cells = 9

/** What the shaders of the bed read, in one texture, because the maps have no sampler to spare. Baked once per flight.
 * R: light focused by waves, bright, uneven ridges between Voronoi cells. Two drifting copies in the shader
 * make the network shift like the real thing. G and B: where reefs and meadows grow (content/maps/bedPattern.ts).
 * A: the light that the waves of this moment focus, once caustics.ts draws it. */
export function bedTexture() {
  const data = new Uint8Array(4 * size * size)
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
    const k = y * size + x
    data.set([Math.min(255, 255 * (.12 * first + .3 * wall + .7 * wall ** 5)), reefTile[k], meadowTile[k], 0], 4 * k)
  }
  const texture = new DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = texture.needsUpdate = true
  return texture
}

/** The bare bed in daylight and the light the waves throw on it: the same from the sky (`shallows`), from the
 * lens (underwater.ts) and on the bed's own mesh (seabed.ts). */
export const bedShader = /* glsl */ `
uniform sampler2D uCaustics;
/** Share of the live network of light in the picture; the rest is the baked one. */
uniform float uLiveNet;
/** Corals are out: 0 until the aircraft lies in the water. */
uniform float uReef;
vec2 bedTile(vec2 uv, float lod) { return textureLod(uCaustics,uv,lod).gb; }
${patternShader}
// Light gathered or lost at a point, against an even 0: about -.5 between the lines, to 3 on them.
float causticNet(vec2 q, float metres, float fw) {
  // The sun is a disc, not a point: the lines soften on their way down.
  float soft = max(fw,.011*metres), net = 0.;
  if(uLiveNet < 1.) {
    vec2 flow = vec2(.33,.19)*uWaveTime;
    float lod = max(0.,log2(soft*256./17.));
    net = 3.6*min(textureLod(uCaustics,(q+flow)/17.,lod).r,textureLod(uCaustics,(q.yx*1.13-flow)/17.+.37,lod).r)-.52;
  }
  if(uLiveNet > 0.) {
    float lod = max(0.,log2(soft*256./${causticSpan.toFixed(1)}));
    mat2 turn = mat2(.8,.6,-.6,.8);
    float live = .55*textureLod(uCaustics,q/${causticSpan.toFixed(1)},lod+.3).a+.45*textureLod(uCaustics,turn*q/${(causticSpan * 1.63).toFixed(2)}+.37,lod+.3).a;
    net = mix(net,1.05*(live-1.),uLiveNet);
  }
  return net;
}
// 'steep': 0 on level ground, 1 on a wall. 'coral': 1 in the sea, 0 in lakes and rivers.
vec3 bedColor(vec2 p, float metres, float steep, float fw, float coral, vec3 sand, vec3 weed) {
  float lod = max(0.,log2(fw));
  vec2 grown = bedPattern(p,lod);
  vec2 mid = bedTile(p.yx/37.+.13,max(0.,lod+2.8)), small = bedTile(p/7.3+.61,max(0.,lod+5.1));
  // Until then the sea bed is pale sand, with no more than a hint of its meadows.
  float reef = uReef*coral*grown.x*coralDepth(metres), meadow = grown.y*weedDepth(metres)*(1.-.8*reef)*mix(1.,mix(.3,1.,uReef),coral);
  vec3 c = sand*(.80+.30*mid.x+.18*(small.x-.5));
  // Rubble lies in the hollows and on every slope.
  float rubble = smoothstep(.62,.86,.35*mid.y+.6*small.y+.9*steep)*mix(.35,1.,smoothstep(1.,4.,metres));
  c = mix(c,sand*vec3(.60,.59,.56)*(.6+.8*small.y),.75*rubble);
  c = mix(c,weed*(.55+.9*mid.x+.35*(small.y-.5)),.86*meadow*smoothstep(.28,.55,.55*small.x+.45*mid.y+.2*meadow));
  // Crust of a reef: brown and ochre, with patches of pink algae and pale sand between the heads.
  vec3 crust = mix(vec3(.20,.155,.10),vec3(.36,.27,.15),small.x);
  crust = mix(crust,vec3(.40,.20,.25),.6*smoothstep(.56,.72,mid.y));
  crust = mix(crust,vec3(.21,.27,.13),.6*smoothstep(.58,.74,mid.x));
  return mix(c,crust*(.62+.62*small.y),reef*smoothstep(.22,.42,.5*small.x+.5*mid.y+.25*reef));
}
`

// The seabed through clear water, painted on the surface at the point where the refracted view ray
// lands. Depth follows the shelf profile of game/flight/seabed.ts without its relief. Red goes first,
// then green (Beer-Lambert), so sand turns turquoise and then blue on its way down.
export const shallowsShader = /* glsl */ `
${bedShader}
float bedDepth(float depth) {
  #ifdef CRIMSON
    // The shoreline blend also samples dry cliffs, where a negative depth would overflow exp().
    return max(0.,depth)/9.;
  #elif defined(ALPS)
    // The map holds the real depth of its water.
    return lakeMetres;
  #else
    return 19.*sqrt(clamp(depth/1200.,0.,1.));
  #endif
}
// What the water lets through on 'path' metres to the eye, under 'metres' of it.
vec3 seenThrough(float path, float metres, float murk) {
  return exp(-(path+.75*metres)*mix(vec3(.215,.062,.047),vec3(.25,.125,.115),murk));
}
vec3 shallows(vec3 body, vec2 p, float fw, float metres, float murk, vec3 V, vec2 tilt, vec3 cloud) {
  if(metres > 28.) return body;
  // Waves finer than a pixel would only scatter the lookup into grain.
  vec2 bend = .5*tilt*(1.-smoothstep(.08,.4,fw));
  vec3 ray = refract(-V,normalize(vec3(bend.x,1.,bend.y)),.752);
  float path = metres/max(.5,-ray.y);
  vec3 clear = seenThrough(path,metres,murk)*(1.-smoothstep(17.,28.,metres));
  // Nearby the real bed shows through instead.
  if(uHullView.x > 0.) clear *= smoothstep(uBelow.x,uBelow.y,vDepth);
  if(clear.b < .008) return body;
  vec2 q = p + ray.xz*path;
  #ifdef CRIMSON
    float coral = 0.;
  #else
    float coral = openWater(p);
  #endif
  vec3 bed = bedColor(q,metres,0.,fw,coral,SHALLOW_SAND,SHALLOW_WEED);
  #ifndef LOW_DETAIL
    // Sand ribs, which fade before they can shimmer. The net of sunlight belongs to the view from close by (transmission.ts).
    bed *= 1.+.08*sin(dot(q,vec2(1.7,3.9))+9.*bedTile(q/37.,2.).x)*(1.-smoothstep(.05,.2,fw));
  #endif
  return mix(body,bed*cloud,clear);
}
`
