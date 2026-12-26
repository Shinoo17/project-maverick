/*
Daylight on the ground: how much sun gets through the clouds over a point, and the tints of the time
of day. For the map shaders. The volumetric clouds draw their shadow into `uCloudShade`. Without
them the shadow comes from the same flat cloud sheet as the sky's.
*/
export const cloudLightShader = /* glsl */ `
// Sun and moon light, sky light, and both together on something white. 1 on a clear midday.
uniform vec3 uSunTint, uSkyTint, uAirTint;
uniform float uCumulus, uCover, uFlash;
uniform vec2 uCloudDrift;
uniform vec3 zenith, uDisc;
// Sun on the point being shaded, 0–1. Set it before calling water().
float sunShare = 1.;
#ifndef ALPS // Alps Valley has its own, for all its materials (alps/alpsScene.js).
uniform sampler2D uCloudShade;
// Centre of the shadow map (x, z), its height, and 1 while it is drawn. World metres.
uniform vec4 uShadeFrame;
float cloudLight(vec3 at) {
  if (uShadeFrame.w > 0.) {
    vec2 q = (at.xz - uSun.xz*(at.y-uShadeFrame.z)/max(.19,uSun.y) - uShadeFrame.xy)/48000.;
    return mix(1.,textureLod(uCloudShade,q+.5,0.).r,1.-smoothstep(.40,.5,max(abs(q.x),abs(q.y))));
  }
  return uSunlight*(1.-.6*uCumulus*smoothstep(.49,.68,texture2D(uSurface,(at.xz+vec2(533.,1600.))/16500.+uCloudDrift).b));
}
// Hills that stand in the sun's way, from the clouds' height map of the land (km). Open ground: 1.
uniform sampler2D heightTex;
uniform float heightSpan;
float landLight(vec3 at) {
  if (uShadeFrame.w <= 0.) return 1.;
  vec3 p = at*.001;
  float open = 1., reach = .09;
  for (int i=0;i<6;i++) {
    vec2 q = (p.xz+uSun.xz*reach)/heightSpan;
    float h = textureLod(heightTex,q+.5,0.).r-p.y-uSun.y*reach;
    open *= 1.-.85*smoothstep(-.04,.08+reach*.06,h);
    reach *= 1.96;
  }
  return .16+.84*open;
}
// Sky light on a slope, and in the shade: more from above, and some of the sun that the ground around throws back.
// Flat ground in the sun stays as it was.
uniform vec2 uRefine;
vec3 skyFill(vec3 light, vec3 n, float sun) {
  return light*mix(1.,.82+.18*n.y+.16*(1.-sun),uRefine.y) + uRefine.y*(1.-.75*n.y)*uSunlight*uSunTint*vec3(.036,.031,.023);
}
#endif
`
