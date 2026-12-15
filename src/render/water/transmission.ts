import { Vector4, type Texture } from 'three'

// Render the sinking aircraft and its local seabed below the opaque map.
// Keep the water's depth, reflections, shore mask and other opaque objects.
export function transmissionUniforms() {
  return {
    uHullColor: { value: null as Texture | null },
    uHullDepth: { value: null as Texture | null },
    uHullView: { value: new Vector4(0, 0, 0, 0) },
  }
}

export const transmissionShader = /* glsl */ `
uniform sampler2D uHullColor, uHullDepth;
uniform vec4 uHullView;
vec3 throughWater(vec3 waterColor, vec2 slope, float facing, float foam) {
  if(uHullView.x <= 0.) return waterColor;
  vec2 uv = gl_FragCoord.xy * uHullView.xy;
  // Reconstruct eye-space distance beyond the surface from the depth
  // buffer. A very small bend near the hull avoids a seam at the waterline.
  uv += slope * vec2(.012,.019) * smoothstep(0.,.8,facing);
  float d = texture2D(uHullDepth,uv).r;
  if(d >= 1.) return waterColor;
  float behind = uHullView.w / (2.*d - 1. + uHullView.z) - vDepth;
  if(behind < -.05) return waterColor;
  float depth = max(0.,behind) * max(.16,facing);
  vec4 below = texture2D(uHullColor,uv);
  if(below.a < .5) {
    float nearBed = 1.-smoothstep(34.,62.,behind+vDepth);
    float clarity = .44*nearBed*smoothstep(.04,.65,facing)*exp(-.09*depth);
    return mix(waterColor,below.rgb,clarity*(1.-foam));
  }
  vec3 hull = below.rgb;
  vec3 transmittance = exp(-depth*vec3(.27,.12,.085));
  vec3 tinted = hull*transmittance + vec3(.012,.16,.23)*(1.-transmittance);
  float visibility = (.66+.26*facing)*exp(-.091*depth);
  return mix(waterColor,tinted,visibility*(1.-.65*foam));
}
`
