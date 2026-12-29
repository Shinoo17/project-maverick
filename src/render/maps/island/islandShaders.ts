/*
The shaders of Alpine Island, ported from the map author's island.js. What decides the look keeps the
author's numbers: the ground (rock, meadow, wood, shore, snow, roads), the airfield drawn by formula,
the trees and the surfaces of the buildings. Changed: the light, sky, clouds and haze are the game's
weather, and the water is the game's own (render/water) in the author's colours.

They write linear colour without haze: the cloud layer lays the haze on (weather/clouds/glsl.ts).
*/
import { islandDish, islandLake } from '../../../content/maps/islandLayout'
import { surfaceWater } from '../../range/shaders'
import { mountainShader, snowShader } from '../mountainArt'
import { treeSpot } from '../trees'

const f = (v: number) => v.toFixed(1)

export const common = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D tH,tN,tMask,tLight;
uniform vec3 uSun,uSunCol,uZen,uHor,uAmb,uBounce; uniform float uExpo,uSeconds,uNight,uSunlight;
uniform sampler2D uCloudShade; uniform vec4 uShadeFrame;
#define N_ 2048
#define CELL 12.
#define HALF 12288.
#define PI 3.14159265
float texel(ivec2 c){ return texelFetch(tH,clamp(c,ivec2(0),ivec2(N_-1)),0).r; }
float ground(vec2 p){ vec2 g=(p+HALF)/CELL; vec2 q=fract(g); ivec2 c=ivec2(floor(g));
  return mix(mix(texel(c),texel(c+ivec2(1,0)),q.x),mix(texel(c+ivec2(0,1)),texel(c+ivec2(1,1)),q.x),q.y); }
vec2 mapUv(vec2 p){ return ((p+HALF)/CELL+.5)/float(N_); }
bool onMap(vec2 p){ return max(abs(p.x),abs(p.y))<HALF-14.; }
bool inLake(vec2 p){ vec2 d=(p-vec2(${f(islandLake.x)},${f(islandLake.z)}))/vec2(${f(islandLake.rx)},${f(islandLake.rz)}); return dot(d,d)<1.; }
/* The level water would stand at: the lake's in its ellipse, else the sea's. */
float level(vec2 p){ return inLake(p)?${f(islandLake.level)}:0.; }
/* Long swell only on the sea (water/basin.ts). */
float islOpen(vec2 p){ return inLake(p)?0.:1.; }
vec3 normalAt(vec2 uv){ vec2 n=textureLod(tN,uv,0.).xy*2.-1.; return normalize(vec3(n.x,sqrt(max(1.-dot(n,n),.02)),n.y)); }
/* Sunlight through the clouds, as in weather/cloudLight.ts. */
float cloudLight(vec3 at){ if(uShadeFrame.w<=0.)return uSunlight; vec2 q=(at.xz-uSun.xz*(at.y-uShadeFrame.z)/max(.19,uSun.y)-uShadeFrame.xy)/48000.;
  return mix(1.,textureLod(uCloudShade,q+.5,0.).r,1.-smoothstep(.40,.5,max(abs(q.x),abs(q.y)))); }
/* Share of the sun that gets past the mountains: baked for the ground and for 200 m above it. */
float hillLight(vec3 at){ if(!onMap(at.xz))return 1.; vec2 s=textureLod(tLight,mapUv(at.xz),0.).rg;
  return mix(s.r,s.g,clamp((at.y-max(ground(at.xz),0.))/200.,0.,1.)); }
/* Light on a surface: the sun with a soft highlight, the sky above and the ground's glow below. */
vec3 shade(vec3 albedo,vec3 n,vec3 V,float rough,float metal,float sun,float ao){
  float nl=max(dot(n,uSun),0.); vec3 body=albedo*(1.-metal), c=body*mix(uBounce,uAmb,.5*n.y+.5)*ao;
  if(nl*sun>0.){ vec3 H=normalize(uSun+V); float a=max(rough*rough,.002), a2=a*a, nh=max(dot(n,H),0.), nv=max(dot(n,V),1e-3), d=nh*nh*(a2-1.)+1.;
    float vis=.5/(nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2)); vec3 F=mix(vec3(.04),albedo,metal); F+=(1.-F)*pow(1.-max(dot(V,H),0.),5.);
    c+=uSunCol*nl*sun*(body+F*a2/(d*d)*vis); }
  return c; }
vec3 tone(vec3 c){ return max(c*uExpo,vec3(0.)); }
`

/* Shadows of the base and of the dish: two depth pictures seen from the sun. */
const builtShade = /* glsl */`
uniform highp sampler2DShadow tBase,tDish; uniform mat4 uBaseView,uDishView; uniform vec2 uCast;
float thrown(highp sampler2DShadow map,vec3 q,float px){ if(any(greaterThan(abs(q.xy-.5),vec2(.498)))||q.z>1.)return 1.;
  return .2*(texture(map,q)+texture(map,q+vec3(px,px*.4,0.))+texture(map,q+vec3(-px*.4,px,0.))+texture(map,q+vec3(-px,-px*.4,0.))+texture(map,q+vec3(px*.4,-px,0.))); }
float builtLight(vec3 at,vec3 n){ return thrown(tBase,(uBaseView*vec4(at+n*1.4,1.)).xyz,uCast.x)*thrown(tDish,(uDishView*vec4(at+n*.9,1.)).xyz,uCast.y); }
`

/** A patch of the ground, drawn at the water's level where it is under water. `patch`: first cell (x, z), cells a step. */
export const patchVertex = common + /* glsl */`
in vec4 patchAt; uniform float uRange; out vec3 vWorld; out float vDepth;
float surf(vec2 c){ return max(texel(ivec2(c)),level(c*CELL-HALF)); }
void main(){
  vec2 g=position.xz, c=patchAt.xy+g*patchAt.z, odd=mod(g,2.); float h=surf(c); vec3 p=vec3(c.x*CELL-HALF,h,c.y*CELL-HALF);
  /* Odd points slide onto the even ones as the patch gets far: no cracks and no pops. */
  float m=clamp((distance(p,cameraPosition)/(uRange*patchAt.z)-.70)/.27,0.,1.);
  vec2 even=c-odd*patchAt.z, at=m>=1.?even:mix(c,even,m);
  vWorld=vec3(at.x*CELL-HALF,m>=1.?surf(even):mix(h,surf(even),m),at.y*CELL-HALF);
  vec4 eye=viewMatrix*vec4(vWorld,1.); vDepth=-eye.z; gl_Position=projectionMatrix*eye; }
`

/** The sea past the map's edge. */
export const seaVertex = common + /* glsl */`
out vec3 vWorld; out float vDepth;
void main(){ vWorld=position; vec4 eye=viewMatrix*vec4(position,1.); vDepth=-eye.z; gl_Position=projectionMatrix*eye; }
`

/* Share of a pixel under water, for a smooth shoreline. The land and the water both use it. */
const shoreline = /* glsl */`
float wetness(float depth,float h){ return clamp(.5+depth/max(fwidth(h),.12),0.,1.); }
`

export const groundFragment = common + snowShader + mountainShader + builtShade + shoreline + /* glsl */`
uniform sampler2D tRoads,tNum; uniform vec4 uRunway;
in vec3 vWorld; out vec4 o;
float band(float d,float fw){ return clamp(.5-d/fw,0.,1.); } /* d<0: inside */
float box(vec2 p,vec2 c,vec2 h){ vec2 q=abs(p-c)-h; return max(q.x,q.y); }
vec2 rwLocal(vec2 p){ p-=uRunway.xy; return vec2(p.x*uRunway.z+p.y*uRunway.w,-p.x*uRunway.w+p.y*uRunway.z); }

/* The airfield, by formula: sharp from any distance. q: metres along and across the runway. */
void airfield(vec2 q, inout vec3 col, inout float rough, inout vec3 em){
  float fw=max(length(fwidth(q))*.8,.05); float n=texture(tGround,q/37.).b, n2=texture(tGround,q/310.).b;
  // Grass mown in stripes
  col=mix(col,vec3(.085,.135,.040)*(.75+.5*n2)*(.96+.08*step(0.,sin(q.y*.12))),band(box(q,vec2(0.,-330.),vec2(1960.,640.)),160.));
  float con=1e5;   // Concrete
  con=min(con,box(q,vec2(100.,-345.),vec2(860.,142.)));               // main apron
  con=min(con,box(q,vec2(-1180.,-345.),vec2(330.,85.)));              // heli apron
  con=min(con,box(q,vec2(1330.,-300.),vec2(270.,14.)));               // HAS taxi lanes
  con=min(con,box(q,vec2(1330.,-480.),vec2(270.,14.)));
  con=min(con,box(q,vec2(1055.,-390.),vec2(14.,104.)));
  con=min(con,box(q,vec2(1595.,-390.),vec2(14.,104.)));
  float hx=mod(q.x-1080.,120.)-60.; if(q.x>1090.&&q.x<1570.) con=min(con,max(abs(hx)-17.,abs(abs(q.y+390.)-90.)-62.));
  float asp=1e5;   // Asphalt
  float tw=box(q,vec2(0.,-190.),vec2(1613.,13.)); asp=min(asp,tw);
  float cx=1e5; for(int i=0;i<5;i++){ float x=i==0?-1600.:i==1?-800.:i==2?0.:i==3?800.:1600.; cx=min(cx,box(q,vec2(x,-105.),vec2(13.,75.))); }
  asp=min(asp,cx);
  asp=min(asp,box(q,vec2(-1180.,-230.),vec2(12.,30.))); asp=min(asp,box(q,vec2(1055.,-250.),vec2(12.,50.)));
  float st=1e5;    // Roads of the base
  st=min(st,box(q,vec2(-150.,-570.),vec2(1450.,6.)));
  st=min(st,box(q,vec2(-150.,-770.),vec2(1450.,6.)));
  st=min(st,box(q,vec2(-150.,-975.),vec2(1450.,6.)));
  for(int i=0;i<6;i++){ st=min(st,box(q,vec2(-1590.+float(i)*576.,-773.),vec2(6.,206.))); }
  st=min(st,box(q,vec2(-1590.,-640.),vec2(6.,360.)));
  vec3 cc=vec3(.36,.355,.335)*(.82+.3*n)*(.9+.2*n2);
  vec2 j=abs(fract(q/15.)-.5)*15.; float jl=max(band(7.5-j.x-.18,fw),band(7.5-j.y-.18,fw))*clamp(1.-fw/3.,0.,1.); cc*=1.-.35*jl;
  vec3 ac=vec3(.062,.064,.068)*(.8+.45*n)*(.9+.2*n2);
  float mc=band(con,fw), ma=band(asp,fw), ms=band(st,fw);
  float sh=band(box(q,vec2(0.),vec2(1680.,44.)),fw), rw=band(box(q,vec2(0.),vec2(1612.,32.)),fw);
  float edge=band(min(tw,cx)-9.,fw)*.7;
  col=mix(col,vec3(.17,.165,.145)*(.8+.4*n),max(edge,band(st-3.,fw)*.6));
  col=mix(col,ac*1.25,ms); col=mix(col,cc,mc); col=mix(col,ac*1.15,ma);
  col=mix(col,ac*1.7,sh); col=mix(col,vec3(.050,.052,.056)*(.85+.35*n)*(.88+.24*n2),rw);
  float ax=abs(q.x);
  // Yellow taxi lines
  float yl=max(band(abs(q.y+190.)-.45,fw)*step(ax,1600.), 0.);
  for(int i=0;i<5;i++){ float x=i==0?-1600.:i==1?-800.:i==2?0.:i==3?800.:1600.; yl=max(yl,band(max(abs(q.x-x)-.45,abs(q.y+111.)-79.),fw)); }
  yl=max(yl,band(max(abs(q.y+300.)-.4,abs(q.x-100.)-820.),fw));
  col=mix(col,vec3(.62,.40,.03),yl*ma*.95+yl*mc*.9*(1.-ma));
  // Stands on the apron
  vec2 pk=vec2(mod(q.x+760.,62.)-31.,q.y+400.); float pl=band(max(abs(pk.x)-.35,abs(pk.y)-34.),fw)*step(abs(q.x-100.),830.);
  col=mix(col,vec3(.62,.40,.03),pl*.8*mc);
  // Helicopter pads
  for(int i=0;i<4;i++){ vec2 h=q-vec2(-1420.+float(i)*160.,-345.); float r=length(h); float ring=band(abs(r-26.)-1.1,fw);
    float H=max(band(box(vec2(abs(h.x),h.y),vec2(6.5,0.),vec2(1.6,10.)),fw),band(box(h,vec2(0.),vec2(6.5,1.5)),fw)); col=mix(col,vec3(.72),max(ring,H)*.9*mc); }
  // Runway markings
  float w=0.; float ex=1600.-ax;                 // distance from the threshold
  float s=q.x>0.?1.:-1.; vec2 e=vec2(ex,q.y*s);
  w=max(w,band(max(abs(ax-1560.)*0.+abs(abs(q.y)-29.6)-.5,ax-1600.),fw));                         // edges
  w=max(w,band(max(abs(q.y)-.55,ax-1395.),fw)*band(abs(mod(q.x,60.)-30.)-18.,fw));                // centre line
  float bx=abs(mod(abs(q.y)-1.6,4.5)-2.25)-1.35;                                                  // threshold
  w=max(w,band(max(max(bx,abs(ex-37.)-23.),max(1.6-abs(q.y),abs(q.y)-28.6)),fw));
  w=max(w,band(max(abs(ex-6.)-1.5,abs(q.y)-29.),fw));
  w=max(w,band(max(abs(ex-420.)-32.,abs(abs(q.y)-11.)-4.),fw));                                   // aiming point
  for(int i=0;i<4;i++){ float d=float(i<1?0:i+1)*150.+190.; float m=i<1?3.:i<2?2.:1.; float yy=abs(q.y)-8.;
    float t=max(abs(ex-d)-11.5,max(abs(yy-(m*3.4)*.5)-(m*3.4)*.5,abs(mod(yy,3.4)-1.7)-1.05)); w=max(w,band(t,fw)); }
  vec2 nu=vec2((e.y+14.)/28.,(ex-74.)/34.);
  if(nu.x>0.&&nu.x<1.&&nu.y>0.&&nu.y<1.){ w=max(w,texture(tNum,vec2((s>0.?.5:0.)+(1.-nu.x)*.5,nu.y)).r); }
  w*=.72+.4*n; col=mix(col,vec3(.70,.70,.68),clamp(w,0.,1.)*rw);
  // Tyre marks
  float ru=exp(-pow((ex-520.)/330.,2.))*(exp(-pow((abs(q.y)-4.)/3.4,2.)))*(.45+.55*texture(tGround,vec2(q.x/900.,q.y/16.)).b); col=mix(col,vec3(.018),ru*rw*.75);
  float pv=max(max(max(rw,sh),max(ma,mc)),ms); rough=mix(rough,.86,pv);
  // Lights along the runway and taxiway, at night
  float lr=clamp(fw*1.2,.7,7.); float inten=min(1.,(.7*.7)/(lr*lr)*5.);
  vec2 l1=vec2(mod(q.x+30.,60.)-30.,abs(q.y)-34.); float g=exp(-dot(l1,l1)/(lr*lr))*step(ax,1610.);
  vec2 l2=vec2(mod(q.x+15.,30.)-15.,q.y); float g2=exp(-dot(l2,l2)/(lr*lr))*step(ax,1590.);
  vec2 l3=vec2(mod(q.x+20.,40.)-20.,abs(q.y+190.)-15.); float g3=exp(-dot(l3,l3)/(lr*lr))*step(ax,1600.);
  vec2 l4=vec2(ax-1612.,mod(q.y+2.5,5.)-2.5); float g4=exp(-dot(l4,l4)/(lr*lr))*step(abs(q.y),32.);
  em+=uNight*inten*(vec3(1.,.82,.5)*g*9.+vec3(1.)*g2*6.+vec3(.08,.22,1.)*g3*9.+vec3(.1,1.,.3)*g4*8.);
}

void main(){
  vec2 P=vWorld.xz; float D=distance(vWorld,cameraPosition), h=ground(P), wl=level(P), fwP=length(fwidth(P)); bool lake=wl>1.;
  if(wetness(wl-h,h)>=1.)discard; /* Water has a material of its own. */
  vec3 V=normalize(cameraPosition-vWorld), em=vec3(0.); float rough=1.;
  vec2 uv=mapUv(P); vec4 lie=texture(tN,uv); vec2 nt=lie.xy*2.-1.; float flanks=lie.z*2., stands=lie.w*2.-1.; vec3 N=normalize(vec3(nt.x,sqrt(max(1.-dot(nt,nt),.02)),nt.y)), N0=N;
  vec3 mk=texture(tMask,uv).rgb; float ao=mk.r, flow=mk.g, forest=mk.b;
  float m1=texture(tGround,P/5200.).b, m2=texture(tGround,P/1100.+.31).b, m3=texture(tGround,P/170.).b, m4=texture(tGround,P/24.).b;
  m4=mix(m4,.5,smoothstep(600.,2500.,D)); float tanS=length(N.xz)/N.y;
  /* Rock where it or its flanks are steep, sooner up high and on crests, which the wind keeps bare; soil gathers in
     gullies and holds under a wood. Above the meadows, scree. */
  Crag crag=cragAt(vWorld,N,D);
  float hi=smoothstep(500.,1900.,vWorld.y), exposed=smoothstep(250.,900.,vWorld.y),
    lean=max(tanS,flanks)+smoothstep(.06,.28,stands)*.45*exposed-smoothstep(.05,.25,-stands)*.18-smoothstep(.3,.8,forest)*.40*(1.-exposed),
    rocky=smoothstep(mix(.74,.46,hi),mix(1.06,.80,hi),lean+(crag.r2-.5)*.5+(m2-.5)*.35);
  float alp=smoothstep(1500.,2250.,vWorld.y+(m1-.5)*700.+(m2-.5)*300.);
  vec3 Nr=cragNormal(crag,N,mix(.35,1.,max(rocky,alp*.8))), rock=cragColour(crag,vWorld,m1,m2,flow,rocky);
  vec3 scree=vec3(.34,.325,.30)*(.72+.55*m3)*(.85+.3*m4);
  /* Meadow. */
  vec3 lush=mix(vec3(.105,.165,.038),vec3(.175,.215,.055),m2), dry=mix(vec3(.215,.200,.085),vec3(.165,.165,.070),m3);
  vec3 grass=mix(lush,dry,clamp(smoothstep(500.,1700.,vWorld.y)*.85+(m1-.5)*1.1-flow*.35,0.,1.)); grass*=.62+.52*m3+.26*m4;
  #if ROCK>1
    vec2 gn=(texture(tGround,P/21.).xy*2.-1.)*(1.-smoothstep(150.,1200.,D)); N=normalize(N+vec3(gn.x,0.,gn.y)*.42);
  #endif
  vec2 g2=texture(tGround,P/260.).xy*2.-1.; N=normalize(N+vec3(g2.x,0.,g2.y)*.16*smoothstep(.03,.2,tanS));
  vec3 col=mix(grass,scree,alp*(1.-smoothstep(.8,1.2,tanS))*.9);
  col=mix(col,rock,rocky); N=normalize(mix(N,Nr,max(rocky,alp*.7)));
  /* Wood: the floor under the trees, and all there is of them far away. */
  float fo=smoothstep(.18,.55,forest+(m3-.5)*.35); vec2 ft=texture(tGround,P/120.).xy*2.-1.;
  vec3 fc=mix(vec3(.024,.046,.019),vec3(.042,.068,.025),m2)*(.65+.75*m3); fo*=1.-rocky*.75;
  col=mix(col,fc,fo*.94); N=normalize(N+vec3(ft.x,0.,ft.y)*.75*fo); ao*=mix(1.,.8,fo);
  /* Beach by the sea, gravel by the lake, and a wet edge. */
  float bh=h-wl, be=(1.-smoothstep(lake?1.:2.,lake?5.:7.5,bh+(m3-.5)*4.))*(1.-rocky); col=mix(col,mix(vec3(.46,.40,.29),vec3(.30,.29,.26),lake?1.:0.)*(.8+.4*m3),be);
  col*=mix(1.,.5,1.-smoothstep(.0,1.6,bh));
  /* Snow. */
  float sn=snowCover(snowRise(vWorld.y,m1,m2,flow,N0.z),cragLedge(crag,Nr,N0),tanS,flow);
  col=mix(col,snowColour(m3),sn); rough=mix(1.,.62,sn); N=normalize(mix(N,snowNormal(crag,N0,g2),sn*.8));
  /* Roads. */
  float rd=texture(tRoads,uv).r*127.5, fr=max(fwP*.7,.8), rv=(1.-smoothstep(5.5,5.5+fr+1.5,rd))*min(1.,7./fwP);
  col=mix(col,vec3(.25,.24,.21)*(.8+.4*m4),(1.-smoothstep(8.,17.,rd))*.6*min(1.,14./fwP)); col=mix(col,vec3(.115,.112,.108)*(.85+.3*m4),rv);
  /* The airfield, and the pad of the dish with its rail. */
  vec2 q=rwLocal(P); if(abs(q.x)<2150.&&q.y>-1100.&&q.y<330.){ float r=1.; airfield(q,col,r,em); rough=min(rough,r); }
  vec2 dq=P-vec2(${f(islandDish.x)},${f(islandDish.z)}); float dr=length(dq); if(dr<470.){ float fw=max(fwP,.05);
    vec3 pc=vec3(.40,.395,.375)*(.8+.4*m4)*(.88+.24*m3);
    col=mix(col,vec3(.22,.215,.19)*(.8+.4*m3),band(dr-425.,8.)); col=mix(col,pc,band(dr-375.,fw));
    col=mix(col,vec3(.085),band(abs(dr-322.)-5.,fw)); col=mix(col,vec3(.70,.52,.05),band(abs(dr-338.)-.9,fw)); col=mix(col,pc*.6,band(abs(dr-215.)-10.,fw)); }
  float sun=hillLight(vWorld)*cloudLight(vWorld)*builtLight(vWorld,N0);
  o=vec4(tone(shade(col,N,V,rough,0.,sun,ao))+em,1.); }
`

/** What the wave grid (water/grid.ts) needs to know of the shore, before its own code. */
export const waterHead = common + /* glsl */`
uniform float uWaterLevel;
/* Metres to the shore, from the depth and the slope of the ground there. */
float shoreAt(vec2 p){ if(!onMap(p))return 160.; vec3 n=normalAt(mapUv(p)); return clamp((level(p)-ground(p))/max(.04,length(n.xz)/n.y),-99.,160.); }
float lakeShore(vec2 p){ return abs(level(p)-uWaterLevel)<.4?shoreAt(p):-99.; }
`

export const waterFragment = waterHead + snowShader + shoreline + /* glsl */`
in vec3 vWorld; in float vDepth; out vec4 o;
uniform sampler2D uSurface,tFoam; uniform float uLight;
float rangeFill(float d,float fw){ return 1.-smoothstep(-fw,fw,d); }
float lakeMetres=0.;
/* The author's colours: a dark blue sea, a green-blue lake, both pale over the shallows. */
vec3 islandBody(vec2 p,float metres,float grain){ bool lake=inLake(p);
  vec3 deep=lake?vec3(.010,.095,.120):vec3(.004,.030,.062), shoal=lake?vec3(.075,.36,.36):vec3(.055,.34,.36);
  vec3 c=mix(deep,shoal,exp(-metres*(lake?.045:.10))); return mix(vec3(.36,.33,.25),c,1.-exp(-metres*1.1)); }
/* The mountains as the water mirrors them. */
vec3 mirrored(vec3 at,vec3 V){ vec2 uv=mapUv(at.xz); vec3 n=normalAt(uv), mk=textureLod(tMask,uv,2.).rgb; float steep=length(n.xz)/n.y;
  vec3 c=mix(vec3(.13,.165,.055),vec3(.25,.245,.235),smoothstep(.55,.95,steep+smoothstep(1300.,2200.,at.y)*.5)); c=mix(c,vec3(.034,.056,.022),smoothstep(.2,.5,mk.b));
  c=mix(c,vec3(.80,.84,.90),snowCover(snowRise(at.y,.5,.5,mk.g,n.z),0.,steep,mk.g));
  return shade(c,n,V,1.,0.,textureLod(tLight,uv,0.).r*cloudLight(at),mk.r)*uExpo/max(.2,uLight); }
vec3 reflectedSky(vec2 q,vec3 R,float lod,float roughness){
  vec3 r=normalize(vec3(R.x,abs(R.y)+.004+.3*roughness,R.z)), p=vec3(q.x,vWorld.y,q.y); float t=35.,pt=0.; bool hit=false;
  for(int i=0;i<WSTEPS;i++){ vec3 s=p+r*t; if(s.y>3250.)break; if(onMap(s.xz)&&texel(ivec2((s.xz+HALF)/CELL+.5))>s.y){hit=true;break;} pt=t; t*=WSTEPS>18?1.30:WSTEPS>10?1.48:2.05; }
  if(hit){ for(int i=0;i<4;i++){ float m=.5*(pt+t); vec3 s=p+r*m; if(ground(s.xz)>s.y)t=m; else pt=m; } return mirrored(p+r*t,-r); }
  float m=max(dot(r,uSun),0.); return (mix(uHor,uZen,1.-exp(-r.y*3.2))+uSunCol*uSunlight*(pow(m,6.)*.035+pow(m,64.)*.05))/max(.2,uLight); }
${surfaceWater}
void main(){
  vec2 p=vWorld.xz; bool map=onMap(p); float wl=level(p), h=map?ground(p):-90., wet=map?wetness(wl-h,h):1.; bool lake=wl>1.;
  float fw=max(.02,length(fwidth(p))*.7); vec4 mid=texture(uSurface,p/869.); float shore=shoreAt(p);
  #ifdef WAVE_GRID
    gridZone(p);
  #else
    if(wet<=0.)discard;
    cutGrid(p,vec4(abs(wl-uWaterLevel)<.4?-shore:99.,0.,0.,0.));
  #endif
  lakeMetres=max(wl-h,0.); vec3 at=vec3(p.x,wl,p.y);
  sunShare=hillLight(at)*cloudLight(at);
  float shelf=lakeMetres/19., cloud=.30+.70*sunShare;
  vec3 c=water(p,fw,min(2400.,max(min(shore,40.)+3.,1200.*shelf*shelf)),mid.b,cloud);
  /* A thin ragged edge on the lake. The sea has breakers (water/surf.ts). */
  float foam=(1.-smoothstep(.2,2.6,lakeMetres+(texture(tFoam,p/43.+uSeconds*.012).b-.5)*4.5+sin(uSeconds*.7+lakeMetres*1.6)*.35))*(lake?.12:0.);
  c=mix(c,vec3(.75)*uAirTint*cloud,foam);
  o=vec4(max(c*uLight*.92,vec3(0.)),wet); }
`

export const TREE_CELLS = 16
/** Conifers, 256 to a tile of 256 m, placed by the shader where the mask has a wood. */
export const treeVertex = common + snowShader + treeSpot(TREE_CELLS) + /* glsl */`
uniform vec2 uTrees; out vec3 vC;
void main(){
  vec3 r; vec2 pw=treeSpot(r), uv=mapUv(pw); float r1=r.x, r2=r.y, r3=r.z;
  vec3 mk=textureLod(tMask,uv,0.).rgb; float away=distance(pw,cameraPosition.xz), fade=1.-smoothstep(uTrees.y*.8,uTrees.y,away+r3*uTrees.y*.12);
  float on=step(r3*.9+.08,mk.b)*fade; vC=vec3(0.); if(on<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float size=(13.+15.*r1*r1+5.*r2)*on, a=r2*6.283, wide=1.+.35*r3; mat2 turn=mat2(cos(a),sin(a),-sin(a),cos(a));
  float foot=ground(pw); vec3 at=vec3(pw.x,foot-1.,pw.y), v=position*size*vec3(wide,1.,wide), n=normal; v.xz=turn*v.xz; n.xz=turn*n.xz; at+=v;
  float up=position.y, ao=.45+.55*up; vec3 c=mix(vec3(.026,.049,.019),vec3(.058,.085,.029),r3*r1+.15*r2)*(.40+.85*up);
  /* Snow lies on the branches well above the line. */
  float sl=snowRise(foot,.5,.5+(r1-.5)*.6,mk.g,normalAt(uv).z); c=mix(c,vec3(.72,.77,.84),smoothstep(120.,520.,sl)*(.35+.55*up)*(.6+.4*r2));
  vec3 lit=normalize(n); float sun=hillLight(vec3(pw.x,foot,pw.y))*cloudLight(at);
  vC=c*(uSunCol*max(dot(lit,uSun),0.)*sun+mix(uBounce,uAmb,.5*lit.y+.5)*ao);
  gl_Position=projectionMatrix*viewMatrix*vec4(at,1.); }
`
export const treeFragment = common + 'in vec3 vC; out vec4 o; void main(){ o=vec4(tone(vC),1.); }'

/** Buildings, aircraft, ships and the dish (content/maps/islandStructures.js). */
export const builtVertex = common + /* glsl */`
in vec3 color; in float kind; out vec3 vWorld,vN,vC; out vec2 vQ; out float vK;
void main(){ vec4 w=modelMatrix*vec4(position,1.); vWorld=w.xyz; vN=mat3(modelMatrix)*normal; vC=color; vQ=uv; vK=kind; gl_Position=projectionMatrix*viewMatrix*w; }
`
export const builtFragment = common + builtShade + /* glsl */`
uniform sampler2D tGround; in vec3 vWorld,vN,vC; in vec2 vQ; in float vK; out vec4 o;
float hs(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
void main(){
  vec3 n=normalize(gl_FrontFacing?vN:-vN), V=normalize(cameraPosition-vWorld), em=vec3(0.); float rough=.8, metal=.03;
  int k=int(vK+.5); vec2 q=vQ; vec2 fw=fwidth(q)+1e-4; float f=max(fw.x,fw.y); float grime=texture(tGround,q/29.).b; vec3 pattern=vec3(1.); float lit=0.;
  if(k==1){ vec2 cl=vec2(4.2,3.6); vec2 id=floor(q/cl); vec2 u=abs(fract(q/cl)-.5)*cl; float w=clamp((1.25-u.x)/f+.5,0.,1.)*clamp((.85-u.y)/f+.5,0.,1.); w=mix(w,.33,smoothstep(1.2,4.,f));
      pattern=mix(pattern*(.86+.28*grime),vec3(.10,.13,.17),w); rough=mix(.85,.18,w); float on=step(.55,hs(id+floor(vWorld.xz/40.))); em+=uNight*w*on*vec3(1.6,1.05,.5); }
  else if(k==2){ float s=sin(q.x*5.2)*clamp(1.-f*1.2,0.,1.); pattern*=.88+.12*s+.16*(grime-.5); rough=.52; metal=.25; }
  else if(k==3){ vec2 j=abs(fract(q/6.)-.5)*6.; pattern*=(.82+.36*grime)*(1.-.22*clamp((max(j.x,j.y)-2.9)/f+.5,0.,1.)*clamp(1.-f,0.,1.)); rough=.93; }
  else if(k==4){ vec2 j=abs(fract(q)-.5); vec2 g=fwidth(q); float l=max(clamp((j.x-.485)/g.x+.5,0.,1.)*clamp(1.-g.x*3.,0.,1.),clamp((j.y-.485)/g.y+.5,0.,1.)*clamp(1.-g.y*3.,0.,1.)); vec2 id=floor(q); pattern*=(.955+.07*hs(id))*(1.-.42*l)*(.93+.14*texture(tGround,vWorld.xz/160.).b); rough=.46; metal=.08; }
  else if(k==5){ rough=.08; metal=.3; lit=uNight*.35; }
  else if(k==6){ float bl=.35+.65*step(.5,fract(uSeconds*.7+hs(floor(vWorld.xz/60.)))); em+=vC*(.6+6.*uNight)*bl; }
  else if(k==7){ em+=vC*(.15+7.*uNight); }
  else if(k==8){ rough=.38; metal=.35; pattern*=.94+.12*grime; }
  em+=vC*lit;
  float sun=hillLight(vWorld)*cloudLight(vWorld)*builtLight(vWorld,n);
  o=vec4(tone(shade(vC*pattern,n,V,rough,metal,sun,1.))+em,1.); }
`

/* ---------- Drawn once, over a square ---------- */

export const squareVertex = 'void main(){ gl_Position=vec4(position.xy,0.,1.); }'
const square = /* glsl */`
precision highp float; precision highp int; uniform highp sampler2D tH; uniform vec3 uKey; uniform vec2 uSize; out vec4 o;
#define T(c) texelFetch(tH,clamp(c,ivec2(0),ivec2(2047)),0).r
`
/** RG: the normal. B: how steep the ground 48 m around is, 0-2. A: how far the place stands out of it, -1 to 1 for 24 m
either way. A crest is level at its very top, so the slope there alone would call it a meadow. */
export const normalPass = square + /* glsl */`
void main(){ ivec2 c=ivec2(gl_FragCoord.xy); float x=T(c-ivec2(1,0))-T(c+ivec2(1,0)), z=T(c-ivec2(0,1))-T(c+ivec2(0,1)); vec3 n=normalize(vec3(x,24.,z));
  const ivec2 ring[8]=ivec2[8](ivec2(4,0),ivec2(3,3),ivec2(0,4),ivec2(-3,3),ivec2(-4,0),ivec2(-3,-3),ivec2(0,-4),ivec2(3,-3));
  float h=T(c), sum=0., squares=0.; for(int i=0;i<8;i++){ float d=T(c+ring[i])-h; sum+=d; squares+=d*d; }
  o=vec4(n.xz*.5+.5,sqrt(squares*.25)/96.,.5-sum/384.); }
`
/** Shadows of the mountains: R on the ground, G 200 m over it. */
export const hillPass = square + /* glsl */`
float hb(vec2 g){ vec2 f=fract(g); ivec2 c=ivec2(floor(g)); return mix(mix(T(c),T(c+ivec2(1,0)),f.x),mix(T(c+ivec2(0,1)),T(c+ivec2(1,1)),f.x),f.y); }
void main(){ vec2 g=gl_FragCoord.xy/uSize*2048.-.5; float h0=max(hb(g),0.), l=length(uKey.xz); vec2 d=uKey.xz/max(l,1e-3); float ta=uKey.y/max(l,1e-3), a=1., b=1., t=2.;
  for(int i=0;i<96;i++){ vec2 q=g+d*t; if(q.x<0.||q.y<0.||q.x>2047.||q.y>2047.)break; float hq=hb(q), r=h0+t*12.*ta; if(r>3400.)break;
    float w=t*12.*.022+7.; a=min(a,(r+4.-hq)/w*.5+.5); b=min(b,(r+200.-hq)/w*.5+.5); t+=1.+t*.035; }
  o=vec4(clamp(a,0.,1.),clamp(b,0.,1.),1.,1.); }
`
/** The quick picture and the sharp one, or a blend while one takes over. */
export const mixPass = /* glsl */`
precision highp float; uniform sampler2D tDraft,tSharp; uniform float uSharp; uniform vec2 uSize; out vec4 o;
void main(){ vec2 uv=gl_FragCoord.xy/uSize; o=mix(texture(tDraft,uv),texture(tSharp,uv),uSharp); }
`
