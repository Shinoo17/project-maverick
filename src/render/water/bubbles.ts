import { BufferGeometry, Float32BufferAttribute, Points, ShaderMaterial, Vector2, Vector3, type IUniform } from 'three'
import { randomStream } from '../vfx/effects'
import { lapShader, mediumShader } from './medium'

// Air carried down by the wreck, air torn off the surface as the lens goes under, and silt
// hanging in the water. Drawn over the finished picture, tested against the depth of the scene.
const counts = { plume: 900, stream: 700, lens: 900, silt: 520 }

export function createBubbles(shared: Record<string, IUniform>, centre: Vector3) {
  const random = randomStream(381)
  const total = counts.plume + counts.stream + counts.lens + counts.silt
  const seeds = new Float32Array(total * 3), kind = new Float32Array(total * 2)
  let i = 0
  Object.values(counts).forEach((count, k) => {
    for (let n = 0; n < count; n++, i++) {
      for (let axis = 0; axis < 3; axis++) seeds[3 * i + axis] = random.next()
      kind[2 * i] = k
      kind[2 * i + 1] = random.next()
    }
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(seeds, 3))
  geometry.setAttribute('kind', new Float32BufferAttribute(kind, 2))
  const uniforms = {
    ...shared,
    wreck: { value: centre }, wreckFall: { value: 0 }, wreckNose: { value: new Vector3(1, 0, 0) },
    /** 1 with a wreck in the water: its plume and the air leaking from it. */
    wrecked: { value: 1 },
    entry: { value: new Vector3() }, depthOfEntry: { value: 4 },
    /** Where the lens went under, and how long ago in seconds (negative while dry). */
    dunkAt: { value: new Vector3() }, dunk: { value: -1 },
    share: { value: 1 }, screenSize: { value: new Vector2(1, 1) }, lensScale: { value: new Vector2(1, 1) },
  }
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, uniforms,
    vertexShader: `
      attribute vec2 kind;
      uniform float clock, dunk, wreckFall, depthOfEntry, share, wrecked;
      uniform vec3 wreck, wreckNose, entry, dunkAt, origin;
      uniform vec2 screenSize;
      varying float alpha, away, solid, spin;
      void main(){
        vec3 s=position;
        float size=.05, a=s.x*6.2832, pick=kind.y;
        alpha=0.;
        solid=0.;
        spin=a;
        vec3 p;
        if(kind.x<.5){
          // The plume driven under at the splash. It opens out, stops and boils back up.
          float life=2.6+3.4*pick, age=clock-.05-.5*s.z*s.z;
          float down=depthOfEntry*(.25+s.y)*(1.-exp(-2.3*max(0.,age)));
          float rise=(.7+1.5*pick)*max(0.,age-.45);
          float spread=(1.2+5.*sqrt(s.z))*(.35+.65*(1.-exp(-1.6*max(0.,age))));
          p=entry-origin+vec3(cos(a)*spread,rise-down,sin(a)*spread);
          p.xz+=.25*sin(vec2(2.1,1.7)*age+a*vec2(3.,5.));
          size=.05+.2*pow(pick,5.);
          alpha=step(0.,age)*(1.-smoothstep(.6*life,life,age))*.85;
        } else if(kind.x<1.5){
          // Air leaking from the hull. Each bubble stays where the hull was when it got out.
          float life=3.2+1.6*pick, turn=clock/life+s.y;
          float age=fract(turn)*life;
          float at=(s.z-.5)*13.;
          p=wreck+wreckNose*at+vec3(cos(a),.2,sin(a))*(.35+1.1*s.x)+vec3(0.,(wreckFall+1.25+1.1*pick)*age,0.);
          p.xz+=(.12+.1*age)*sin(vec2(5.3,4.1)*age+a*vec2(1.,3.));
          size=(.035+.13*pow(pick,4.))*(1.+.12*age);
          alpha=smoothstep(0.,.15,age)*(1.-smoothstep(.75*life,life,age))*step(age,clock)*.8;
        } else if(kind.x<2.5){
          // Torn off the surface around the lens. It streams up past the glass as the lens sinks.
          float life=.9+1.7*pick, age=dunk-.3*s.y*s.y;
          float reach=.5+3.4*s.z*s.z;
          p=dunkAt-origin+vec3(cos(a)*reach,-1.9*s.y+(.35+1.1*pick)*max(0.,age),sin(a)*reach);
          p.xz+=.05*sin(vec2(9.,7.)*age+a*vec2(2.,3.));
          size=.004+.02*pow(fract(pick*7.),6.);
          alpha=step(0.,dunk)*step(0.,age)*(1.-smoothstep(.45*life,life,age));
        } else {
          // Silt fills a box that follows the eye without moving with it.
          vec3 box=vec3(17.,11.,17.), eye=cameraPosition-origin;
          vec3 q=s*box+vec3(.10,-.03,.06)*clock+.12*sin(clock*.5+s.yzx*20.);
          p=eye+mod(q-eye+.5*box,box)-.5*box;
          size=.006+.012*pick;
          solid=1.;
          alpha=.34;
        }
        if(kind.x<1.5) alpha*=wrecked;
        if(s.y*.37+pick*.63>share) alpha=0.;
        vec4 view=viewMatrix*vec4(p+origin,1.);
        away=length(view.xyz);
        gl_Position=projectionMatrix*view;
        float px=size*projectionMatrix[1][1]*screenSize.y/max(.1,-view.z);
        // Fade what falls under a pixel instead of letting it flicker.
        alpha*=min(1.,px/1.4)*smoothstep(.25,.7,-view.z);
        alpha*=1.-smoothstep(-.1,-.01,p.y+origin.y);
        gl_PointSize=clamp(px,1.4,90.);
        if(alpha<.004) gl_Position=vec4(2.,2.,2.,1.);
      }`,
    fragmentShader: `
      varying float alpha, away, solid, spin;
      uniform sampler2D sceneDepth;
      uniform vec4 lens;
      uniform float clock, fade;
      uniform vec2 screenSize, lensScale;
      uniform vec3 origin;
      ${lapShader}
      ${mediumShader}
      void main(){
        vec2 uv=gl_FragCoord.xy/screenSize;
        vec3 ray=vec3((uv*2.-1.)*lensScale,-1.)*mat3(viewMatrix);
        vec3 glass=cameraPosition+ray*lens.x;
        if(glass.y>lapping(glass.xz-origin.xz,clock)-.004) discard;
        float z=texture2D(sceneDepth,uv).r;
        if(z<1. && lens.w/(2.*z-1.+lens.z)*length(ray)<away-.05) discard;
        vec2 p=gl_PointCoord*2.-1.;
        // Wobbling, slightly flattened bubbles.
        p.y*=1.12+.1*sin(clock*9.+spin*7.);
        float r=length(p);
        if(r>1.) discard;
        float depth=max(0.,-cameraPosition.y);
        vec3 clear=exp(-uExtinction*away);
        // A bubble mirrors the bright water above it and shows the dark water below through its rim.
        float rim=smoothstep(.55,.93,r)*(1.-smoothstep(.93,1.,r));
        float top=smoothstep(.2,-.9,p.y), spark=exp(-20.*dot(p-vec2(-.3,-.42),p-vec2(-.3,-.42)));
        vec3 light=vec3(.62,.9,1.)*exp(-uDaylight*depth)*skyLevel();
        vec3 c=light*(.25+1.1*top*rim+.35*rim+2.*spark*(.25+.75*uSunlight));
        float a=.1+.75*rim+.35*top*rim+spark;
        c=mix(c,light*.8,solid);
        a=mix(a,1.-smoothstep(.2,1.,r),solid);
        c=mix(bodyColor()*exp(-uDaylight*depth)*1.2,c,clear.g);
        gl_FragColor=vec4(mix(c,vec3(0.),fade),min(1.,a)*alpha*sqrt(clear.g));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const points = new Points(geometry, material)
  points.frustumCulled = false
  points.renderOrder = 1
  return { points, uniforms, dispose() { geometry.dispose(); material.dispose() } }
}
