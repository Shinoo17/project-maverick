import { Vector3 } from 'three'

export function lensUniforms() {
  return {
    sunUV: { value: new Vector3() }, // xy = UV, z = alignment × sunlight
    lensGhosts: { value: false },
  }
}

// Runs in the existing scene resolve, after tone mapping and before sRGB conversion.
// Rain on the glass is a separate pass in RainGlass.ts.
export const lensShader = /* glsl */ `
uniform vec3 sunUV;
uniform bool lensGhosts;

float ghostDisc(vec2 p, float radius) {
  p = abs(p);
  float r = max(p.x, dot(p,vec2(.5,.866))) / radius;
  return (1.-smoothstep(.81,1.,r)) * (.35+.65*r*r);
}

vec3 solarFlare(vec2 p, vec2 sun) {
  // Sample the bright core too, so a cloud can mute the ghosts without writing depth.
  if (texture2D(sceneDepth, sunUV.xy).r < .9999999) return vec3(0.);
  float visibility = sunUV.z * smoothstep(.87,.99,texture2D(sceneColor,sunUV.xy).g);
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
  return glow * visibility;
}

vec3 throughLens(vec3 color) {
  vec2 aspect = vec2(exhaustResolution.x/exhaustResolution.y,1.);
  vec2 p = (vUv-.5)*aspect;
  if (sunUV.z > .001) color += solarFlare(p,(sunUV.xy-.5)*aspect);
  return color;
}
`
