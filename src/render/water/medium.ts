import { MathUtils, Vector3, type IUniform } from 'three'
import { openSea } from '../../game/flight/seabed'
import { SUN_POSITION } from '../weather/sun'
import type { WaterMap } from '../../game/flight/water'
import { oceanSize } from './OceanSim'

/** Towards the sun, below the surface. Refraction pulls it closer to the zenith. One flight at a time
 * looks through the water, so the passes share this vector; `sinkSun` keeps it on the time of day. */
export const sunBelow = new Vector3()
export function sinkSun(sun: Vector3) {
  const x = sun.x / 1.333, z = sun.z / 1.333
  sunBelow.set(x, Math.sqrt(1 - x * x - z * z), z)
}
sinkSun(new Vector3(...SUN_POSITION).normalize())

const waters = {
  // Colour scattered back by the water, loss per metre along a view ray, loss of daylight per metre of depth.
  sea: { body: [.004, .088, .165], extinction: [.074, .027, .021], daylight: [.056, .020, .014] },
  // The grey-green open sea off the Saltwind coast.
  coast: { body: [.007, .084, .128], extinction: [.098, .038, .035], daylight: [.088, .030, .026] },
  lake: { body: [.014, .082, .092], extinction: [.115, .050, .055], daylight: [.105, .038, .043] },
  river: { body: [.040, .150, .135], extinction: [.125, .068, .078], daylight: [.110, .046, .056] },
} as const

/** What the water of this flight looks like from inside. Everything in the underwater view shares
 * it: hull, bed, rocks, open water and bubbles, so nothing ends at a visible edge. */
export function mediumUniforms() {
  return {
    uBody: { value: new Vector3() }, uExtinction: { value: new Vector3() }, uDaylight: { value: new Vector3() },
    uSunBelow: { value: sunBelow },
    /** Share of the long swell, as in basin.ts. */
    uSwell: { value: 1 },
    /** 1 in the sea: reefs and pale sand. 0 in lakes and rivers. */
    uSea: { value: 1 },
    /** Metres from the surface to the bed under the eye, for its reflection in the surface. */
    uBedBelow: { value: 40 },
  }
}
export function setMedium(u: ReturnType<typeof mediumUniforms>, map: WaterMap, at: { x: number; z: number }) {
  const open = openSea(map, at.x, at.z)
  const water = open ? map.island ? waters.sea : waters.coast : map.crimson || map.falls ? waters.river : waters.lake
  u.uBody.value.fromArray(water.body)
  u.uExtinction.value.fromArray(water.extinction)
  u.uDaylight.value.fromArray(water.daylight)
  u.uSwell.value = open ? 1 : .28
  u.uSea.value = open ? 1 : 0
}

/** Brightness of the sky and the sun over the water, from the weather. */
export function daylight(weather: Record<string, IUniform>) {
  const light = weather.uLight.value as number, sun = weather.uSunlight.value as number
  const day = weather.uDay.value as number
  return { sky: day * light ** .42 * MathUtils.lerp(.78, 1, sun) + .5 * (weather.uFlash.value as number), sun: day * sun * light }
}

export const mediumShader = /* glsl */ `
uniform vec3 uBody, uExtinction, uDaylight, uSunBelow;
uniform float uSea, uLight, uSunlight, uFlash, uCover, uDay;
// Eyes and cameras open up in the dark, so a storm keeps more light down here than its share.
float skyLevel() { return uDay*pow(uLight,.42)*mix(.78,1.,uSunlight) + .5*uFlash; }
vec3 bodyColor() {
  // A closed cloud deck takes the colour out of the water, as it does from above.
  float grey = dot(uBody,vec3(.25,.5,.25));
  return mix(uBody,grey*vec3(.55,1.,1.09),.6*uCover*uCover)*skyLevel();
}
// Daylight scattered towards the eye over 'range' metres along a ray. The light fades with
// depth, so the integral brightens rays that climb and darkens rays that dive.
vec3 scattered(float depth, vec3 dir, float range) {
  vec3 k = uExtinction - uDaylight*dir.y;
  k = mix(k,vec3(.0005),lessThan(abs(k),vec3(.0005)));
  // Water throws sunlight mostly forwards, so it glows towards the sun and dims away from it.
  float mu = max(0.,dot(dir,uSunBelow));
  float glow = mu*mu; glow *= glow;
  float phase = mix(1.,.68+1.15*glow+.6*glow*glow*glow,.85*uSunlight);
  return bodyColor()*phase*exp(-uDaylight*depth)*uExtinction*(1.-exp(-k*range))/k;
}
`

/** Height of the sea against the lens, in metres. Two short waves lap over the glass and a finer
 * ripple breaks the line. The same sum runs in lapping() below, so the passes agree on the split. */
export function lapLevel(x: number, z: number, clock: number, size: number) {
  return size * (.7 * Math.sin(1.1 * x + .6 * z + 2.9 * clock) + .3 * Math.sin(-2.9 * x + 1.9 * z - 4.7 * clock))
}
export const lapShader = /* glsl */ `
uniform float uLap;
float lapping(vec2 q, float t) {
  return uLap*(.7*sin(dot(q,vec2(1.1,.6))+2.9*t)+.3*sin(dot(q,vec2(-2.9,1.9))-4.7*t))
    + min(1.,uLap*20.)*(.006*sin(dot(q,vec2(11.,6.))+2.4*t)+.003*sin(dot(q,vec2(-17.,24.))-3.1*t)
    +.0015*sin(dot(q,vec2(42.,-31.))+4.*t));
}
`

/** The surface from below: the sky squeezed into Snell's window, and the deep mirrored outside it. */
export const undersideShader = /* glsl */ `
uniform bool uWaveReady;
uniform float uWaveTime, uWaveHeight, uSwell, uBedBelow;
uniform vec3 uWaveLength, uHaze, zenith, uSun;
uniform sampler2D uSlope0, uSlope1, uSlope2;
uniform vec4 uSplash;
vec2 undersideSlope(vec2 p, float footprint) {
  if(uWaveReady) {
    vec3 lod = max(vec3(0.),log2(footprint*${oceanSize.toFixed(1)}/uWaveLength));
    return textureLod(uSlope0,p/uWaveLength.x,lod.x).xy*uSwell + textureLod(uSlope1,p/uWaveLength.y,lod.y).xy
      + textureLod(uSlope2,p/uWaveLength.z,lod.z).xy;
  }
  // Without the wave simulation, a few crossing ripples keep the window alive.
  float fine = 1.-smoothstep(.3,2.5,footprint);
  vec2 s = .05*vec2(.6,.8)*cos(dot(p,vec2(.6,.8))*.55+1.1*uWaveTime) + .05*vec2(-.9,.43)*cos(dot(p,vec2(-.9,.43))*.83-1.4*uWaveTime);
  s += fine*(.055*vec2(.97,-.26)*cos(dot(p,vec2(.97,-.26))*2.1+2.3*uWaveTime+s.x*30.)+.05*vec2(.17,.98)*cos(dot(p,vec2(.17,.98))*3.4-2.9*uWaveTime+s.y*30.));
  return s;
}
vec3 skyAbove(vec3 T, float rough) {
  float e = max(T.y,0.);
  vec3 sky = mix(uHaze,zenith,1.-exp(-e*4.6));
  sky = mix(sky,vec3(.52,.6,.68)*(.3+.7*uLight)*uDay,.55*uCover);
  float mu = max(0.,dot(T,uSun));
  return sky + uDay*uSunlight*vec3(1.,.93,.78)*(5.*pow(mu,mix(900.,120.,rough))+.5*pow(mu,14.));
}
vec3 underside(vec3 eye, vec3 dir, float range, float pixel) {
  vec2 p = eye.xz + dir.xz*range;
  float footprint = range*pixel/max(.06,dir.y);
  // Exaggerated, so that even calm water breaks the mirror into moving windows.
  vec2 slope = (1.4+.36/(uWaveHeight+.15))*undersideSlope(p,footprint);
  // Rings run out from the splash.
  vec2 away = p-uSplash.xy;
  float r = length(away), wave = r-2.6*uSplash.z;
  slope += away/max(.5,r)*.3*sin(1.9*wave)*exp(-.05*wave*wave-.45*uSplash.z);
  float rough = smoothstep(.02,3.,footprint);
  vec3 n = normalize(vec3(-slope.x,1.,-slope.y));
  float c = clamp(dot(dir,n),0.,1.);
  float s2 = 1.777*(1.-c*c);
  vec3 mirror = reflect(dir,n);
  mirror.y = min(mirror.y,-.02);
  // The mirror shows the bed again, pale over a sandy shallow, and the open deep where there is none.
  float down = min(150.,uBedBelow/-mirror.y);
  vec3 floor_ = mix(vec3(.30,.27,.19),vec3(.42,.39,.28),uSea)*(skyLevel()*.3+uDay*uSunlight*uLight*.3)*exp(-uDaylight*uBedBelow-uExtinction*down);
  vec3 deep = scattered(0.,mirror,down) + floor_;
  float ct = sqrt(max(0.,1.-s2));
  vec3 T = 1.333*dir + (ct-1.333*c)*n;
  T.y = max(T.y,.01);
  float f = .02+.98*pow(1.-ct,5.);
  f = mix(f,1.,smoothstep(.90-.35*rough,1.+.1*rough,s2));
  vec3 color = mix(skyAbove(normalize(T),rough)*vec3(.72,.93,1.),deep*1.15,f);
  // Froth over the entry point shades the window and glows from the light it scatters.
  float torn = .5+.25*sin(p.x*1.7+2.*sin(p.y*.9+uSplash.z))+.25*sin(p.y*2.3+2.*sin(p.x*1.3-uSplash.z));
  float froth = uSplash.w*(1.-smoothstep(.35,1.,r/(5.+3.4*sqrt(uSplash.z+.01))+.45*(torn-.5)));
  return mix(color,vec3(.55,.78,.82)*skyLevel(),froth*(.45+.5*torn));
}
`
