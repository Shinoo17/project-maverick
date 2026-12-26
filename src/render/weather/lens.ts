import { MathUtils, Vector3 } from 'three'

const { smoothstep, degToRad } = MathUtils
const cosine = (degrees: number) => Math.cos(degToRad(degrees))
const seen = cosine(60), near = cosine(34), straight = cosine(4)
/** How much of the flare shows with the sun this far from the middle of the view (cosine of the angle), 0–1.
 * It begins about where the sun comes into the frame, quietly, and is whole only for a look straight at it. */
export const flareStrength = (toSun: number) => .8 * smoothstep(toSun, seen, near) + .2 * smoothstep(toSun, near, straight)

export function lensUniforms() {
  return {
    sunUV: { value: new Vector3() }, // xy = UV, z = strength × sunlight
    sunSize: { value: .01 }, // radius of its disc, share of the frame's height
    lensGhosts: { value: false },
  }
}

// Runs in the existing scene resolve, after tone mapping and before sRGB conversion.
// Rain on the glass is a separate pass in RainGlass.ts.
export const lensShader = /* glsl */ `
uniform vec3 sunUV;
uniform float sunSize;
uniform bool lensGhosts;

float ghostDisc(vec2 p, float radius) {
  p = abs(p);
  float r = max(p.x, dot(p,vec2(.5,.866))) / radius;
  return (1.-smoothstep(.81,1.,r)) * (.35+.65*r*r);
}

vec3 solarFlare(vec2 p, vec2 sun) {
  // Sample the bright core too, so a cloud can mute the ghosts without writing depth.
  // Five points of the disc, so that a wing or a ridge covers the sun by degrees.
  float open = 0.;
  for (int i=0;i<5;i++) {
    float a = float(i)*1.2566;
    vec2 at = sunUV.xy + sunSize*.5*vec2(cos(a)*exhaustResolution.y/exhaustResolution.x,sin(a));
    open += step(.9999999,texture2D(sceneDepth,at).r)*smoothstep(1.5,6.,texture2D(sceneColor,at).g);
  }
  if (open <= 0.) return vec3(0.);
  float visibility = sunUV.z*open*.2;
  vec2 delta = p - sun;
  float r = length(delta);
  vec3 glow = vec3(1.,.73,.4) * (.18*exp(-10.*r) + .035*exp(-abs(delta.y)*280.-abs(delta.x)*7.));
  float ring = 1.-smoothstep(.0,.014,abs(r-.117));
  glow += vec3(.023,.017,.012)*ring;
  if (!lensGhosts) return glow * visibility;
  vec2 q = abs(delta);
  float spoke = min(q.y,abs(dot(q,vec2(.866,-.5))));
  glow += vec3(.19,.14,.09)*exp(-spoke*370.-r*26.);
  glow += vec3(.035,.105,.093) * ghostDisc(p + sun*.55,.035);
  glow += vec3(.084,.044,.018) * ghostDisc(p + sun*1.44,.074);
  glow += vec3(.047,.07,.15) * ghostDisc(p + sun*2.1,.016);
  glow += vec3(.026,.054,.095) * ghostDisc(p - sun*.56,.023);
  // Near the middle, so that some stay in the frame with the sun at its edge.
  glow += vec3(.075,.045,.02) * ghostDisc(p + sun*.24,.013);
  glow += vec3(.05,.036,.075) * ghostDisc(p + sun*.88,.052);
  return glow * visibility;
}

vec3 throughLens(vec3 color) {
  vec2 aspect = vec2(exhaustResolution.x/exhaustResolution.y,1.);
  vec2 p = (vUv-.5)*aspect;
  if (sunUV.z > .001) color += solarFlare(p,(sunUV.xy-.5)*aspect);
  return color;
}
`
