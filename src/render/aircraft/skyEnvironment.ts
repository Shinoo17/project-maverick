/*
Sky reflections for the airframe in flight. The aircraft GLBs are largely metallic
(metalness 1 through their metalness maps), and a metal surface with nothing to reflect
renders black: without this the engine nacelles and nozzles read as black boxes.

The environment is applied to the aircraft's own copies of its materials, not to the
scene, so the ground and range keep their tuned lighting. The hangar lights the shared
materials through scene.environment (StudioEnvironment), which these copies never touch.
*/
import { BackSide, CubeCamera, HalfFloatType, Mesh, MeshStandardMaterial, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLCubeRenderTarget, type Material, type Object3D, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three'

/** Linear light, as the sky draws it. */
export interface SkyEnvironmentColors { zenith: Vector3; horizon: Vector3; ground: Vector3 }

/** A clear midday over the flat range, for the previews. */
export const clearSky: SkyEnvironmentColors = { zenith: new Vector3(.078, .223, .509), horizon: new Vector3(.552, .658, .73), ground: new Vector3(.235, .184, .12) }

/**
Prefiltered gradient sky that follows the weather and the time of day: the metal turns orange under
a low sun and slate under a storm, with the rest of the picture.
*/
export class SkyEnvironment {
  texture: Texture | null = null
  private generator?: PMREMGenerator
  private target?: WebGLRenderTarget
  private cube?: WebGLCubeRenderTarget
  private camera?: CubeCamera
  private readonly drawn = [new Vector3(), new Vector3(), new Vector3()]
  private readonly material = new ShaderMaterial({
    side: BackSide, depthWrite: false,
    uniforms: { zenith: { value: this.drawn[0] }, horizon: { value: this.drawn[1] }, ground: { value: this.drawn[2] } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 zenith, horizon, ground; varying vec3 vDir;
      void main() {
        float y = normalize(vDir).y;
        vec3 sky = mix(horizon, zenith, smoothstep(0.0, 0.6, y));
        gl_FragColor = vec4(mix(sky, mix(horizon, ground, 0.7), smoothstep(0.0, -0.25, y)), 1.0);
      }`,
  })
  private readonly scene = new Scene().add(new Mesh(new SphereGeometry(10, 32, 16), this.material))

  constructor(private readonly renderer: WebGLRenderer) {}

  /**
  Draws the reflection again once the sky has visibly changed. True: it did. The sky goes through a
  cube map of its own: PMREMGenerator.fromScene builds a new program and a new target on every call.
  */
  update({ zenith, horizon, ground }: SkyEnvironmentColors) {
    const next = [zenith, horizon, ground]
    if (this.texture && next.every((color, i) => color.distanceTo(this.drawn[i]) < .02 + .06 * this.drawn[i].length())) return false
    next.forEach((color, i) => this.drawn[i].copy(color))
    this.generator ??= new PMREMGenerator(this.renderer)
    this.cube ??= new WebGLCubeRenderTarget(256, { type: HalfFloatType })
    this.camera ??= new CubeCamera(.1, 100, this.cube)
    this.camera.update(this.renderer, this.scene)
    this.target = this.generator.fromCubemap(this.cube.texture, this.target)
    this.texture = this.target.texture
    return true
  }

  /** Frees the GPU. The next `update` draws it again: StrictMode disposes what it goes on using. */
  dispose() {
    this.target?.dispose(); this.cube?.dispose(); this.generator?.dispose(); this.material.dispose()
    this.target = this.cube = this.camera = this.generator = undefined
    this.texture = null
  }
}

const copied = new WeakSet<Material>()

/** Gives every standard material under `root` its own copy, for `reflect`; returns the copies for disposal. */
export function ownMaterials(root: Object3D): MeshStandardMaterial[] {
  const copies = new Map<Material, Material>()
  const copy = (material: Material) => {
    if (!(material instanceof MeshStandardMaterial)) return material
    // StrictMode runs this twice on one model: the second list must hold the copies in use.
    if (copied.has(material)) copies.set(material, material)
    let own = copies.get(material) as MeshStandardMaterial | undefined
    if (!own) { own = material.clone(); copied.add(own); copies.set(material, own) }
    return own
  }
  root.traverse(object => {
    if (object instanceof Mesh) object.material = Array.isArray(object.material) ? object.material.map(copy) : copy(object.material)
  })
  return [...copies.values()] as MeshStandardMaterial[]
}
