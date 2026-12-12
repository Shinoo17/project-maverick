import { lensShader } from '../weather/lens'
import { pressureCloudShader } from './cloudShader'
import { exhaustShader } from '../exhaust/shaders'
import { vortexShader } from './vortexShader'

export const vaporVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

// What the composite and the half-resolution cloud pass share: the noise, and the view ray
// through a pixel in aircraft units with the distance to the opaque surface along it.
const viewShader = /* glsl */ `
precision highp sampler3D;
uniform sampler2D sceneDepth;
uniform sampler3D noiseTex;
uniform mat4 inverseProjection, cameraWorld, worldToAircraft;
uniform vec3 cameraLocal;
uniform float densityGain, noiseGain, turbulence;
varying vec2 vUv;

float noise3(vec3 p) { return texture(noiseTex, p / 32.0).r; }

// Depth and ray integration must share aircraft units (the hangar scales its preview).
void viewRay(vec2 uv, float depth, out vec3 worldRay, out vec3 ray, out float surfaceDistance) {
  vec4 viewFar = inverseProjection * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  worldRay = normalize((cameraWorld * vec4(viewFar.xyz / viewFar.w, 0.0)).xyz);
  vec3 localRay = (worldToAircraft * vec4(worldRay, 0.0)).xyz;
  ray = normalize(localRay);
  vec4 viewSurface = inverseProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  surfaceDistance = length(viewSurface.xyz / viewSurface.w) * length(localRay);
}

float forwardLightOf(vec3 worldRay) { return pow(max(0.0, dot(worldRay, normalize(vec3(100.0, 600.0, 300.0)))), 6.0); }

${pressureCloudShader}
`

/**
One aircraft's vapor in its own frame, without the pressure cloud: the wingtip cores, the LEX
vortex and the cone. bodyVapor returns light-weighted optical depth in RGB and the optical depth in
A, the same format as cloudOpticalDepth, so volumes from several aircraft add up.
*/
const bodyShader = /* glsl */ `
${viewShader}
uniform vec3 airflowDirection, wingtipLeft, wingtipRight;
uniform float strength, flowPhase;
uniform float trailLength, trailRadius, pixelAngle;
// Graphics › Vapor effects: 24 samples on High, fewer on Low.
uniform float vaporSamples;

${vortexShader}

// March only each thin oriented core. Uniform sampling across a large aircraft
// box skips narrow vortices at oblique views and turns them into dotted beads.
vec2 intersectTrail(vec3 ro, vec3 rd, float extent) {
  vec3 safeDirection = mix(vec3(-1.0), vec3(1.0), step(vec3(0.0), rd)) * max(abs(rd), vec3(1e-7));
  vec3 a = (vec3(-extent, -extent, 0.0) - ro) / safeDirection;
  vec3 b = (vec3(extent, extent, trailLength) - ro) / safeDirection;
  vec3 nearHit = min(a, b), farHit = max(a, b);
  return vec2(max(max(nearHit.x, nearHit.y), nearHit.z), min(min(farHit.x, farHit.y), farHit.z));
}

float opticalDepth(vec3 ray, vec3 origin, float surfaceDistance, float side) {
  if (strength * densityGain < .002) return 0.0;
  // Fixed origins and a common air-relative direction; no waves on centerlines.
  // Pick a stable basis even at 90-degree incidence in a post-stall maneuver.
  vec3 reference = abs(airflowDirection.y) > .95 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
  vec3 lateral = normalize(cross(airflowDirection, reference));
  vec3 vertical = cross(lateral, airflowDirection);
  vec3 offset = cameraLocal - origin;
  vec3 ro = vec3(dot(offset, lateral), dot(offset, vertical), dot(offset, airflowDirection));
  vec3 rd = vec3(dot(ray, lateral), dot(ray, vertical), dot(ray, airflowDirection));
  float footprintBound = (length(offset) + trailLength) * pixelAngle;
  float extent = trailRadius * 3.2 + footprintBound;
  vec2 hit = intersectTrail(ro, rd, extent);
  float start = max(0.0, hit.x), end = min(surfaceDistance, hit.y);
  if (end <= start) return 0.0;
  float ds = (end - start) / max(1.0, vaporSamples);
  float optical = 0.0;
  for (int i = 0; i < 24; i++) {
    if (float(i) >= vaporSamples) break;
    float t = start + (float(i) + .5) * ds;
    vec3 p = ro + rd * t;
    float age = clamp(p.z / trailLength, 0.0, 1.0);
    float radius = trailRadius * (.68 + .32 * age);
    float pixelWidth = max(.0001, t * pixelAngle * .5);
    float filteredRadius = sqrt(radius * radius + pixelWidth * pixelWidth);
    float radial = dot(p.xy, p.xy) / (filteredRadius * filteredRadius);
    if (radial > 9.0) continue;
    // Density moves down a straight filament. Fine eddies stay in the soft
    // sheath; the young core remains connected all the way to the wingtip.
    vec3 q = vec3(p.xy / max(.04, radius), (p.z - flowPhase) * .75);
    q.xy += side * 13.1;
    float broad = noise3(q * vec3(.28, .28, .6));
    float fine = noise3(q * vec3(1.7, 1.7, 1.1) + 8.3);
    float textureGain = mix(1.0, .72 + broad * .40 + fine * .16, min(noiseGain, 1.0));
    float core = exp(-radial * 2.0);
    float sheath = exp(-radial * .65) * .075 * (1.0 + turbulence * (fine - .5));
    float tail = 1.0 - smoothstep(.55, 1.0, age);
    float breakup = mix(1.0, smoothstep(.18, .66, broad), smoothstep(.45, 1.0, age));
    float birth = smoothstep(0.0, .10, p.z);
    float antialias = radius * radius / (filteredRadius * filteredRadius);
    optical += (core + sheath) * textureGain * tail * breakup * birth * antialias * ds;
  }
  return optical * strength * densityGain * 8.5;
}

vec4 bodyVapor(vec3 worldRay, vec3 ray, float surfaceDistance) {
  float optical = opticalDepth(ray, wingtipLeft, surfaceDistance, -1.0)
                + opticalDepth(ray, wingtipRight, surfaceDistance, 1.0);
  float cone = coneOpticalDepth(ray, surfaceDistance);
  // Neutral white daylight scattering. Optical depth composes overlapping
  // volumes without additive glow or a flat, opaque ribbon.
  float forwardLight = forwardLightOf(worldRay);
  vec3 vaporLight = vec3(2.35, 2.40, 2.45) + forwardLight * .35;
  // The LEX vortex is thick enough to shade itself, so it carries its own light.
  vec4 lex = lexVapor(ray, surfaceDistance, forwardLight);
  // The cone is a wide haze, lit a little dimmer and cooler than the tight vortices.
  vec3 coneLight = vec3(1.75, 1.85, 1.98) + forwardLight * .3;
  return vec4(vaporLight * optical + lex.rgb + coneLight * cone, optical + lex.a + cone);
}
`

/**
Another aircraft's whole vapor, cloud included, for BotVaporPass: drawn at half resolution with
additive blending, one quad per aircraft, so the target holds the sum over every aircraft drawn.
*/
export const bodyFragment = /* glsl */ `
${bodyShader}
void main() {
  vec3 worldRay, ray; float surfaceDistance;
  viewRay(vUv, texture2D(sceneDepth, vUv).r, worldRay, ray, surfaceDistance);
  gl_FragColor = bodyVapor(worldRay, ray, surfaceDistance) + cloudOpticalDepth(ray, surfaceDistance, forwardLightOf(worldRay));
}
`

/**
The pressure cloud alone, drawn at half resolution (CondensationVolume's cloud pass): it is the
heaviest march by far, and soft enough that a quarter of the rays read the same once filtered up.
RGB is density-weighted light, A optical depth, as cloudOpticalDepth returns them.
*/
export const cloudFragment = /* glsl */ `
${viewShader}
void main() {
  vec3 worldRay, ray; float surfaceDistance;
  viewRay(vUv, texture2D(sceneDepth, vUv).r, worldRay, ray, surfaceDistance);
  gl_FragColor = cloudOpticalDepth(ray, surfaceDistance, forwardLightOf(worldRay));
}
`

export const vaporFragment = /* glsl */ `
${bodyShader}
uniform sampler2D sceneColor;
// JetExhaust heat haze: signed UV offsets at half resolution (exhaust/heatHaze.ts).
uniform sampler2D heatDistort;
uniform bool heatOn;
uniform bool solidBackground, passThrough;
// The pressure cloud: 1 = read from the half-resolution cloud pass, 0 = marched here at full
// resolution (no float targets), -1 = none this frame.
uniform int cloudMode;
uniform sampler2D cloudTex;
// One texel of cloudTex. The march jitters its start per texel, and at half resolution that
// grain is magnified: five filtered taps a texel apart smooth it out (the cloud has no sharp edges).
uniform vec2 cloudTexel;
// Other aircraft's vapor (BotVaporPass), at half resolution in the same format, when on.
uniform bool othersOn;
uniform sampler2D othersTex;
uniform vec2 othersTexel;
vec4 filtered(sampler2D tex, vec2 uv, vec2 texel) {
  return texture2D(tex, uv) * .2
    + (texture2D(tex, uv + vec2(texel.x, texel.y)) + texture2D(tex, uv + vec2(-texel.x, texel.y))
     + texture2D(tex, uv + vec2(texel.x, -texel.y)) + texture2D(tex, uv - texel)) * .2;
}

${exhaustShader}
${lensShader}

void main() {
  vec4 base = texture2D(sceneColor, vUv);
  float depth = texture2D(sceneDepth, vUv).r;
  if (heatOn) {
    // Refract the scene behind the plume; tiny dispersion keeps the shimmer glassy but colourless.
    vec2 offset = clamp(texture2D(heatDistort, vUv).rg, vec2(-.025), vec2(.025));
    base.r = texture2D(sceneColor, vUv + offset * 1.05).r;
    base.g = texture2D(sceneColor, vUv + offset).g;
    base.b = texture2D(sceneColor, vUv + offset * .95).b;
  }
  // With no exhaust or vapor, the pass is only the resolve of the antialiased scene.
  vec3 color = base.rgb;
  float transmission = 1.0;
  if (!passThrough) {
    vec3 worldRay, ray; float surfaceDistance;
    viewRay(vUv, depth, worldRay, ray, surfaceDistance);
    vec3 illuminatedScene = exhaustComposite(base.rgb, ray, surfaceDistance);
    vec4 vapor = bodyVapor(worldRay, ray, surfaceDistance);
    vapor += cloudMode == 1 ? filtered(cloudTex, vUv, cloudTexel) : cloudMode == 0 ? cloudOpticalDepth(ray, surfaceDistance, forwardLightOf(worldRay)) : vec4(0.0);
    if (othersOn) vapor += filtered(othersTex, vUv, othersTexel);
    float totalOptical = vapor.a;
    transmission = exp(-min(totalOptical, 12.0));
    vec3 combinedLight = vapor.rgb / max(.00001, totalOptical);
    color = illuminatedScene * transmission + combinedLight * (1.0 - transmission);
  }
  gl_FragColor = vec4(color, base.a);
  #include <tonemapping_fragment>
  #ifdef TONE_MAPPING
    if (solidBackground && depth >= .9999999) {
      gl_FragColor.rgb += (base.rgb - toneMapping(base.rgb)) * transmission;
    }
  #endif
  gl_FragColor.rgb = throughLens(gl_FragColor.rgb);
  #include <colorspace_fragment>
}
`
