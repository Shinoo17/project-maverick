/*
Waves that run up a beach. The open sea's waves (OceanSim.ts) die down over the last 55 metres, because a
simulation without a bed cannot break them. Here lines of swell take over from there: they feel the bottom,
draw closer together and steeper, turn along the shore, break, and wash up as a sheet of foam.
Only the open sea has them. They grow with the sea's own waves.
*/

// Metres to the shore are all a map has to tell; every line lies along the shore, as refraction leaves it.
export const surfHeightShader = /* glsl */ `
#if defined(ISLAND) || (!defined(CRIMSON) && !defined(ALPS))
#define SURF
#ifdef ISLAND
// Metres to the shore, and the way out to sea. The map's own normals have 256 steps, which is too coarse here: over a
// flat bed each step moved a breaker by metres. So the slope comes from the heights, across two of their cells.
vec3 surfShore(vec2 p) {
  vec2 g = vec2(ground(p+vec2(24.,0.))-ground(p-vec2(24.,0.)),ground(p+vec2(0.,24.))-ground(p-vec2(0.,24.)))/48.;
  float slope = length(g);
  return vec3(clamp((level(p)-ground(p))/sqrt(slope*slope+.0016),-99.,160.),-g/max(.004,slope));
}
#endif
// Line number and place in it. x: phase in turns, falling towards the shore with time. y: size of the wave there.
vec2 surfPhase(vec2 p, float shore) {
  float bend = textureLod(uSurface,p/610.,3.).b, set = textureLod(uSurface,p/1370.+vec2(.0021,.0013)*uWaveTime,3.).b;
  // 11 m from line to line at the beach, 27 m where they rise.
  float turn = 5.5*log(1.+max(0.,shore)/60.) + 1.6*bend + .118*uWaveTime;
  // Lines are not endless: each is high here and low there, and sets come and go.
  float along = textureLod(uSurface,p/173.+.29*floor(turn),3.).b;
  float size = (.30+1.15*min(1.,uWaveHeight*1.7))*smoothstep(.30,.62,.5*along+.5*set);
  return vec2(turn,size);
}
// Steep in front (the shore side), long behind.
float surfShape(float turn) {
  float f = fract(turn);
  return smoothstep(0.,.17,f)*pow(1.-smoothstep(.12,1.,f),1.6)*1.25;
}
// Rises from 125 m out, stands highest where it breaks, and is gone at the edge.
float surfRise(float shore) { return (1.-smoothstep(58.,125.,shore))*(.35+.65*smoothstep(3.,26.,shore)*(1.-.45*smoothstep(34.,80.,shore))); }
float surfHeight(vec2 p, float shore) {
  if(shore > 125. || shore < 0.) return 0.;
  vec2 w = surfPhase(p,shore);
  // A trough never uncovers the bed.
  return max(.95*w.y*surfRise(shore)*(surfShape(w.x)-.22),-.012*shore);
}
#endif
`

export const surfShader = /* glsl */ `
${surfHeightShader}
// Bends 'tilt' with the breakers and returns their foam and the light in their crests.
vec2 breakers(vec2 p, float fw, float depth, inout vec2 tilt) {
  #ifdef SURF
    #ifdef ISLAND
      vec3 coast = surfShore(p);
      float shore = coast.x;
    #else
      float shore = depth;
    #endif
    if(shore > 125. || shore < -4. || fw > 9.) return vec2(0.);
    float open = openWater(p);
    if(open <= 0.) return vec2(0.);
    // Which way the shore lies, from how its distance changes across the pixels.
    #ifdef ISLAND
    vec2 out_ = coast.yz;
    #else
    vec2 px = dFdx(p), py = dFdy(p);
    float sx = dFdx(shore), sy = dFdy(shore), det = px.x*py.y-px.y*py.x;
    vec2 out_ = abs(det) > 1e-9 ? vec2(sx*py.y-sy*px.y,sy*px.x-sx*py.x)/det : vec2(0.);
    out_ /= max(1.,length(out_));
    #endif
    vec2 w = surfPhase(p,shore);
    float f = fract(w.x), far = 1.-smoothstep(2.,9.,fw), rise = surfRise(shore), power = w.y*open;
    float crest = surfShape(w.x);
    tilt += out_*(surfShape(w.x-.02)-surfShape(w.x+.02))*-3.4*power*rise*far;
    float broad = textureLod(uSurface,(p+vec2(.5,.3)*uWaveTime)/19.,max(0.,log2(fw*256./19.))).b, fine = textureLod(uSurface,(p.yx-vec2(.2,.35)*uWaveTime)/5.3,max(0.,log2(fw*256./5.3))).b;
    float small = textureLod(uSurface,p/1.7+.3,max(0.,log2(fw*256./1.7))).b;
    // Torn into cells: holes open as the bubbles burst.
    float lace = .36*broad+.36*fine+.28*small;
    // Unbroken outside; past the bar the front tumbles, and leaves a trail that thins out behind it.
    float breaking = 1.-smoothstep(30.,62.,shore+22.*(1.-min(1.,w.y)));
    float roller = smoothstep(.02,.10,f)*(1.-smoothstep(.16,.34,f));
    float trail = smoothstep(.10,.2,f)*(1.-smoothstep(.2,1.,f));
    float foam = breaking*min(1.,1.5*power)*max(roller*smoothstep(.34,.56,lace+.16*roller),.8*trail*smoothstep(.47,.62,lace+.12*trail-.05*f));
    // The wash runs up the sand after each line and drains back through its own lace.
    float run = 7.5*min(1.,.45+power)*(.5+.5*sin(6.2832*(w.x-.18)));
    float sheet = 1.-smoothstep(run*.4,run+1.4,shore);
    // Its front is a bright, broken line; behind it lie scraps of foam on clear water.
    float front = exp(-.8*(shore-run)*(shore-run));
    foam = max(foam,open*max(front*smoothstep(.36,.54,lace+.08),.75*sheet*smoothstep(.50,.63,lace)));
    return vec2(clamp(foam,0.,1.)*mix(.55,1.,far),crest*power*rise*far*breaking);
  #else
    return vec2(0.);
  #endif
}
`
