/*
The GLSL that every material of Worldsend Falls shares, ported from example/worldsend-falls. The
falls are one sheet of water from river to foot: every pattern on it is read at (u, tau), where u is the
place along the lip and tau the moment that water goes over it. So a patch of foam really travels
over the edge, and no seam shows. Keep to those coordinates.

GLSL notes: never pick a sampler with ?:, and `cast` is a reserved word.
*/
import { fallsExtent, flowGrid, lowerWater, streamGrid } from '../../../content/maps/fallsTerrain'

const f = (v: number) => Number.isInteger(v) ? `${v}.` : `${v}`

/** `lengths`: metres along the lip of each falls. */
export const common = (lengths: readonly number[]) => /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
#ifndef MIST_STEPS
#define MIST_STEPS 0
#endif
uniform vec3 uCam,uSun,uSunCol,uZen,uHor,uAmb,uGlow;
uniform float uExpo,uTime,uSunlight,uMist;
uniform sampler2D tZone,tShade,uCloudShade;
/* The upper river uses all 16 textures a shader may read, so it takes its noise from the water's own. */
#ifdef SURFACE_NOISE
  uniform sampler2D uSurface;
  #define tNoise uSurface
#else
  uniform sampler2D tNoise;
#endif
uniform vec4 uShadeFrame,uAir;
/* Refined sunlight (weather/FlightWeather.ts): light through leaves, and sky light in the shade. */
uniform vec2 uRefine;
const float EXTENT=${f(fallsExtent)}, WL1=${f(lowerWater)}, LIP=1900., LA=${f(lengths[0] / 2)}, LB=${f(lengths[1] / 2)};
#define SAT(x) clamp(x,0.,1.)
/* Mirrored past the map's edge by the textures themselves. */
vec2 wuv(vec2 p){ return p/(2.*EXTENT)+.5; }
bool outside(vec2 p){ return max(abs(p.x),abs(p.y))>EXTENT; }
/* Distance to the cliff edge (negative on the plateau), to the lip of each falls, and ground over the lower water. */
vec4 zoneAt(vec2 p){ return textureLod(tZone,wuv(p),0.); }
float hash1(float n){ return fract(sin(n*12.9898)*43758.5453); }
vec3 skyCol(vec3 d){
  float y=max(d.y,0.), m=max(dot(d,uSun),0.);
  vec3 c=mix(uHor,uZen,1.-pow(1.-min(y*1.12,1.),2.6));
  return c+uGlow*(pow(m,6.)*.13*(1.-y)+pow(m,60.)*.32);
}
/* Sunlight through the clouds, as in weather/cloudLight.ts. */
float cloudLight(vec3 at){ if(uShadeFrame.w<=0.)return uSunlight; vec2 q=(at.xz-uSun.xz*(at.y-uShadeFrame.z)/max(.19,uSun.y)-uShadeFrame.xy)/48000.;
  return mix(1.,textureLod(uCloudShade,q+.5,0.).r,1.-smoothstep(.40,.5,max(abs(q.x),abs(q.y)))); }
/* The land's own shadow: tShade holds the height where the light begins. */
float landLight(vec3 p){ return smoothstep(-34.,6.,p.y-textureLod(tShade,wuv(p.xz),0.).r); }
float sunVis(vec3 p){ return landLight(p)*cloudLight(p); }
vec3 ambient(float ny){ return uAmb*(.60+.40*ny)+uSunCol*vec3(.060,.066,.050)*(1.-.45*ny); }
vec3 light(vec3 alb,vec3 n,float vis,float ao){ return alb*(uSunCol*max(dot(n,uSun),0.)*vis+ambient(n.y)*ao*(1.+.16*uRefine.y*(1.-vis))); }
/* White water: the same albedo in the river, the curtain, the spray and the mist. */
const vec3 FOAM=vec3(.268,.279,.280);

/* ---- Mist that hangs over the feet of the falls: thickness along the last stretch of the view ray ---- */
float mistDensity(vec3 q){
  vec4 z=zoneAt(q.xz); float h=q.y-WL1; if(z.x<-60.||h>1500.)return 0.;
  float a=exp(-h/260.)*smoothstep(1900.,150.,abs(z.y)), b=exp(-h/210.)*smoothstep(1100.,100.,abs(z.z))*.8;
  return max(a,b)*smoothstep(-60.,50.,z.x)*(.55+.9*textureLod(tNoise,(q.xz+vec2(q.y*.6-uTime*7.,q.y*.4))/2300.,0.).b);
}
vec3 misty(vec3 col,vec3 p){
  #if MIST_STEPS > 0
  vec3 to=uCam-p; float dist=length(to), reach=min(dist,2600.); if(uMist<=0.||min(p.y,uCam.y)>1700.)return col;
  vec4 z=zoneAt(p.xz); if(min(abs(z.y),abs(z.z))>4600.)return col;
  vec3 st=to/dist*reach/float(MIST_STEPS); float sum=0.;
  for(int i=0;i<MIST_STEPS;i++)sum+=mistDensity(p+st*(float(i)+.35));
  float thick=1.-exp(-sum*reach/float(MIST_STEPS)*.00115*uMist); if(thick<.004)return col;
  vec3 rd=-to/dist; float vis=cloudLight(p)*landLight(p+st*float(MIST_STEPS)*.5+vec3(0.,120.,0.)), m=max(dot(rd,uSun),0.);
  vec3 fog=FOAM*(uSunCol*(.42+.75*pow(m,6.))*vis+uAmb*1.55);
  /* The rainbow stands 42 degrees around the point opposite the sun. */
  float bow=(degrees(acos(clamp(-dot(rd,uSun),-1.,1.)))-40.4)/2.4; if(bow>-1.&&bow<2.){ vec3 c=exp(-pow((vec3(bow)-vec3(.95,.55,.12))/.34,vec3(2.))); fog+=c*uSunCol*vis*.050*(1.-smoothstep(500.,1500.,p.y)); }
  return mix(col,fog,thick);
  #else
  return col;
  #endif
}
/* Haze for see-through things, which the cloud layer's own haze passes by. uAir: clear distance (km), fog, humidity, floor (km). */
float airLeft(vec3 p){ float d=distance(p,uCam)*.001, a=exp(-max(0.,uCam.y*.001-uAir.w-.07)*.25), b=exp(-max(0.,p.y*.001-uAir.w-.07)*.25);
  return exp(-d*(2.13/uAir.x+uAir.y*.054+uAir.z*.006)*(.15+.27*(a+b)+.31*sqrt(a*b))); }
vec3 aired(vec3 col,vec3 p){ return mix(uHor*vec3(.63,.78,.93),col,airLeft(p)); }
/* Thick weather is laid over the picture before these are drawn, so they fade out in it instead. */
float throughAir(vec3 p){ return exp(-distance(p,uCam)*.0016*max(0.,2.13/uAir.x-.0213)); }
vec3 tone(vec3 x){ return max(x*uExpo,vec3(0.)); }
`

/** Rock in the round: light and cracks make its detail, the beds only tint it. */
export const rock = /* glsl */`
uniform sampler2D tRock;
/* dx, dy: derivatives of uv, so a change of projection cannot upset the mip level. */
vec3 rockAlb(vec2 uv,vec2 dx,vec2 dy,out vec3 nt,out float cav){
  const mat2 turn=mat2(.94,.34,-.34,.94); vec2 r=turn*uv, rx=turn*dx, ry=turn*dy;
  vec4 a=textureGrad(tRock,uv/vec2(430.,390.),dx/410.,dy/410.), b=textureGrad(tRock,r/vec2(137.,121.)+.37,rx/129.,ry/129.);
  #ifdef FINE
    vec4 c=textureGrad(tRock,uv/vec2(31.,29.),dx/30.,dy/30.);
  #else
    vec4 c=vec4(.5);
  #endif
  vec4 L=textureGrad(tNoise,uv/vec2(2300.,1700.),dx/2000.,dy/2000.), M=textureGrad(tNoise,r/370.,rx/370.,ry/370.);
  nt=vec3((a.rg-.5)*1.5+(b.rg-.5)*1.5+(c.rg-.5)*.8,1.); cav=a.b*.45+b.b*.35+c.b*.2;
  float bed=textureGrad(tNoise,vec2(uv.x/7000.,uv.y/1150.+L.r*.30),dx/3000.,dy/3000.).r;
  vec3 col=mix(vec3(.118,.096,.077),vec3(.200,.182,.160),smoothstep(.36,.64,bed*.6+M.r*.4));
  col=mix(col,vec3(.092,.092,.086),smoothstep(.48,.70,L.g)*.7);
  col*=.55+.9*cav; return col*mix(.50,1.,a.a)*mix(.66,1.,b.a);
}
`

/** One mesh patch of the two-level ground (fallsScene.ts picks them). */
export const patchVertex = /* glsl */`
in vec4 inst; uniform float uR0,uAgl2; uniform sampler2D tTop,tLow,tLevel; out vec3 vWorld; out float vDepth;
float topH(vec2 p){ return textureLod(tTop,wuv(p),0.).r; }
float lowH(vec2 p){ return textureLod(tLow,wuv(p),0.).r; }
void main(){
  vec2 g=position.xz, p=inst.xy+g*inst.z; float d=sqrt(dot(p-uCam.xz,p-uCam.xz)+uAgl2), r=uR0*exp2(inst.w), k=inst.w>5.5?0.:SAT((d/r-.87)/.12);
  p-=fract(g*.5)*2.*inst.z*k; float h;
  #ifdef WATER
    #ifdef TOP
      h=textureLod(tLevel,wuv(p),0.).r;
    #else
      h=WL1;
    #endif
  #else
    #ifdef TOP
      h=topH(p);
      /* Past the map there are no cliff meshes: this one level of ground drops from edge to foot. */
      if(outside(inst.xy+inst.z*8.)){ if(zoneAt(p).x>0.)h=lowH(p); }
      #ifdef EDGE
        else h-=1.5*smoothstep(-150.,-90.,zoneAt(p).x);
      #endif
    #else
      h=lowH(p);
    #endif
  #endif
  vWorld=vec3(p.x,h,p.y); vec4 eye=viewMatrix*vec4(vWorld,1.); vDepth=-eye.z; gl_Position=projectionMatrix*eye;
}`

export const landFragment = /* glsl */`
in vec3 vWorld; in float vDepth; out vec4 o;
uniform sampler2D tCan,tNormal;
void main(){
  vec2 p=vWorld.xz, uv=wuv(p); vec4 Z=texture(tZone,uv); bool out_=outside(p);
  #ifdef EDGE
    #ifdef TOP
      if(!out_&&Z.x>-62.)discard;
    #else
      if(Z.x<-140.)discard;
    #endif
  #endif
  vec4 T=texture(tNormal,uv); vec2 g=T.xy*2.-1.; if(abs(p.x)>EXTENT)g.x=-g.x; if(abs(p.y)>EXTENT)g.y=-g.y;
  vec3 gn=vec3(g.x,sqrt(max(1.-dot(g,g),.02)),g.y); float h=vWorld.y, dist=length(vWorld-uCam);
  #ifdef TOP
    float w=(T.z*255.-128.)/8.; bool low=out_&&Z.x>0.; if(low)w=Z.w;
    if(out_&&abs(Z.x)<260.){ gn=normalize(mix(normalize(cross(dFdy(vWorld),dFdx(vWorld))),gn,smoothstep(80.,260.,abs(Z.x)))); if(gn.y<0.)gn=-gn; }
  #else
    float w=Z.w;
  #endif
  vec3 dX=dFdx(vWorld),dY=dFdy(vWorld);
  vec4 L=texture(tNoise,p/1900.),M=texture(tNoise,p/290.); float near=exp(-dist*.0011), vis=sunVis(vWorld+gn*14.), fd=min(abs(Z.y),abs(Z.z));
  /* Canopy: crowns at three sizes, the largest from far away. */
  vec4 c1=texture(tCan,p/175.),c2=texture(tCan,p/560.+.21);
  #ifdef FINE
    vec4 c3=texture(tCan,p/57.+.5);
  #else
    vec4 c3=vec4(.5);
  #endif
  float hue=c1.a*.45+L.r*.6+M.g*.3-.2, ch=mix(c2.b,c1.b,SAT(near*2.2+.3));
  vec3 jungle=mix(vec3(.013,.032,.014),vec3(.045,.070,.022),SAT(hue)); jungle=mix(jungle,vec3(.095,.088,.036),smoothstep(.94,.99,c1.a)*.55);
  /* Conifers and then heath as the land rises. */
  float cold=smoothstep(2250.,2700.,h+(L.g-.5)*420.); jungle=mix(jungle,vec3(.016,.030,.017),cold*.7); jungle*=.30+1.05*ch*(.7+.3*c3.b);
  vec3 n=normalize(gn+vec3(c1.r-.5,0.,c1.g-.5)*1.5+vec3(c2.r-.5,0.,c2.g-.5)+vec3(c3.r-.5,0.,c3.g-.5)*.7*near);
  float line=smoothstep(2560.,2860.,h+(M.r-.5)*260.+(L.r-.5)*380.), steep=smoothstep(.80,.62,gn.y), bare=max(steep*smoothstep(.42,.6,M.r),smoothstep(7.,1.5,w));
  bare=max(bare,line*smoothstep(.97,.86,gn.y+(M.g-.5)*.14));
  #ifndef TOP
    bare=max(bare,smoothstep(520.,200.,fd+200.*(M.g-.5)));
  #else
    if(out_)bare=max(bare,smoothstep(.62,.45,gn.y));
  #endif
  vec3 heath=mix(vec3(.060,.066,.030),vec3(.105,.092,.050),L.g)*(.7+.6*M.b); jungle=mix(jungle,heath,line); n=normalize(mix(n,normalize(gn+vec3(M.r-.5,0.,M.g-.5)*.5),line));
  vec3 alb=jungle; float ao=.35+.75*mix(ch,.8,line);
  if(bare>.01){
    float side=smoothstep(.80,.60,gn.y), cav=.5; vec3 nt=vec3(0.),rk=vec3(0.),rn=gn;
    if(side<.99){ rk=rockAlb(p*1.3,dX.xz*1.3,dY.xz*1.3,nt,cav); rn=normalize(vec3(gn.x,.8,gn.z)+vec3(nt.x,0.,nt.y)*.6); }
    if(side>.01){ bool ax=abs(gn.x)>abs(gn.z); vec3 nt2; float cv2; vec3 r2=rockAlb(ax?vWorld.zy:vWorld.xy,ax?dX.zy:dX.xy,ax?dY.zy:dY.xy,nt2,cv2);
      vec3 tg=ax?vec3(0.,0.,1.):vec3(1.,0.,0.); rk=mix(rk,r2,side); cav=mix(cav,cv2,side); rn=normalize(mix(rn,normalize(gn+(tg*nt2.x+vec3(0.,nt2.y,0.))*.6),side)); }
    /* Wet stones by the water and in the spray. */
    rk*=.85*mix(1.,.5,SAT(smoothstep(8.,1.,w)*step(w,60.)+smoothstep(700.,200.,fd)*step(h,900.)));
    rk=mix(rk,rk*vec3(1.35,1.38,1.42),line); alb=mix(alb,rk,bare); n=normalize(mix(n,rn,bare)); ao=mix(ao,.5+.5*cav,bare);
  }
  #ifdef TOP
    float snowAt=3010.+(L.r-.5)*520.+(M.r-.5)*200.+gn.z*300., snow=smoothstep(snowAt-70.,snowAt+130.,h)*smoothstep(.50,.66,gn.y+(M.g-.5)*.16);
    alb=mix(alb,vec3(.56,.605,.66)*(.88+.24*M.r),snow); n=normalize(mix(n,normalize(gn+vec3(M.r-.5,0.,M.g-.5)*.35),snow)); ao=mix(ao,1.,snow);
  #endif
  o=vec4(tone(misty(light(alb,n,vis*smoothstep(-.10,.08,dot(gn,uSun)),ao),vWorld)),1.);
}`

/** What the river and the curtain have in common, on top of the project's own `water()`. */
export const stream = /* glsl */`
uniform sampler2D tFall;
float rapids(float T){ return smoothstep(-33.,-66.,T)*smoothstep(-300.,-190.,T); }
float ledge(float u,float T){ return texture(tNoise,vec2(u/1250.,T/88.)).b*.5+texture(tNoise,vec2(u/470.+.4,T/31.)).b*.5; }
/* Foam that runs to the lip: cover (x), and light and dark within it (y). */
vec2 streamFoam(float u,float T,float v,float wake,vec4 a,vec4 b,vec4 c){
  float tau=uTime-T, rap=rapids(T), m=a.b*.50+b.b*.32+c.b*.18; vec4 st=texture(tFall,vec2(u/340.+.13,tau/96.));
  float brk=smoothstep(.66,.86,ledge(u,T))*rap, lines=smoothstep(.10,.62,st.a)*smoothstep(-100.,-8.,T);
  float thr=.89-.36*brk-.05*rap-.20*lines-.48*wake-smoothstep(0.,120.,v)*.12, lace=b.b*.55+c.b*.45;
  return vec2(smoothstep(thr-.10,thr+.20,m)*mix(smoothstep(.16,.52,lace),1.,smoothstep(thr+.10,thr+.32,m))*.95,lace);
}
/* Foam far from any lip, carried by the current in two takes that hide each other's jump. */
vec2 driftFoam(vec2 p,vec2 f,float wake,float streaks){
  float m=0.,ln=0.,lace=0.; vec2 s=vec2(f.y,-f.x);
  for(int k=0;k<2;k++){ float t=fract(uTime/26.+float(k)*.5),w=1.-abs(2.*t-1.); vec2 q=p-f*(t-.5)*26.*7.+float(k)*431.;
    vec4 a=texture(tFall,q/230.),b=texture(tFall,q.yx/67.+.3); m+=w*(a.b*.58+b.b*.42); lace+=w*b.b; ln+=w*texture(tNoise,vec2(dot(q,s)/420.,dot(q,f)/2600.)).b; }
  float thr=.90-.56*wake-streaks*smoothstep(.66,.92,ln);
  return vec2(smoothstep(thr-.08,thr+.22,m)*.9,lace);
}
/* Broken water down a step of rapids, which all run south: long torn strips with dark tongues between them. */
vec2 rapidFoam(vec2 p,float drop){ float x=p.x+p.y*.12; vec4 a=texture(tFall,vec2(x/330.,(p.y-uTime*13.)/900.)),b=texture(tFall,vec2(x/97.+.4,(p.y-uTime*16.)/260.)),c=texture(tFall,vec2(x/33.+.1,(p.y-uTime*18.)/80.));
  float bar=texture(tNoise,vec2(p.x/900.,p.y/210.)).b,m=a.b*.42+b.b*.36+c.b*.22+(bar-.5)*.34,thr=.98-.46*smoothstep(0.,.8,drop); return vec2(smoothstep(thr-.06,thr+.20,m)*.92,b.b*.5+c.b*.5); }
/* sun: how far the surface faces the light, vis: how much of it arrives. */
vec3 foamCol(float lace,float sun,float vis){ return FOAM*(uSunCol*(.14+.78*sun)*vis+uAmb*1.30)*(.52+.85*lace); }
`

/** The flow near the falls (u, T) and the current everywhere: xy, foam behind rocks, steps of rapids. */
export const currents = /* glsl */`
uniform sampler2D tStream,tFlow;
vec4 flowAt(vec2 p){ vec4 t=texture(tFlow,(p-vec2(${f(flowGrid.x)},${f(flowGrid.z)}))/vec2(${f(flowGrid.width * flowGrid.cell)},${f(flowGrid.height * flowGrid.cell)})); vec2 d=t.xy*2.-1.; return vec4(d/max(length(d),1e-3),t.zw); }
vec2 streamAt(vec2 p){ vec2 g=clamp((p-vec2(${f(streamGrid.x)},${f(streamGrid.z)}))/${f(streamGrid.cell)}-.5,vec2(0.),vec2(${streamGrid.width - 1}.,${streamGrid.height - 1}.)-.02),f=fract(g); ivec2 i=ivec2(g);
  return mix(mix(texelFetch(tStream,i,0).rg,texelFetch(tStream,i+ivec2(1,0),0).rg,f.x),mix(texelFetch(tStream,i+ivec2(0,1),0).rg,texelFetch(tStream,i+1,0).rg,f.x),f.y); }
/* Share of the pattern that follows the stream lines to a lip, 0..1. */
float streamShare(vec2 w){ return w.x>12000.?smoothstep(-115.,-70.,w.y):smoothstep(-225.,-150.,w.y); }
/* The sheet mesh draws the water here, from about 600 m above the lip. */
bool onSheet(vec2 w){ return w.y>-39.5&&(w.x>12000.?abs(w.x-20000.)-LB:abs(w.x)-LA)<-14.; }
`

/** What the project's water shader (range/shaders.ts) asks of a map that declares ALPS. */
export const waterHost = /* glsl */`
in float vDepth;
#ifndef SURFACE_NOISE
  uniform sampler2D uSurface;
#endif
uniform float uSeconds,uLight;
float rangeFill(float d,float fw){ return 1.-smoothstep(-fw,fw,d); }
float lakeMetres=0.;
/* The mirrored ray for a search over the land: ripples bend it only a little, or the far bank breaks into specks. */
vec3 calmRay(vec3 R,float roughness){ vec3 V=normalize(uCam-vWorld),flat_=vec3(-V.x,abs(V.y),-V.z); vec3 r=mix(flat_,R,.30); return normalize(vec3(r.x,abs(r.y)+.008+.3*roughness,r.z)); }
`

/** The moving waves of the lower water: metres to the bank, and the surface height. */
export const lowerWaves = /* glsl */`
#define uWaterLevel WL1
float lakeShore(vec2 p){ vec4 z=zoneAt(p); return z.x<150.?-99.:min(-z.w*6.,smoothstep(120.,520.,min(abs(z.y),abs(z.z)))*160.-14.); }
`
/** Of the upper river: its surface slopes, so the level is read per place. */
export const upperWaves = (stage: 'vertex' | 'fragment') => /* glsl */`
uniform sampler2D tLevel,tNormal;
#define uWaterLevel ${stage === 'vertex' ? 'textureLod(tLevel,wuv(cameraPosition.xz+position.xz),0.).r' : 'vWorld.y'}
float lakeShore(vec2 p){ float rel=(textureLod(tNormal,wuv(p),0.).z*255.-128.)/8.; vec4 z=zoneAt(p); if(z.x>-70.)return -99.; return min(min(-rel*6.,max(-z.x-70.,0.)*.4),max(min(abs(z.y),abs(z.z))-650.,0.)*.2); }
`

export const lowerReflection = /* glsl */`
/* The cliffs and the curtains as the lower water mirrors them: the ray walks by the distance to the edge. */
vec3 reflectedSky(vec2 at,vec3 R,float lod,float roughness){
  vec3 r=calmRay(R,roughness), q=vec3(at.x,WL1,at.y); vec3 sky=skyCol(r); float hl=length(r.xz)+1e-4,hit=0.,far=0.;
  for(int i=0;i<WSTEPS;i++){ float s=zoneAt(q.xz).x; if(q.y>LIP+60.)break; if(s<25.){hit=1.;break;} vec3 st=r*min(max(s,40.)/hl,2600.); q+=st; far+=length(st); }
  if(hit>0.){ vec4 z=zoneAt(q.xz); float w=smoothstep(260.,90.,min(abs(z.y),abs(z.z))); vec3 wall=mix(vec3(.060,.062,.042),vec3(.150,.200,.205),w)*(uSunCol*.5*sunVis(q-r*90./hl)+uAmb*.9);
    sky=mix(sky,wall,smoothstep(LIP+60.,LIP-500.,q.y)*.85*exp(-far/9000.)); }
  return sky/max(.2,uLight); }
`
export const upperReflection = /* glsl */`
/* tZone.w holds the height of the plateau in this material. */
float topAt(vec2 p){ return zoneAt(p).w; }
/* Banks, islands and peaks as the upper river mirrors them. */
vec3 reflectedSky(vec2 at,vec3 R,float lod,float roughness){
  vec3 r=calmRay(R,roughness), p=vec3(at.x,vWorld.y,at.y); float t=30.,pt=0.; bool hit=false;
  for(int i=0;i<WSTEPS;i++){ vec3 s=p+r*t; if(s.y>4000.)break; vec4 z=zoneAt(s.xz); if(z.w>s.y&&z.x<0.){hit=true;break;} pt=t; t*=WSTEPS>12?1.42:1.75; }
  if(!hit)return skyCol(r)/max(.2,uLight);
  for(int i=0;i<3;i++){ float m=.5*(pt+t); vec3 s=p+r*m; if(topAt(s.xz)>s.y)t=m; else pt=m; }
  vec3 s=p+r*t; vec2 e=vec2(40.,0.); vec3 n=normalize(vec3(topAt(s.xz-e)-topAt(s.xz+e),80.,topAt(s.xz-e.yx)-topAt(s.xz+e.yx)));
  vec3 a=mix(vec3(.016,.030,.013),vec3(.12,.11,.10),smoothstep(2560.,2860.,s.y)); a=mix(a,vec3(.56,.60,.66),smoothstep(3000.,3150.,s.y)*smoothstep(.5,.66,n.y));
  return mix(skyCol(r),light(a,n,landLight(s+vec3(0.,14.,0.)),.8),exp(-t/14000.))/max(.2,uLight); }
`

export const lowerFragment = (surface: string) => /* glsl */`
in vec3 vWorld; out vec4 o;
${waterHost}
${surface}
void main(){
  vec2 p=vWorld.xz; float fw=max(.02,length(fwidth(p))*.7); vec4 Z=texture(tZone,wuv(p)); float under=-Z.w;
  #ifdef WAVE_GRID
    gridZone(p);
  #else
    #ifdef EDGE
      if(Z.x<-140.)discard;
    #endif
    if(under<=0.||outside(p)&&Z.x<0.)discard;
    cutGrid(p,vec4(-lakeShore(p),0.,0.,0.));
  #endif
  vec4 mid=texture(uSurface,p/869.); float d=min(abs(Z.y),abs(Z.z)), chop=exp(-d/800.), dist=distance(vWorld,uCam);
  /* Shallow for the shader's colours keeps the pool turquoise; far down the river it turns deep. */
  float vis=sunVis(vWorld+vec3(0.,12.,0.)); sunShare=vis; lakeMetres=under*(1.+.6*smoothstep(3.,12.,under));
  float depth=min(under*14.,mix(150.,760.,smoothstep(1500.,7000.,d)));
  vec3 c=water(p,fw,depth,mid.b,.34+.66*vis);
  /* Air beaten into the pool, and foam that drifts away in marbled bands. */
  float marble=texture(tNoise,(p+vec2(0.,-uTime*5.))/1500.).b*.5+texture(tNoise,(p.yx+vec2(-uTime*5.,0.))/430.+.3).b*.5;
  vec3 milk=vec3(.058,.158,.145)*(uSunCol*.42*vis+uAmb*.9); c=mix(c,milk/1.,SAT(chop*1.25+.34*exp(-d/2600.)*smoothstep(.45,.85,marble)));
  vec2 f=normalize(p.y>12500.?vec2(-.7,.7):p.x>4800.?vec2(.1,1.):vec2(-p.x*.00016,1.));
  vec2 foam=driftFoam(p,f,SAT(1.3*exp(-d/330.)+.5*smoothstep(3.,0.,under)*step(d,6000.)),.30*exp(-d/2600.));
  c=mix(c,foamCol(foam.y,max(uSun.y,0.),vis),foam.x);
  o=vec4(tone(misty(c,vWorld)),1.); }`

export const upperFragment = (surface: string) => /* glsl */`
in vec3 vWorld; out vec4 o;
${waterHost}
${stream}
${currents}
${surface}
void main(){
  vec2 p=vWorld.xz; float fw=max(.02,length(fwidth(p))*.7); vec4 Z=texture(tZone,wuv(p)); float under=-(texture(tNormal,wuv(p)).z*255.-128.)/8.; vec2 w=streamAt(p);
  #ifdef WAVE_GRID
    gridZone(p);
  #else
    if(under<=0.)discard;
    #ifdef EDGE
      if(Z.x>-62.||onSheet(w))discard;
    #endif
    cutGrid(p,vec4(-lakeShore(p),0.,0.,0.));
  #endif
  vec4 mid=texture(uSurface,p/869.),F=flowAt(p); float vis=sunVis(vWorld+vec3(0.,12.,0.)), k=streamShare(w), step_=outside(p)?0.:F.w; if(outside(p)){k=0.;F=vec4(0.,1.,0.,0.);}
  float wake=SAT(F.z*(1.-step_)+smoothstep(2.5,.2,under)*.40), still=smoothstep(-13600.,-13900.,p.y)*smoothstep(4200.,2600.,abs(p.x+700.));
  sunShare=vis; lakeMetres=max(under,0.)*(1.+.5*smoothstep(3.,12.,under));
  vec3 c=water(p,fw,min(under*18.,mix(230.,620.,still)),mid.b,.34+.66*vis);
  /* Two rivers meet: glacier milk from the west, dark forest water from the east. */
  float east=smoothstep(-300.,1500.,p.x+(mid.b-.5)*900.)*smoothstep(600.,-3600.,p.y); c*=mix(vec3(1.),vec3(.74,.80,.72),east*.8);
  vec2 foam=vec2(0.);
  if(k<.996)foam+=(1.-k)*driftFoam(p,F.xy,wake,.10);
  if(step_>.01){ vec2 r=rapidFoam(p,step_); foam=mix(foam,r,step(foam.x,r.x)); }
  if(k>.004){ float tau=uTime-w.y; vec4 a=texture(tFall,vec2(w.x/270.,tau/25.)),b=texture(tFall,vec2(w.x/86.+.31,tau/8.6)),cc=texture(tFall,vec2(w.x/27.+.6,tau/2.9)); foam+=k*streamFoam(w.x,w.y,0.,wake,a,b,cc); }
  c=mix(c,foamCol(foam.y,max(uSun.y,0.),vis),foam.x);
  o=vec4(tone(misty(c,vWorld)),1.); }`

/** `shell`: metres-and-more in front of the curtain, for the spray. */
export const sheetVertex = /* glsl */`
in vec4 aW; in vec3 aN; out vec4 vW; out vec3 vWorld,vF; out float vDepth; uniform float uShell; uniform sampler2D tFall;
void main(){ float u=aW.x,T=aW.y,v=aW.z,ph=aN.z; vec3 p=position,F=vec3(aN.x,0.,aN.y),O=F*sin(ph)+vec3(0.,cos(ph),0.);
  float k=smoothstep(30.,420.,v), h=textureLod(tFall,vec2(u/910.+.17,(uTime-T*1.55)/74.),3.).b*.55+textureLod(tFall,vec2(u/430.+.71,(uTime-T*1.2)/41.),2.).b*.45, m=textureLod(tFall,vec2(u/270.,(uTime-T)/25.),1.).b;
  p+=O*((h-.62)*62.*k+(m-.60)*17.*k+(m-.42)*1.6*(1.-k)*smoothstep(-39.,-20.,T)); p+=O*uShell*(3.+smoothstep(100.,1500.,v)*34.);
  vW=aW; vWorld=p; vF=vec3(aN.xy,ph); vec4 eye=viewMatrix*vec4(p,1.); vDepth=-eye.z; gl_Position=projectionMatrix*eye; }`

/** Rock that shows where the curtain splits uses the wall's own texture. */
export const sheetFragment = (surface: string) => /* glsl */`
in vec4 vW; in vec3 vWorld,vF; out vec4 o;
${waterHost}
${stream}
${surface}
void main(){
  float u=vW.x,T=vW.y,v=vW.z,flow=vW.w,ph=vF.z; vec2 p=vWorld.xz, fl=normalize(vF.xy); float dist=length(vWorld-uCam), fw=max(.02,length(fwidth(p))*.7);
  float tau=uTime-T; vec4 a=texture(tFall,vec2(u/270.,tau/25.)),b=texture(tFall,vec2(u/86.+.31,tau/8.6)),c=texture(tFall,vec2(u/27.+.6,tau/2.9));
  if(v>4.){ if(flow<.16*smoothstep(4.,90.,v)&&b.b>flow*6.)discard;
    bool s2=u>12000.; float uu=s2?u-20000.:u, e=(s2?LB:LA)-abs(uu); e+=(texture(tNoise,vec2(v/1700.+sign(uu)*.2+(s2?.4:0.),.61)).r-.62)*230.*smoothstep(4.,260.,v); if(e-34.*smoothstep(4.,260.,v)*(.3+2.*b.b)<0.)discard; }
  vec3 V=(vWorld-uCam)/dist,Fv=vec3(fl.x,0.,fl.y),side=vec3(fl.y,0.,-fl.x),Nb=normalize(Fv*sin(ph)+vec3(0.,cos(ph),0.)),Up=vec3(0.,sin(ph),0.)-Fv*cos(ph);
  float near=exp(-dist*.0016),kf=smoothstep(25.,330.,v),vis=sunVis(vWorld+Fv*(70.*sin(ph))+vec3(0.,12.,0.)); vec3 rv=vec3(0.),cv=vec3(0.);
  if(kf<1.){ /* the river as it speeds up and bends over the lip */
    sunShare=vis; lakeMetres=14.; rv=water(p,fw,150.,.5,.34+.66*vis); float bend=smoothstep(-14.,4.,T);
    rv+=vec3(.03,.30,.22)*uSunCol*.10*vis*bend*(1.-kf); rv=mix(rv,vec3(.034,.190,.148)*(uSunCol*.36*vis+uAmb*.9),smoothstep(.2,1.,sin(ph))*.75);
    vec2 foam=streamFoam(u,T,v,0.,a,b,c); vec3 nf=normalize(Nb+(side*((b.r-.5)+(a.r-.5))+Up*((b.g-.5)+(a.g-.5)))*1.3); rv=mix(rv,foamCol(foam.y,max(dot(nf,uSun),0.),vis),foam.x); }
  if(kf>0.){ /* the curtain: great masses fall slowly, thin jets in front of them faster */
    vec4 B1=texture(tFall,vec2(u/910.+.17,(uTime-T*1.55)/74.)),B2=texture(tFall,vec2(u/430.+.71,(uTime-T*1.2)/41.));
    float str=textureLod(tNoise,vec2(u/1500.,.37),3.).r,H=B1.b*.34+B2.b*.26+a.b*.22+b.b*.12+c.b*.06,low=smoothstep(900.,1650.,v);
    float th=mix(.62,.335,smoothstep(20.,620.,v))-(str-.5)*.55-(flow-.7)*.14-low*.04,W=smoothstep(th-.04,th+mix(.26,.32,low),H);
    vec2 cs=(B1.rg-.5)*1.5+(B2.rg-.5)*1.5+(a.rg-.5)*1.1+(b.rg-.5)*.8*mix(.4,1.,near)+(c.rg-.5)*.6*near; vec3 nc=normalize(Nb+side*(cs.x*1.55)+Up*cs.y+vec3(0.,.16,0.));
    float shd=1.;
    #ifdef FINE
      /* Shadow of the front jets in the furrows. */
      float sd=dot(uSun,side)>0.?1.:-1.,H2=texture(tFall,vec2((u+sd*34.)/910.+.17,(uTime-T*1.55)/74.)).b*.5+texture(tFall,vec2((u+sd*26.)/430.+.71,(uTime-T*1.2)/41.)).b*.5; shd=1.-.72*smoothstep(.02,.30,H2-(B1.b+B2.b)*.5);
    #endif
    float ao=mix(.26,1.18,smoothstep(.20,.66,H+(str-.5)*.3)),lam=.10+1.02*pow(SAT(dot(nc,uSun)*1.08),1.25),back=pow(max(dot(V,uSun),0.),5.)*.5;
    vec3 wc=FOAM*(uSunCol*(lam*shd+back)*vis*.60+uAmb*(.92+.32*nc.y))*ao*mix(.70,1.14,smoothstep(.18,.62,B1.b*.65+B2.b*.35))*mix(.86,1.12,smoothstep(.35,.65,str));
    vec3 dk=mix(vec3(.014,.105,.084),vec3(.085,.165,.165),smoothstep(150.,1300.,v))*(uSunCol*.42*lam*shd*vis+uAmb*.95)*mix(.8,1.,low); cv=mix(dk,wc,W);
    float bare=smoothstep(.60,.22,flow+(H-.42)*1.5)*smoothstep(-6.,60.,v); cv=mix(cv,vec3(.055,.050,.043)*(.5+a.b)*(uSunCol*max(dot(Nb,uSun),0.)*vis+uAmb*.6),bare*.9); }
  o=vec4(tone(misty(mix(rv,cv,kf),vWorld)),1.); }`

export const sprayFragment = /* glsl */`
in vec4 vW; in vec3 vWorld,vF; out vec4 o; uniform float uShell; uniform sampler2D tFall;
void main(){ float u=vW.x,T=vW.y,v=vW.z,s=uShell; if(v<60.)discard; vec4 a=texture(tFall,vec2(u/390.+s*.37,(uTime-T*.93)/30.+s*.5)),b=texture(tFall,vec2(u/113.+s*.7,(uTime-T*.9)/10.)),w=texture(tNoise,vec2(u/1300.+s*.2,v/1500.-uTime*.017));
  float deep=smoothstep(250.,1500.,v),H=a.b*.55+b.b*.28+a.a*.28,th=mix(.72,.40,deep)-(w.r-.5)*.7+s*.03,al=smoothstep(th,th+mix(.30,.55,deep),H)*smoothstep(90.,420.,v)*smoothstep(.1,.45,vW.w)*mix(.50,.42,deep)*uMist*smoothstep(90.,320.,distance(vWorld,uCam))*throughAir(vWorld); if(al<.01)discard;
  vec3 N=vec3(vF.x,0.,vF.y),sd=vec3(vF.y,0.,-vF.x),n=normalize(N+sd*(a.r-.5)*2.4+vec3(0.,.25+(a.g-.5),0.)); float vis=sunVis(vWorld+N*80.);
  o=vec4(tone(aired(FOAM*(uSunCol*(.16+.62*SAT(dot(n,uSun)))*vis+uAmb*1.35)*(.72+.5*H),vWorld)),SAT(al)); }`

export const wallVertex = /* glsl */`
in vec4 aN; in vec2 aU; out vec3 vWorld,vN; out vec3 vU;
void main(){ vWorld=position; vN=aN.xyz; vU=vec3(aU,aN.w); gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`
export const wallFragment = /* glsl */`
in vec3 vWorld,vN,vU; out vec4 o; uniform sampler2D tCan;
void main(){ vec3 n=normalize(vN),nt; float cav; vec2 q=vU.xy; vec3 al=rockAlb(q,dFdx(q),dFdy(q),nt,cav),tg=normalize(vec3(-n.z,0.,n.x)+1e-4),bt=cross(n,tg); if(bt.y<0.)bt=-bt;
  vec3 N=normalize(n+(tg*nt.x+bt*nt.y)*.9); vec4 Z=texture(tZone,wuv(vWorld.xz)); float fd=min(abs(Z.y),abs(Z.z)),wet=SAT(vU.z*1.4+smoothstep(900.,200.,fd));
  vec4 cn=texture(tCan,q/120.),L=texture(tNoise,q/vec2(800.,620.)),M=texture(tNoise,q/210.);
  float veg=smoothstep(.56,.72,L.g*.52+M.r*.34+n.y*.42+cn.b*.14+wet*.05+smoothstep(700.,150.,vWorld.y)*.10)*(1.-SAT(vU.z*3.));
  vec3 vg=mix(vec3(.016,.036,.014),vec3(.050,.074,.024),cn.a)*(.35+.95*cn.b); al=mix(al,vec3(.045,.058,.028),smoothstep(.42,.62,M.g)*.35*(1.-veg));
  al=mix(al,vg,veg); N=normalize(mix(N,normalize(n+tg*(cn.r-.5)*1.6+bt*(cn.g-.5)*1.6+vec3(0.,.3,0.)),veg)); al*=mix(1.,.50,wet*(1.-veg));
  float vis=sunVis(vWorld+vec3(n.x,0.,n.z)*70.),ao=(.36+.72*cav)*mix(.6,1.,smoothstep(100.,900.,vWorld.y)); vec3 c=light(al,N,vis,ao),H=normalize(uSun+normalize(uCam-vWorld)); c+=uSunCol*pow(max(dot(N,H),0.),36.)*.10*wet*vis*(1.-veg);
  o=vec4(tone(misty(c,vWorld)),1.); }`

export const ribbonVertex = /* glsl */`in vec4 aW; out vec4 vW; out vec3 vWorld; void main(){ vW=aW; vWorld=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`
export const ribbonFragment = /* glsl */`
in vec4 vW; in vec3 vWorld; out vec4 o; uniform sampler2D tFall;
void main(){ float v=vW.y,T=v<170.?sqrt(v*.204):5.9+(v-170.)/55.,x=(vW.z-.5)*2.+(texture(tNoise,vec2(v/1400.,vW.x/900.)).r-.5)*.7,a=texture(tFall,vec2(vW.x/130.,(uTime-T)/13.)).b,b=texture(tFall,vec2(vW.x/47.,(uTime-T)/6.)).b,f=v/vW.w;
  float wd=mix(.34,.80,smoothstep(0.,.9,f)),al=smoothstep(wd,wd*.35,abs(x))*smoothstep(.16,.62,a*.6+b*.4+.12*(1.-f))*mix(.95,.35,smoothstep(.3,1.,f))*smoothstep(1.,.86,f); if(al<.01)discard;
  o=vec4(tone(FOAM*1.05*(uSunCol*.72*sunVis(vWorld+vec3(0.,40.,0.))+uAmb*1.4)),al); }`

export const boulderVertex = /* glsl */`out vec3 vWorld,vN,vO; void main(){ vec4 q=instanceMatrix*vec4(position,1.); vWorld=q.xyz; vO=position; vN=normalize(mat3(instanceMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*q; }`
export const boulderFragment = /* glsl */`
in vec3 vWorld,vN,vO; out vec4 o;
void main(){ vec3 n=normalize(vN),nt; float cav; vec2 q=vec2(vWorld.x+vWorld.z*.4,vWorld.y*1.5+vWorld.z*.7); vec3 al=rockAlb(q,dFdx(q),dFdy(q),nt,cav)*.42; n=normalize(n+vec3(nt.x,0.,nt.y)*.6);
  float top=smoothstep(.55,.85,n.y)*smoothstep(.25,.5,vO.y); al=mix(al,vec3(.035,.055,.02),top*.7)*mix(.45,1.,smoothstep(.1,.5,vO.y)); float vis=sunVis(vWorld+vec3(0.,12.,0.));
  o=vec4(tone(misty(light(al,n,vis,.4+.6*cav),vWorld)),1.); }`

/** Broadleaf crowns placed wholly by the vertex shader, on a grid ahead of the camera. */
export const treeVertex = /* glsl */`
uniform float uN,uStep; uniform vec2 uFwd; uniform sampler2D tTop,tLow,tNormal,tNormalLow; out vec3 vC,vWorld;
vec2 h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
void main(){ gl_Position=vec4(2.,2.,2.,1.); vC=vWorld=vec3(0.); float R=uN*uStep*.5; vec2 middle=uCam.xz+uFwd*R*.80,c=floor(middle/uStep); float id=float(gl_InstanceID); vec2 g=c+vec2(mod(id,uN),floor(id/uN))-uN*.5,r=h2(g+4096.);
  vec2 p=(g+.05+.9*r)*uStep, e=abs(p-middle)/R; float fade=smoothstep(1.,.78,max(e.x,e.y)); if(fade<=0.||outside(p))return;
  vec4 q0=viewMatrix*vec4(p.x,uCam.y,p.y,1.); if(q0.z>50.&&dot(uFwd,uFwd)>.9)return;
  vec4 Z=zoneAt(p); bool top=Z.x<0.; if(top?Z.x>-24.:Z.x<25.)return; vec4 T=textureLod(tNormalLow,wuv(p),0.); if(top)T=textureLod(tNormal,wuv(p),0.);
  float w=top?(T.z*255.-128.)/8.:Z.w; vec2 gn=T.xy*2.-1.; vec2 r2=h2(g*1.7+811.); if(w<3.5||dot(gn,gn)>.46||min(abs(Z.y),abs(Z.z))<(top?30.:520.))return;
  float h=top?textureLod(tTop,wuv(p),0.).r:textureLod(tLow,wuv(p),0.).r; if(textureLod(tNoise,p/410.,0.).r+r2.x*.25<.40||h>2600.+260.*r2.y)return;
  float s=mix(6.5,11.5,r2.y)*(r.y>.94?1.55:1.)*fade,a=r.x*6.28; vec3 q=position; q.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*q.xz; q*=vec3(1.+.3*(r.y-.5),mix(.66,1.,r2.x),1.);
  vWorld=vec3(p.x,h+s*.5,p.y)+q*s; vec3 n=normalize(normalize(q+vec3(0.,.4,0.))+vec3(gn.x,0.,gn.y)*.3); float up=q.y*.5+.5;
  vec3 alb=mix(vec3(.011,.028,.013),vec3(.040,.063,.021),r2.x)*(r2.y>.99?vec3(1.7,1.2,.95):vec3(1.))*(.30+1.15*up); float vis=sunVis(vWorld+vec3(0.,10.,0.)); vC=light(alb,n,vis,.35+.7*up)
    +alb*vec3(1.5,1.8,.6)*uSunCol*vis*uRefine.x*pow(SAT(dot(normalize(vWorld-uCam),uSun)),3.)*(.25+.5*up);
  gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.); }`
export const treeFragment = /* glsl */`in vec3 vC,vWorld; out vec4 o; uniform sampler2D tCan; void main(){ vec4 e=texture(tCan,(vWorld.xz+vWorld.y*vec2(.6,-.5))/23.),f=texture(tCan,(vWorld.zx+vWorld.y*vec2(.3,.7))/9.); o=vec4(tone(misty(vC*(.34+.95*e.b+.55*f.b*exp(-distance(vWorld,uCam)*.002)),vWorld)),1.); }`

/** Soft round banks of mist. aA: place and radius. aB: rise, lifetime, thickness, seed. */
export const mistVertex = /* glsl */`
in vec4 aA,aB; uniform vec2 uWindXZ; out vec2 vQ; out vec3 vWorld; out vec4 vM;
void main(){ gl_Position=vec4(2.,2.,2.,1.); float life=aB.y>0.?fract(uTime/aB.y+aB.w):.5; vec3 c=aA.xyz+vec3(uWindXZ.x,0.,uWindXZ.y)*(life-.5)*aB.y; c.y+=aB.x*life; float r=aA.w*(aB.y>0.?.55+.75*life:1.);
  vec3 to=c-uCam; float d=length(to); /* Close to the lens a bank would fill the screen: thin it out, and let the glass and the haze take over. */
  float al=aB.z*(aB.y>0.?smoothstep(0.,.22,life)*smoothstep(1.,.55,life):1.)*smoothstep(r*.35,r*1.6,d)*uMist; if(al<.004)return;
  vec4 eye=viewMatrix*vec4(c,1.); if(eye.z>r)return; vQ=position.xy; eye.xy+=position.xy*r; eye.z+=r*.25; vWorld=(inverse(viewMatrix)*eye).xyz; vM=vec4(al,aB.w,life,r); gl_Position=projectionMatrix*eye; }`
export const mistFragment = /* glsl */`
in vec2 vQ; in vec3 vWorld; in vec4 vM; out vec4 o;
void main(){ float r=dot(vQ,vQ); if(r>1.)discard; vec2 q=vQ*vM.w/2600.+vec2(vM.y*7.,vM.y*3.);
  float n=texture(tNoise,q+vec2(0.,-uTime*.0035)).r*.6+texture(tNoise,q*2.7+vec2(uTime*.002,-uTime*.007)).g*.4, body=SAT((1.-r)*1.25+(n-.5)*2.6-.12)*smoothstep(1.,.62,r); if(body<=0.)discard;
  vec4 Z=zoneAt(vWorld.xz); float ground=Z.x<0.?LIP:WL1+max(Z.w,0.); /* Fades into land and rock instead of cutting them. */
  float al=vM.x*body*body*(3.-2.*body)*smoothstep(0.,vM.w*.35,vWorld.y-ground+20.)*throughAir(vWorld); if(al<.004)discard;
  vec3 rd=normalize(vWorld-uCam); float vis=sunVis(vWorld+vec3(0.,60.,0.)),m=max(dot(rd,uSun),0.),lit=.5+.5*dot(normalize(vec3(vQ,.6)),(viewMatrix*vec4(uSun,0.)).xyz);
  vec3 col=FOAM*(uSunCol*(mix(.24,.95,lit*lit)*(.72+.5*n)+.8*pow(m,7.))*vis+uAmb*mix(1.15,1.7,vQ.y*.5+.5));
  o=vec4(tone(aired(col,vWorld)),SAT(al)); }`

/** Birds over the pool, for scale. */
export const birdVertex = /* glsl */`
out float vL; void main(){ float i=float(gl_InstanceID),g=floor(i/14.),r=fract(sin(i*12.98)*43758.5),r2=fract(sin(i*78.2)*9631.3),a=uTime*(.10+.01*g)+g*1.9+r*.55,R=420.+g*170.+r2*60.;
  vec3 c=vec3(-700.+cos(a)*R,420.+g*300.+40.*sin(uTime*.3+r*9.)+r*50.,9100.+sin(a)*R*.8),f=normalize(vec3(-sin(a),0.,cos(a)*.8)),s=vec3(-f.z,0.,f.x); float fl=sin(uTime*(7.+r*3.)+r2*9.); vec3 q=position*1.6;
  vec3 p=c+f*q.z+s*q.x+vec3(0.,abs(q.x)*fl*.55,0.); vL=.75+.25*fl; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`
export const birdFragment = /* glsl */`in float vL; out vec4 o; void main(){ o=vec4(tone(vec3(.85,.84,.80)*vL*(uSunCol*.3+uAmb)),1.); }`
