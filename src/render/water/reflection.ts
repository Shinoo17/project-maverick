// The sky as the water sees it: the dome's gradient and cloud sheet (range/shaders.ts), in one
// texture read instead of five. The map shaders multiply their result by uLight, but the dome does
// not, so divide it out here. Otherwise a storm would darken the reflection twice.
export const reflectionShader = /* glsl */ `
uniform vec3 zenith;
uniform vec2 uCloudDrift;
uniform float uCover, uFlash;
#ifndef ALPS // Alps Valley mirrors its mountains instead (alps/alpsScene.js).
vec3 reflectedSky(vec2 p, vec3 R, float lod, float roughness) {
  // Unresolved waves tilt a grazing mirror up, away from the horizon.
  float e = max(R.y,0.) + .35*roughness;
  vec3 sky = mix(uHaze,zenith,1.-exp(-e*4.6));
  float h = mix(3200.,2600.,uCover);
  vec2 q = (p + h*R.xz/max(.09,R.y))/16500. + uCloudDrift;
  // A small slope moves the mirrored cloud by hundreds of metres. Read a coarse mip and
  // keep the edges soft, or fair-weather clouds break up into white specks.
  float billow = textureLod(uSurface,q,max(3.2,lod)+3.*roughness).b;
  float alpha = .62*smoothstep(.46-.36*uCover,.74-.41*uCover,billow);
  alpha = mix(alpha,1.,.86*uCover*uCover) * smoothstep(.025,mix(.34,.12,uCover),e);
  vec3 fair = mix(vec3(.62,.72,.84),vec3(1.24,1.3,1.38),smoothstep(.48,.72,billow));
  vec3 deck = mix(vec3(.09,.12,.17),vec3(.71,.8,.89),.1+.72*billow);
  vec3 cloud = mix(fair,deck,uCover)*uLight + vec3(.29,.34,.45)*uFlash;
  sky = mix(sky,cloud,alpha);
  sky = mix(sky,uHaze,uCover*uCover*(1.-smoothstep(.09,.41,e)));
  return sky/max(.2,uLight);
}
#endif
// Light scattered back out of the water loses its colour under a closed cloud deck.
vec3 weatheredWater(vec3 body) {
  float grey = dot(body,vec3(.25,.6,.15));
  #ifdef CRIMSON
    // The whole river is shallow and pale, so it has more colour to lose than deep water.
    return mix(body,grey*vec3(.78,.94,.92),.86*uCover*uCover);
  #else
    return mix(body,grey*vec3(.62,1.,1.12),.62*uCover*uCover);
  #endif
}
`
