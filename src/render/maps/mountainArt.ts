/*
The rock and the snow of the high mountains of Alpine Island: two tiling
pictures from the island's generator (scripts/alpine-island/tex.py) and the shader code that lays them
on a slope. The formulas are the map author's (example/alpine-island/island.js), unchanged.

`uSnow`, the height of the snow line, is one shared uniform of the flight's weather: see
FlightWeather.snowLine and `MapDefinition.snow`.
*/
import { NoColorSpace, RepeatWrapping, TextureLoader, type Texture } from 'three'

export interface MountainArt {
  /** R, G: slope of the faceted rock; B: its height. */
  rock: Texture
  /** R, G: slope of soft ground; B: even noise. */
  ground: Texture
}

/** A picture used as data. `tiling` ones repeat. */
export async function loadDataTexture(name: string, tiling: boolean) {
  const texture = await new TextureLoader().loadAsync(`${import.meta.env.BASE_URL}alpine-island/${name}`)
  texture.colorSpace = NoColorSpace; texture.flipY = false; texture.anisotropy = 8
  if (tiling) texture.wrapS = texture.wrapT = RepeatWrapping
  return texture
}

let art: Promise<MountainArt> | null = null
/** Loaded once and kept. */
export function loadMountainArt() {
  art ??= Promise.all([loadDataTexture('rock.webp', true), loadDataTexture('ground.webp', true)])
    .then(([rock, ground]) => ({ rock, ground })).catch(error => { art = null; throw error })
  return art
}

/** Where the snow lies, from the snow line. Needs no texture, so the water's mirror uses it too. */
export const snowShader = /* glsl */`
uniform float uSnow;
/* Metres above the snow line. The line wanders with two noises (0-1), reaches down the gullies and
   lies lower on the shaded north side. southward: the z of the slope's normal. */
float snowRise(float y,float broad,float mid,float gully,float southward){ return y-uSnow+(broad-.5)*620.+(mid-.5)*330.+gully*620.-southward*230.-150.; }
/* Share of snow, 0-1. Steep faces drop it, the more so near the line; it catches on ledges (about -1 to 1). */
float snowCover(float rise,float ledge,float steep,float gully){ float hold=1.12+clamp(rise/1300.,0.,1.)*1.05;
  return smoothstep(-60.,190.,rise+ledge*260.)*(1.-smoothstep(hold-.18,hold+.14,steep-ledge*.55-gully*.35)); }
`

/** `ROCK` 1-3: how many scales of facets are drawn. */
export const mountainShader = /* glsl */`
uniform sampler2D tRock,tGround;
vec3 rockTex(vec3 p,vec3 w,float s,out vec3 pert){
  vec3 a=texture(tRock,p.zy*vec2(1.,-1.)/s).rgb, b=texture(tRock,p.xy*vec2(1.,-1.)/s+.37).rgb;
  vec2 na=a.xy*2.-1., nb=b.xy*2.-1.; pert=vec3(0.,-na.y,na.x)*w.x+vec3(nb.x,-nb.y,0.)*w.z; return vec3(a.b*w.x+b.b*w.z); }
/* Faceted rock at a point: how each scale tilts the slope, the height of each, and all of them together. */
struct Crag { vec3 p1,p2,p3; float r1,r2,r3,rh; };
Crag cragAt(vec3 at,vec3 n,float dist){
  Crag c; vec3 w=abs(n); w=pow(w,vec3(3.)); w.y=0.; w/=(w.x+w.z+1e-4); c.p2=c.p3=vec3(0.); c.r2=c.r3=.5;
  c.r1=rockTex(at,w,1250.,c.p1).x;
  #if ROCK>1
    c.r2=rockTex(at+91.,w,330.,c.p2).x;
  #endif
  #if ROCK>2
    float near=1.-smoothstep(900.,3200.,dist); if(near>0.){ c.r3=mix(.5,rockTex(at+37.,w,62.,c.p3).x,near); c.p3*=near; }
  #endif
  c.rh=c.r1*.45+c.r2*.35+c.r3*.2; return c; }
/* Tilted beds of grey and warm limestone. m1, m2: broad and middle noise. */
vec3 cragColour(Crag c,vec3 at,float m1,float m2,float gully,float bare){
  float bed=at.y+(m1-.5)*260.+at.x*.10; float strata=sin(bed*.060+c.r1*3.)*.5+.5, strata2=sin(bed*.017+m2*3.)*.5+.5;
  vec3 rock=mix(vec3(.185,.186,.190),vec3(.345,.340,.330),strata*.45+strata2*.35+(m2-.5)*.5);
  rock=mix(rock,vec3(.285,.245,.195),smoothstep(.55,.8,m1)*.40);
  return rock*(.55+.9*c.rh)*mix(1.,.68,smoothstep(.45,.75,gully)*bare); }
vec3 cragNormal(Crag c,vec3 n,float strength){ return normalize(n+(c.p1*.80+c.p2*.80+c.p3*.55)*strength); }
float cragLedge(Crag c,vec3 cragged,vec3 n){ return (cragged.y-n.y)*2.6+(c.rh-.5)*.9; }
/* Snow: its colour, and the smooth surface it makes over the facets. grain: fine noise; soft: slopes of the ground picture. */
vec3 snowColour(float grain){ return vec3(.80,.84,.90)*(.93+.1*grain); }
vec3 snowNormal(Crag c,vec3 n,vec2 soft){ return normalize(n+(c.p1*.22+c.p2*.16)+vec3(soft.x,0.,soft.y)*.10); }
`
