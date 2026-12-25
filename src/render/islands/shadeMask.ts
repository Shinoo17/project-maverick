import {
  Color, CustomBlending, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, LinearFilter, LinearMipmapLinearFilter,
  MaxEquation, Mesh, OneFactor, OrthographicCamera, RawShaderMaterial, RedFormat, Scene, Vector2, WebGLRenderTarget,
  type Vector3, type WebGLRenderer,
} from 'three'

/** Texels a side, and metres a texel. shader.ts reads the mask at p / 10240 + 0.5. */
const size = 2048, texel = 5

// Every texel that a stamp touches is drawn, also where it covers less than the middle.
const vertexShader = /* glsl */ `
  uniform vec2 uLean;
  in vec2 position; in vec3 at; in vec3 reach;
  out vec2 vTexel; flat out vec2 vAt; flat out vec3 vReach;
  void main() {
    vAt = (at.xy - at.z * uLean) / ${texel}. + ${size / 2}.;
    vReach = vec3(reach.xy / ${texel}., reach.z);
    vTexel = mix(floor(vAt - vReach.xy), floor(vAt + vReach.xy) + 1., position);
    gl_Position = vec4(vTexel / ${size / 2}. - 1., 0., 1.);
  }
`
const fragmentShader = /* glsl */ `
  precision highp float;
  in vec2 vTexel; flat in vec2 vAt; flat in vec3 vReach;
  out vec4 shade;
  void main() {
    vec2 d = (vTexel - vAt) / vReach.xy;
    shade = vec4(vReach.z > 0. ? .871 * clamp(vReach.z * (1. - dot(d, d)), 0., 1.) : .961);
  }
`

/**
A small, mipmapped ground mask gives tree clusters and buildings contact shadows, without a shadow pass
across the whole archipelago every frame. The stamps are kept on the graphics card and pressed again in
one draw when the time of day moves the light. The darkest stamp wins.
*/
export function shadeMask() {
  const target = new WebGLRenderTarget(size, size, {
    depthBuffer: false, format: RedFormat, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
  })
  const at: number[] = [], reach: number[] = [], lean = new Vector2()
  const material = new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader, fragmentShader, uniforms: { uLean: { value: lean } }, depthTest: false, depthWrite: false,
    blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor,
  })
  const scene = new Scene(), camera = new OrthographicCamera()
  scene.background = new Color(0)
  let geometry: InstancedBufferGeometry | undefined
  function build() {
    geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2))
    geometry.setIndex([0, 1, 2, 2, 1, 3])
    geometry.setAttribute('at', new InstancedBufferAttribute(new Float32Array(at), 3))
    geometry.setAttribute('reach', new InstancedBufferAttribute(new Float32Array(reach), 3))
    const stamps = new Mesh(geometry, material)
    stamps.frustumCulled = false
    scene.add(stamps)
  }
  return {
    texture: target.texture,
    /** A shadow caster `height` metres up: an ellipse that fades to its rim, or a plain rectangle. */
    stamp(x: number, z: number, height: number, dx: number, dz: number, round: boolean, hardness = 1) {
      at.push(x, z, height); reach.push(dx, dz, round ? hardness : 0)
    },
    /** Draws the shadows of the light, `sun` towards it. All stamps must be in by the first call. */
    cast(renderer: WebGLRenderer, sun: Vector3) {
      if (!geometry) build()
      lean.set(sun.x, sun.z).divideScalar(sun.y)
      const previous = renderer.getRenderTarget()
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.setRenderTarget(previous)
    },
    dispose() { target.dispose(); material.dispose(); geometry?.dispose() },
  }
}
