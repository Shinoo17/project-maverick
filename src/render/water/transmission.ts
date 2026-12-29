import { Vector4, type Texture } from 'three'

// What lies in the water near the camera, drawn below the opaque map (underwater.ts): the bed, its
// corals, fish and buoy chains, or a sinking aircraft. The surface in front keeps its reflection, foam,
// shore and the opaque objects over it.
export function transmissionUniforms() {
  return {
    uHullColor: { value: null as Texture | null },
    uHullDepth: { value: null as Texture | null },
    uHullView: { value: new Vector4(0, 0, 0, 0) },
    /** x, y: metres from the eye where the drawn bed gives way to the painted one (shallows.ts). w: 1 while the
     * lens itself may meet the water, which then lies level around it (grid.ts). */
    uBelow: { value: new Vector4(150, 240, 0, 0) },
    /** Share of the live caustics (caustics.ts). */
    uLiveNet: { value: 0 },
    /** How far the corals have come out, 0 to 1. They are left out of every flight until its aircraft lies in the water. */
    uReef: { value: 0 },
  }
}

export const transmissionShader = /* glsl */ `
uniform sampler2D uHullColor, uHullDepth;
uniform vec4 uHullView, uBelow;
`
// After the shallows, whose light it shares.
export const throughShader = /* glsl */ `
vec3 throughWater(vec3 body, vec2 p, vec3 V, vec2 slope, float facing, float foam, float murk, float sun, float away) {
  if(uHullView.x <= 0. || vDepth > uBelow.y) return body;
  vec2 uv = gl_FragCoord.xy * uHullView.xy;
  // Reconstruct eye-space distance beyond the surface from the depth
  // buffer. A very small bend near the hull avoids a seam at the waterline.
  uv += slope * vec2(.012,.019) * smoothstep(0.,.8,facing) * min(1.,14./vDepth+.12);
  float d = texture2D(uHullDepth,uv).r;
  if(d >= 1.) return body;
  float behind = uHullView.w / (2.*d - 1. + uHullView.z) - vDepth;
  // In the trough of a breaker the level water behind it, and what lies in it, stands a little higher.
  if(behind < -.9) return body;
  // Opacity, below 1 at antialiased edges and where the bed fades out.
  vec4 below = texture2D(uHullColor,uv);
  if(below.a < .004) return body;
  // Along the ray and straight down. Light bends steeply in, so a flat view does not cross more water than 1.5 depths.
  float along = max(0.,behind)*away/max(.01,vDepth);
  float metres = along*max(.02,V.y), path = min(along,1.5*metres);
  vec3 light = below.rgb/below.a/max(.2,uLight);
  // Lines of light only close by. From higher up they would cover the bed like the cells of a skin.
  float close = 1.-smoothstep(10.,38.,vDepth);
  if(close > 0.) light *= 1.+.45*close*sun*uLiveNet*smoothstep(.15,1.4,metres)*exp(-.05*metres)*causticNet(p-V.xz*along,metres,.05+.008*vDepth);
  vec3 clear = seenThrough(path,metres,murk)*below.a*(1.-smoothstep(uBelow.x,uBelow.y,vDepth))*(1.-.65*foam);
  return mix(body,light,clear);
}
`
