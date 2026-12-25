import { InstancedBufferGeometry, type Camera, type Mesh, type WebGLRenderer, type WebGLRenderTarget } from 'three'

/**
Draws `meshes` once, hidden ones too, so the frame that first shows one does not stop to build its
program: a large one takes 50 ms. Only a draw finishes the work; `renderer.compile` alone leaves the
last part for later. A program for the canvas differs from the same one for a render target, so
`target` must be of the kind the meshes will be drawn to (null: the canvas).
*/
export function warmPrograms(renderer: WebGLRenderer, camera: Camera, target: WebGLRenderTarget | null, meshes: readonly Mesh[]) {
  const previous = renderer.getRenderTarget(), auto = renderer.autoClear
  try {
    renderer.autoClear = false
    renderer.setRenderTarget(target)
    // Started together, they build side by side.
    for (const mesh of meshes) renderer.compile(mesh, camera)
    for (const mesh of meshes) {
      const { visible, geometry } = mesh, instances = geometry instanceof InstancedBufferGeometry ? geometry : null, count = instances?.instanceCount
      mesh.visible = true
      if (instances) instances.instanceCount = 1
      try { renderer.render(mesh, camera) } finally {
        mesh.visible = visible
        if (instances) instances.instanceCount = count!
      }
    }
  } finally { renderer.autoClear = auto; renderer.setRenderTarget(previous) }
}
