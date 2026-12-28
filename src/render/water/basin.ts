import { coastline } from '../../content/maps/saltwind'

// Long swell needs open sea to grow. Lakes and rivers keep the short, steep chop.
export const basinShader = /* glsl */ `
// Alpine Island's own shader knows its sea from its lake (maps/island/islandShaders.ts).
float openWater(vec2 p) {
  #ifdef ISLAND
    return islOpen(p);
  #elif defined(CRIMSON) || defined(ALPS)
    return 0.;
  #else
    return smoothstep(.86,1.04,length((p-vec2(${coastline.x.toFixed(1)},0.))/vec2(${coastline.rx.toFixed(1)},${coastline.rz.toFixed(1)})));
  #endif
}
// Share of each wave band: over 12 m, 12 to 1.8 m, and shorter.
vec3 waveShare(vec2 p) { return mix(vec3(.28,.9,1.),vec3(1.),openWater(p)); }
`
