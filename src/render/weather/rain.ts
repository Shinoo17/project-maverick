import { AdditiveBlending, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector3 } from 'three'
import { RAIN_MAX } from './rainConfig'
import { rainFrag, rainVert } from './rainny/shaders'

/** Camera-space streaks from example/rainny/js/World.js. Additive blending applies
 * alpha to the already attenuated RGB, keeping the streaks faint. */
export function createRain() {
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute([-1,0,0, 1,0,0, 1,1,0, -1,1,0], 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const seeds = new Float32Array(RAIN_MAX * 4)
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
  geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4))
  geometry.instanceCount = 0
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
    uniforms: {
      uTravel: { value: 0 }, uFallT: { value: 0 }, uWindT: { value: 0 },
      uVel: { value: new Vector3() }, uFlash: { value: 0 }, uDaylight: { value: 1 }, uWeather: { value: 1 },
    },
    vertexShader: rainVert, fragmentShader: rainFrag,
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = mesh.visible = false
  mesh.renderOrder = 1100
  return mesh
}
