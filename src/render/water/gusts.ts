// Marks the wind leaves on the surface. All of them move or line up with uWind.
export const gustShader = /* glsl */ `
uniform vec3 uWind;
uniform vec2 uGustDrift;
uniform float uRain;
// Passing gusts roughen the water in dark patches a few hundred metres wide. 0 lull, 1 gust.
float gustAt(vec2 p, float fw) {
  float lod = max(0.,log2(fw*.42));
  float broad = textureLod(uSurface,(p+uGustDrift)/2300.,max(0.,lod-1.9)).b;
  float cats = textureLod(uSurface,(p.yx+uGustDrift.yx*1.3)/610.,lod).b;
  return smoothstep(.34,.66,.5*broad+.5*cats);
}
// A strong wind combs torn foam into long, thin lines a few tens of metres apart.
float windrows(vec2 q, float fw, float gust) {
  float blow = smoothstep(9.,18.,uWind.z)*(.3+.7*gust);
  if(blow <= 0.) return 0.;
  vec2 a = vec2(dot(q,uWind.xy)-.6*uWaveTime,dot(q,vec2(-uWind.y,uWind.x)));
  float lod = max(0.,log2(fw*256./150.));
  // Contours of a stretched noise wander, split and rejoin.
  float line = abs(textureLod(uSurface,a/vec2(1900.,150.),lod).b-.5);
  line = 1.-smoothstep(.0,.045+.01*fw,line);
  float torn = smoothstep(.42,.62,textureLod(uSurface,a/vec2(410.,170.)+.21,lod).b);
  float fine = max(0.,log2(fw*256.));
  float lace = .6*textureLod(uSurface,q/11.,max(0.,fine-3.5)).b + .4*textureLod(uSurface,q.yx/3.7,max(0.,fine-1.9)).b;
  return blow*.5*line*torn*smoothstep(.4,.66,lace);
}
// Rings from raindrops, as a surface slope. Only where a ring covers several pixels.
vec2 rainRings(vec2 p, float fw) {
  float near = uRain*(1.-smoothstep(.04,.15,fw));
  if(near <= 0.) return vec2(0.);
  vec2 slope = vec2(0.);
  for(int i=0;i<2;i++) {
    vec2 q = p*(i==0 ? 1.15 : 1.7) + float(i)*vec2(17.3,5.1);
    vec2 cell = floor(q);
    float beat = uWaveTime*1.7 + fract(sin(dot(cell,vec2(41.3,289.1)))*4375.5);
    vec3 h = fract(sin(vec3(dot(cell,vec2(127.1,311.7)),dot(cell,vec2(269.5,183.3)),dot(cell,vec2(113.5,71.9)))+floor(beat)*7.1)*4375.5);
    float age = fract(beat);
    vec2 d = q-cell-.5-.28*(h.xy-.5);
    float r = length(d), x = (r-.36*age)*46.;
    slope += d/max(.02,r)*sin(x)*exp(-.12*x*x)*(1.-age)*step(.25,h.z);
  }
  return slope*.34*near;
}
`
