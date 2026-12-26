/*
Sunlight through leaves, for foliage with three's own Lambert material. Seen against the sun, a leaf glows
yellow-green with the light that comes through it. The maps with shaders of their own do the same there.
*/
import type { IUniform, MeshLambertMaterial, Vector2, WebGLProgramParametersWithUniforms } from 'three'

/** `refine`: FlightWeather's `uRefine`; its x is the strength. `before`: another change of the same shader. */
export function letSunThrough(material: MeshLambertMaterial, refine: IUniform<Vector2>, key = '', before?: (shader: WebGLProgramParametersWithUniforms) => void) {
  material.onBeforeCompile = shader => {
    before?.(shader)
    shader.uniforms.uRefine = refine
    shader.fragmentShader = 'uniform vec2 uRefine;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      #if NUM_DIR_LIGHTS > 0
        outgoingLight += diffuseColor.rgb*vec3(.20,.24,.08)*directionalLights[0].color*uRefine.x
          *pow(clamp(-dot(geometryViewDir,directionalLights[0].direction),0.,1.),3.);
      #endif
      #include <opaque_fragment>`)
  }
  material.customProgramCacheKey = () => `sun-through-${key}`
  return material
}
