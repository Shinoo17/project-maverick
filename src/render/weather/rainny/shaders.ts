// From example/rainny/js/shaders.js. The glass overlay fades out when the lens dries.

export const NOISE = /* glsl */ `
float hash1(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
vec2 hash2(vec2 p){ float h = hash1(p); return vec2(h, hash1(p + h + 17.17)); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  float a = hash1(i), b = hash1(i+vec2(1,0)), c = hash1(i+vec2(0,1)), d = hash1(i+vec2(1,1));
  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a*vnoise(p); p = p*2.03 + 11.7; a *= 0.5; } return v; }
`;

export const quadVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const blurFrag = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 direction;
uniform vec2 texelSize;
varying vec2 vUv;
void main() {
  vec2 off = direction * texelSize;
  vec4 c = texture2D(tDiffuse, vUv) * 0.2270270270;
  c += (texture2D(tDiffuse, vUv + off * 1.3846153846) + texture2D(tDiffuse, vUv - off * 1.3846153846)) * 0.3162162162;
  c += (texture2D(tDiffuse, vUv + off * 3.2307692308) + texture2D(tDiffuse, vUv - off * 3.2307692308)) * 0.0702702703;
  gl_FragColor = c;
}
`;

export const composeFrag = /* glsl */ `
uniform sampler2D tWater;     // drop map: R,G = refraction dir, B = thickness, A = coverage
uniform sampler2D tWet;       // wet film (alpha)
uniform sampler2D tScene;
uniform sampler2D tBlur;
uniform vec2 resolution;
uniform float minRefraction;
uniform float refractionDelta;
uniform float brightness;
uniform float alphaMultiply;
uniform float alphaSubtract;
uniform float blurMix;
uniform float renderShadow;
uniform float glassEnabled;
uniform float fogAmount;
uniform float specular;
uniform float wetRefract;
uniform float flash;
uniform float daylight;
uniform float time;
uniform float vignette;
varying vec2 vUv;
${NOISE}

vec4 blend(vec4 bg, vec4 fg) {
  vec3 bgm = bg.rgb * bg.a;
  vec3 fgm = fg.rgb * fg.a;
  float ia = 1.0 - fg.a;
  float a = fg.a + bg.a * ia;
  vec3 rgb = a != 0.0 ? (fgm + bgm * ia) / a : vec3(0.0);
  return vec4(rgb, a);
}
vec4 water(vec2 offsetPx) { return texture2D(tWater, vUv + offsetPx / resolution); }

void main() {
  vec2 px = 1.0 / resolution;

  // wet film: slight refraction through the streaks + sheen
  float wet = texture2D(tWet, vUv).a;
  float wx = texture2D(tWet, vUv + vec2(px.x * 3.0, 0.0)).a - texture2D(tWet, vUv - vec2(px.x * 3.0, 0.0)).a;
  float wy = texture2D(tWet, vUv + vec2(0.0, px.y * 3.0)).a - texture2D(tWet, vUv - vec2(0.0, px.y * 3.0)).a;
  vec2 baseUv = vUv + vec2(wx, wy) * wetRefract * glassEnabled;

  vec3 sharp = texture2D(tScene, baseUv).rgb;
  vec3 blurred = texture2D(tBlur, baseUv).rgb;
  float mist = clamp(blurMix * (1.0 - wet * 0.85), 0.0, 1.0);
  vec3 bgc = mix(sharp, blurred, mist);

  // faint condensation haze near the frame (kept subtle)
  vec2 e = abs(vUv - 0.5) * 2.0;
  float edge = smoothstep(0.55, 1.0, max(e.x, e.y));
  bgc = mix(bgc, bgc * 0.9 + vec3(0.08, 0.09, 0.1) * daylight, fogAmount * (0.1 + 0.5 * edge) * (1.0 - wet * 0.8));

  vec4 bg = vec4(bgc, 1.0);

  if (glassEnabled > 0.0) {
    vec4 cur = water(vec2(0.0));
    float d = cur.b;
    float x = cur.g;
    float y = cur.r;
    float a = clamp(cur.a * alphaMultiply - alphaSubtract, 0.0, 1.0);

    vec2 refraction = (vec2(x, y) - 0.5) * 2.0;
    refraction.y = -refraction.y;
    vec2 refractionPos = vUv + (refraction * (minRefraction + d * refractionDelta)) / resolution;

    // tiny chromatic dispersion on the refracted image
    vec2 ca = refraction * 1.5 * px;
    vec3 tex = vec3(
      texture2D(tScene, refractionPos + ca).r,
      texture2D(tScene, refractionPos).g,
      texture2D(tScene, refractionPos - ca).b);

    // lens shading + specular (canopy.html style) from the encoded normal
    vec3 N = normalize(vec3(refraction * 0.9, max(d, 0.15) * 1.2 + 0.6));
    vec3 V = vec3(0.0, 0.0, 1.0);
    vec3 L1 = normalize(vec3(-0.45, 0.85, 0.55));
    vec3 L2 = normalize(vec3(0.6, 0.25, 0.7));
    float spec = pow(max(dot(N, normalize(L1 + V)), 0.0), 70.0) * 1.1 + pow(max(dot(N, normalize(L2 + V)), 0.0), 26.0) * 0.18;
    float fres = pow(1.0 - max(N.z, 0.0), 2.6);
    vec3 skyCol = vec3(0.50, 0.53, 0.58) * daylight;
    tex = tex * brightness * (0.9 + 0.1 * d);
    tex += (fres * skyCol * 0.35 + spec * vec3(1.0, 0.98, 0.95) * (daylight + flash * 3.0)) * specular;
    tex *= 1.0 - 0.25 * specular * smoothstep(0.55, 1.0, length(refraction));

    vec4 fg = vec4(tex, a);

    if (renderShadow > 0.5) {
      float borderAlpha = water(vec2(0.0, d * 6.0)).a;
      borderAlpha = borderAlpha * alphaMultiply - (alphaSubtract + 0.5);
      borderAlpha = clamp(borderAlpha, 0.0, 1.0) * 0.2;
      fg = blend(vec4(0.0, 0.0, 0.0, borderAlpha), fg);
    }
    bg = blend(bg, fg);
    bg.rgb += wet * 0.03 * skyCol;
  }

  vec3 col = bg.rgb;
  float vig = 1.0 - smoothstep(0.35, 1.7, length((vUv - 0.5) * vec2(1.6, 1.0)));
  col *= 1.0 - vignette * (1.0 - vig);
  gl_FragColor = vec4(mix(texture2D(tScene, vUv).rgb, col, glassEnabled), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (hash1(vUv * resolution + fract(time) * 100.0) - 0.5) * 0.02 * glassEnabled;
}
`;

export const rainVert = /* glsl */ `
attribute vec4 aSeed;
uniform float uTravel, uFallT, uWindT;
uniform vec3 uVel;
varying float vAlpha; varying float vAcross;
void main() {
  const float W = 26.0, H = 20.0, D = 48.0;
  vec3 base = vec3((aSeed.x*2.0-1.0)*W, (aSeed.y*2.0-1.0)*H, aSeed.z*D);
  float px = mod(base.x + W + uWindT * (0.6 + aSeed.w*0.8), 2.0*W) - W;
  float py = mod(base.y + H - uFallT * (0.75 + aSeed.w*0.5), 2.0*H) - H;
  float zc = mod(base.z + uTravel, D);
  vec3 p = vec3(px, py, zc - D);
  vec3 dir = normalize(uVel);
  float len = clamp(length(uVel) * 0.011, 0.22, 3.2) * (0.7 + aSeed.w*0.6);
  float dist = length(p);
  float width = 0.018 + dist * 0.0028;
  vec3 across = normalize(cross(dir, normalize(p + vec3(0.0001, 0.0002, 0.0))));
  vec3 pos = p - dir * len * position.y + across * width * position.x;
  vAcross = position.x;
  vAlpha = (0.15 + 0.55 * (1.0 - zc / D)) * smoothstep(0.6, 2.5, dist) * (0.5 + 0.5 * aSeed.w);
  gl_Position = projectionMatrix * vec4(pos, 1.0);
}
`;

export const rainFrag = /* glsl */ `
uniform float uFlash, uWeather, uDaylight;
varying float vAlpha; varying float vAcross;
void main() {
  float a = vAlpha * (1.0 - vAcross*vAcross) * 0.28;
  vec3 c = mix(vec3(0.9, 0.93, 1.0), vec3(0.72, 0.78, 0.9), uWeather);
  gl_FragColor = vec4(c * a * (uDaylight + uFlash * 3.0), a);
}
`;
