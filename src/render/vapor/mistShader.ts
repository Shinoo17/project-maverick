// Stratified, overlapping kernels. The long cores stretch along the projected
// flow, so adjacent samples overlap even in the cheapest side-on view.
export const mistVertex = /* glsl */ `
attribute vec4 layer; // index, side, normalized age, length
attribute vec4 seed;  // span, angular seed, scatter, area compensation
uniform float levels[20], weights[10], drift, elapsed, turbulence, density;
uniform vec3 leading, outerEdge, stabilizer, fin, apex, tips[2], flow;
uniform float dorsal;
#ifndef LOW_MIST
uniform highp sampler2D history;
uniform vec3 cursor; // head, fractional metre, available metres
uniform mat4 toLocal;
vec4 station(int side, int offset) {
  vec4 samplePoint = texelFetch(history, ivec2(side, (int(cursor.x) - offset + 128) % 128), 0);
  return vec4((toLocal * vec4(samplePoint.xyz, 1.)).xyz, samplePoint.w);
}
#endif
varying vec2 uvMist;
varying vec3 field;
varying vec2 optics, depthRadius;
void main() {
  int k = int(layer.x), side = int(layer.y > 0.);
  float s = layer.y, len = layer.w, t = seed.x;
  float age = fract(layer.z + drift / len), d = age * len;
  float level = levels[k + side * 10];
  bool trail = k == 3 || k == 9;
  vec3 origin = tips[side];
  vec3 path = origin + flow * d;
  #ifndef LOW_MIST
  if (trail && d < cursor.z && cursor.z > .001) {
    float offset = max(0., d - cursor.y);
    vec4 a = station(side, int(offset));
    vec4 b = station(side, int(offset) + 1);
    vec4 p = d < cursor.y ? mix(vec4(origin, level), a, d / max(.0001, cursor.y)) : mix(a, b, fract(offset));
    float recorded = smoothstep(0., 3., cursor.z - d);
    path = mix(path, p.xyz, recorded);
    level = mix(level, p.w, recorded);
  }
  #endif
  if (level * weights[k] * density < .001) { gl_Position = vec4(2.,2.,2.,1.); return; }

  float radius, spread, opacity, stretch = 1., wash = 0.;
  vec3 r = mix(leading, outerEdge, t);
  if (k == 0) {
    r.y += dorsal * .12;
    radius = .38 + .22*age; spread = .08; opacity = .087; stretch = 1.5; wash = .84;
  } else if (k == 1) {
    r = apex + vec3(0., dorsal*(.09 + .31*(1.-exp(-d*.48))), .63*(1.-exp(-d*.38))+.066*d);
    radius = .22+.033*d; spread = .045+.012*d; opacity = .115; stretch = 1.85; wash = .78;
  } else if (k == 2) {
    r.x -= seed.z * (2.35-1.9*t);
    r.y += dorsal * (.34-.17*t);
    radius = .70+.38*age; spread = .14+.15*age; opacity = .072; stretch = 1.45; wash = .84;
  } else if (k == 3) {
    radius = .12+.006*d; spread = .018+.0028*d; opacity = .16; stretch = 3.8;
  } else if (k == 4) {
    r = stabilizer + vec3(-2.38*t, dorsal*.14, 2.26*t);
    radius = .45+.27*age; spread = .09; opacity = .094; stretch = 1.58; wash = .69;
  } else if (k == 5) {
    r = fin;
    radius = .18+.035*d; spread = .05+.013*d; opacity = .16; stretch = 2.55; wash = .16;
  } else if (k == 6) {
    r = apex + vec3(0., dorsal*.48, 1.1*(1.-exp(-d*.38))+.053*d);
    radius = .26+.078*d; spread = .018*d+.81*age*age; opacity = .085*smoothstep(.21,.57,age); wash = .73;
  } else if (k == 7) {
    r.y += dorsal*.63;
    radius = .85+1.38*age; spread = .25+1.17*age; opacity = .073; wash = .42;
  } else if (k == 8) {
    r.z = .24+5.82*t;
    r.y += sin(6.283*seed.z)*(.7+.8*t);
    radius = 1.24+age; spread = .28; opacity = .041; wash = .34;
  } else {
    radius = .42+.018*d; spread = .18+.012*d; opacity = .092*smoothstep(0.,.17,age); stretch = 1.9;
  }
  vec3 downstream = vec3(-1.,0.,0.);
  r.z *= s;
  r = trail ? path + vec3(0.,-.009*d,-s*.015*d) : r + flow*d + (downstream-flow)*wash*min(d,9.);
  float spin = s*(d*1.05 + seed.y*6.283 - elapsed*2.3);
  float wander = (.012+turbulence*.14)*sqrt(d)*(.72+age);
  r.yz += spread*(.42+seed.z*.6)*vec2(sin(spin),cos(spin));
  r.yz += wander*vec2(cos(.43*d-elapsed*2.+s), sin(.51*d-elapsed*2.2+s));
  vec4 center = modelViewMatrix * vec4(r,1.);
  if (center.z >= -.3) { gl_Position = vec4(2.,2.,2.,1.); return; }
  vec3 tangent = mat3(modelViewMatrix)*mix(flow,downstream,wash);
  vec2 axis = normalize(tangent.xy+vec2(.00001));
  vec2 uv = position.xy;
  // A broader filter at lower sampling rates, conserving integrated opacity.
  float kernel = pow(seed.w,.21);
  float elong = mix(1.,stretch,clamp(length(tangent.xy),0.,1.));
  center.xy += radius*kernel*(axis*uv.x*elong + vec2(-axis.y,axis.x)*uv.y);
  gl_Position = projectionMatrix * center;
  depthRadius = vec2(-center.z, radius*kernel);
  uvMist = uv;
  field = vec3((d-drift)*.44, r.yz*1.35) + vec3(uv*radius, elapsed*.26);
  float fade = smoothstep(0.,min(.055,.18/len),age)*pow(1.-age,1.38)*smoothstep(.3,1.8,-center.z);
  optics = vec2(opacity*fade*level*weights[k]*density*seed.w/(kernel*kernel)*.48, level);
}`

export const mistFragment = /* glsl */ `
precision highp sampler3D;
uniform sampler3D noiseTex;
uniform float detail;
uniform bool heat;
uniform sampler2D sceneDepth;
uniform vec2 texel;
uniform mat4 inverseProjection;
varying vec2 uvMist;
varying vec3 field;
varying vec2 optics, depthRadius;
void main() {
  float f = max(0.,1.-dot(uvMist,uvMist));
  if (f <= 0.) discard;
  // Smoothly integrate the part of the kernel in front of the skin.
  // A binary depth test would slice every sprite into visible parallel strips.
  vec2 uv = gl_FragCoord.xy * texel;
  float depth = texture2D(sceneDepth, uv).r;
  vec4 surface = inverseProjection * vec4(uv*2.-1.,depth*2.-1.,1.);
  float gap = -surface.z/surface.w - depthRadius.x;
  float coverage = smoothstep(-.65,.65,gap/depthRadius.y);
  float n = texture(noiseTex, field/32.).r;
  #ifdef FINE_MIST
    n = .72*n + .28*texture(noiseTex,field*2.26/32.+.31).r;
  #endif
  float alpha = coverage*optics.x*f*f*max(.25,1.+(n-.5)*detail*1.42);
  vec3 light = vec3(1.48,1.56,1.68)*(.94+.12*n);
  if (heat) light = mix(vec3(.01,.4,1.),vec3(1.,.08,.01),smoothstep(.02,1.2,optics.y));
  gl_FragColor = vec4(light, min(.83, alpha));
}`
