/*
Shaders of the volumetric weather, ported from example/Strata-Weather.html. Lengths are in km here,
unlike the rest of the game. Changed from the example: heights count from each map's own floor
(`groundLow`), the ground comes from a height texture of the map, the shadows follow `key` (the sun,
or the moon at night), and the sheet's names for the frame come from the flight. The high ice is soft
patches, not fibres, and storm clouds are entered with short steps: both used to show as stripes.
*/

/** Of the sun's disc in the sky, radians: 1.7° across, as wide as the night's moon. Three times the real one,
 * for a wide view on a screen shows everything smaller than the eye would. */
export const SUN_RADIUS = .01484
/** Cosines of the disc's outer edge and of where it is whole. */
const sunEdge = [1, .78].map(share => Math.cos(SUN_RADIUS * share).toFixed(8)).join()

/** Every uniform the passes share, and the functions they all use. */
export const cloudBase = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler3D;
uniform sampler3D vol;
uniform sampler2D blurSource,haloMap,polarMap,heightTex,blue,distanceMap,cloudMap,zMap,oldCloud,oldData,shadeMap;
uniform vec3 moonDir,arcLow,arcMid,arcHigh,arcPink,lastEye,eye,sun,key,sunRGB,zen,hzn,boltPos,boltEnd,boltRGB,advect,flightV,particleFlow,gust;
uniform vec2 blurAxis,px,cpx,windOff,cloudOff,shadowOrigin;
uniform mat3 axis;uniform mat4 lastVP;
uniform float clock,aspect,focal,base,thick,cover,rho,scale,rain,moist,fog,vis,sheet,storm,bow,detail,steps,lights,lightSteps,spark,ambient,scatter,daylight,evo,turb,phase,taa,shafts,shadows,bank,ice,sand;
uniform float arcTime,arcWave,arcArea,arcAltitude,arcPower,arcPulse,groundLow,heightSpan,shadeBase,landEnd;
uniform vec4 lowDeck;uniform float deckSlant;
const float PI=3.14159265;
float sat(float x){return clamp(x,0.,1.);}
float sq(float a){return a*a;}
float hash(vec2 p){vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 id=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(id),hash(id+vec2(1,0)),f.x),mix(hash(id+vec2(0,1)),hash(id+1.),f.x),f.y);}
vec3 ray(vec2 uv){return normalize(axis*vec3((uv*2.-1.)*vec2(aspect,1.)*focal,-1.));}
// Ground height in km. Past the map it stays at the edge's height.
float heightAt(vec2 p){return textureLod(heightTex,p/heightSpan+.5,0.).r;}
float att(vec3 p){vec3 b=boltEnd-boltPos;vec3 to=p-boltPos;vec3 d=to-b*sat(dot(to,b)/max(.01,dot(b,b)));return spark*exp(-.38*dot(d,d));}
// Light that gets through the clouds at a point (km), read where its ray to the sun crosses the map.
float shadowAt(vec3 p){vec2 u=(p.xz-key.xz*(p.y-shadeBase)/max(.19,key.y)-shadowOrigin)/48.;return mix(1.,textureLod(shadeMap,.5+u,0.).r,1.-smoothstep(.40,.5,max(abs(u.x),abs(u.y))));}
float mie(float mu,float g){return (1.-g*g)/pow(max(.0005,1.+g*g-2.*g*mu),1.5);}
// Ground stops being drawn at landEnd, km. It fades into the sky, clouds included, before that.
float goneAt(float z){return z>89.?0.:smoothstep(.5,.96,z/landEnd);}
// Heights count from the floor of the map.
float aerial(vec3 p,float d){
 float a=exp(-max(.0,eye.y-groundLow-.07)*.25),b=exp(-max(.0,p.y-groundLow-.07)*.25);
 return exp(-d*(mix(2.13/vis,.022,bank)+fog*.054*(1.-bank)+moist*.006)*(.15+.27*(a+b)+.31*sqrt(a*b)));
}
vec3 air(vec3 rd){
 float mu=dot(rd,sun);
 return hzn*vec3(.63,.78,.93)*(1.-.25*sat(rd.y*2.))+sunRGB*(.022*min(mie(mu,.76),15.)+.027*max(0.,mu))*scatter;
}
`

/** The sky without clouds: air, sun, stars, moon, eclipse and aurora. */
export const skyShader = /* glsl */ `
// The moon's near side as a disc (scripts/sky/moon.py). X and Y: right and up around the moon and the sun.
uniform sampler2D moonMap;
uniform vec3 moonX,moonY,sunX,sunY,sunDisc;
// Middle of the moon from the middle of the sun (radians), share of the sun that shows, moon in sight 0-1.
uniform vec4 eclipse;
// The moon's radius and one pixel, radians.
uniform float moonSize,pixel;
// Fine work on sunlight, 0 = off: haze lit from behind, bright edges, shade in folds, and glow of a hazy sky (0 in clear air).
uniform vec4 refine;
const float SUN=${SUN_RADIUS};
// The sun with the moon in front of it. 'glow' is the light of the air around the sun, 'hide' what the moon covers.
// 'near': 1 around the sun, 0 where this ends.
vec3 eclipsedSun(vec2 q,float near,vec3 glow,out float hide){
 vec2 m=q-eclipse.xy;
 float r=length(m),edge=max(.75*pixel,.00012);
 hide=(1.-smoothstep(moonSize-edge,moonSize+edge,r))*eclipse.w;
 // The air glows in front of the moon too, so nobody sees it come: the sun just loses a piece of its edge.
 // The glare gives way as the piece grows, or it would drown it. Only near the end the moon itself shows, dark.
 float cover=1.-eclipse.z;
 vec3 col=glow/(1.+3.2*smoothstep(0.,.36,cover)*near*glow.g)*(1.-.93*hide*smoothstep(.86,.995,cover));
 float total=smoothstep(.955,1.,cover)*eclipse.w*near;
 if(total>0.){
  float s=length(q)/SUN;
  vec2 a=q/max(length(q),1.e-6);
  // Long streamers near the sun's equator, short plumes at its poles.
  float streams=.5+.9*sq(noise(a*2.3+7.))+.5*noise(a*9.+3.)*noise(a*21.);
  float reach=mix(2.9,1.9,sq(a.x*.94+a.y*.34));
  float corona=1.15*exp(-(s-1.)*4.2)+.62*streams*pow(max(s,1.),-reach-.8)+.09*pow(max(s,1.),-1.25);
  col+=vec3(.93,.97,1.06)*corona*total*(1.-hide);
  // The chromosphere: a thin red rim with a few flames.
  float flame=smoothstep(.62,.9,noise(a*5.2+11.));
  col+=vec3(1.,.17,.25)*(.8+2.4*flame)*exp(-max(0.,s-1.)*mix(34.,13.,flame))*total*(1.-hide);
  // Light from the Earth on the dark side.
  vec2 face=m/moonSize;
  col+=texture(moonMap,face*.5+.5).rgb*vec3(.62,.8,1.)*.02*total*hide;
 }
 // The last and the first sliver outshine everything: the diamond ring.
 float bead=smoothstep(0.,.0025,eclipse.z)*(1.-smoothstep(.012,.075,eclipse.z))*eclipse.w*near;
 if(bead>0.){
  float d=length(q+normalize(eclipse.xy+1.e-7)*SUN*.99)/SUN;
  col+=vec3(1.,.96,.9)*bead*(1.-.6*hide)*(9.*exp(-d*d*16.)+.95*exp(-d*1.9)+.12*exp(-d*.5));
 }
 return col;
}
vec3 arcSky(vec3 d){
 if(arcPower<=.001||d.y<=0.)return vec3(0.);
 vec3 local=transpose(axis)*d;
 vec2 p=.5+local.xy/(max(.0001,-local.z)*focal*vec2(aspect,1.))*.5;
 if(any(greaterThan(abs(p-.5),vec2(.5))))return vec3(0.);
 vec3 col=texture(polarMap,p).rgb;
 if(detail>1.5||detail<.5){
  vec2 dx=vec2((detail<.5?1.08:.84)/float(textureSize(polarMap,0).x),0.);
  col=.48*col+.26*(texture(polarMap,p+dx).rgb+texture(polarMap,p-dx).rgb);
 }
 if(detail<.5)return arcPower*col*1.16;
 vec3 wide=texture(haloMap,p).rgb;
 return arcPower*(col*.76+wide*.60);
}
float starLayer(vec2 p,float scaleStar,float threshold){
 vec2 x=p*scaleStar,i=floor(x);
 float power=hash(i+5.);
 vec2 q=fract(x)-.17-.66*vec2(hash(i+63.),hash(i-19.));
 float size=.05+.09*pow(power,42.);
 return smoothstep(threshold,1.,power)*exp(-dot(q,q)/sq(size));
}
vec3 atmosphere(vec3 rd){
 float h=max(0.,rd.y),mu=dot(rd,sun),m=1./(h+.13*pow(1.-h,4.)+.015);
 vec3 beta=vec3(.078,.152,.308)*exp(-eye.y*.105);
 vec3 tr=exp(-beta*m);
 float rayleigh=.75*(1.+mu*mu);
 vec3 sky=zen*(.8+.28*rayleigh)*(.6+1.85*(1.-tr));
 sky=mix(sky,hzn,sat(pow(1.-h,4.3)*.93+max(0.,-rd.y)*3.));
 float glow=(.011*mie(mu,.77)+.0016*mie(mu,.94)+.00009*mie(mu,.988))*scatter;
 // Damp and dusty air scatters the sun wider, most of all low over the horizon.
 glow+=refine.w*min(mie(mu,.72),14.)*(.35+.65*pow(1.-h,6.))*scatter;
 float hide=0.;
 vec3 shine=sunRGB*glow;
 if(eclipse.w>0.&&mu>.9)shine=eclipsedSun(vec2(dot(rd,sunX),dot(rd,sunY)),smoothstep(.9,.985,mu),shine,hide);
 sky+=(shine+sunDisc*smoothstep(${sunEdge},mu)*12.*(1.-hide))*(1.-.89*storm*(1.-smoothstep(base,base+thick,eye.y)));
 if(rd.y>0.){
  vec3 glowArc=arcSky(rd);
  if(daylight<.62){
   vec2 st=rd.xz/(rd.y+1.);
   float night=(1.-smoothstep(0.,.62,daylight))*smoothstep(.035,.23,rd.y)*(1.-hide);
   float stars=starLayer(st,185.,.954)*.82+starLayer(st+6.2,346.,.959)*.32;
   float moonDot=dot(rd,moonDir);
   float halo=exp(-max(0.,1.-moonDot)*54.)*.073+exp(-max(0.,1.-moonDot)*620.)*.24;
   float disk=smoothstep(.99989,.999918,moonDot);
   vec3 face=disk>0.?texture(moonMap,vec2(dot(rd,moonX),dot(rd,moonY))/.0149*.5+.5).rgb:vec3(0.);
   // There is one moon: while it covers the sun, it is not here.
   sky+=night*(1.-eclipse.w)*(vec3(.51,.71,1.)*halo+vec3(.96,.99,1.)*disk*face*2.1);
   // They wait for the last light of an eclipse.
   sky+=night*(1.-eclipse.w*smoothstep(0.,.12,eclipse.z))*vec3(.82,.91,1.)*stars/(1.+glowArc.g*1.6);
  }
  sky+=glowArc;
 }
 return sky;
}
`

/** Cloud density. field.ts holds the same formula for the CPU: keep the two in step. */
export const densityShader = /* glsl */ `
// The sheet and tower envelopes blend continuously through preset changes.
float topY(){return base+thick*(1.12+storm*.96);}
// Share of the map's low deck at a point (MapAir.lowDeck), 0–1. Kept in step with field.ts.
float deckAt(vec2 p){return lowDeck.z<=0.?0.:smoothstep(lowDeck.x,lowDeck.y,p.y-deckSlant*min(p.x,0.)+.55*sin(p.x*.9)+.3*sin(p.x*2.3+1.));}
float baseAt(vec2 p){return base-lowDeck.z*deckAt(p);}
vec3 coords(vec3 p){
 p.xz=(p.xz-cloudOff)/scale;
 p.x+=.16*p.y+.16*turb*sin(p.z*.9+evo);
 p.y+=evo*.18;
 return p;
}
float field(vec3 p,float lod,bool fine){
 float low=deckAt(p.xz),cover=mix(cover,max(cover,lowDeck.w),low),rho=mix(rho,max(rho,.8),low);
 float h=(p.y-base+lowDeck.z*low)/thick;
 if(h<-.14||h>1.12+storm*.96||cover<.001)return 0.;
 vec3 x=coords(p);
 vec4 region=textureLod(vol,vec3(x.x*.033,.07+evo*.008,x.z*.033),lod);
 float tower=smoothstep(.34,.71,region.b)*storm;
 float summit=mix(.60+region.r*.69,.36+.3*region.r,sheet)+tower*1.42;
 float slab=0.;
 if(sheet>.12&&h<.58){
  vec4 curl=textureLod(vol,vec3(x.x*.109,x.z*.109,evo*.02+.54),lod);
  slab=(curl.b-.5)*.21+(region.b-.5)*.11;
  slab+=(textureLod(vol,x*.34+curl.r*.22,lod).r-.5)*.085;
  slab=clamp(slab,-.075,.16)*smoothstep(.12,.69,sheet)*(1.-smoothstep(.18,.58,h));
 }
 float y=(h+.07*(region.b-.5)+slab)/summit;
 if(y<=0.||y>=1.)return 0.;
 float anvil=smoothstep(.65,.9,y)*tower;
 float profile=smoothstep(0.,.115,y)*(1.-smoothstep(.32+.36*sheet+.28*anvil,1.,y));
 vec3 q=vec3(x.x*.111,x.y*.139,x.z*.111)+vec3(.71,.33,.41);
 vec4 n=textureLod(vol,q,lod);
 float m=n.r+.52*(region.b-.5)+.65*(cover-.5)+.14*sheet+.12*anvil;
 m-=.418+.34*(1.-profile)+.09*y;
 // Fractured stratocumulus under a higher convective layer.
 float scud=smoothstep(.0,.072,h+slab)*(1.-smoothstep(.11,.26,h+slab));
 m=mix(m,max(m,n.g*.45+region.r*.35-.36),scud*sat(sheet*1.8));
 m-=sheet*(.095+.52*(.5-n.r));
 m-=sheet*.22*smoothstep(.12,.27,h)*(1.-smoothstep(.29,.42,h));
 if(m<-.14)return 0.;
 if(fine&&detail>.5){
  vec4 w=textureLod(vol,q*3.64+vec3(evo*.07,-evo*.05,0.)+n.g*turb*.13,lod);
  m+=((w.g-.55)*.37+(w.b-.5)*.12)*(1.-smoothstep(1.32,2.4,lod));
  if(detail>1.5 && lod<1.2)m+=(textureLod(vol,q*13.6+vec3(.3,evo*.1,.8),lod+.22).g-.49)*.125*(1.-smoothstep(.68,1.2,lod));
 }
 // A soft density threshold integrates very fine wisps without binary speckles.
 float soft=.019+.013*lod;
 float optical=m>=soft?m:sq(max(0.,m+soft))/(4.*soft);
 return sat(optical*4.7)*smoothstep(.0,.06,y)*(1.-smoothstep(.81,1.,y))*rho*smoothstep(.0,.14,cover);
}
`

export const fullScreen = `precision highp float;in vec3 position;out vec2 uv;
void main(){uv=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}`
const target = 'in vec2 uv;layout(location=0) out vec4 color;\n'

/** Distance to the scene in km, from its depth. 90 = sky, which leaves the depth cleared to 1. */
export const distanceShader = /* glsl */ `precision highp float;
uniform sampler2D sceneDepth;uniform mat4 unproject;
in vec2 uv;layout(location=0) out vec4 color;
void main(){
 float z=texelFetch(sceneDepth,ivec2(gl_FragCoord.xy),0).r;
 vec4 p=unproject*vec4(uv*2.-1.,z*2.-1.,1.);
 color=vec4(z>=1.?90.:min(89.,length(p.xyz/p.w)*.001),0.,0.,1.);
}`

/** Sunlight through the clouds over 48 × 48 km around the eye. */
export const shadeShader = target + /* glsl */ `
void main(){
 vec2 p=(uv-.5)*48.+shadowOrigin;
 float floorY=base-lowDeck.z*deckAt(p),L=0.,dist=topY()-floorY;vec2 slope=key.xz/max(.19,key.y);
 float count=lights*3.+2.;
 for(int i=0;i<15;i++){
  if(float(i)>=count)break;float h=floorY+(float(i)+.5)*dist/count;
  L+=field(vec3(p.x+slope.x*(h-shadeBase),h,p.y+slope.y*(h-shadeBase)),.72,false);
 }
 color=vec4(.12+.88*exp(-L*dist*3./count),0.,0.,1.);
}`

/** Marches clouds, high ice, god rays and fog. RGB is their light, alpha what they let through. */
export const marchShader = target + /* glsl */ `layout(location=1) out vec4 dataOut;
vec3 lighting(vec3 p,float depth,float density,float lod,float mu){
 float tau=0.,stride=.125+.018*depth,offset=.05;
 int count=int(lightSteps);
 for(int j=0;j<8;j++){
  if(j>=count)break;
  vec3 loc=p+sun*offset;
  tau+=field(loc,lod+.28+float(j)*.23,detail>2.5&&j<2)*stride*6.;
  offset+=stride;stride*=1.57;
 }
 float h=sat((p.y-baseAt(p.xz))/(thick*(.92+.55*storm)));
 if(sheet>.15){
  float billows=textureLod(vol,coords(p)*.135+vec3(.12,.63,.05),lod).r;
  h+=sheet*max(0.,.61-billows)*.38;
 }
 float forward=mie(mu,.62)*.25+.07*mie(mu,.84);
 float direct=(.83+forward*scatter+.11*mie(mu,-.38))*exp(-tau);
 float multiple=.29*exp(-tau*.31);
 if(detail>1.5)multiple+=.13*exp(-tau*.095)+.035*exp(-tau*.04);
 float powder=1.-exp(-density*5.);
 vec3 amb=mix(vec3(.11,.165,.28),vec3(.72,.83,1.),smoothstep(-.15,.77,h));
 amb*=ambient*(.055+daylight*.62)*(.95-.34*sheet-.42*storm)*mix(.77,1.,powder);
 vec3 col=amb+sunRGB*(direct+multiple)*mix(.72,1.,powder)*(1.-.62*storm);
 if(daylight<.85){
  float lunar=pow(max(0.,dot(moonDir,normalize(p-eye))),10.);
  col+=(1.-daylight)*vec3(.035,.054,.107)*(.34+.7*h)*(.62+.7*lunar)*(.95-.73*storm);
  col+=mix(arcLow,arcMid,.6)*arcPower*.047*(.11+.89*h)*(.96-.64*sheet);
 }
 if(spark>.001)col+=boltRGB*att(p)*(1.65+density*1.6);
 return col;
}
void main(){
 vec3 rd=ray(uv);float terrain=texture(distanceMap,uv).r,gone=goneAt(terrain),limit=gone>0.?55.:min(terrain,55.);
 float dy=abs(rd.y)<.0001?.0001:rd.y;
 float a=(base-lowDeck.z-.14*thick-eye.y)/dy,b=(topY()-eye.y)/dy;
 float start=max(0.,min(a,b)),endT=min(limit,max(a,b));
 // Use a small, balanced sub-step instead of moving a full interval every frame.
 // With temporal filtering disabled all samples use deterministic midpoints.
 float blueOffset=texelFetch(blue,ivec2(gl_FragCoord.xy)&127,0).r-.5;
 float deltaSample=blueOffset*phase;
 float jitter=.5+deltaSample*.16;
 float trans=1.,moment=0.,mu=dot(rd,sun);vec3 sum=vec3(0.),haze=air(rd),lit=vec3(0.);int litAt=-9;
 // High-altitude ice clouds are integrated separately to avoid marching a clear gap.
 float iceH=max(10.6,topY()+.8);
 float tc=0.,ice=0.;
 vec3 iceLight=haze;
 float s0=(iceH-.26-eye.y)/dy,s1=(iceH+.26-eye.y)/dy;
 float i0=max(0.,min(s0,s1)),i1=min(limit,max(s0,s1));
 if(i1>i0&&cover>.025){
  tc=(i0+i1)*.5;
  // Seen flat, one pixel covers kilometres of it: blur what the pixel cannot show. The patches would
  // also squash into thin lines, so towards the horizon the ice becomes an even veil.
  float iceLod=clamp(log2(max(1.,tc*2.*focal*cpx.y/max(.02,abs(dy))*4.)),0.,3.);
  float even=1.-.8*smoothstep(.12,.6,abs(dy));
  // Soft patches, about as long as they are wide, read once in the middle of the layer. The example
  // stretches the noise into long fibres and sums it along the ray, which smears it further: over a
  // storm that looks like brush strokes. Turned off the axes of the noise's lattice.
  vec2 p=mat2(.84,.54,-.54,.84)*((eye+rd*tc).xz-windOff*1.85);
  vec3 w=vec3(p.x*.042,evo*.006,p.y*.051);
  vec4 warp=textureLod(vol,w*.62+vec3(.26,evo*.014,.1),iceLod);
  w.xz+=(warp.bg-.5)*.035;
  float patches=textureLod(vol,w,iceLod+.8).r+.24*(textureLod(vol,w*2.7,iceLod+2.).b-.5);
  // The layer is thickest in its middle: the mean of 1 - y² over the part the ray crosses.
  float y0=(eye.y+dy*i0-iceH)*3.846,y1=(eye.y+dy*i1-iceH)*3.846;
  ice=mix(smoothstep(.32,.82,patches),.3,even)*max(0.,1.-(y0*y0+y0*y1+y1*y1)/3.);
  ice=(1.-exp(-ice*.29*(i1-i0)))*sat(cover*2.)*(1.-smoothstep(27.,52.,tc))*(tc>terrain?gone:1.);
  iceLight=mix(haze,hzn*.58+sunRGB*.88,aerial(vec3(0.,iceH,0.),tc));
  if(dy<0.){sum=iceLight*ice;trans=1.-ice;moment=tc*ice;}
 }
 if(endT>start&&cover>.001){
  float span=endT-start;
  // Quadratic spacing gives small steps around the eye and progressively coarser distant samples.
  float k=sat((span-3.)*.069)*.89;
  float n=min(steps,max(12.,span/(.021+.004*start)));
  float invN=1./n;
  float clearT=start;bool thin=true;
  for(int j=0;j<160;j++){
   float i=float(j);
   if(i>=n||trans<.015)break;
   // Integrate the exact extent of a cell, including a partial final interval.
   // All rays keep the same integer grid, even after crossing empty regions.
   float u0=i*invN,u1=min(1.,(i+1.)*invN);
   float t0=start+span*mix(u0,u0*u0,k);
   float ds=span*(u1-u0)*mix(1.,u0+u1,k);
   float t=t0+ds*(.5+deltaSample*mix(.45,1.,smoothstep(3.,14.,t0)));
   vec3 p=eye+rd*t;
   float footprint=max(ds*.62,t*2.*focal*cpx.y);
   float lod=clamp(log2(max(1.,footprint*8.6)),0.,2.4);
   float level=max(lod,smoothstep(16.,30.,t)*2.4);
   float den=field(p,level,t<30.);
   if(den<.00015){thin=true;clearT=t;continue;}
   // Storm cloud turns opaque within a few long steps, and its surface would show them as bands.
   // Halve back to where it begins, and go on from there with four short steps in place of each,
   // until little shows through. Calm weathers have no such walls of cloud.
   bool opaque=den>.06&&ds>.1,split=opaque&&storm>.1&&trans>.12&&t<26.;
   // At low optical depth, refine density only. Reuse the same light estimate.
   if(!split&&detail>.5&&den<.38&&ds>.045&&level<2.2){
    vec3 halfStep=rd*(ds*.295);
    float a0=field(p-halfStep,level,true),a1=field(p+halfStep,level,true);
    float refine=(1.-smoothstep(.12,.38,den))*smoothstep(.045,.14,ds);
    den=mix(den,.44*den+.28*(a0+a1),refine);
   }
   float from=t0,len=ds,parts=split?4.:1.;
   if(split&&thin){
    float a=clearT,b=t;
    for(int i=0;i<5;i++){float m=.5*(a+b);if(field(eye+rd*m,level,t<30.)>.06)b=m;else a=m;}
    from=b;len=t0+ds-b;
   }
   thin=!opaque;clearT=t;
   for(float m=0.;m<parts;m++){
    if(trans<.015)break;
    float size=ds;
    if(split){
     size=len/parts;t=from+size*(m+.5);p=eye+rd*t;
     den=field(p,level,t<30.);
    }
    float opacity=(1.-exp(-den*size*6.6))*(t>terrain?gone:1.);
    vec3 source=mix(hzn*.46,sunRGB*.65+hzn*.5,sat((p.y-baseAt(p.xz))/thick));
    if(detail>.5||t<18.){
     // The light changes slowly along a ray, so one lookup between two samples serves both.
     if(split?m==0.||m==2.:j-litAt>1){lit=lighting(p+rd*size*.5,t,den,lod,mu);litAt=j;}
     source=mix(lit,source,detail>.5?0.:smoothstep(12.,18.,t));
    }
    float viewT=aerial(p,t);
    source=mix(haze,source,viewT*(1.-smoothstep(37.,55.,t)));
    sum+=trans*opacity*source;moment+=t*trans*opacity;
    trans*=1.-opacity;
   }
  }
 }
 if(dy>0.){sum+=trans*ice*iceLight;moment+=trans*tc*ice;trans*=1.-ice;}
 float depth=trans<.999?moment/(1.-trans):min(terrain,42.);
 if(shafts>.5&&sun.y>.015&&eye.y<base&&cover>.12){
  float len=min(min(limit,mix(limit,depth,smoothstep(.0,.17,1.-trans))),min(16.,(base-eye.y)/max(.001,rd.y)));
  float lit=0.,cnt=3.+lights*2.;
  for(int i=0;i<12;i++){
   if(float(i)>=cnt)break;
   vec3 p=eye+rd*(len*(float(i)+jitter)/cnt);
   lit+=shadowAt(p);
  }
  float beam=lit/cnt*(1.-exp(-len*(.022+moist*.043)))*(.016+.037*mie(mu,.69));
  sum+=sunRGB*beam*scatter;
 }
 // Integrate a drifting inversion layer and suspended material, including terrain occlusion.
 // The atmospheric tail above the local layer still uses the analytic aerial model.
 float dust=sand*rain, flurry=ice*rain, liquid=max(0.,rain-dust-flurry);
 float str=sat(.88*fog+.12*moist);
 float load=bank*str+fog*fog*.34+rain*.086;
 // Dense cores live near the ground. Keep gaps and wind-scoured pockets at ridge level.
 if(load>.026){
  // The example's valley floor is .33 km up.
  float lift=groundLow-.33;
  float ceiling=mix(2.55,3.85,sat(dust+flurry*.77))+lift;
  float f0=(groundLow-.04-eye.y)/dy,f1=(ceiling-eye.y)/dy;
  float nearT=max(0.,min(f0,f1)), farT=min(min(terrain,36.),max(f0,f1));
  farT=min(farT,mix(farT,min(depth,farT),smoothstep(.1,.86,1.-trans)));
  if(farT>nearT){
   float ft=1.,mass=0.,nf=6.+4.*detail;
   vec3 scatterSum=vec3(0.);
   float glare=clamp(mie(mu,.69),.06,8.);
   vec3 mistTint=mix(hzn*.68+vec3(.21,.22,.235)*daylight,vec3(.66,.76,.89)*(.048+daylight),flurry);
   mistTint=mix(mistTint,vec3(.55,.251,.086)*(.058+daylight),sat(1.22*dust));
   // Thick fog is greyer than in the example: the green HUD must stay readable on it.
   mistTint*=1.-.3*sat(bank*1.2)*(1.-dust);
   float fall=1.-smoothstep(0.,.75,nearT);
   float dist=farT-nearT;
   for(int j=0;j<19;j++){
    if(float(j)>=nf||ft<.012)break;
    float u=(float(j)+jitter)/nf;
    float k=.86*fall;
    float t=nearT+dist*mix(u,u*u,k);
    float ds=dist*mix(1.,max(.15,2.*u),k)/nf;
    vec3 loc=eye+rd*t;
    vec3 q=loc;q.xz-=windOff;
    float localH=heightAt(loc.xz);
    float agl=max(.0,loc.y-max(groundLow,localH));
    vec4 big=textureLod(vol,vec3(q.x*.125,q.y*.26+evo*.085,q.z*.125),.2);
    vec4 small=textureLod(vol,q*vec3(.43,.81,.43)+big.r*(.34+.35*turb)+vec3(0.,evo*.11,.0),.35);
    float billow=(big.b-.5)*1.19+(small.r-.49)*.74;
    float inversion=1.-smoothstep(1.06,2.09,loc.y-lift-.9*billow);
    float lifting=1.-smoothstep(1.43,ceiling,loc.y-.65*billow);
    float pool=max(inversion,.73*exp(-agl*3.6)*(1.-smoothstep(1.42,2.53,loc.y-lift)));
    float curtain=mix(pool,lifting,sat(dust*1.35+flurry*1.28+liquid*.74));
    float ragged=max(.015,1.+billow*(1.08+.8*turb));
    float core=1.-smoothstep(.3,1.62,agl);
    float kernel=load*(.098+bank*.88+.72*bank/max(1.,vis));
    float localExt=kernel*curtain*ragged*mix(.54,1.24,core);
    localExt+=rain*(.045+liquid*.079)*lifting*ragged;
    localExt+=dust*exp(-agl*3.1)*(.39+1.24*small.g);
    float opacity=1.-exp(-max(0.,localExt)*ds);
    if(opacity<.0001)continue;
    float shade=mix(1.,shadowAt(loc),shadows);
    vec3 light=mistTint*ambient*(.58+.29*shade+.18*billow);
    light+=sunRGB*(.035+.075*glare)*(.22+.78*shade)*scatter;
    light*=1.-.29*dust-.23*liquid-.16*flurry;
    light*=1.-.36*core*(.34+dust*.66);
    light*=1.+turb*.47*(small.b-.5);
    light+=att(loc)*boltRGB*.42;
    scatterSum+=light*(ft*opacity);mass+=t*ft*opacity;
    ft*=1.-opacity;
   }
   sum=scatterSum+ft*sum;
   float oldOpacity=1.-trans;
   trans*=ft;
   if(trans<.995)depth=(mass+ft*oldOpacity*depth)/max(.001,1.-trans);
  }
 }

 color=vec4(sum,trans);
 dataOut=vec4(depth,terrain,0.,1.);
}`

/** Smooths the march over its neighbours and the frames before it. */
export const resolveShader = target + /* glsl */ `layout(location=1) out vec4 dataOut;
void main(){
 ivec2 center=ivec2(gl_FragCoord.xy),hi=textureSize(cloudMap,0)-1;
 vec4 cur=texelFetch(cloudMap,center,0);
 vec2 z=texelFetch(zMap,center,0).rg;
 vec4 first=vec4(0.),second=vec4(0.);
 float weights=0.,distanceSum=0.,opacitySum=0.;
 // Bilateral spatial estimate with separate weights for terrain and optical edges.
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
  ivec2 q=clamp(center+ivec2(x,y),ivec2(0),hi);
  vec4 v=texelFetch(cloudMap,q,0);
  vec2 d=texelFetch(zMap,q,0).rg;
  float w=(x==0?1.:.64)*(y==0?1.:.64);
  w/=1.+sq((z.y-d.y)/(.05+.055*z.y))+sq((cur.a-v.a)*2.9);
  first+=w*v;second+=w*v*v;weights+=w;
  float occupied=w*(1.-v.a);
  distanceSum+=d.x*occupied;opacitySum+=occupied;
 }
 vec4 mean=first/weights;
 vec4 sigma=sqrt(max(second/weights-mean*mean,vec4(0.)));
 float thin=smoothstep(.04,.62,mean.a);
 float blend=mix(.43,.91,thin)*(1.-.5*smoothstep(.09,.25,sigma.a));
 vec4 result=mix(cur,mean,blend);
 // Weight the distance by opacity. A missed, almost transparent wisp should
 // not force reprojection to jump from the wisp to a point on the horizon.
 float depth=z.x;
 if(opacitySum>.001)depth=mix(depth,distanceSum/opacitySum,.84*thin);
 if(taa>.001){
  vec3 anchor=eye+ray(uv)*depth-advect;
  vec4 projected=lastVP*vec4(anchor,1.);
  vec2 past=.5+.5*projected.xy/max(.0001,projected.w);
  if(projected.w>0.&&all(lessThan(abs(past-.5),.5-cpx))){
   vec4 hist=texture(oldCloud,past);
   vec2 oldZ=texture(oldData,past).rg;
   float expected=length(anchor-lastEye);
   float delta=abs(oldZ.x-expected)/(.18+.13*expected);
   float occlusion=abs(oldZ.y-z.y)/(.24+.09*z.y);
   float displace=length((past-uv)/cpx);
   float confidence=exp(-min(16.,occlusion*1.8+delta*mix(1.25,.19,thin)));
   // Suppress trails when a silhouette, front or lightning event sweeps past.
   float jump=max(0.,abs(hist.a-mean.a)-2.*sigma.a-.028);
   float chroma=length(max(abs(hist.rgb-mean.rgb)-2.*sigma.rgb-.04,vec3(0.)));
   confidence*=exp(-7.*jump-3.*chroma);
   vec4 bound=sigma*mix(1.75,1.04,smoothstep(1.,12.,displace))+vec4(.012,.012,.012,.009);
   vec4 stable=clamp(hist,mean-bound,mean+bound);
   float feedback=taa*confidence*mix(1.,.56,smoothstep(1.,22.,displace));
   result=mix(result,stable,feedback);
  }
 }
 color=result;
 dataOut=vec4(depth,z.y,0.,1.);
}`

/**
Lays the clouds over the opaque scene at full resolution, without mixing in clouds from the far side
of a silhouette. Blended as light + scene × alpha. The air over the ground goes on here too, for
every map: thinner than fog, bright towards the sun, and closed where the map stops being drawn.
*/
export const overlayShader = target + skyShader + /* glsl */ `
// Haze in the air near the ground, per km.
uniform float aerosol;
// 1 where the scene is much farther than z: past a ridge, or sky.
float beyond(vec2 at,float z){return smoothstep(1.25,2.,texture(distanceMap,at).r/z);}
// Edges against the sun: thin crests, grass, snow and leaves light up from behind. The light falls off over a
// few pixels, so an edge does not flicker as it moves.
float edgeLight(float z,float mu){
 float to=smoothstep(.35,.97,mu)*smoothstep(.2,1.6,z)*(1.-smoothstep(25.,45.,z));
 if(to<=0.)return 0.;
 vec3 s=transpose(axis)*sun;
 vec2 wide=vec2(aspect,1.),dir=normalize((.5+.5*s.xy/(-s.z*focal*wide)-uv)*wide+1.e-6)/wide;
 return to*(.45*beyond(uv+dir*.0016,z)+.33*beyond(uv+dir*.0036,z)+.22*beyond(uv+dir*.007,z));
}
// Shade in the folds of the land: how far the ground on both sides of a point stands before the flat through it.
// 1/distance runs straight across anything flat, so no normals are needed. Something else in front is no fold.
float foldShade(float z){
 float fade=smoothstep(.06,.15,z)*(1.-smoothstep(5.,9.,z));
 if(fade<=0.)return 0.;
 float size=clamp(max(.012,z*.014)/(2.*z*focal),.004,.03),sum=0.;
 for(int i=0;i<4;i++){
  float a=.35+.7854*float(i),r=size*((i&1)==0?1.:.5);
  vec2 off=vec2(cos(a)/aspect,sin(a))*r;
  float fold=(.5*(z/texture(distanceMap,uv+off).r+z/texture(distanceMap,uv-off).r)-1.)/(2.*focal*r);
  sum+=smoothstep(.1,.6,fold)*(1.-smoothstep(1.1,2.5,fold));
 }
 return fade*sum*.25;
}
vec4 resolve(float z){
 vec2 pt=uv/cpx-.5,f=fract(pt),b=floor(pt);
 vec4 c=vec4(0.);float weight=0.;
 for(int i=0;i<4;i++){
  vec2 off=vec2(i&1,i>>1);vec2 p=(b+off+.5)*cpx;
  float d=texture(zMap,p).g;
  vec2 w=1.-abs(f-off);
  float k=w.x*w.y/(1.+sq((d-z)/(.08+.04*z)));
  weight+=k;c+=texture(cloudMap,p)*k;
 }
 return c/max(1.e-9,weight);
}
void main(){
 float z=texelFetch(distanceMap,ivec2(gl_FragCoord.xy),0).r;
 vec4 cloud=resolve(z);vec3 rd=ray(uv);
 if(z<89.5){
  float clear=aerial(eye+rd*z,z),gone=goneAt(z),keep=1.;
  vec3 behind=vec3(0.);
  if(refine.x+refine.y+refine.z>0.){
   float mu=dot(rd,sun),up=smoothstep(-.03,.05,sun.y);
   float lit=up>0.?up*mix(1.,shadowAt(eye+rd*min(z,14.)*.5),shadows):0.;
   // Haze thins out with height, a little over a kilometre at a time.
   float thick_=z*aerosol*.5*(exp(-max(0.,eye.y-groundLow)*.9)+exp(-max(0.,eye.y+rd.y*z-groundLow)*.9));
   float haze=(1.-exp(-thick_))*refine.x;
   behind=sunRGB*vec3(1.,.95,.87)*(.4*pow(sat(mu),6.)+.6*min(mie(mu,.8),14.)/14.)*haze*lit*.34*scatter;
   clear*=1.-.3*haze;
   behind+=sunRGB*vec3(1.,.92,.78)*edgeLight(z,mu)*lit*clear*refine.y*.11;
   if(refine.z>0.&&detail>.5)keep=1.-.45*refine.z*foldShade(z);
  }
  vec3 veil=(1.-clear)*air(rd)+behind;
  if(gone>0.){veil=mix(veil,atmosphere(vec3(rd.x,max(rd.y,0.),rd.z)),gone);clear*=1.-gone;}
  cloud.rgb+=cloud.a*veil;cloud.a*=clear*keep;
 }
 if(bow>.01&&sun.y>.0&&sun.y<.67){
  float ang=acos(clamp(-dot(rd,sun),-1.,1.));
  vec3 ring=exp(-pow(abs((ang-vec3(.736,.72,.704))/.015),vec3(2.)));
  cloud.rgb+=ring*bow*.16*daylight*smoothstep(.0,.14,rd.y)*smoothstep(1.,7.,z);
 }
 color=cloud;
}`
