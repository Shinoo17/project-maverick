/*
The sky dome of every map: air, sun, stars, moon and aurora (clouds/glsl.ts), drawn on the pixels the
scene left empty. While the volumetric clouds are off (Graphics, or no float targets) it carries a
flat sheet of clouds instead. It writes linear light like the rest of the scene.
*/
import { BufferGeometry, Float32BufferAttribute, GLSL3, LessEqualDepth, Mesh, ShaderMaterial, type DataTexture } from 'three'
import { cloudBase, skyShader } from './clouds/glsl'
import type { FlightWeather } from './FlightWeather'

const vertexShader = /* glsl */ `
out vec3 vDir;
void main() {
  vDir = transpose(mat3(viewMatrix))*vec3(position.x/projectionMatrix[0][0],position.y/projectionMatrix[1][1],-1.);
  gl_Position = vec4(position.xy,1.,1.);
}
`
const fragmentShader = `${cloudBase}${skyShader}${/* glsl */ `
in vec3 vDir;
out vec4 color;
uniform sampler2D uSurface;
uniform vec2 uCloudDrift;
uniform vec3 uAirTint, uHaze;
uniform float uSheet, uCover, uCumulus, uLight, uFlash;
// Two projected cloud layers, with windward highlights and a cooler base.
// Fade near the sheet and horizon, where the planar approximation breaks down.
vec4 cloudSheet(vec3 dir) {
  float h = mix(3200. - cameraPosition.y, max(1200., 2600. - cameraPosition.y), uCover);
  if (dir.y < .025 || h < 1. || uCumulus+uCover < .01) return vec4(0.);
  vec2 p = (cameraPosition.xz + h*dir.xz/dir.y)/16500. + uCloudDrift;
  vec4 billow = texture(uSurface,p);
  float wisps = texture(uSurface,p.yx*3.31).b;
  float density = billow.b + .26*(wisps-.5);
  float light = smoothstep(-.22,.23,density-texture(uSurface,p+vec2(.003,.012)).b);
  float alpha = smoothstep(.505-.41*uCover,.67-.34*uCover,density)*max(uCumulus,uCover);
  alpha = mix(alpha,1.,.78*uCover*uCover)*smoothstep(.025,mix(.34,.12,uCover),dir.y)*smoothstep(0.,750.,h);
  float billows = texture(uSurface,p*.39+vec2(.17,.2)).b;
  vec3 fair = mix(vec3(.39,.49,.61),vec3(1.9,1.93,1.98),light);
  vec3 deck = mix(vec3(.09,.12,.17),vec3(.71,.8,.89),.21*light+.22*density+.57*billows);
  return vec4(mix(fair,deck,uCover)*uLight*uAirTint + vec3(.29,.34,.45)*uFlash,alpha);
}
void main() {
  vec3 dir = normalize(vDir);
  vec3 sky = atmosphere(dir);
  if (uSheet > .5) {
    vec4 sheet = cloudSheet(dir);
    sky = mix(sky,sheet.rgb,sheet.a);
    // In a downpour, fade the base of the sheet into the same haze as distant ridges.
    sky = mix(sky,uHaze,uCover*uCover*(1.-smoothstep(.09,.41,max(dir.y,0.))));
  }
  color = vec4(sky,1.);
  #ifdef TONE_MAPPING
    color.rgb = toneMapping(color.rgb);
  #endif
  color = linearToOutputTexel(color);
}
`}`

export function createDome(weather: FlightWeather, surface: DataTexture) {
  const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  const mesh = new Mesh(geometry, new ShaderMaterial({
    glslVersion: GLSL3, vertexShader, fragmentShader, depthWrite: false, depthFunc: LessEqualDepth,
    uniforms: { ...weather.uniforms, ...weather.layer.uniforms, uSurface: { value: surface } },
  }))
  mesh.frustumCulled = false
  // After every solid object, so covered pixels cost nothing.
  mesh.renderOrder = 1000
  return mesh
}
