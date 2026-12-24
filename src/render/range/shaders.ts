import { waveShader } from '../water/waves'
import { transmissionShader } from '../water/transmission'
import { rippleShader } from '../water/ripples'
import { reflectionShader } from '../water/reflection'
import { shallowsShader } from '../water/shallows'
/*
The dome is drawn behind everything without touching depth, so sky pixels keep depth 1 and
scene.background stays a Color — the condensation composite relies on both. It therefore
bypasses the renderer's tone mapping and applies the same ACES curve itself: the colour it
writes is identical whether it lands on screen directly or passes through the vapor target.
*/
export const skyVertex = /* glsl */ `
varying vec3 vWorld;
void main() {
  vWorld = position;
  gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.)).xyww;
}
`

/** The composite's ACES curve, for a sky that bypasses it. */
export const rangeAces = /* glsl */ `
vec3 rangeAces(vec3 color) {
  const mat3 inputMat = mat3(vec3(.59719, .07600, .02840), vec3(.35458, .90834, .13383), vec3(.04823, .01566, .83777));
  const mat3 outputMat = mat3(vec3(1.60475, -.10208, -.00327), vec3(-.53108, 1.10813, -.07276), vec3(-.07367, -.00605, 1.07602));
  color = inputMat * (color / .6);
  vec3 a = color * (color + .0245786) - .000090537, b = color * (.983729 * color + .4329510) + .238081;
  return clamp(outputMat * (a / b), 0., 1.);
}
`

export const skyFragment = /* glsl */ `
uniform bool uLinearSky;
uniform vec3 zenith, uHaze, sunColor, sunDirection;
uniform vec2 uCloudDrift;
uniform float uCover, uSunlight, uFlash, uLight;
varying vec3 vWorld;
uniform sampler2D uSurface;
${rangeAces}// Two projected cloud layers, with windward highlights and a cooler base.
// Fade near the sheet and horizon, where the planar approximation breaks down.
vec4 clouds(vec3 dir) {
  float h = mix(3200. - cameraPosition.y, max(1200., 2600. - cameraPosition.y), uCover);
  if (dir.y < .025 || h < 1.) return vec4(0.);
  vec2 p = (cameraPosition.xz + h * dir.xz / dir.y) / 16500.;
  p += uCloudDrift;
  vec4 billow = texture2D(uSurface,p);
  float wisps = texture2D(uSurface,p.yx*3.31).b;
  float density = billow.b + .26*(wisps-.5);
  float light = smoothstep(-.22,.23,density-texture2D(uSurface,p+vec2(.003,.012)).b);
  float alpha = smoothstep(.505-.41*uCover,.67-.34*uCover,density);
  alpha = mix(alpha, 1., .78*uCover*uCover) * smoothstep(.025,mix(.34,.12,uCover),dir.y)*smoothstep(0.,750.,h);
  vec3 color = mix(vec3(.39,.49,.61),vec3(1.9,1.93,1.98),light);
  float billows = texture2D(uSurface,p*.39+vec2(.17,.2)).b;
  vec3 deck = mix(vec3(.09,.12,.17), vec3(.71,.8,.89), .21*light+.22*density+.57*billows);
  color = mix(color,deck,uCover) * uLight + vec3(.29,.34,.45)*uFlash;
  return vec4(color,alpha);
}
void main() {
  vec3 dir = normalize(vWorld);
  float e = max(dir.y,0.);
  float mu = max(dot(dir, sunDirection), 0.);
  vec3 sky = mix(uHaze, zenith, 1.-exp(-e*4.6));
  sky = mix(sky,uHaze,pow(mu,4.)*.23*uSunlight);
  vec4 cumulus = clouds(dir);
  sky = mix(sky, cumulus.rgb, cumulus.a);
  sky += sunColor * uSunlight * (pow(mu, 700.) * 1.4 + pow(mu, 60.) * .16 + smoothstep(.99985, .99993, mu) * 12.) * (1. - cumulus.a * .9);
  // In a downpour, fade the base of the cloud sheet into the same fog as distant ridges.
  float veil = uCover * uCover * (1. - smoothstep(.09,.41,e));
  sky = mix(sky,uHaze,veil);
  gl_FragColor = vec4(uLinearSky ? sky : rangeAces(sky), 1.);
  #include <colorspace_fragment>
}
`

export const groundVertex = /* glsl */ `
#ifdef TROPICAL
attribute float exposure;
varying float vExposure;
#endif
attribute vec4 zone;
attribute vec2 slope;
varying vec3 vWorld;
varying vec4 vZone;
varying vec2 vSlope;
varying float vDepth;
void main() {
  vWorld = position;
  vZone = zone;
#ifdef TROPICAL
  vExposure = exposure;
#endif
  vSlope = slope;
  vec4 eye = viewMatrix * vec4(position, 1.);
  vDepth = -eye.z;
  gl_Position = projectionMatrix * eye;
}
`

export const surfaceWater = /* glsl */ `
${rippleShader}
${transmissionShader}
${waveShader}
${reflectionShader}
#ifdef TROPICAL
  #define SHALLOW_SAND vec3(.93,.88,.69)
  #define SHALLOW_WEED vec3(.10,.21,.13)
#else
  // Inland and northern water: darker silt and stones.
  #define SHALLOW_SAND vec3(.50,.47,.35)
  #define SHALLOW_WEED vec3(.10,.15,.08)
#endif
${shallowsShader}
vec3 water(vec2 p, float fw, float depth, float grain, float cloud) {
  #if defined(CRIMSON) && !defined(WAVE_GRID)
    // The canyon mesh carries the bed in vWorld.y but is drawn at sea level. Look at the drawn surface.
    vec3 V = normalize(cameraPosition - vec3(vWorld.x,vElevation,vWorld.z));
  #else
    vec3 V = normalize(cameraPosition - vWorld);
  #endif
  vec2 drift = -uWind.xy * uWaveTime;
  float gust = gustAt(p,fw);
  float lod = max(0.,log2(fw*1.3));
  vec2 swell = textureLod(uSurface,(p+drift*2.)/318.,lod).rg-.5;
  vec2 crossWave = textureLod(uSurface,(p.yx-drift.yx)/136.,lod+1.).gr-.5;
  vec2 tilt = swell*.12 + crossWave*.17;
  #ifndef LOW_DETAIL
    tilt += (textureLod(uSurface,(p+drift*.57)/33.,lod+2.6).rg-.5)*.30;
  #endif
  float waveHeight, roughness;
  float whitecaps = oceanWaves(p,fw,depth,V,gust,tilt,waveHeight,roughness);
  // At lens height a few centimetres of surface can cover most of the
  // screen. Resolve the small ripples there instead of stretching the swell.
  if(uHullView.x>0. && vDepth<4.){
    vec2 ripple=textureLod(uSurface,(p+drift*.13)/5.,2.).rg-.5;
    tilt+=ripple*.26*(1.-smoothstep(.5,4.,vDepth));
  }
  #ifndef LOW_DETAIL
    tilt += rainRings(p,fw);
  #endif
  // Fine ripples under a gust, and splashes, are too small to draw. They only dull the mirror.
  roughness = sqrt(roughness*roughness + (.0004*uWind.z+.004*uRain)*(.25+1.5*gust));
  float wash = wakeSlope(p,fw,swell+crossWave,tilt);
  vec3 N = normalize(vec3(tilt.x,1.,tilt.y));
  vec3 R = reflect(-V,N);
  float facing = clamp(dot(V,N),0.,1.);
  float fresnel = .035 + (.90-.7*sqrt(roughness))*pow(1.-facing,5.);
  vec3 sky = reflectedSky(p,R,lod,roughness);
  #ifdef TROPICAL
  float shoal = vZone.y;
  float coral = textureLod(uSurface,p/725.,lod).b + .26*(grain-.5);
  float reef = smoothstep(.47,.72,coral)*smoothstep(.015,.09,shoal)*(1.-smoothstep(.27,.53,shoal));
  vec3 sand = mix(vec3(.45,.84,.65),vec3(.025,.52,.49),smoothstep(.0,.10,shoal));
  vec3 lagoon = mix(sand,vec3(.004,.24,.29),smoothstep(.09,.46,shoal));
  vec3 body = mix(lagoon,vec3(.004,.059,.15),smoothstep(.24,.98,shoal+.12*(grain-.5)));
  body = mix(body,vec3(.012,.156,.127),.73*reef);
  #else
  float optical = max(0.,depth*(.9+.42*grain)) / (.72+.28*facing);
  vec3 lagoon = mix(vec3(.17,.47,.38),vec3(.016,.244,.225),smoothstep(0.,145.,optical));
  vec3 deep = mix(vec3(.009,.122,.161),vec3(.006,.053,.105),smoothstep(340.,1750.,optical));
  vec3 body = mix(lagoon,deep,smoothstep(80.,590.,optical));
  #endif
  float murk = 0.;
  #if !defined(TROPICAL) && !defined(CRIMSON)
    // Silt greys the lakes and rivers. Keep them bluer than the green of the HUD.
    murk = 1.-openWater(p);
    body = mix(body,dot(body,vec3(.2,.6,.2))*vec3(.36,.92,1.02),.42*murk);
  #endif
  body *= (.83+.3*grain+tilt.x*.84) * cloud * (1.09-.18*gust);
  body = shallows(body,p,fw,bedDepth(depth),murk,V,tilt,cloud);
  body += vec3(.005,.038,.045)*max(0.,waveHeight)*cloud;
  body = weatheredWater(body);
  float glint = max(0.,dot(R,uSun));
  // Waves too small to resolve spread the sun into a wider, dimmer path. A facet's slope
  // variance s2 turns the mirrored ray twice as far, which adds 2*s2 to the lobe's 1/n.
  float s2 = 2.*roughness*roughness;
  vec2 lobe = 1./(vec2(1./650.,1./48.)+s2);
  vec3 spec = uSunlight * vec3(1.,.94,.78) * (pow(glint,lobe.x)*3.9*lobe.x/650.+pow(glint,lobe.y)*.17*lobe.y/48.);
  // Aerated water scatters light, breaking up the mirror under the exhaust.
  body = mix(body,vec3(.19,.51,.54),wash*(.26+.3*grain));
  fresnel *= 1.-.42*wash;
  spec *= 1.+.65*wash;
  float pulse = sin(depth*.61+grain*6.-uWaveTime*1.7);
  float lace = rangeFill(depth-3.5-2.*pulse,fw+1.3) * (.41+.53*grain);
  #ifdef TROPICAL
  float breakers = sin(.22*depth + 5.*grain - 1.4*uWaveTime);
  lace += smoothstep(.70,1.,breakers)*(1.-smoothstep(5.,35.,depth))*.44*grain;
  #endif
  vec3 surface = throughWater(mix(body,sky,fresnel) + spec*cloud,tilt,facing,wash);
  return mix(surface,vec3(.84,.94,.92),max(lace,.83*whitecaps));
}
`

// Water and land share one opaque pass, including the shoreline blend.
export const groundFragment = /* glsl */ `
varying vec3 vWorld;
#ifdef WAVE_GRID
vec4 vZone;
#else
varying vec4 vZone;
varying vec2 vSlope;
#endif
varying float vDepth;
uniform sampler2D uSurface;
uniform float uSeconds, uDensity, uLight, uSunlight;
uniform vec3 uHaze, uSun;
uniform vec4 uSolar, uPortals;
uniform vec4 uBridges[BRIDGES], uStacks[STACKS];
float rangeFill(float d, float fw) { return 1. - smoothstep(-fw, fw, d); }
float rangeBox(vec2 p, vec2 c, vec2 h) { vec2 d = abs(p - c) - h; return max(d.x, d.y); }
vec3 rangeSrgb(vec3 c) { return c * c; }

vec3 airfield(vec2 p, float fw, vec3 color, float grain) {
  vec2 runway = vec2(600., 0.);
  // Short grass, taxiway and service road.
  float verge = rangeBox(p,runway,vec2(828.,236.));
  color = mix(color,vec3(.126,.169,.061) * (.89 + .2 * grain),rangeFill(verge,18.+fw)*.78);
  float road = abs(p.y - 228.) - 4.;
  color = mix(color,vec3(.18,.165,.14),rangeFill(road,fw));
  // Airfield: apron, taxiways, shoulder, runway and markings.
  float concrete = min(min(rangeBox(p, vec2(550., 112.), vec2(320., 45.)), rangeBox(p, vec2(350., 55.), vec2(10., 25.))), rangeBox(p, vec2(750., 55.), vec2(10., 25.)));
  concrete = min(concrete, rangeBox(p, runway, vec2(760., 46.)));
  color = mix(color, rangeSrgb(vec3(.58, .58, .55)), rangeFill(concrete, fw));
  vec3 asphalt = rangeSrgb(vec3(.25, .27, .27)) * (.92 + .12 * grain * (1. - smoothstep(.5, 3., fw)));
  color = mix(color, asphalt, rangeFill(rangeBox(p, runway, vec2(700., 32.5)), fw));
  float marks = rangeBox(p, runway, vec2(697., 30.5));
  marks = max(marks, -rangeBox(p, runway, vec2(695., 28.5)));
  float dash = abs(mod(p.x + 35., 70.) - 35.) - 17.5;
  marks = min(marks, max(max(dash, abs(p.y) - .9), max(-p.x - 17.5, p.x - 1207.5)));
  float keys = max(abs(mod(p.y, 3.6) - 1.8) - .9, abs(p.y) - 26.);
  keys = max(keys, 2.4 - abs(p.y));
  marks = min(marks, max(keys, min(abs(p.x + 75.) - 15., abs(p.x - 1275.) - 15.)));
  float touchdown = max(abs(abs(p.y) - 9.5) - 1.6, min(abs(p.x - 95.) - 15., abs(p.x - 1105.) - 15.));
  marks = min(marks, touchdown);
  color = mix(color, rangeSrgb(vec3(.9, .89, .84)), rangeFill(marks, fw) * (1. - smoothstep(1.5, 6., fw)));

  float centre = min(abs(p.y-111.),min(abs(p.x-350.),abs(p.x-750.)));
  color = mix(color,vec3(.62,.38,.065),rangeFill(centre-.65,fw)*rangeFill(concrete,fw)*step(46.,p.y));
  vec2 shed = p-vec2(375.,172.);
  shed.x -= clamp(floor(shed.x/170.+.5),0.,2.)*170.;
  float shadow = min(rangeBox(shed,vec2(0.),vec2(38.,28.)),length(p-vec2(954.,114.))-9.);
  return color * (1. - .56*rangeFill(shadow,fw+1.8));
}

${surfaceWater}

#ifndef WAVE_GRID
vec3 ground(vec2 p, float fw, float shore, vec4 large, vec4 mid, vec4 fine, float cloud) {
  float base = large.b-.5, fleck = mid.b-.5;
  float grain = .72*fine.b + .28*fine.a;
  float grass = smoothstep(.25,.68,vZone.g + base*.76 + fleck*.42 + (grain-.5)*.27);
  float slope = length(vSlope);
  float height = vWorld.y;
  vec3 sand = mix(vec3(.31,.201,.121),vec3(.49,.401,.274),large.b);
  vec3 meadow = mix(vec3(.057,.104,.046),vec3(.247,.256,.102),mid.b);
  meadow = mix(meadow,vec3(.029,.077,.049),smoothstep(.54,.76,base*.74+fleck*.32+grain)*.72);
  vec3 color = mix(sand,meadow,grass);
  float playa = 1. - smoothstep(700.,2450.,length((p-vec2(1150.,180.))*vec2(.62,1.))+base*630.);
  color = mix(color,vec3(.55,.484,.39),playa*.74);
  float oasis = 1. - smoothstep(150.,570.,shore + base*240.);
  float redRock = smoothstep(2350.,3750.,p.x)*(1.-smoothstep(20500.,21900.,p.x))
    * (1.-smoothstep(250.,710.,abs(p.y-vZone.z)));
  color = mix(color,meadow,oasis*(.9-.70*redRock));
  color = mix(color,mix(vec3(.23,.095,.047),vec3(.47,.265,.142),grain),redRock*.66);
  float wash = 1.-smoothstep(340.,920.,abs(p.y-710.+190.*base));
  color = mix(color,meadow, .72 * wash * (1.-smoothstep(1100.,1800.,abs(p.x-520.))));
  float rock = smoothstep(.38,1.14,slope+fleck*.56+height*.00016);
  color = mix(color, mix(vec3(.065,.063,.059),vec3(.245,.212,.172),.46+base*.52+fleck*.52+(grain-.5)*.54),rock);
  float snow = smoothstep(1050.,1370.,height+240.*base+120.*fleck-230.*slope);
  color = mix(color,vec3(.76,.82,.88),snow);
  // Irrigated fields and connecting tracks at the foot of the wind farm.
  vec2 farm = mat2(.98,-.199,.199,.98)*p;
  vec2 parcel = farm/vec2(412.,268.);
  float plots = smoothstep(1550.,2120.,p.y+base*350.)*(1.-smoothstep(4120.,5450.,p.y));
  plots *= 1.-smoothstep(3400.,6200.,abs(p.x-750.));
  float crop = textureLod(uSurface,(floor(parcel)+.5)/256.,0.).a;
  vec2 edge = abs(fract(parcel)-.5)*vec2(412.,268.);
  vec3 rows = mix(vec3(.065,.121,.045),vec3(.335,.28,.116),crop);
  rows *= .98+.035*sin(farm.x*.72)*(1.-smoothstep(1.,6.,fw));
  rows = mix(rows,vec3(.32,.266,.16),rangeFill(min(206.-edge.x,134.-edge.y)-3.,fw));
  color = mix(color,rows,plots*.84);
  float path = abs(p.x - (960.+192.*sin((p.y-210.)*.002))) - 5.;
  color = mix(color,vec3(.21,.196,.169),rangeFill(path,fw)*step(219.,p.y)*(1.-smoothstep(3400.,3610.,p.y)));
  float bank = 1.-smoothstep(1.,(32.+mid.b*70.)*(1.-.63*redRock),shore);
  color = mix(color,vec3(.64,.559,.414),bank*.96);
  // Patchy gravel and low scrub outline the outer edge of the wet sand.
  float scrub = smoothstep(.49,.66,mid.b*.57+fine.b*.43+.13*base);
  float slopeFoot = smoothstep(40.,130.,shore+36.*fleck);
  color = mix(color,vec3(.046,.094,.047),redRock*scrub*smoothstep(12.,48.,shore)*(1.-slopeFoot)*.81);
  color *= 1.-redRock*slopeFoot*(.24+.23*mid.b);
  color *= (.98+base*.29+fleck*.35+(grain-.5)*.39+(fine.a-.5)*.12);
  float radial = length(p-uSolar.xy);
  if(radial<uSolar.w) {
    // Heliostat shadows, from the layout in range/Landmarks.tsx: rings 23 m apart, about 16 m
    // spacing along each ring, odd rings staggered half a step. Each falls ~3 m from its mirror, away from SUN_POSITION.
    vec2 q = p-uSolar.xy+vec2(.93,2.8);
    float qr = length(q), ring = floor(qr/23.);
    float count = floor(6.2832*(ring+.5)*23./16.+.5);
    float along = (fract(atan(q.x,q.y)/6.2832*count-.5-mod(ring,2.)*.5+.5)-.5)*6.2832*qr/count;
    float shade = rangeFill(abs(along)-5.4,fw+.6)*rangeFill(abs(qr-(ring+.5)*23.)-3.6,fw+.6)
      *step(1.5,ring)*step(ring,14.5);
    color = mix(color,vec3(.193,.153,.116),rangeFill(radial-389.,fw));
    color *= 1.-.42*shade;
    color *= 1.-.48*rangeFill(length((p-uSolar.xy+vec2(12.,38.))*vec2(1.,.25))-11.,fw);
  }
  if(abs(p.x-600.) < 1030. && abs(p.y)<300.) color = airfield(p,fw,color,grain);
  vec3 N = normalize(vec3(vSlope.x,1.,vSlope.y) + vec3(mid.r-.5,0.,mid.g-.5)*(.24+.76*rock));
  float diffuse = max(0.,dot(N,uSun));
  return color * (vec3(.24,.275,.32)+vec3(.84,.8,.72)*diffuse) * cloud;
}

#endif
void main() {
  vec2 p = vWorld.xz;
  #ifdef WAVE_GRID
    vZone = gridZone(p);
  #endif
  float fw = max(.02,length(fwidth(p))*.7);
  vec4 large = texture2D(uSurface,p/5800.);
  vec4 mid = texture2D(uSurface,p/869.);
  vec4 fine = texture2D(uSurface,p/153.);
  float shore = vZone.x + (mid.b-.5)*49. + (fine.b-.5)*8.;
  float channel = abs(p.y-vZone.z) - vZone.w - (mid.b-.5)*34. - (fine.b-.5)*6.;
  if(vZone.w > 0.) shore = min(shore,channel);
  float inGorge = smoothstep(2900.,3530.,p.x)*(1.-smoothstep(21000.,21600.,p.x));
  float shade = 0.;
  if(inGorge > 0. && abs(p.y-vZone.z)<630.) {
    for (int i=0;i<STACKS;i++) {
      vec4 stack = uStacks[i];
      vec2 delta = p-stack.xy;
      vec2 shadow = -uSun.xz/uSun.y*stack.w;
      float t = clamp(dot(delta,shadow)/dot(shadow,shadow),0.,1.);
      shade = max(shade,rangeFill(length(delta-shadow*t)-stack.z*(1.-.37*t),fw+4.));
      shore = max(shore,stack.z*1.45-length(delta)+(mid.b-.5)*21.);
    }
    for (int i=0;i<BRIDGES;i++) {
      vec4 deck = uBridges[i];
      float line = abs(dot(p-deck.xy,deck.zw));
      shade = max(shade,rangeFill(line-17.,fw+5.));
    }
    float tunnel = min(max(uPortals.x-p.x,p.x-uPortals.y),max(uPortals.z-p.x,p.x-uPortals.w));
    shade = max(shade,1.-smoothstep(-40.,120.,tunnel));
  }
  float cloud = 1.-.37*uSunlight*smoothstep(.49,.68,texture2D(uSurface,(p+vec2(533.,1600.))/16500.+uCloudDrift).b);
  vec3 color = vec3(0.);
  #ifdef WAVE_GRID
  if(shore >= 0.) discard;
  #else
  // Include the rock stacks in the bank mask before cutting the river.
  if(vWorld.y <= 0. && shore < 0.) cutGrid(p, vZone);
  if(shore > -fw) color = ground(p,fw,shore,large,mid,fine,cloud);
  #endif
  if(shore < fw) color = mix(color,water(p,fw,-shore,mid.b,cloud),rangeFill(shore,fw));
  float wallShade = smoothstep(54.,280.,p.y-vZone.z+large.b*58.);
  color *= 1.-inGorge*max(.65*shade,.45*wallShade)*(1.-smoothstep(260.,480.,channel));
  gl_FragColor = vec4(color*uLight,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float haze = uDensity * max(0.,vDepth);
  gl_FragColor.rgb = mix(gl_FragColor.rgb,linearToOutputTexel(vec4(uHaze,1.)).rgb,1.-exp(-haze*haze));
}
`
