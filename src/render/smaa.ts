/*
Graphics › Anti-aliasing: SMAA. It smooths the finished picture, where MSAA draws the whole scene with
four samples a pixel. Much cheaper, as the scene is drawn and resolved twice a frame when there are
clouds, but it knows only what is in the picture: wires thinner than a pixel can still break up.
*/
import { SRGBColorSpace, UnsignedByteType, Vector2, WebGLRenderTarget, type WebGLRenderer } from 'three'
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js'

/** Takes the place of the canvas while `draw` runs, then draws its picture there with smooth edges. */
export class SmoothEdges {
  private pass: SMAAPass | null = null
  private picture: WebGLRenderTarget | null = null
  private readonly size = new Vector2()

  render(renderer: WebGLRenderer, on: boolean, draw: () => void) {
    if (!on) { this.dispose(); return draw() }
    const pass = this.pass ??= new SMAAPass(), picture = this.picture ??= pictureTarget(), output = renderer.getRenderTarget()
    const { x, y } = renderer.getDrawingBufferSize(this.size)
    if (picture.width !== x || picture.height !== y) { picture.setSize(x, y); pass.setSize(x, y) }
    try {
      renderer.setRenderTarget(picture)
      draw()
      // Null, the canvas, is a target like any other here; the pass is only typed for the composer.
      pass.render(renderer, output as WebGLRenderTarget, picture, 0, false)
    } finally { renderer.setRenderTarget(output) }
  }

  dispose() {
    this.pass?.dispose(); this.picture?.dispose()
    this.pass = this.picture = null
  }
}

/**
Holds display colours, as the canvas does: SMAA looks for edges as the eye sees them. Three.js tone maps
and encodes only for the canvas and for a target marked like this one, so the same programs serve both.
RGBA8 by name, or the GPU would encode the colours a second time.
*/
function pictureTarget() {
  const target = new WebGLRenderTarget(1, 1, { type: UnsignedByteType, colorSpace: SRGBColorSpace, internalFormat: 'RGBA8', depthBuffer: false })
  return Object.assign(target, { isXRRenderTarget: true })
}
