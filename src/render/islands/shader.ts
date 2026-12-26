import { surfaceWater } from '../range/shaders'

export const islandFragment = /* glsl */ `
varying vec3 vWorld;
#ifdef WAVE_GRID
vec4 vZone;
#else
varying vec4 vZone;
varying vec2 vSlope;
varying float vExposure;
#endif
varying float vDepth;
uniform sampler2D uSurface, uShade;
uniform float uSeconds, uDensity, uLight, uSunlight;
uniform vec3 uHaze, uSun;
uniform vec4 uStrip;
uniform vec2 uPort, uStation;
float rangeFill(float d, float fw) { return 1. - smoothstep(-fw, fw, d); }
float boxSdf(vec2 p, vec2 halfSize) { vec2 d=abs(p)-halfSize; return max(d.x,d.y); }
${surfaceWater}

// Local east/north metres from the runway centre. Paint sits directly on
// the terrain so markings stay stable when viewed from across the water.
vec3 runway(vec2 q, vec3 grass, float fw, float grain) {
  vec2 r = uStrip.zw;
  float strip = boxSdf(q,r);
  float apron = boxSdf(q-vec2(0.,235.),vec2(770.,104.));
  float taxi = boxSdf(q-vec2(0.,133.),vec2(r.x,14.));
  float link = max(min(abs(abs(q.x)-1360.),abs(abs(q.x)-665.))-13.,abs(q.y-78.)-70.);
  float paved = min(min(apron,taxi),min(link,strip-7.));
  float seams = min(abs(mod(q.x,8.)-4.),abs(mod(q.y,8.)-4.));
  vec3 concrete = vec3(.345,.343,.32)*(.94+.13*grain-.14*rangeFill(seams-.07,fw));
  vec3 c = mix(grass,concrete,rangeFill(paved,fw));
  vec2 bay = vec2(abs(q.x+35.)-435.,q.y-224.);
  float lane = abs(mod(bay.x+55.,110.)-55.);
  float parking = max(abs(lane-20.)-.42,abs(bay.y)-21.);
  parking = min(parking,max(abs(bay.y-21.)-.42,lane-20.));
  float yellow = min(taxi+13.5,link+12.5);
  yellow = min(yellow,max(abs(bay.x)-148.,min(parking,max(lane-.5,abs(bay.y+38.)-56.))));
  c = mix(c,vec3(.92,.53,.085),rangeFill(yellow,fw));
  float tyre = (1.-smoothstep(140.,490.,abs(abs(q.x)-1040.))) * (1.-smoothstep(.5,4.,abs(abs(q.y)-3.)));
  c = mix(c,vec3(.073,.084,.09)*(.83+.3*grain-.4*tyre),rangeFill(strip,fw));
  float end = r.x - abs(q.x);
  float edge = max(abs(abs(q.y)-r.y+2.)-.78,2.-end);
  float dash = max(max(abs(mod(q.x+30.,60.)-30.)-15.,abs(q.y)-.82),75.-end);
  float keys = max(max(abs(mod(q.y,3.6)-1.8)-1.,abs(end-28.)-15.),max(2.-abs(q.y),abs(q.y)-26.));
  float touchdown = max(abs(abs(q.y)-10.)-2.3,abs(end-260.)-24.);
  float paint = min(min(edge,dash),min(keys,touchdown));
  return mix(c,vec3(.91,.89,.83),rangeFill(paint,fw)*(1.-smoothstep(2.,8.,fw)));
}

void main() {
  vec2 p=vWorld.xz;
  #ifdef WAVE_GRID
    vZone = gridZone(p);
  #else
    if (vWorld.y <= 0.) cutGrid(p, vZone);
  #endif
  float fw=max(.025,length(fwidth(p))*.7);
  vec4 fine=texture2D(uSurface,p/124.);
  vec4 mid=texture2D(uSurface,p/746.);
  float broad=texture2D(uSurface,p/2640.).b;
  float grain=.65*fine.b+.35*fine.a;
  float shore=vZone.x+((mid.b-.5)*21.+(fine.b-.5)*8.)*(1.-.83*vZone.z);
  #ifndef WAVE_GRID
  if (vWorld.y>1.) shore=max(shore,min(45.,vWorld.y*1.6)-5.);
  #endif
  sunShare=cloudLight(vWorld);
  float cloud=mix(.68,1.,sunShare);
  vec3 c=vec3(0.);
  float shadow=texture2D(uShade,p/10240.+.5).r;
  #ifndef WAVE_GRID
  if (shore > -fw) {
    float strata=texture2D(uSurface,vec2((p.x+p.y)*.004,vWorld.y*.013)).b;
    float stone=texture2D(uSurface,vec2((p.x-p.y)*.011,vWorld.y*.005)).b;
    vec3 face=normalize(cross(dFdx(vWorld),dFdy(vWorld)));
    float canopy=texture2D(uSurface,p/58.).b;
    float steep=length(vSlope);
    float rock=smoothstep(1.14,1.9,steep+1.37*(stone-.5)+.86*(mid.b-.5)+.65*(grain-.5));
    float grove=smoothstep(.29,.72,.16*broad+.38*mid.b+.26*grain+.2*canopy);
    vec3 leaves=mix(vec3(.009,.048,.023),vec3(.123,.244,.046),grove);
    leaves*=.59+.77*canopy+.17*fine.a;
    vec3 cliff=mix(vec3(.049,.06,.069),vec3(.62,.535,.392),smoothstep(.29,.7,.31*mid.b+.22*strata+.18*grain+.29*stone));
    vec3 sand=mix(vec3(.56,.46,.28),vec3(.94,.847,.598),.45*mid.b+.55*grain);
    float beach=(1.-smoothstep(21.,90.,shore+(mid.b-.5)*70.+(fine.b-.5)*21.))*(1.-rock);
    c=mix(mix(leaves,cliff,rock),sand,beach);
    c*=.78+.32*grain+.14*mid.b;
    vec2 q=p.yx-uStrip.yx;
    float pad=boxSdf(q-vec2(0.,155.),vec2(1510.,260.));
    if(pad<42.) {
      vec3 grass=vec3(.177,.226,.073)*(.73+.3*mid.b+.21*grain);
      c=mix(c,runway(q,grass,fw,grain),rangeFill(pad,fw+32.));
    }
    float port=boxSdf(p-uPort,vec2(110.,102.));
    float site=length(p-uStation)-124.;
    c=mix(c,vec3(.278,.263,.215)*(.89+.22*grain),rangeFill(min(port,site),fw+2.));
    // vZone.w carries the road's easting sampled along each row.
    float road=max(abs(p.y-vZone.w)-5.6,max(-330.-p.x,p.x-821.));
    float portRoad=max(abs(p.x-(160.-.53*(p.y+3680.)))-6.,max(-3680.-p.y,p.y+2730.));
    c=mix(c,vec3(.134,.142,.132),rangeFill(min(road,portRoad),fw));
    vec3 normal=normalize(vec3(vSlope.x,1.,vSlope.y)+vec3(mid.r-.5,0.,mid.g-.5)*(.27+.81*rock));
    normal=normalize(mix(normal,face,.18+.32*rock));
    float direct=sunShare*landLight(vWorld);
    c*=vExposure*(1.-.57*shadow*sunShare)*(skyFill(vec3(.15,.205,.31)*uSkyTint*cloud,normal,direct*(1.-shadow))+vec3(1.16,1.01,.78)*uSunTint*max(0.,dot(normal,uSun))*direct);
  }
  #endif
  if(shore<fw) {
    vec3 ocean = water(p,fw,-shore,mid.b,cloud);
    c=mix(c,ocean*(1.-.68*sunShare*shadow),rangeFill(shore,fw));
  }
  gl_FragColor=vec4(c*uLight,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float haze=uDensity*max(0.,vDepth);
  gl_FragColor.rgb=mix(gl_FragColor.rgb,linearToOutputTexel(vec4(uHaze,1.)).rgb,1.-exp(-haze*haze));
}
`
