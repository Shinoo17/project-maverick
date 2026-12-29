import {
  AddEquation, CustomBlending, DoubleSide, GLSL3, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, OneFactor, OrthographicCamera,
  PlaneGeometry, RepeatWrapping, Scene, ShaderMaterial, WebGLRenderTarget, type IUniform, type Texture, type WebGLRenderer,
} from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { oceanLengths } from './OceanSim'

/** Metres one tile of the live network covers: the finest band of the waves, which focuses the light. */
export const causticSpan = oceanLengths[2]
const size = 256, cells = 200

/**
The light the waves of this moment throw on the bed, after example/water-pro-max: a net of light rays is
bent by the slope of the very waves on the surface, and a mesh that shrinks gets as much brighter. It goes
into the alpha of a copy of the bed's texture (shallows.ts), so no shader needs another sampler.
Drawn only while someone looks into the water from close by.
*/
export class LiveCaustics {
  private readonly target = new WebGLRenderTarget(size, size, {
    type: HalfFloatType, depthBuffer: false, wrapS: RepeatWrapping, wrapT: RepeatWrapping,
    generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
  })
  private readonly quad = new FullScreenQuad(new ShaderMaterial({
    glslVersion: GLSL3, uniforms: { still: { value: null } }, depthTest: false, depthWrite: false,
    vertexShader: 'out vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: 'in vec2 v; out vec4 o; uniform sampler2D still; void main(){ o=vec4(textureLod(still,v,0.).rgb,0.); }',
  }))
  private readonly rays = new ShaderMaterial({
    glslVersion: GLSL3, uniforms: { slope: { value: null as Texture | null }, focus: { value: 0 } },
    vertexShader: `
      out vec2 from, to; uniform sampler2D slope; uniform float focus;
      void main(){ from=position.xy; to=from-focus*textureLod(slope,from,.7).xy; gl_Position=vec4(to*2.-1.,0.,1.); }`,
    fragmentShader: `
      in vec2 from, to; out vec4 o;
      void main(){
        vec2 a=dFdx(from),b=dFdy(from),c=dFdx(to),d=dFdy(to);
        o=vec4(0.,0.,0.,min(abs(a.x*b.y-a.y*b.x)/max(abs(c.x*d.y-c.y*d.x),1e-9),9.));
      }`,
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, side: DoubleSide, depthTest: false, depthWrite: false,
  })
  // Wider than the tile on every side, so light bent over its edge comes in from the other one.
  private readonly mesh = new Mesh(new PlaneGeometry(1.4, 1.4, cells, cells).translate(.5, .5, 0), this.rays)
  private readonly scene = new Scene().add(this.mesh)
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private drawn = -1

  constructor() { this.mesh.frustumCulled = false }

  /** `still`: the baked texture. Returns the one to read, or null without waves. */
  update(renderer: WebGLRenderer, waves: Record<string, IUniform>, still: Texture) {
    const time = waves.uWaveTime.value as number
    if (!waves.uWaveReady.value || !waves.uSlope2.value) return null
    if (time === this.drawn) return this.target.texture
    this.drawn = time
    const before = renderer.getRenderTarget(), auto = renderer.autoClear
    const { slope, focus } = this.rays.uniforms, copy = this.quad.material as ShaderMaterial
    slope.value = waves.uSlope2.value
    // Calm water focuses deeper down, rough water higher up. The net is drawn where its lines are sharp.
    focus.value = .045 / ((waves.uWaveHeight.value as number) + .05)
    copy.uniforms.still.value = still
    renderer.autoClear = false
    renderer.setRenderTarget(this.target)
    this.quad.render(renderer)
    renderer.render(this.scene, this.camera)
    renderer.setRenderTarget(before)
    renderer.autoClear = auto
    return this.target.texture
  }

  dispose() {
    this.target.dispose(); this.rays.dispose(); this.mesh.geometry.dispose()
    ;(this.quad.material as ShaderMaterial).dispose(); this.quad.dispose()
  }
}
