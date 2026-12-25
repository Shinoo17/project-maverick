/*
The flight's film look, ported from the last pass of example/Strata-Weather.html: its filmic curve,
its contrast and its slightly raised black point. The curve works on each channel by itself, so a
deep blue sky stays blue. Three's own ACES curve mixes the channels first and pales it.

`flightToneMapping` goes to the flight's canvas. Every shader with three's tone mapping chunk then
uses this curve, wherever the frame is finished: the composite, the rainy glass or the sinking shot.
The hangar and the previews keep three's curve.
*/
import { CustomToneMapping, ShaderChunk } from 'three'

const empty = 'vec3 CustomToneMapping( vec3 color ) { return color; }'
const curve = /* glsl */ `vec3 CustomToneMapping( vec3 color ) {
  color = max( color, vec3( 0. ) ) * toneMappingExposure * .92;
  color = clamp( ( color * ( 2.51 * color + .03 ) ) / ( color * ( 2.43 * color + .59 ) + .14 ), 0., 1. );
  // The example's contrast works on the finished picture. What follows here still expects linear light.
  color = clamp( ( pow( color, vec3( .45455 ) ) - .4 ) * 1.08 + .385, 0., 1. );
  return mix( pow( ( color + .055 ) / 1.055, vec3( 2.4 ) ), color / 12.92, vec3( lessThanEqual( color, vec3( .04045 ) ) ) );
}`
ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(empty, curve)

export const flightToneMapping = CustomToneMapping

/** Darkens the corners of the frame, before the curve. `uv` is 0–1. */
export const vignetteShader = /* glsl */ `
float vignetteAt(vec2 uv) { return 1. - .29*dot(uv-.5,uv-.5); }
`
