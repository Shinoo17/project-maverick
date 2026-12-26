import { surfaceWater } from '../range/shaders'

export const crimsonVertexShader = /* glsl */ `
attribute float sun;
varying vec3 vWorld, vNormal;
varying float vLight, vDepth, vElevation;
void main() {
  vWorld = position;
  vNormal = normal;
  vLight = sun;
  vElevation = max(0.,position.y);
  vec4 view = modelViewMatrix * vec4(position.x,vElevation,position.z,1.);
  vDepth = -view.z;
  gl_Position = projectionMatrix * view;
}
`

export const crimsonFragment = /* glsl */ `
uniform sampler2D uSurface;
uniform float uSeconds, uSunlight, uLight, uDensity;
uniform vec3 uSun, uHaze;
varying vec3 vWorld;
varying float vDepth;
#ifndef WAVE_GRID
varying vec3 vNormal;
varying float vLight, vElevation;
#endif
float rangeFill(float d,float fw) { return 1.-smoothstep(-fw,fw,d); }
${surfaceWater}

#ifndef WAVE_GRID
vec3 sandstone(vec3 p, vec3 normal) {
  // Project the grains on tilted planes to keep detail on near-vertical faces.
  vec2 plane = p.xz + p.y*vec2(.36,.74);
  vec4 longWave = texture2D(uSurface,plane/1360.);
  vec4 strata = texture2D(uSurface,(p.xz+vec2(-.63,.19)*p.y)/245.);
  vec4 chip = texture2D(uSurface,plane/37.);
  float grit = chip.a-.5;
  float h = p.y + 39.*sin(p.x*.003+p.z*.0017) + 27.*longWave.b + 7.*strata.b + 1.3*chip.b;
  float band = .5+.5*cos(h*.045+.7*sin(h*.013));
  float seams = smoothstep(.84,.99,cos(h*.071+.9*sin(h*.04))) * smoothstep(.19,.72,longWave.b);
  float flakes = texture2D(uSurface,vec2(p.x+p.z*.66,p.y*.54)/118.).b;
  float cuts = smoothstep(.45,.75,flakes + .21*strata.b);
  float layers = sin(h*.51)*exp(-.32*fwidth(h)) + .36*sin(h*1.91)*exp(-1.2*fwidth(h));
  vec3 clay = mix(vec3(.31,.059,.033),vec3(.62,.174,.071),band);
  clay = mix(clay,vec3(.86,.44,.213),seams*.58);
  clay *= .40 + .39*strata.b + .35*longWave.b + .18*chip.b + .28*grit + .074*layers + .25*cuts;
  vec3 sand = mix(vec3(.26,.086,.031),vec3(.74,.37,.16),.56*longWave.b+.44*strata.b);
  sand *= .74 + .23*flakes + .23*chip.b + .22*grit;
  float level = smoothstep(.67,.94,normal.y);
  vec3 rock = mix(clay,sand,level*(1.-.46*smoothstep(65.,310.,p.y)));
  float bank = 1.-smoothstep(1.,30.,p.y);
  rock = mix(rock,vec3(.89,.60,.31)*(.73+.4*chip.b),bank);
  // Red Valley airfield. Paint is on the physical surface so it cannot z-fight.
  vec2 r = abs(p.xz-vec2(-3600.,0.));
  if (r.x < 30. && r.y < 1250.) {
    float stripe = step(28.,r.x) + (1.-step(1.,r.x))*step(24.,mod(r.y,58.));
    if (r.y > 1170. && r.y < 1220.) stripe += step(2.2,mod(r.x,4.))*step(r.x,24.);
    if (r.y > 905. && r.y < 960.) stripe += step(abs(r.x-15.),4.);
    rock = mix(vec3(.086,.078,.073),vec3(.92,.85,.68),min(1.,stripe));
  }
  vec3 n = normalize(normal+vec3(chip.r-.5, strata.g-.5, chip.g-.5)*.30);
  float sun = max(0.,dot(n,uSun)) * vLight*sunShare;
  vec3 sky = mix(vec3(.18,.13,.16),vec3(.4,.42,.51),.5+.5*n.y);
  // Red rock under red light would glow: the canyon walls bounce the low sun back paler.
  float low = smoothstep(1.05,2.1,uSkyTint.r/max(.05,uSkyTint.g));
  vec3 fill = mix(uSkyTint,vec3(dot(uSkyTint,vec3(.3,.5,.2))),.55*low);
  return rock*(skyFill(sky*fill*mix(.65,1.,vLight)*mix(.7,1.,sunShare),n,vLight*sunShare)+vec3(1.16,1.,.83)*uSunTint*sun);
}
#endif

void main() {
  vec2 p = vWorld.xz;
  sunShare = cloudLight(vWorld);
  #ifdef WAVE_GRID
    vec4 zone = gridZone(p);
    float bed = zone.x, light = zone.y;
    vec3 color = vec3(0.);
  #else
    float bed = vWorld.y, light = vLight;
    // The bed crosses zero partway up triangles spanning the bank.
    // Keep that sloping strip until the rendered surface reaches sea level.
    if (vElevation <= 0.) cutGrid(p, vec4(bed,0.,0.,0.));
    vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1. : -1.);
    vec3 color = sandstone(vWorld,n);
  #endif
  float fw = max(.1,fwidth(bed));
  if (bed < fw) {
    vec3 river = water(p,max(.1,length(fwidth(p))),-bed*9.,texture2D(uSurface,p/210.).b,(.62+.38*light)*mix(.66,1.,sunShare));
    // The turquoise needs sun. A closed cloud deck leaves the river its own silt grey.
    vec3 tint = mix(vec3(.52,.94,.97),vec3(.80,.86,.84),uCover*uCover);
    color = mix(color,river*tint*mix(.43,1.,light),rangeFill(bed,fw));
  }
  gl_FragColor = vec4(color*uLight,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float haze = uDensity * max(0.,vDepth);
  gl_FragColor.rgb = mix(gl_FragColor.rgb,linearToOutputTexel(vec4(uHaze,1.)).rgb,1.-exp(-haze*haze));
}
`
