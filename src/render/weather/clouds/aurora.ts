/*
The northern lights: curtains of emission on a corrugated oval, in world kilometres, drawn once a
frame into their own texture, which the sky reads. Ported from example/Strata-Weather.html.
*/
import {
  BufferGeometry, CustomBlending, DoubleSide, Float32BufferAttribute, GLSL3, HalfFloatType, LinearFilter,
  Mesh, OneFactor, RawShaderMaterial, WebGLRenderTarget, type Camera, type IUniform, type WebGLRenderer,
} from 'three'
import { cloudBase, fullScreen } from './glsl'

const vertexShader = cloudBase + /* glsl */ `
in vec3 position;
out vec4 curtain;
out vec3 displacement;
void main(){
 float u=position.x,j=position.z,t=arcTime*.24;
 float a=u+j*1.49;
 float v=position.y;
 // Travelling waves have different angular velocities. The offset in the tangent
 // direction doubles the folds back on themselves at the crests.
 float curl=arcWave*(.74+.34*sin(3.*a+t*.46)+.44*arcPulse);
 float g=sin(3.*a+.6+t*.58),h=sin(7.*a-1.21-t*.82);
 float bend=sin(12.*a+g*1.6+t*1.3)+.44*sin(24.*a+2.*h-t*.76);
 float kink=sin(39.*a-1.35*bend+t*1.1)+.36*sin(71.*a+g*4.-2.*t);
 float angle=u+curl*(.123*bend+.023*kink)+.078*sin(5.*a+t*.73);
 float radius=(j<.5?260.:j<1.5?448.:j<2.5?143.:555.);
 radius*=1.+.19*g+.20*h+.16*curl*sin(12.*a+g*1.6+t*1.3+1.59)+.054*curl*kink;
 float foot=arcAltitude+4.7*g+3.8*h+1.3*bend+1.1*curl*kink+4.*j;
 float rise=101.+30.*sin(4.*a+.7+t*.58)+12.*sin(11.*a+t)+arcPulse*37.;
 vec2 xz=radius*vec2(sin(angle),-cos(angle));
 // Bound the regional displacement for very long flights without a tile seam.
 xz-=vec2(100.,84.)*sin(eye.xz/vec2(100.,84.));
 xz+=v*rise*vec2(-.32+.088*sin(a),.21);
 float altitude=foot+v*rise-dot(xz,xz)/12742.;
 displacement=vec3(xz.x,altitude-eye.y,xz.y);
 vec3 local=transpose(axis)*displacement;
 gl_Position=vec4(local.xy/(vec2(aspect,1.)*focal),0.,-local.z);
 curtain=vec4(u,v,j,curl);
}`
const fragmentShader = cloudBase + /* glsl */ `
in vec4 curtain;in vec3 displacement;out vec4 color;
float fibers(float x,float z){
 float w=fwidth(x);
 float id=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(hash(vec2(id,z)),hash(vec2(id+1.,z)),f),.5,smoothstep(.38,1.35,w));
}
void main(){
 float u=curtain.x,v=curtain.y,j=curtain.z;
 float t=arcTime*.24,a=u+j*1.49;
 vec3 dir=normalize(displacement);
 // The luminous fringe tracks electron energy. Fine parallel rays do not swim vertically.
 float wave=sin(5.*a-.7*t)+.54*sin(13.*a+1.3*t)+.24*sin(28.*a-t);
 float fiber=u+.024*t+curtain.w*.014*wave+.006*v*sin(a*9.+t);
 float joinFade=smoothstep(2.95,PI,abs(u));
 float segment=.51+.19*cos(3.*u+1.6*j-.29*t)+.17*sin(6.*a+.87*t)+.14*sin(11.*a-t);
 float area=smoothstep(.68-arcArea*.73,1.17-arcArea*.68,segment);
 float hot=.3+.67*fibers(fiber*11.+t*.15,j+1.)+.37*fibers(fiber*37.-t*.37,j+7.);
 float rays=fibers(fiber*111.,j+4.)-.5;
 if(detail>.5)rays+=.87*(fibers(fiber*269.-t*.38,j+11.)-.5);
 if(detail>1.5)rays+=.71*(fibers(fiber*482.+t*.7,j+14.)-.5);
 if(detail>2.5)rays+=.6*(fibers(fiber*911.,j+3.)-.5);
 hot=mix(hot,.84,joinFade);rays*=1.-joinFade;
 float y=v-.009*wave-.009*rays;
 // Jacobian across the projected width keeps an edge-on fold from aliasing.
 float gradient=fwidth(u)/max(1.e-5,fwidth(dir.x)+fwidth(dir.y)+fwidth(dir.z));
 float facing=1.-smoothstep(1.18,5.2,gradient);
 facing*=smoothstep(0.,.23,abs(dot(normalize(cross(dFdx(displacement),dFdy(displacement))),dir)));
 float veil=exp(-sq((y-.21)/.42))*.094;
 float core=smoothstep(-.07,.068,y)*exp(-max(y,0.)*(3.0-.68*hot));
 float streak=exp(clamp(rays*(.7+smoothstep(0.,.65,y)),-1.5,1.4));
 float ribbon=core*streak+.62*exp(-sq((y-.058)/.084));
 float baseHue=.025+.28*sin(4.*a+t*.38)+.12*sin(12.*a-t*.62);
 vec3 green=mix(arcLow,arcMid,sat(baseHue+smoothstep(.08,.64,y)*.87));
 vec3 blue=mix(arcMid,arcHigh,smoothstep(.15,.81,y));
 vec3 hue=mix(green,blue,smoothstep(.13,.64,y));
 float cap=exp(-sq((y-.67)/.38));
 vec3 emission=hue*ribbon+mix(arcLow,arcMid,.36)*veil;
 emission+=mix(arcHigh,arcPink,.27+.20*sin(a*8.+t))*cap*streak*.21;
 emission+=arcPink*exp(-sq((y+.015)/.034))*(.17+.12*hot);
 float sheets=j<.5?1.:j<1.5?.46:j<2.5?.34:.16;
 float strength=area*sq(hot)*sheets*(.79+.21*cos(9.*a+t*1.62)+arcPulse*(.68+.44*sin(6.*u-t*3.)));
 float fade=smoothstep(-.43,-.17,v)*(1.-smoothstep(1.04,1.5,v));
 float transmission=exp(-(.036+.072*moist+.045*fog)*exp(-eye.y*.137)/max(.055,dir.y));
 color=vec4(emission*strength*fade*facing*.43*transmission*smoothstep(.005,.14,dir.y),0.);
}`
/** A soft glow around the curtains, blurred at a fifth of their resolution. */
const blurShader = cloudBase + /* glsl */ `
in vec2 uv;out vec4 color;
void main(){
 vec3 c=texture(blurSource,uv).rgb*.2;
 for(int j=1;j<=4;j++){
  float a=float(j),w=j==1?.17:j==2?.13:j==3?.07:.03;
  vec2 dx=blurAxis*a;
  c+=w*(texture(blurSource,uv-dx).rgb+texture(blurSource,uv+dx).rgb);
 }
 color=vec4(c,1.);
}`

const scales = [.42, .54, .71, .92], segments = [448, 896, 1664, 2560], layerCounts = [2, 3, 3, 4]
const target = () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })

export class Aurora {
  private readonly curtains = target()
  private readonly haloA = target()
  private readonly haloB = target()
  private readonly mesh: Mesh<BufferGeometry, RawShaderMaterial>
  private readonly blur: Mesh<BufferGeometry, RawShaderMaterial>
  private quality = -1

  constructor(private readonly u: Record<string, IUniform>, screen: BufferGeometry) {
    this.mesh = new Mesh(new BufferGeometry(), new RawShaderMaterial({
      glslVersion: GLSL3, uniforms: u, vertexShader, fragmentShader, side: DoubleSide, forceSinglePass: true,
      depthTest: false, depthWrite: false, transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor,
    }))
    this.blur = new Mesh(screen, new RawShaderMaterial({ glslVersion: GLSL3, uniforms: u, vertexShader: fullScreen, fragmentShader: blurShader, depthTest: false, depthWrite: false }))
    this.mesh.frustumCulled = this.blur.frustumCulled = false
    u.polarMap.value = this.curtains.texture
    u.haloMap.value = this.haloB.texture
  }

  get meshes() { return [this.mesh, this.blur] }

  /** `quality` 0–3. The renderer's clear colour must be transparent black. */
  render(renderer: WebGLRenderer, camera: Camera, width: number, height: number, quality: number) {
    const { u, curtains, haloA, haloB, blur } = this
    const w = Math.max(2, Math.round(width * scales[quality])), h = Math.max(2, Math.round(height * scales[quality]))
    curtains.setSize(w, h); haloA.setSize(Math.ceil(w * .2), Math.ceil(h * .2)); haloB.setSize(haloA.width, haloA.height)
    if (this.quality !== quality) this.build(quality)
    renderer.setRenderTarget(curtains); renderer.render(this.mesh, camera)
    if (!quality) return
    u.blurSource.value = curtains.texture; u.blurAxis.value.set(.007 * height / width, 0)
    renderer.setRenderTarget(haloA); renderer.render(blur, camera)
    u.blurSource.value = haloA.texture; u.blurAxis.value.set(0, .007)
    renderer.setRenderTarget(haloB); renderer.render(blur, camera)
  }

  private build(quality: number) {
    const count = segments[quality], points: number[] = [], index: number[] = []
    for (let j = 0; j < layerCounts[quality]; j++) for (let i = 0; i <= count; i++) {
      const k = points.length / 3, u = 2 * Math.PI * (i / count - .5)
      points.push(u, -.43, j, u, 1.5, j)
      if (i < count) index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
    }
    this.mesh.geometry.dispose()
    this.mesh.geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3)).setIndex(index)
    this.quality = quality
  }

  dispose() {
    this.curtains.dispose(); this.haloA.dispose(); this.haloB.dispose()
    this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.blur.material.dispose()
  }
}
