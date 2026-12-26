/*
Alps Valley as drawn: terrain, lakes, forest, towns, bridges and waterfalls. The land
is ported from example/alps-valley-demo-v4.html. The lakes and rivers use the project's own water
(render/water), each lake at its own height. The sky, clouds, haze and the time of day come from the
shared weather (weather/FlightWeather.ts). Left out on purpose: the demo's radar overlay.

Past the map edge the ground goes on to 61 km from the middle: first a mirror image of the detailed
ground, then within 1.5 km the coarse mountains kept below the tiles of `world.atlas`. The flight area ends well before.

It writes linear colour: the flight scene's composite (vapor/CondensationVolume.ts) tone maps it.
The materials take no Three.js lights, shadows or fog; the sunlight is baked, again on each `setSun`.
*/
import * as THREE from 'three'
import { surfaceWater } from '../../range/shaders'
import { surfaceTexture } from '../../range/Landscape'
import { createWaveGrid } from '../../water/grid'

export const ALPS_QUALITY = {
  low:    { lodRange: 850,  trees: 96,  treeStep: 13, water: 7,  detail: 0, light: 1024 },
  medium: { lodRange: 1200, trees: 150, treeStep: 11, water: 14, detail: 1, light: 2048 },
  high:   { lodRange: 1800, trees: 230, treeStep: 10, water: 22, detail: 1, light: 2048 },
}
/* A clear morning. The weather's tints multiply it: at the map's own hour the sun's tint is `morning`. */
const LIGHT = { sun: [3.5, 2.95, 2.25], ambient: [.46, .56, .74], glow: [1.0, .80, .55], morning: [1, .906, .866], sky: [1.175, .989, .93] }
const EXPOSURE = .92

export function createAlpsScene(renderer, world, art, { weather }) {
  const N = 2048, CELL = 20, HALF = N * CELL / 2, M = 1024
  const { heights: H, mask, atlas, columns: AC, side: AS, gates, falls, course, site } = world
  const { ground, normals: atlasN, detail: det, cliff, canopy: can } = art, DN = 512, KN = 512, CN = 256
  const getHeight = world.elevation
  const getNormal = (x, z, t) => t.set(getHeight(x - 10, z) - getHeight(x + 10, z), 20, getHeight(x, z - 10) - getHeight(x, z + 10)).normalize()
  const sdfAt = (x, z) => { const i = Math.round(x / 40 + 512), j = Math.round(z / 40 + 512); return i < 0 || j < 0 || i >= M || j >= M ? -160 : mask[(j * M + i) * 4] - 160 }
  const _a = new THREE.Vector3(), _n = new THREE.Vector3()

  const texture = (data, w, h, fmt, type, o = {}) => { const t = new THREE.DataTexture(data, w, h, fmt, type); t.wrapS = t.wrapT = o.wrap || THREE.RepeatWrapping; t.magFilter = o.near ? THREE.NearestFilter : THREE.LinearFilter; t.minFilter = o.near ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter; t.generateMipmaps = !o.near; t.anisotropy = o.aniso || 1; t.needsUpdate = true; return t; };
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const tH = texture(H, N, N, THREE.RedFormat, THREE.FloatType, { near: true, wrap: THREE.ClampToEdgeWrapping });
  tH.internalFormat = 'R32F';
  const near = { near: true, wrap: THREE.ClampToEdgeWrapping };
  const tA = texture(atlas, AS, AS + 1024, THREE.RedFormat, THREE.FloatType, near); tA.internalFormat = 'R32F';
  const tAN = texture(atlasN, AS, AS, THREE.RGBAFormat, THREE.UnsignedByteType, near); tAN.magFilter = tAN.minFilter = THREE.LinearFilter;
  const tM = texture(ground, N, N, THREE.RGBAFormat, THREE.UnsignedByteType, { wrap: THREE.MirroredRepeatWrapping, aniso });
  const tS = surfaceTexture();
  const tD = texture(det, DN, DN, THREE.RGBAFormat, THREE.UnsignedByteType, { aniso });
  const tK = texture(cliff, KN, KN, THREE.RGBAFormat, THREE.UnsignedByteType, { aniso });
  const tC = texture(can, CN, CN, THREE.RGBAFormat, THREE.UnsignedByteType, { aniso });

  /* ---------- Shared shader code ---------- */
  const U = {
    tRN: { value: null }, tH: { value: tH }, tM: { value: tM }, tD: { value: tD }, tC: { value: tC }, tK: { value: tK }, tA: { value: tA }, tAN: { value: tAN }, uGate: { value: gates.filter(g => g.top && g.n !== 'rockarch').map(g => new THREE.Vector4(g.x, g.g + g.top - 5, g.z, Math.atan2(g.dz, g.dx))) }, uTown: { value: Array.from({ length: 7 }, (_, i) => i === 6 ? new THREE.Vector3(site.x, site.z, site.length * .85) : new THREE.Vector3(1e7, 1e7, 1)) }, tN: { value: null }, tL: { value: null },
    uCam: { value: new THREE.Vector3() }, uSun: weather.uSun, uCloudShade: weather.uCloudShade, uShadeFrame: weather.uShadeFrame, uSunlight: weather.uSunlight, uRefine: weather.uRefine, uSunCol: { value: new THREE.Vector3() },
    uZen: { value: new THREE.Vector3() }, uHor: { value: new THREE.Vector3() }, uAmb: { value: new THREE.Vector3() }, uGlow: { value: new THREE.Vector3() },
    uExpo: { value: 1 }, uTime: { value: 0 }, uAgl2: { value: 0 }, uR0: { value: 1450 },
    uFwd: { value: new THREE.Vector2(1, 0) },
  };
  const COMMON = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D tH,tN,tM,tL,tD,tC,tK,tA,tAN,tRN;
uniform vec3 uCam,uSun,uSunCol,uZen,uHor,uAmb,uGlow; uniform float uExpo,uTime,uSunlight;
uniform sampler2D uCloudShade; uniform vec4 uShadeFrame;
/* Refined sunlight (weather/FlightWeather.ts): light through leaves, and sky light in the shade. */
uniform vec2 uRefine;
uniform vec3 uTown[7];
#define SAT(x) clamp(x,0.,1.)
float hT(ivec2 i){ i=abs(i); i=ivec2(i.x>2047?4094-i.x:i.x, i.y>2047?4094-i.y:i.y); return texelFetch(tH,clamp(i,0,2047),0).r; }
/* Where a 640 m square lies in the fine atlas, or x < 0. */
ivec2 tileAt(ivec2 ti){ int t=int(texelFetch(tA,ivec2(2048+ti.x,${AS}+ti.y),0).r)-1; return t<0?ivec2(-1):ivec2(t%${AC},t/${AC})*65; }
float hMap(vec2 p){ vec2 w=(p+20480.)/640.; ivec2 ti=ivec2(floor(w));
  if(ti.x>=0&&ti.y>=0&&ti.x<64&&ti.y<64){ ivec2 e=tileAt(ti); if(e.x>=0){ vec2 q=(w-vec2(ti))*64.; ivec2 i=min(ivec2(q),63); vec2 f=q-vec2(i); ivec2 o=e+i;
    return mix(mix(texelFetch(tA,o,0).r,texelFetch(tA,o+ivec2(1,0),0).r,f.x),mix(texelFetch(tA,o+ivec2(0,1),0).r,texelFetch(tA,o+ivec2(1,1),0).r,f.x),f.y); } }
  vec2 g=p/20.+1024.; ivec2 i=ivec2(floor(g)); vec2 f=g-floor(g);
  return mix(mix(hT(i),hT(i+ivec2(1,0)),f.x),mix(hT(i+ivec2(0,1)),hT(i+ivec2(1,1)),f.x),f.y); }
/* The far mountains: height, and metres below the lake surface (negative on land). */
vec2 ringTexel(ivec2 i){ return vec2(texelFetch(tA,ivec2(i.x,${AS}+i.y),0).r,texelFetch(tA,ivec2(1024+i.x,${AS}+i.y),0).r); }
vec2 ringAt(vec2 p){ vec2 g=clamp(p/120.+512.,vec2(0.),vec2(1022.99)); ivec2 i=ivec2(g); vec2 f=g-vec2(i);
  vec2 r=mix(mix(ringTexel(i),ringTexel(i+ivec2(1,0)),f.x),mix(ringTexel(i+ivec2(0,1)),ringTexel(i+ivec2(1,1)),f.x),f.y);
  r.x+=smoothstep(0.,120.,-r.y)*((textureLod(tD,p/2600.,0.).a-.42)*90.+(textureLod(tD,p/900.+.3,1.).a-.42)*46.); return r; }
/* 0 on the map, 1 where only the far mountains are left. */
float farAt(vec2 p){ vec2 e=abs(p)-20480.; return smoothstep(200.,1500.,max(e.x,e.y)); }
float hBil(vec2 p){ float f=farAt(p); return f<=0.?hMap(p):f>=1.?ringAt(p).x:mix(hMap(p),ringAt(p).x,f); }
float hNear(vec2 p){ float f=farAt(p); if(f>=1.)return ringAt(p).x; float h=hT(ivec2(floor(p/20.+1024.5))); return f<=0.?h:mix(h,ringAt(p).x,f); }
vec2 uvH(vec2 p){ return (p/20.+1024.5)/2048.; }
/* Signed distance to water. */
float shoreOf(vec2 p,float mask){ float f=farAt(p), s=mask*255.-160.; return f<=0.?s:mix(s,clamp(ringAt(p).y*4.,-160.,95.),f); }
vec3 nDec(vec4 t,vec2 uv){ vec2 n=t.xy*2.-1.; n*=1.-2.*mod(floor(uv),2.); return vec3(n.x,sqrt(max(.02,1.-dot(n,n))),n.y); }
/* Past the map: normal, sunlight and sky light of the far mountains. */
void farSide(vec2 p,inout vec3 n,inout vec2 li){ float f=farAt(p); if(f<=0.)return; vec4 r=texture(tRN,(p/120.+512.5)/1024.); vec2 m=r.xy*2.-1.; n=normalize(mix(n,vec3(m.x,sqrt(max(.02,1.-dot(m,m))),m.y),f)); li=mix(li,r.zw,f); }
/* Fine normal inside the 10 m strip; k = blend weight. */
float gCurv=0.;
vec3 nHi(vec2 p,vec3 n,float k){ vec2 w=(p+20480.)/640.; ivec2 ti=ivec2(floor(w)); if(ti.x<0||ti.y<0||ti.x>63||ti.y>63)return n; ivec2 e=tileAt(ti); if(e.x<0)return n;
  vec2 q=clamp((w-vec2(ti))*64.,0.,64.)+.5+vec2(e); vec3 t3=textureLod(tAN,q/${AS}.,0.).xyz; gCurv=(textureLod(tAN,q/${AS}.,0.).a*2.-1.)*k; vec2 m=t3.xy*2.-1.; return normalize(mix(n,vec3(m.x,sqrt(max(.01,1.-dot(m,m))),m.y),k)); }
/* uTown: places kept free of trees, the six towns and the clearing of the strike route (x, z, radius). */
/* Forest density: one formula for the distant ground colour and the 3D trees near the camera. */
float forestAt(vec2 p,float h,float ny,float sdf,float ice){
  float a=textureLod(tD,p/2900.,0.).r, b=textureLod(tD,p/610.+.31,0.).r;
  float line=1930.+(a-.5)*620.+(b-.5)*260.;
  float patchy=smoothstep(.45,.60,a*.55+b*.45+ (1.-smoothstep(.80,.93,ny))*.22);
  float tw=1.; for(int i=0;i<7;i++){ vec2 q=p-uTown[i].xy; float d2=dot(q,q),r=uTown[i].z; if(d2<r*r*1.7)tw=min(tw,smoothstep(.62,1.15,sqrt(d2)/r+(b-.5)*.9)); }
  return tw*patchy*smoothstep(line,line-190.,h)*smoothstep(.57,.65,ny)*smoothstep(-22.,-48.,sdf)*step(ice,.012);
}
vec3 skyCol(vec3 d){
  float y=max(d.y,0.), m=max(dot(d,uSun),0.);
  vec3 c=mix(uHor,uZen,1.-pow(1.-min(y*1.12,1.),2.6));
  c+=uGlow*(pow(m,6.)*.13*(1.-y)+pow(m,60.)*.32+pow(m,900.)*1.6);
  return c;
}
/* Sunlight through the clouds, as in weather/cloudLight.ts. */
float cloudLight(vec3 at){ if(uShadeFrame.w<=0.)return uSunlight; vec2 q=(at.xz-uSun.xz*(at.y-uShadeFrame.z)/max(.19,uSun.y)-uShadeFrame.xy)/48000.;
  return mix(1.,textureLod(uCloudShade,q+.5,0.).r,1.-smoothstep(.40,.5,max(abs(q.x),abs(q.y)))); }
vec3 tone(vec3 x){ return max(x*uExpo,vec3(0.)); }
`;

  /* ---------- Baked once: normals, then sunlight and ambient occlusion ---------- */
  const fsq = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)));
  fsq.frustumCulled = false; const bakeScene = new THREE.Scene(); bakeScene.add(fsq); const bakeCam = new THREE.Camera();
  const FV = 'void main(){gl_Position=vec4(position.xy,0.,1.);}';
  /*
  The sunlight has two passes. The draft is small enough to draw whole in one frame, so the shadows
  keep up with a sun on the move. The sharp one follows in tiles once the sun rests. `MIXED` lays
  either of them, or a blend, into the textures that the materials read.
  */
  const DRAFT = 512, FADE = 10
  /* Baked light keeps the sun it started with, while the one in the sky may move on. */
  const bakedSun = new THREE.Vector3(0, 1, 0)
  const mixing = { tDraft: { value: null }, tSharp: { value: null }, tStill: { value: null }, uSharp: { value: 0 } }
  /* Kept: the light is baked again and again while the sun moves. */
  const bakers = new Map()
  const baker = frag => {
    let mat = bakers.get(frag)
    if (!mat) bakers.set(frag, mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { ...U, ...mixing, uSun: { value: bakedSun } }, vertexShader: FV, fragmentShader: COMMON + 'uniform sampler2D tDraft,tSharp,tStill; uniform float uSharp; out vec4 o;\n' + frag, depthTest: false, depthWrite: false }))
    return mat
  }
  /* One tile between yields; true ends the frame, for the graphics card's sake. */
  function* bakeTiles(rt, frag, tiles = 1) {
    const mat = baker(frag);
    const s = rt.width / tiles, mips = rt.texture.generateMipmaps; rt.scissorTest = true;
    for (let j = 0; j < tiles; j++) for (let i = 0; i < tiles; i++) {
      const prev = renderer.getRenderTarget(), ac = renderer.autoClear; renderer.autoClear = false; fsq.material = mat;
      rt.texture.generateMipmaps = mips && i === tiles - 1 && j === tiles - 1; rt.scissor.set(i * s, j * s, s, s); renderer.setRenderTarget(rt); renderer.render(bakeScene, bakeCam);
      rt.texture.generateMipmaps = mips; renderer.setRenderTarget(prev); renderer.autoClear = ac;
      yield true;
    }
  }
  const bake = (...args) => { for (const _ of bakeTiles(...args)); };
  const makeRT = s => { const rt = new THREE.WebGLRenderTarget(s, s, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping }); rt.texture.anisotropy = aniso; return rt; };
  const makeShadow = s => new THREE.WebGLRenderTarget(s, s, { depthBuffer: false, format: THREE.RedFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  /* Normal, bend of the ground, and how much of the sky it sees (ambient occlusion). */
  const rtN = makeRT(2048);
  bake(rtN, /* glsl */`void main(){ ivec2 i=ivec2(gl_FragCoord.xy);
    float l=hT(i-ivec2(1,0)),r=hT(i+ivec2(1,0)),d=hT(i-ivec2(0,1)),u=hT(i+ivec2(0,1)),c=hT(i);
    vec3 n=normalize(vec3(l-r,40.,d-u)); float e=0.; for(int k=0;k<8;k++){float a=float(k)*.7854; e+=hT(i+ivec2(round(vec2(cos(a),sin(a))*5.)));}
    vec2 p=(gl_FragCoord.xy-1024.5)*20.; float h=hNear(p);
    float ao=0.; for(int k=0;k<12;k++){ float a=(float(k)+fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2)))*437.5)*.5)*.5236; vec2 d=vec2(cos(a),sin(a)); float m=0.; float r=40.;
      for(int j=0;j<7;j++){ m=max(m,(hNear(p+d*r)-h)/r); r*=1.95; } ao+=1.-m/sqrt(1.+m*m); }
    o=vec4(n.xz*.5+.5,SAT(.5+(e/8.-c)*.006),ao/12.); }`, 4);
  U.tN.value = rtN.texture;
  /* The same of the far mountains. */
  const rtF = makeRT(2048);
  bake(rtF, /* glsl */`void main(){ vec2 p=(gl_FragCoord.xy-1024.)*60.; vec2 e=abs(p)-20000.; if(max(e.x,e.y)<0.){ o=vec4(.5,.5,1.,1.); return; }
    float h=hBil(p); vec3 n=normalize(vec3(hBil(p-vec2(60.,0.))-hBil(p+vec2(60.,0.)),120.,hBil(p-vec2(0.,60.))-hBil(p+vec2(0.,60.))));
    float ao=0.; for(int k=0;k<6;k++){ float a=float(k)*1.0472+.4; vec2 d=vec2(cos(a),sin(a)); float m=0., r=130.; for(int j=0;j<4;j++){ m=max(m,(hNear(p+d*r)-h)/r); r*=2.3; } ao+=1.-m/sqrt(1.+m*m); }
    o=vec4(n.xz*.5+.5,1.,ao/6.); }`, 4);

  /* `s` is how far the sun's ray clears the ground: shadow below 0, light above 1. The draft keeps it
     from -8 to 8 and cuts the edge after it is enlarged, which keeps the edge crisp. */
  const shadeEnd = size => size === DRAFT ? 'o=vec4((s+8.)/16.); }' : 's=SAT(s); o=vec4(s*s*(3.-2.*s)); }'
  const shadeStart = size => `#define SZ ${size}.\n` + (size === DRAFT ? '#define TOP 8.\n#define LOW -8.\n' : '#define TOP 1.\n#define LOW 0.\n')
  const nearShade = size => shadeStart(size) + /* glsl */`
    void main(){ vec2 p=(gl_FragCoord.xy*(2048./SZ)-1024.5)*20.; float h=hNear(p); vec2 sd=normalize(uSun.xz); float tn=uSun.y/length(uSun.xz);
      float s=TOP,t=26.;
      for(int i=0;i<130;i++){ float y=h+8.+t*tn; if(y>4300.)break; float q=hNear(p+sd*t); s=min(s,(y-q)/(t*.022+6.)+.5); if(s<LOW)break; t+=22.+t*.026; }
      ` + shadeEnd(size)
  const farShade = size => shadeStart(size) + /* glsl */`
    void main(){ vec2 p=(gl_FragCoord.xy*(2048./SZ)-1024.)*60.; vec2 e=abs(p)-20000.; if(max(e.x,e.y)<-120.*(2048./SZ)){ o=vec4(1.); return; }
      float h=hBil(p); vec2 sd=normalize(uSun.xz); float tn=uSun.y/length(uSun.xz), s=TOP, t=70.;
      for(int i=0;i<56;i++){ float y=h+20.+t*tn; if(y>4600.)break; s=min(s,(y-hNear(p+sd*t))/(t*.03+12.)+.5); if(s<LOW)break; t+=50.+t*.05; }
      ` + shadeEnd(size)
  const MIXED = /* glsl */`
    float draft(vec2 uv){ vec2 q=uv*${DRAFT}.-.5, i=floor(q), f=q-i, g=1.-f;
      vec2 w0=g*g*g/6., w1=2./3.-.5*f*f*(2.-f), w3=f*f*f/6., w2=1.-w0-w1-w3, a=w0+w1, b=w2+w3;
      vec4 at=(vec4(i-.5+w1/a,i+1.5+w3/b))/${DRAFT}.;
      float s=mix(mix(texture(tDraft,at.zw).r,texture(tDraft,at.xw).r,a.x),mix(texture(tDraft,at.zy).r,texture(tDraft,at.xy).r,a.x),a.y);
      s=SAT(s*16.-8.); return s*s*(3.-2.*s); }
    float shade(vec2 uv){ return uSharp>=1.?texture(tSharp,uv).r:uSharp<=0.?draft(uv):mix(draft(uv),texture(tSharp,uv).r,uSharp); }
`
  const NEAR = MIXED + 'void main(){ vec2 uv=gl_FragCoord.xy/vec2(textureSize(tSharp,0)); o=vec4(shade(uv),texture(tStill,uv).a,0.,1.); }'
  const FARTHER = MIXED + 'void main(){ vec2 uv=gl_FragCoord.xy/vec2(textureSize(tSharp,0)); vec4 s=texture(tStill,uv); o=vec4(s.xy,shade(uv),s.w); }'
  /* Shadow tiles, drafts, and what the materials read. The near two get their size from setQuality. */
  let nearSharp = null, rtL = null
  const farSharp = makeShadow(2048), nearDraft = makeShadow(DRAFT), farDraft = makeShadow(DRAFT), rtR = makeRT(2048)
  U.tRN.value = rtR.texture
  /* 1: the sharp shadows are on screen, 0: the draft. */
  let sharpness = 0
  function lay(rt, frag, small, sharp, still) {
    mixing.uSharp.value = sharpness; mixing.tDraft.value = small.texture; mixing.tSharp.value = sharp.texture; mixing.tStill.value = still.texture
    bake(rt, frag)
  }
  const layFar = () => lay(rtR, FARTHER, farDraft, farSharp, rtF)
  const layNear = () => { if (rtL) lay(rtL, NEAR, nearDraft, nearSharp, rtN) }
  const draftFar = () => { bake(farDraft, farShade(DRAFT)); layFar() }
  const draftNear = () => { if (rtL) bake(nearDraft, nearShade(DRAFT)); layNear() }
  const step = to => { sharpness = to > sharpness ? Math.min(1, sharpness + 1 / FADE) : Math.max(0, sharpness - 1 / FADE) }
  function* fade(to) {
    while (sharpness !== to) { step(to); layFar(); layNear(); yield true }
  }
  function* bakeSharp() {
    yield* bakeTiles(farSharp, farShade(2048), 4)
    if (!nearSharp) return
    const size = lightSize
    // Another quality has baked its own meanwhile.
    for (const slice of bakeTiles(nearSharp, nearShade(size), 4)) { yield slice; if (size !== lightSize) return }
  }

  /* ---------- Terrain: CDLOD over one height map, one draw call ---------- */
  const group = new THREE.Group(); group.name = 'AlpsMap';
  const G = 32, LODS = 6, MAXI = 900;
  /* For the frustum cull, over the far ground too: lowest and highest point of each square, and
     whether it holds water. Three numbers a square, 320 m squares first, then each level doubles. */
  const FAR = 61440, squares = []
  {
    let S = 2 * FAR / 320, a = new Float32Array(S * S * 3)
    const low = (S - N * CELL / 320) / 2, last = low + N * CELL / 320
    for (let y = 0, q = 0; y < S; y++) for (let x = 0; x < S; x++, q += 3) {
      let mn = 1e9, mx = 0, wet = 0
      const past = Math.max(low - x, low - y, x - last + 1, y - last + 1)
      if (past <= 5) { // On the map, or in the strip that mirrors it.
        const mx0 = x < low ? 2 * low - 1 - x : x >= last ? 2 * last - 1 - x : x, my0 = y < low ? 2 * low - 1 - y : y >= last ? 2 * last - 1 - y : y
        for (let j = 0; j <= 16; j++) for (let i = 0; i <= 16; i++) { const k = Math.min(N - 1, (my0 - low) * 16 + j) * N + Math.min(N - 1, (mx0 - low) * 16 + i), v = H[k]; if (v < mn) mn = v; if (v > mx) mx = v; if (ground[k * 4] > 150) wet = 1 }
      }
      if (past > 0) {
        const i0 = Math.floor(x * 320 / 120), j0 = Math.floor(y * 320 / 120)
        for (let j = j0; j <= j0 + 4; j++) for (let i = i0; i <= i0 + 4; i++) { const k = (AS + Math.min(1023, j)) * AS + Math.min(1023, i), v = atlas[k]; if (v < mn) mn = v; if (v > mx) mx = v; if (atlas[k + 1024] > -3) wet = 1 }
        mn -= 60; mx += 90
      }
      a[q] = mn - 70; a[q + 1] = mx + 70; a[q + 2] = wet
    }
    squares.push(a)
    for (let l = 1; l < LODS; l++) {
      const half = S / 2, b = new Float32Array(half * half * 3), p = squares[l - 1]
      for (let y = 0, k = 0; y < half; y++) for (let x = 0; x < half; x++, k += 3) {
        b[k] = 1e9
        for (let c = 0; c < 4; c++) { const q = ((y * 2 + (c >> 1)) * S + x * 2 + (c & 1)) * 3; b[k] = Math.min(b[k], p[q]); b[k + 1] = Math.max(b[k + 1], p[q + 1]); b[k + 2] = Math.max(b[k + 2], p[q + 2]) }
      }
      squares.push(b); S = half
    }
  }
  const tg = new THREE.InstancedBufferGeometry();
  { const v = [], ix = []; for (let y = 0; y <= G; y++) for (let x = 0; x <= G; x++) v.push(x, 0, y); for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const a = y * (G + 1) + x, b = a + 1, c = a + G + 1, d = c + 1; (x + y & 1) ? ix.push(a, c, b, b, c, d) : ix.push(a, c, d, a, d, b); }
    tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3)); tg.setIndex(ix); }
  const inst = new THREE.InstancedBufferAttribute(new Float32Array(MAXI * 4), 4); inst.setUsage(THREE.DynamicDrawUsage); tg.setAttribute('inst', inst);
  /* The same patches again for the water, only those that hold some. */
  const wg = new THREE.InstancedBufferGeometry(); wg.setAttribute('position', tg.attributes.position); wg.setIndex(tg.index);
  const wet = new THREE.InstancedBufferAttribute(new Float32Array(MAXI * 4), 4); wet.setUsage(THREE.DynamicDrawUsage); wg.setAttribute('inst', wet);

  const patch = COMMON + /* glsl */`
    in vec4 inst; uniform float uR0,uAgl2; out vec3 vWorld; out float vDepth;
    void main(){ vec2 g=position.xz; vec2 p=inst.xy+g*inst.z; float d=sqrt(dot(p-uCam.xz,p-uCam.xz)+uAgl2);
      float r=uR0*exp2(inst.w); float k=inst.w>4.5?0.:SAT((d/r-.70)/.28);
      p-=fract(g*.5)*2.*inst.z*k; float h=hBil(p);
      vWorld=vec3(p.x,h,p.y); vec4 eye=viewMatrix*vec4(vWorld,1.); vDepth=-eye.z; gl_Position=projectionMatrix*eye; }`
  /* Shadow of the bridge decks on the ground and the water. */
  const DECKS = /* glsl */`
    uniform vec4 uGate[4]; float deckShade(vec3 p){ float r=1.; for(int i=0;i<4;i++){ vec4 g=uGate[i]; vec2 d=p.xz-g.xz; if(dot(d,d)>900000.||p.y>g.y)continue; vec3 q=p+uSun*((g.y-p.y)/uSun.y); d=q.xz-g.xz; float b=dot(d,vec2(cos(g.w),sin(g.w))),a=dot(d,vec2(-sin(g.w),cos(g.w))); r=min(r,1.-.9*smoothstep(11.,5.,abs(b))*step(abs(a),420.)); } return r; }
`
  const LIGHTING = /* glsl */`
    vec3 light(vec3 alb,vec3 n,vec3 gn,float sh,float ao){ float nl=max(dot(n,uSun),0.)*smoothstep(-.02,.10,dot(gn,uSun));
      vec3 amb=uAmb*(.62+.38*n.y)*ao*(1.12+.18*uRefine.y*(1.-sh))+uSunCol*vec3(.085,.080,.066)*ao*(1.-n.y*.35); return alb*(uSunCol*nl*sh+amb); }
`
  const tMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: U, defines: { DETAIL: 1 }, vertexShader: patch,
    fragmentShader: COMMON + LIGHTING + DECKS + /* glsl */`
    in vec3 vWorld; out vec4 o;
    void main(){
      vec2 p=vWorld.xz; vec2 uv=uvH(p); vec4 ms=texture(tM,uv); float sdf=shoreOf(p,ms.r); float ice=(ms.g*255.-40.)/200.; ice=mix(ice,0.,farAt(p));
      if(sdf>8.&&ice<.012)discard; /* Open water is drawn by the water material. */
      vec3 vP=vWorld; float h=vP.y; vec3 Vv=uCam-vP; float dist=length(Vv); vec3 V=Vv/dist;
      vec4 nt=texture(tN,uv); vec3 gn=nHi(p,nDec(nt,uv),smoothstep(6000.,3500.,dist)); vec2 li=texture(tL,uv).rg; farSide(p,gn,li);
      float flow=ms.b; float sh=li.r*deckShade(vP)*cloudLight(vP), ao=li.g; ao=ao*ao*.30+ao*.58+.12;
      vec3 col;
      {
        /* Side projection for steep faces. */
        vec2 sp=abs(gn.x)>abs(gn.z)?vec2(p.y,h):vec2(p.x,h); vec2 dX=dFdx(vP.xz),dY=dFdy(vP.xz); float hx=dFdx(h),hy=dFdy(h);
        vec2 sx=abs(gn.x)>abs(gn.z)?vec2(dX.y,hx):vec2(dX.x,hx), sy=abs(gn.x)>abs(gn.z)?vec2(dY.y,hy):vec2(dY.x,hy);
        float side=smoothstep(.80,.60,gn.y);
        vec4 b=texture(tD,p/1370.), a1=mix(texture(tD,p/210.),textureGrad(tK,sp/vec2(520.,430.),sx/vec2(520.,430.),sy/vec2(520.,430.)),side);
        #if DETAIL
        vec4 a2=mix(texture(tD,p/37.),textureGrad(tK,sp/vec2(97.,83.)+.37,sx/vec2(97.,83.),sy/vec2(97.,83.)),side); float nf=smoothstep(2600.,300.,dist);
        a2=mix(vec4(.5,.5,.5,.45),a2,nf);
        #else
        vec4 a2=vec4(.5,.5,.5,.45);
        #endif
        vec2 dn=(a1.gb-.5)*1.25+(a2.gb-.5)*1.05;
        vec3 tx=abs(gn.x)>abs(gn.z)?vec3(0,0,1):vec3(1,0,0);
        vec3 dv=mix(vec3(dn.x,0.,dn.y),tx*dn.x+vec3(0.,dn.y,0.),side);
        vec3 rn=normalize(gn-dv*mix(1.05,.85,side));
        /* Rock: tilted beds and water stains. */
        float warp=(b.r-.5)*260.+p.x*.035-p.y*.02; float st=textureLod(tD,vec2((h+warp)/540.,.37),1.).r*.6+textureLod(tD,vec2((h+warp)/121.,.71),1.).r*.4;
        vec3 rock=mix(vec3(.140,.137,.134),vec3(.300,.289,.270),SAT(.5+(st-.5)*1.8*side+(a1.r-.5)*.9+(a2.r-.5)*.6)); rock=mix(rock,vec3(.30,.235,.175),smoothstep(.55,.75,b.a)*.35);

        float jN=textureLod(tD,sp/2300.+.2,0.).r*2.-.5; rock*=mix(.72+.62*(a1.a-.2)+.35*(a2.a-.45),(.52+.93*a1.a)*(.72+.56*a2.a),side);
        rock=mix(rock,rock*vec3(.60,.63,.68),smoothstep(.52,.64,textureLod(tD,vec2(dot(sp,vec2(1.,.04))/330.,h/3100.),0.).r)*side*.45); rock*=mix(.86,(.46+.62*smoothstep(.30,.68,b.r))*(.90+.35*(jN-.5)),side); rock=mix(rock,vec3(.075,.090,.040),side*smoothstep(.60,.76,a1.b)*smoothstep(2100.,1500.,h)*.55);
        vec3 scree=vec3(.235,.226,.212)*(.75+.5*a2.r)*(.85+.3*a1.r);
        /* Meadow. */
        float dry=smoothstep(1300.,2400.,h+(b.r-.5)*700.); vec3 grass=mix(vec3(.058,.082,.026),vec3(.125,.115,.056),dry);
        float field=textureLod(tD,p/760.+.13,1.).r; grass*=.72+.75*(a1.r*.55+a2.r*.45); grass=mix(grass,grass*vec3(1.45,1.30,1.1),smoothstep(.52,.6,field)*(1.-dry)*smoothstep(.95,.985,gn.y)*.8);
        float ny=rn.y*.45+gn.y*.55; float gm=smoothstep(0.,.09,ny+(a1.r-.5)*.17-mix(.62,.80,smoothstep(1500.,2150.,h)))*smoothstep(2420.,2050.,h+(b.r-.5)*560.)*(1.-max(smoothstep(0.,-.04,ice)*step(ice,-.004),smoothstep(.001,.006,ice)));
        float sm=smoothstep(.62,.74,gn.y+(a1.a-.5)*.12);
        vec3 alb=mix(rock,scree,sm*(1.-side)); alb=mix(alb,grass,gm);
        alb=mix(alb,rock*1.05,smoothstep(.62,.80,flow)*.45*(1.-smoothstep(.93,.98,gn.y))*gm); /* gullies */
        vec3 n=normalize(mix(rn,gn-vec3(dn.x,0.,dn.y)*.22,gm));
        { float cv=clamp(gCurv*1.5+(nt.b-.5)*.5,-1.,1.); float rk=1.-gm; alb*=1.+rk*(cv>0.?cv*.34:cv*.26); ao*=1.+min(cv,0.)*.15; }
        /* Gravel shore. */
        float shore=smoothstep(-16.,-3.,sdf+(a1.r-.5)*14.); alb=mix(alb,vec3(.30,.29,.265)*(.8+.4*a2.r),shore*step(ice,.012)); alb*=1.-.45*smoothstep(-4.,0.,sdf);
        /* Forest. */
        float fo=forestAt(p,h,gn.y,sdf,ice);
        if(fo>.01){ vec2 cu=p/168.; vec4 c=texture(tC,cu); float cf=smoothstep(7000.,900.,dist); vec3 cn=normalize(gn+vec3(c.x-.5,0.,c.y-.5)*1.7*cf);
          float edge=smoothstep(.25,.6,fo+(c.z-.5)*.5); vec3 fc=mix(vec3(.014,.026,.012),vec3(.033,.050,.020),c.w)*(.55+.75*mix(.55,c.z,cf)); fc*=.8+.5*b.r; alb=mix(alb,fc,edge); n=normalize(mix(n,cn,edge)); ao*=mix(1.,.72+.28*c.z,edge*cf); }
        /* Snow. */
        float sl=2440.+(b.r-.5)*560.+(a1.r-.5)*230.+gn.z*330.; float sn=smoothstep(sl-90.,sl+150.,h+(nt.b-.5)*420.)*smoothstep(.50,.63,ny+(a1.a-.5)*.13); sn*=1.-.0*side;
        float old=smoothstep(sl-560.,sl-120.,h)*smoothstep(.57,.70,nt.b+(a1.r-.5)*.25)*smoothstep(.6,.7,gn.y)*.9; sn=max(sn,old); sn*=step(ice,.02);
        /* Glacier. */
        if(ice>-.05){ float g=ice+(a1.r-.5)*.05; float edge=smoothstep(.02,.10,g); float mor=smoothstep(.020,.004,abs(g-.955+(b.r-.5)*.03))+.8*smoothstep(.045,.01,abs(g-.62+(b.r-.5)*.10))+smoothstep(.24,.05,g)*.9;
          float cr=smoothstep(.60,.80,a1.a)*.8+smoothstep(.6,.95,a2.a)*.15; vec3 ic=mix(vec3(.36,.45,.52),vec3(.54,.60,.65),SAT(a1.r*1.4-.2)); ic=mix(ic,vec3(.09,.24,.34),cr*.75); ic=mix(ic,vec3(.20,.19,.18)*(.7+.6*a2.r),SAT(mor)*.72);
          float hi=smoothstep(1950.,2250.,h); ic=mix(ic,vec3(.56,.61,.67),hi*.35); alb=mix(alb,ic,edge); n=normalize(mix(n,gn-vec3(dn.x,0.,dn.y)*.55,edge)); }
        alb=mix(alb,vec3(.53,.575,.64)*(.88+.24*a1.r),sn); n=normalize(mix(n,normalize(gn-vec3(dn.x,0.,dn.y)*.33),sn));
        col=light(alb,n,gn,sh,ao); col+=vec3(.06,.09,.14)*sn*uAmb*ao*.6;
        col+=uSunCol*sh*sn*pow(max(dot(reflect(-uSun,n),V),0.),12.)*.05;
        /* Grass and leaves against the sun let it through. */
        col+=uSunCol*sh*uRefine.x*pow(SAT(-dot(V,uSun)),3.)*(1.-sn)*max(gm*.45,fo)*(1.-smoothstep(-.004,.006,ice))*vec3(.034,.046,.012);
      }
      col=tone(col);
      o=vec4(col,1.); }`,
  });
  const terrain = new THREE.Mesh(tg, tMat); terrain.frustumCulled = false; terrain.renderOrder = 0; group.add(terrain);

  /* ---------- Water: the project's own surface, on the lakes and rivers of this map ----------
     A material of its own, because the land already uses most of the 16 textures a shader may read. */
  const LAKE = /* glsl */`
    /* Shore distance in the lake whose waves are drawn, for the wave grid (water/grid.ts). */
    uniform float uWaterLevel;
    float lakeShore(vec2 p){ return abs(hNear(p)-uWaterLevel)<.4?shoreOf(p,textureLod(tM,uvH(p),0.).r):-99.; }
`
  const wMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: { ...weather, ...U, uSurface: { value: tS } }, defines: { ALPS: 1, WSTEPS: 14 }, vertexShader: patch,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    fragmentShader: COMMON + LIGHTING + DECKS + LAKE + /* glsl */`
    in vec3 vWorld; in float vDepth; out vec4 o;
    uniform sampler2D uSurface; uniform float uSeconds,uLight;
    float rangeFill(float d,float fw){ return 1.-smoothstep(-fw,fw,d); }
    float lakeMetres=0.;
    /* The mountains as the water mirrors them. */
    vec3 coarse(vec2 p){ float h=hNear(p); vec3 n=normalize(vec3(hNear(p-vec2(60.,0.))-hNear(p+vec2(60.,0.)),120.,hNear(p-vec2(0.,60.))-hNear(p+vec2(0.,60.)))); vec2 l=mix(textureLod(tL,uvH(p),1.5).rg,vec2(.85,.8),farAt(p)); float f=forestAt(p,h,n.y,-99.,0.);
      vec3 a=mix(vec3(.20,.19,.175),vec3(.085,.115,.035),smoothstep(.62,.76,n.y)*smoothstep(2500.,2100.,h)); a=mix(a,vec3(.016,.032,.014),f); a=mix(a,vec3(.75,.8,.88),smoothstep(2450.,2750.,h)*smoothstep(.5,.66,n.y));
      return light(a,n,n,l.r,l.g); }
    vec3 reflectedSky(vec2 q,vec3 R,float lod,float roughness){
      vec3 r=normalize(vec3(R.x,abs(R.y)+.004+.3*roughness,R.z)), p=vec3(q.x,vWorld.y,q.y); float t=35.,pt=0.; bool hit=false;
      for(int i=0;i<WSTEPS;i++){ vec3 s=p+r*t; if(s.y>4500.)break; if(hNear(s.xz)>s.y){hit=true;break;} pt=t; t*=WSTEPS>18?1.30:WSTEPS>10?1.48:2.05; }
      if(!hit)return skyCol(r)/max(.2,uLight);
      for(int i=0;i<4;i++){ float m=.5*(pt+t); vec3 s=p+r*m; if(hNear(s.xz)>s.y)t=m; else pt=m; }
      return coarse(p.xz+r.xz*t); }
    ${surfaceWater}
    void main(){
      vec2 p=vWorld.xz, uv=uvH(p); vec4 ms=texture(tM,uv); float sdf=shoreOf(p,ms.r);
      float fw=max(.02,length(fwidth(p))*.7); vec4 mid=texture(uSurface,p/869.);
      #ifdef WAVE_GRID
        gridZone(p);
      #else
        if(sdf<=0.||ms.g*255.>42.4&&farAt(p)<.5)discard;
        cutGrid(p,vec4(abs(vWorld.y-uWaterLevel)<.4?-sdf:99.,0.,0.,0.));
      #endif
      float deep=mix(ms.a*102.,max(0.,ringAt(p).y),farAt(p));
      lakeMetres=max(deep*smoothstep(0.,25.,sdf),min(max(sdf,0.)*.22,5.));
      vec2 li=mix(texture(tL,uv).rg,vec2(.9,.85),farAt(p)); sunShare=li.r*deckShade(vWorld)*cloudLight(vWorld); /* Share of the sun that gets over the mountains and through the clouds here. */
      float shelf=lakeMetres/19.; /* Lakes and streams lap softly: the added metres leave only a thin line of foam. */
      vec3 c=water(p,fw,min(2400.,max(min(sdf,40.)+3.,1200.*shelf*shelf)),mid.b,(.30+.70*sunShare)*(.55+.45*li.g));
      o=vec4(tone(c),1.); }`,
  });
  const lakes = new THREE.Mesh(wg, wMat); lakes.frustumCulled = false; lakes.renderOrder = 0; group.add(lakes);
  let waves = null;

  /* ---------- Conifers, placed wholly in the vertex shader around the camera ---------- */
  const treeGeo = new THREE.InstancedBufferGeometry();
  { const v = [], ix = []; const cone = (y0, y1, r) => { const b = v.length / 3; for (let k = 0; k < 5; k++) { const a = k * 1.2566 + y0; v.push(Math.cos(a) * r, y0, Math.sin(a) * r); } v.push(0, y1, 0); for (let k = 0; k < 5; k++) ix.push(b + 5, b + (k + 1) % 5, b + k); };
    cone(.06, .55, .20); cone(.30, .78, .155); cone(.56, 1, .105); treeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3)); treeGeo.setIndex(ix); }
  const treeMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: { ...U, uN: { value: 150 }, uStep: { value: 11 } }, side: THREE.DoubleSide,
    vertexShader: COMMON + /* glsl */`uniform float uN,uStep; uniform vec2 uFwd; out vec3 vC; out vec3 vP;
    vec2 h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
    void main(){ float R=uN*uStep*.5; vec2 c=floor((uCam.xz+uFwd*R*.80)/uStep); float id=float(gl_InstanceID); vec2 g=c+vec2(mod(id,uN),floor(id/uN))-uN*.5; vec2 r=h2(g+4096.);
      vec2 p=(g+.1+.8*r)*uStep; gl_Position=vec4(2.,2.,2.,1.); vC=vec3(0.); vP=vec3(0.);
      vec2 e=abs(p-(uCam.xz+uFwd*R*.80))/R; float fade=smoothstep(1.,.80,max(e.x,e.y)); if(fade<=0.)return;
      vec4 q0=viewMatrix*vec4(p.x,uCam.y,p.y,1.); if(q0.z>60.&&uFwd.x*uFwd.x+uFwd.y*uFwd.y>.9)return;
      vec2 u=uvH(p); vec4 nt=textureLod(tN,u,0.); vec4 ms=textureLod(tM,u,0.); float sdf=shoreOf(p,ms.r); vec3 n=nHi(p,nDec(nt,u),1.); float h=hBil(p);
      float f=forestAt(p,h,n.y,sdf,(ms.g*255.-40.)/200.); vec2 r2=h2(g*1.7+811.); if(f<.12+.75*r2.x)return;

      float s=(12.+15.*r2.y)*fade*mix(1.,.62,smoothstep(1500.,1950.,h)); float a=r.x*6.28; vec3 v=position; v.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*v.xz*(1.+.35*r.y);
      vP=vec3(p.x,h-1.,p.y)+v*s; vec2 l=textureLod(tL,u,0.).rg; vec3 nn=normalize(vec3(v.x*3.2,.55,v.z*3.2));
      float nl=max(dot(nn,uSun),0.)*.8+.12; vec3 alb=mix(vec3(.013,.028,.012),vec3(.034,.058,.020),r2.x)*(.45+.95*position.y);
      vC=alb*(uSunCol*(vec3(nl)+vec3(1.3,1.6,.5)*uRefine.x*pow(SAT(dot(normalize(vP-uCam),uSun)),3.)*(.15+.45*position.y))*l.r*cloudLight(vP)+uAmb*l.g*1.1)*1.25; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
    fragmentShader: COMMON + 'in vec3 vC,vP; out vec4 o; void main(){ o=vec4(tone(vC),1.); }',
  });
  const trees = new THREE.Mesh(treeGeo, treeMat); trees.frustumCulled = false; trees.renderOrder = 1; group.add(trees);

  /* ---------- Towns and villages (scenery: no collision) ---------- */
  {
    const v = [], c = [], q = (a, b, d, e, col) => { v.push(...a, ...b, ...d, ...a, ...d, ...e); for (let i = 0; i < 6; i++) c.push(...col); }, t = (a, b, d, col) => { v.push(...a, ...b, ...d); for (let i = 0; i < 3; i++) c.push(...col); };
    const w = 5.5, l = 7.5, h = 5.2, r = 9.4, W = [.62, .57, .49], T = [.21, .115, .06], F = [.20, .155, .13];
    for (const [y0, y1, col] of [[-6, 2.4, W], [2.4, h, T]]) { q([-w, y0, l], [w, y0, l], [w, y1, l], [-w, y1, l], col); q([w, y0, -l], [-w, y0, -l], [-w, y1, -l], [w, y1, -l], col); q([w, y0, l], [w, y0, -l], [w, y1, -l], [w, y1, l], col); q([-w, y0, -l], [-w, y0, l], [-w, y1, l], [-w, y1, -l], col); }
    t([-w, h, l], [w, h, l], [0, r, l], T); t([w, h, -l], [-w, h, -l], [0, r, -l], T); const e = 1.5; q([w + e, h - 1.1, l + e], [w + e, h - 1.1, -l - e], [0, r + .3, -l - e], [0, r + .3, l + e], F); q([-w - e, h - 1.1, -l - e], [-w - e, h - 1.1, l + e], [0, r + .3, l + e], [0, r + .3, -l - e], F);
    /* Plastered town house, red-brown roof. */
    const v0 = v.splice(0), c0 = c.splice(0); { const w = 7, l = 10, h = 11, r = 17, W = [.52, .48, .41], F = [.155, .078, .056], D = [.10, .11, .13];
      for (const s of [1, -1]) { q([-w * s, -8, l * s], [w * s, -8, l * s], [w * s, h, l * s], [-w * s, h, l * s], W); q([w * s, -8, l * s], [w * s, -8, -l * s], [w * s, h, -l * s], [w * s, h, l * s], W); t([-w * s, h, l * s], [w * s, h, l * s], [0, r, l * s], W); for (const y of [2, 6]) for (const x of [-4.2, 0, 4.2]) q([(x - .8) * s, y, (l + .06) * s], [(x + .8) * s, y, (l + .06) * s], [(x + .8) * s, y + 1.9, (l + .06) * s], [(x - .8) * s, y + 1.9, (l + .06) * s], D); for (const y of [2, 6]) for (const z of [-6.5, -2.2, 2.2, 6.5]) q([(w + .06) * s, y, (z + .8) * s], [(w + .06) * s, y, (z - .8) * s], [(w + .06) * s, y + 1.9, (z - .8) * s], [(w + .06) * s, y + 1.9, (z + .8) * s], D); }
      const e = 1.1; q([w + e, h - 1, l + e], [w + e, h - 1, -l - e], [0, r + .3, -l - e], [0, r + .3, l + e], F); q([-w - e, h - 1, -l - e], [-w - e, h - 1, l + e], [0, r + .3, l + e], [0, r + .3, -l - e], F); }
    const v1 = v.splice(0), c1 = c.splice(0); { /* Church with a spire. */ const W = [.55, .53, .48], F = [.17, .10, .08], S = [.13, .20, .19]; const box = (x0, x1, y0, y1, z0, z1, k) => { q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], k); q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], k); q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], k); q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], k); };
      box(-8, 8, -8, 12, -16, 14, W); t([-8, 12, 14], [8, 12, 14], [0, 22, 14], W); t([8, 12, -16], [-8, 12, -16], [0, 22, -16], W); q([9, 11, 15], [9, 11, -17], [0, 22.4, -17], [0, 22.4, 15], F); q([-9, 11, -17], [-9, 11, 15], [0, 22.4, 15], [0, 22.4, -17], F); box(-4.5, 4.5, -8, 34, 14, 23, W); for (const [a, b] of [[[-5.2, 23.7], [5.2, 23.7]], [[5.2, 23.7], [5.2, 13.3]], [[5.2, 13.3], [-5.2, 13.3]], [[-5.2, 13.3], [-5.2, 23.7]]]) t([a[0], 33.6, a[1]], [b[0], 33.6, b[1]], [0, 58, 18.5], S); }
    const geo = (p, k) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(k, 3)); g.computeVertexNormals(); return g; }, G0 = geo(v0, c0), G1 = geo(v1, c1), G2 = geo(v, c);
    let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647; const lists = [[], [], []], all = [], K = course.length / 93150;
    /* [name, km along the course, houses, radius, share of town houses, offset from the course] */
    const towns = [['River Mouth', 29.75, 360, 600, .66, 0], ['Riverside', 34.6, 60, 330, .15, 0], ['Lake Harbour', 9.2, 130, 430, .45, 60], ['Cable Bridge Town', 82.1, 290, 600, .55, 0], ['Far End', 84.3, 70, 420, .3, -330], ['Above the Dam', 50.7, 50, 340, .1, 60]];
    for (const [name, km, n, rad, urban, off] of towns) {
      const s = km * 1000 * K, a = course.at(s, new THREE.Vector3()), b = course.at(s + 50, _a), dx = (b.x - a.x) / 50, dz = (b.z - a.z) / 50; let k = 0, ch = 0; U.uTown.value[towns.findIndex(t => t[0] === name)].set(a.x - dz * off, a.z + dx * off, rad * .95);
      const ok = (x, z, gap) => { if (sdfAt(x, z) > -26 || getNormal(x, z, _n).y < .972) return false; for (const g of gates) if (g.top && Math.abs((x - g.x) * g.dx + (z - g.z) * g.dz) < 26 && Math.hypot(x - g.x, z - g.z) < 700) return false; for (const o of all) if (Math.hypot(o[0] - x, o[1] - z) < gap) return false; return true; };
      for (let tr = 0; tr < n * 40 && k < n; tr++) { const r = Math.sqrt(rnd()) * rad * (.25 + .75 * rnd()), an = rnd() * 6.2832, u = Math.cos(an) * r * 1.5, w2 = off + Math.sin(an) * r, x = a.x + dx * u - dz * w2, z = a.z + dz * u + dx * w2, core = r < rad * .45; if (!ch && r < rad * .3 && ok(x, z, 40)) { all.push([x, z]); lists[2].push([x, z, Math.atan2(dx, dz) + 1.2, 1]); ch = 1; k++; continue; } if (!ok(x, z, core ? 18.5 : 24)) continue; const type = rnd() < urban * (core ? 1.4 : .6) ? 1 : 0; all.push([x, z]); lists[type].push([x, z, Math.atan2(dx, dz) + Math.floor(rnd() * 4) * 1.5708 + (rnd() - .5) * .35, type ? .8 + rnd() * .35 : .85 + rnd() * .5]); k++; }
    }
    const mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: U, vertexColors: true,
      vertexShader: COMMON + 'out vec3 vC,vP; void main(){ vec4 w=instanceMatrix*vec4(position,1.); vP=w.xyz; vec3 n=normalize(mat3(instanceMatrix)*normal); vec2 l=textureLod(tL,uvH(instanceMatrix[3].xz),0.).rg; vC=color*(uSunCol*max(dot(n,uSun),0.)*l.r*cloudLight(vP)+uAmb*l.g*(.6+.4*n.y)); gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: COMMON + 'in vec3 vC,vP; out vec4 o; void main(){ o=vec4(tone(vC),1.); }' });
    const m = new THREE.Matrix4(), qt = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    [G0, G1, G2].forEach((gg, j) => { const list = lists[j]; if (!list.length) return; const im = new THREE.InstancedMesh(gg, mat, list.length); list.forEach((o, i) => im.setMatrixAt(i, m.compose(new THREE.Vector3(o[0], getHeight(o[0], o[1]), o[1]), qt.setFromAxisAngle(up, o[2]), new THREE.Vector3(o[3], o[3], o[3])))); im.frustumCulled = false; im.renderOrder = 1; group.add(im); });
  }

  let structures;
  {
    const { position: P, normal: NR, color: C, kind: K } = world.structures;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(NR, 3)); g.setAttribute('col', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('kd', new THREE.Float32BufferAttribute(K, 1));
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: U, side: THREE.DoubleSide,
      vertexShader: COMMON + `in vec3 col; in float kd,sh; out vec3 vP,vN,vC; out float vS; flat out float vK; void main(){ vS=sh; vP=position; vN=normal; vC=col; vK=kd; vec4 v=viewMatrix*vec4(position,1.); gl_Position=projectionMatrix*v;
        /* Far away the coarse ground can poke through: pull the depth a little towards the camera. */ float b=clamp(-v.z*.02-14.,0.,90.); if(b>0.&&gl_Position.w>200.){ vec4 q=projectionMatrix*vec4(v.xy,v.z+b,1.); gl_Position.z=q.z/q.w*gl_Position.w; } }`,
      fragmentShader: COMMON + `in vec3 vP,vN,vC; in float vS; flat in float vK; out vec4 o; void main(){ vec3 n=normalize(vN), V=normalize(uCam-vP); if(dot(n,V)<0.)n=-n; vec2 sp=abs(n.y)>.75?vP.xz:abs(n.x)>abs(n.z)?vec2(vP.z,vP.y):vec2(vP.x,vP.y);
        vec3 tx=abs(n.y)>.75?vec3(1,0,0):abs(n.x)>abs(n.z)?vec3(0,0,1):vec3(1,0,0); vec3 ty=abs(n.y)>.75?vec3(0,0,1):vec3(0,1,0); vec3 a=vC; float dist=distance(vP,uCam); vec2 l=vec2(vS*cloudLight(vP),textureLod(tL,uvH(vP.xz),0.).g); float k=0.; vec4 t;
        if(vK<.5){ t=texture(tK,sp/21.); a*=(.55+.8*t.a)*(.8+.5*t.r); k=.8; a*=.75+.5*texture(tD,sp/90.).r; }
        else if(vK<1.5||vK>2.5&&vK<3.5){ t=texture(tD,vec2(sp.x/26.,sp.y/190.)); float u=texture(tD,sp/67.).r; a*=.70+.36*t.r+.24*u; t.gb=vec2(.5); if(vK>2.5){ vec2 g=abs(fract(sp/vec2(15.,12.))-.5); a*=1.-.16*smoothstep(.47,.5,max(g.x,g.y))*smoothstep(2500.,500.,dist); a*=mix(vec3(1.),vec3(.72,.71,.66),smoothstep(.52,.75,texture(tD,vec2(sp.x/60.,sp.y/900.)).r)); } }
        else if(vK<2.5){ t=vec4(.5); } else { t=texture(tK,sp/vec2(150.,120.)); vec4 q=texture(tK,sp/43.+.3); a*=(.42+1.1*t.a)*(.62+.7*q.a)*(.8+.4*t.r); t.gb=(t.gb+q.gb)*.5; k=1.5; a=mix(a,vec3(.055,.078,.026),smoothstep(.55,.80,n.y)); }
        n=normalize(n-(tx*(t.g-.5)+ty*(t.b-.5))*k*smoothstep(2500.,400.,dist)); float nl=max(dot(n,uSun),0.); vec3 c=a*(uSunCol*nl*l.r+uAmb*(.55+.45*n.y)*mix(l.g,1.,.35)+uSunCol*.05*l.g); o=vec4(tone(c),1.); }` }));
    g.setAttribute('sh', new THREE.BufferAttribute(new Float32Array(K.length), 1)); m.frustumCulled = false; m.renderOrder = -1; group.add(m); structures = m;
  }
  function* shadeStructures() { /* Sun or mountain shadow per vertex of the bridges and rocks. */
    const p = structures.geometry.attributes.position.array, q = structures.geometry.attributes.sh, s = bakedSun, memo = new Map();
    for (let i = 0; i < q.count; i++) { const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], k = Math.round(x / 6) + '_' + Math.round(y / 8) + '_' + Math.round(z / 6); let v = memo.get(k); if (v === undefined) { v = 0; for (const o of [-12, 12]) { let ok = 1; for (let t = 25, j = 0; j < 70; j++) { const h = y + s.y * t; if (h > 4300) break; if (getHeight(x + s.x * t + o, z + s.z * t - o) > h) { ok = 0; break; } t += 22 + t * .06; } v += ok / 2; } memo.set(k, v); } q.array[i] = v; if (i % 500 === 499) yield; } q.needsUpdate = true;
  }

  /* ---------- Waterfalls: ribbons on the cliffs, one mesh ---------- */
  {
    const v = [], uv = [], ix = [];
    for (const f of falls) {
      let P = f.map(p => new THREE.Vector3(...p)); for (let k = 0; k < 3; k++) P = P.map((p, i) => i && i < P.length - 1 ? P[i - 1].clone().add(P[i + 1]).multiplyScalar(.25).addScaledVector(p, .5) : p);
      const d = P[P.length - 1].clone().sub(P[0]); d.y = 0; d.normalize(); const sx = -d.z, sz = d.x, b0 = v.length / 3; let len = 0;
      P.forEach((p, i) => { if (i) len += p.distanceTo(P[i - 1]); const t = i / (P.length - 1), n = getNormal(p.x, p.z, _n), w = 3 + 5 * t, y = Math.max(getHeight(p.x, p.z), p.y) + 2.5 + 5 * Math.sin(Math.min(1, t * 1.3) * 3.14); for (const s of [-1, 1]) { v.push(p.x + sx * w * s + n.x * 5, y, p.z + sz * w * s + n.z * 5); uv.push(s, len, t); } if (i) { const a = b0 + i * 2; ix.push(a - 2, a - 1, a, a - 1, a + 1, a); } });
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uvw', new THREE.Float32BufferAttribute(uv, 3)); g.setIndex(ix);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: COMMON + 'in vec3 uvw; out vec3 vU,vP; void main(){ vU=uvw; vP=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }',
      fragmentShader: COMMON + `in vec3 vU,vP; out vec4 o; void main(){ float a=texture(tD,vec2(vU.x*.035,vU.y/520.-uTime*.09)).r*.6+texture(tD,vec2(vU.x*.10+.3,vU.y/230.-uTime*.17)).r*.55;
        float e=1.-abs(vU.x+(a-.55)*.5); float al=smoothstep(.02,.45,e)*smoothstep(.36,.62,a+.12)*smoothstep(0.,.05,vU.z)*smoothstep(1.,.88,vU.z); vec2 l=textureLod(tL,uvH(vP.xz),1.).rg; vec3 c=vec3(.80,.86,.90)*(uSunCol*l.r*cloudLight(vP)*.55+uAmb*l.g*1.35); o=vec4(tone(c),al*.92); }` }));
    m.frustumCulled = false; m.renderOrder = 6; m.userData.behindClouds = true; group.add(m);
  }

  const fr = new THREE.Frustum(), pm = new THREE.Matrix4(), bx = new THREE.Box3(), fw = new THREE.Vector3(); let cnt = 0, wetCount = 0, cx = 0, cz = 0, ag = 0;
  function visit(l, ix, iz) {
    const s = 320 << l, x = ix * s - FAR, z = iz * s - FAR, q = squares[l], k = (iz * (2 * FAR / s) + ix) * 3;
    bx.min.set(x, q[k], z); bx.max.set(x + s, q[k + 1], z + s); if (!fr.intersectsBox(bx)) return;
    if (l > 0) { const dx = Math.max(x - cx, 0, cx - x - s), dz = Math.max(z - cz, 0, cz - z - s); if (Math.sqrt(dx * dx + dz * dz + ag) < U.uR0.value * 2 ** (l - 1)) { const a = cx > x + s / 2 ? 1 : 0, b = cz > z + s / 2 ? 1 : 0; visit(l - 1, ix * 2 + a, iz * 2 + b); visit(l - 1, ix * 2 + 1 - a, iz * 2 + b); visit(l - 1, ix * 2 + a, iz * 2 + 1 - b); visit(l - 1, ix * 2 + 1 - a, iz * 2 + 1 - b); return; } }
    if (cnt < MAXI) { inst.array.set([x, z, s / G, l], cnt * 4); cnt++; if (q[k + 2]) wet.array.set([x, z, s / G, l], wetCount++ * 4); }
  }
  /* The eye adapts to a dark gorge: the shade at three points ahead of the camera. */
  const sunRay = (x, y, z) => { const s = U.uSun.value; for (let t = 30, i = 0; i < 70; i++) { const h = y + s.y * t; if (h > 4300) return 1; if (getHeight(x + s.x * t, z + s.z * t) > h) return 0; t += 25 + t * .06; } return 1; };
  let adaptT = -1000, adapt = 0, adaptTo = 0;
  const roots = []; for (let z = 0; z < 12; z++) for (let x = 0; x < 12; x++) roots.push([x, z]);
  function update(camera, dt = 0) {
    camera.updateMatrixWorld(); const c = U.uCam.value.setFromMatrixPosition(camera.matrixWorld); U.uTime.value += dt; cx = c.x; cz = c.z; const g = Math.max(0, c.y - getHeight(c.x, c.z)); ag = g * g; U.uAgl2.value = ag;
    camera.getWorldDirection(fw); if ((adaptT -= dt) <= 0) { const first = adaptT < -900; adaptT = .25; let l = 0; for (const d of [150, 700, 1400]) { const x = c.x + fw.x * d, z = c.z + fw.z * d; l += sunRay(x, Math.max(getHeight(x, z) + 25, c.y + fw.y * d), z); } adaptTo = 1 - l / 3; if (first) adapt = adaptTo; } adapt += (adaptTo - adapt) * (1 - Math.exp(-dt / 1.1)); U.uExpo.value = EXPOSURE * (1 + .85 * adapt) * weather.uLight.value; daylight(); const L = Math.hypot(fw.x, fw.z) || 1; U.uFwd.value.set(fw.x / L, fw.z / L).multiplyScalar(Math.min(1, L * 1.6));
    fr.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    cnt = wetCount = 0; const away = r => Math.hypot((r[0] + .5) * 10240 - FAR - cx, (r[1] + .5) * 10240 - FAR - cz); roots.sort((a, b) => away(a) - away(b)); for (const r of roots) visit(LODS - 1, r[0], r[1]);
    tg.instanceCount = cnt; inst.clearUpdateRanges(); inst.addUpdateRange(0, cnt * 4); inst.needsUpdate = true;
    lakes.visible = wetCount > 0; wg.instanceCount = wetCount; wet.clearUpdateRanges(); wet.addUpdateRange(0, wetCount * 4); wet.needsUpdate = true;
    waves?.update(c.y - weather.uWaterLevel.value);
  }

  /* The weather's light on this map: the tints are relative to its own clear morning. */
  function daylight() {
    const { uSunTint: { value: t }, uSkyTint: { value: k }, zenith: { value: z }, uHaze: { value: h } } = weather, m = LIGHT.morning, s = LIGHT.sky
    U.uSunCol.value.set(LIGHT.sun[0] * t.x / m[0], LIGHT.sun[1] * t.y / m[1], LIGHT.sun[2] * t.z / m[2]);
    U.uGlow.value.set(LIGHT.glow[0] * t.x, LIGHT.glow[1] * t.y, LIGHT.glow[2] * t.z).multiplyScalar(weather.uSunlight.value);
    U.uAmb.value.set(LIGHT.ambient[0] * k.x / s[0], LIGHT.ambient[1] * k.y / s[1], LIGHT.ambient[2] * k.z / s[2]);
    U.uZen.value.set(z.r, z.g, z.b); U.uHor.value.set(h.r, h.g, h.b);
  }
  let lightSize = 0
  let baked = false, nearTurn = false
  /* Towards the sun or the moon. Bakes the light on the land again: a draft, then the rest in slices. */
  function* setSun(sun, atOnce = false) {
    const moved = bakedSun.distanceToSquared(sun)
    if (baked && moved < 1e-8) return
    baked = false
    /* The eye adapts at once to another time of day, and not to a sun on its way. */
    if (moved > .1) adaptT = -1000
    bakedSun.copy(sun).normalize()
    if (!atOnce) {
      // The map and the far mountains take turns while the sun moves: half the work a frame.
      step(0); nearTurn = !nearTurn
      if (nearTurn) draftNear(); else draftFar()
      yield 'draft'
      if (nearTurn) draftFar(); else draftNear()
      yield true
      // The sharp shadows still show in part, and their textures are about to change.
      yield* fade(0)
    }
    yield* shadeStructures(); yield* bakeSharp()
    if (atOnce) { sharpness = 1; layFar(); layNear() } else yield* fade(1)
    baked = true
  }
  function setQuality(name) {
    const c = ALPS_QUALITY[name]; U.uR0.value = c.lodRange; tMat.defines.DETAIL = c.detail; tMat.needsUpdate = true
    wMat.defines = { ALPS: 1, WSTEPS: c.water, ...(name === 'low' ? { LOW_DETAIL: 1 } : {}) }; wMat.needsUpdate = true
    // The wave grid copies the water material's settings, so it is built again with them.
    waves?.mesh.removeFromParent(); waves?.dispose(); waves = createWaveGrid(wMat, { head: COMMON + LAKE }); group.add(waves.mesh)
    treeMat.uniforms.uN.value = c.trees; treeMat.uniforms.uStep.value = c.treeStep; treeGeo.instanceCount = c.trees * c.trees
    if (lightSize !== c.light) {
      lightSize = c.light; nearSharp?.dispose(); rtL?.dispose()
      nearSharp = makeShadow(lightSize); rtL = makeRT(lightSize); U.tL.value = rtL.texture
      bake(nearDraft, nearShade(DRAFT)); bake(nearSharp, nearShade(lightSize), 4); layNear()
    }
  }
  return {
    group, setQuality, setSun, update,
    dispose() { waves?.dispose(); waves?.mesh.removeFromParent(); group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); if (o.isInstancedMesh) o.dispose(); }); fsq.geometry.dispose(); for (const mat of bakers.values()) mat.dispose(); for (const t of [tH, tM, tD, tC, tK, tA, tAN, tS]) t.dispose(); rtN.dispose(); for (const rt of [rtF, rtR, rtL, farSharp, nearSharp, farDraft, nearDraft]) rt?.dispose(); },
  }
}
