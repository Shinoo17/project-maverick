import { MathUtils, Vector2, Vector3, Vector4 } from 'three'

const { smoothstep, degToRad } = MathUtils
const cosine = (degrees: number) => Math.cos(degToRad(degrees))
const seen = cosine(60), near = cosine(34), straight = cosine(4)
/** How much of the flare shows with the sun this far from the middle of the view (cosine of the angle), 0–1.
 * It begins about where the sun comes into the frame, quietly, and is whole only for a look straight at it. */
export const flareStrength = (toSun: number) => .8 * smoothstep(toSun, seen, near) + .2 * smoothstep(toSun, near, straight)

/**
What the edge of the frame leaves of the flare. `edge`: the sun's distance to it, in shares of the frame, negative outside.
Star and ghosts need the sun in the frame. The glare does not: a lens catches light from just past its view.
*/
export const flareInFrame = (edge: number) => ({ glare: smoothstep(edge, -.2, .04), sharp: smoothstep(edge, 0, .04) })

/**
What an eclipse leaves of each part of the flare, by the share of the sun that still shows. A thin crescent is as bright as
ever for its size, so the glare holds out longest; the ghosts are its faint copies and go first. A covered sun has none:
the corona is part of the sky (`eclipsedSun` in clouds/glsl.ts).
*/
export const flareInEclipse = (sunlit: number) => ({ glare: sunlit ** .3, star: sunlit ** .45, ghosts: sunlit ** .7 })

export function lensUniforms() {
  return {
    sunUV: { value: new Vector3() }, // xy = UV of what shows of the sun, z = strength × sunlight
    sunSize: { value: .01 }, // radius of its disc, share of the frame's height
    lensGhosts: { value: false },
    /** Shares of the glare, the star and the ghosts, and 1 for the refined flare (`SkyLook.refined`), 0 for the plain one. */
    sunParts: { value: new Vector4(1, 1, 1, 0) },
    /** UV of the middle of the disc: under an eclipse not the same as `sunUV`. */
    sunMiddle: { value: new Vector2() },
    /** The moon over it: its middle from the sun's, and its radius, shares of the frame's height. Radius 0: none. */
    moonDisc: { value: new Vector3() },
    /** Green light of the open disc in the scene, and how much of the sun is free as the CPU knows it, for a sun past the frame. */
    sunOpen: { value: new Vector2(12, 1) },
    /** Strength of the fine lines in the star. */
    starDetail: { value: 1 },
  }
}

const uniforms = /* glsl */ `
uniform vec3 sunUV, moonDisc;
uniform vec4 sunParts;
uniform vec2 sunMiddle, sunOpen;
uniform float sunSize;
`

/**
The composite's vertex stage. How much of the sun shows is one number for the whole picture, so it is
measured here, at the corners, and not again in every pixel.
*/
export const lensVertex = /* glsl */ `
varying vec2 vUv;
varying float sunSeen;
uniform sampler2D sceneColor, sceneDepth;
uniform vec2 exhaustResolution;
${uniforms}
// Light of one point of the disc that gets here, 0-1. Solid things stop it by their depth. Cloud, smoke and falling water
// write none, but dim the disc behind them.
float discAt(vec2 at) {
  vec2 m = abs(at-.5);
  float inside = 1.-smoothstep(.49,.5,max(m.x,m.y)), open = 0.;
  if (inside > 0.) open = step(.9999999,texture2D(sceneDepth,at).r)*clamp((texture2D(sceneColor,at).g/sunOpen.x-.12)/.7,0.,1.);
  return mix(sunOpen.y,open,inside);
}
float solarDisc() {
  vec2 flat_ = vec2(exhaustResolution.y/exhaustResolution.x,1.);
  if (sunParts.w < .5) {
    float open = 0.;
    for (int i=0;i<5;i++) {
      float a = float(i)*1.2566;
      vec2 at = sunUV.xy + sunSize*.5*vec2(cos(a),sin(a))*flat_;
      open += step(.9999999,texture2D(sceneDepth,at).r)*smoothstep(1.5,6.,texture2D(sceneColor,at).g);
    }
    return open*.2;
  }
  // Points spread evenly over the part of the disc that the moon leaves. Its rim is soft, so they stop short of it.
  float open = 0., all = 0.;
  for (int i=0;i<24;i++) {
    float a = float(i)*2.39996;
    vec2 off = sunSize*.74*sqrt((float(i)+.5)/24.)*vec2(cos(a),sin(a));
    if (length(off-moonDisc.xy) < moonDisc.z) continue;
    all += 1.;
    open += discAt(sunMiddle+off*flat_);
  }
  if (all < 1.) { open = discAt(sunUV.xy); all = 1.; }
  // A low red sun flares less.
  return open/all*smoothstep(1.5,6.,sunOpen.x);
}
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy,0.,1.);
  sunSeen = sunUV.z > .001 ? solarDisc() : 0.;
}
`

// Runs in the existing scene resolve, after tone mapping and before sRGB conversion.
// Rain on the glass is a separate pass in RainGlass.ts.
export const lensShader = /* glsl */ `
${uniforms}
uniform bool lensGhosts;
uniform float starDetail;
varying float sunSeen;

float ghostDisc(vec2 p, float radius) {
  p = abs(p);
  float r = max(p.x, dot(p,vec2(.5,.866))) / radius;
  return (1.-smoothstep(.81,1.,r)) * (.35+.65*r*r);
}

// One line of light through the sun, along 'dir'. Never thinner than a pixel, only dimmer, or it would crawl as the view turns.
float ray(vec2 d, vec2 dir, float width, float reach) {
  float w = max(width,.8/exhaustResolution.y), off = (d.x*dir.y-d.y*dir.x)/w;
  return exp(-off*off-abs(dot(d,dir))*reach)*width/w;
}
// Fine lines in the six spikes, each pair with a length and strength of its own, and a few short ones around the
// core. Fixed to the lens: nothing here moves by itself.
vec3 starLines(vec2 d, float r) {
  if (r > .42) return vec3(0.);
  float lines = 1.15*ray(d,vec2(1.,.0025),.0008,9.5) + .5*ray(d,vec2(.99996,-.0090),.0007,17.) + .35*ray(d,vec2(.99985,.0175),.0006,26.);
  lines += .95*ray(d,vec2(.4966,.8680),.0008,21.) + .5*ray(d,vec2(.5130,.8584),.0007,31.) + .3*ray(d,vec2(.4860,.8740),.0006,39.);
  lines += .8*ray(d,vec2(-.5026,.8645),.0008,25.) + .55*ray(d,vec2(-.4850,.8745),.0007,29.) + .25*ray(d,vec2(-.5190,.8548),.0006,44.);
  float small = 0.;
  if (r < .1) small = .8*ray(d,vec2(.9563,.2924),.0009,74.) + .55*ray(d,vec2(.7986,.6018),.0008,92.) + .7*ray(d,vec2(.0349,.9994),.0009,81.)
    + .6*ray(d,vec2(-.7660,.6428),.0008,86.) + .75*ray(d,vec2(-.9455,.3256),.0009,97.);
  return (vec3(.115,.093,.068)*lines + vec3(.10,.082,.06)*small)*starDetail;
}

vec3 solarFlare(vec2 p, vec2 sun) {
  // Glare is spread light, and stays when much of the sun is hidden. The star and the ghosts are images of the sun.
  vec3 part = sunParts.w > .5 ? vec3(pow(sunSeen,.6),sunSeen,pow(sunSeen,1.3))*sunParts.xyz : vec3(sunSeen);
  part *= sunUV.z;
  vec2 delta = p - sun;
  float r = length(delta);
  vec3 glow = vec3(1.,.73,.4) * (.18*exp(-10.*r)*part.x + .035*exp(-abs(delta.y)*280.-abs(delta.x)*7.)*part.y);
  float ring = 1.-smoothstep(.0,.014,abs(r-.117));
  glow += vec3(.023,.017,.012)*ring*part.z;
  if (!lensGhosts) return glow;
  vec2 q = abs(delta);
  float spoke = min(q.y,abs(dot(q,vec2(.866,-.5))));
  glow += vec3(.19,.14,.09)*exp(-spoke*370.-r*26.)*part.y;
  if (sunParts.w > .5) glow += starLines(delta,r)*part.y;
  vec3 ghosts = vec3(.035,.105,.093) * ghostDisc(p + sun*.55,.035);
  ghosts += vec3(.084,.044,.018) * ghostDisc(p + sun*1.44,.074);
  ghosts += vec3(.047,.07,.15) * ghostDisc(p + sun*2.1,.016);
  ghosts += vec3(.026,.054,.095) * ghostDisc(p - sun*.56,.023);
  // Near the middle, so that some stay in the frame with the sun at its edge.
  ghosts += vec3(.075,.045,.02) * ghostDisc(p + sun*.24,.013);
  ghosts += vec3(.05,.036,.075) * ghostDisc(p + sun*.88,.052);
  return glow + ghosts*part.z;
}

vec3 throughLens(vec3 color) {
  vec2 aspect = vec2(exhaustResolution.x/exhaustResolution.y,1.);
  vec2 p = (vUv-.5)*aspect;
  if (sunUV.z*sunSeen > .0005) color += solarFlare(p,(sunUV.xy-.5)*aspect);
  return color;
}
`
