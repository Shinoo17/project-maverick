import { describe, expect, it } from 'vitest'
import { Camera, InstancedBufferGeometry, Mesh, MeshBasicMaterial, PlaneGeometry, WebGLRenderTarget, type WebGLRenderer } from 'three'
import { warmPrograms } from '../src/render/warm'

describe('warmPrograms', () => {
  function setup(fail = false) {
    const screen = {}, drawn: { mesh: Mesh; target: unknown; visible: boolean; count?: number }[] = []
    let target: unknown = screen
    const renderer = {
      autoClear: true, getRenderTarget: () => target, setRenderTarget: (next: unknown) => { target = next }, compile: () => {},
      render: (mesh: Mesh) => {
        drawn.push({ mesh, target, visible: mesh.visible, count: (mesh.geometry as InstancedBufferGeometry).instanceCount })
        if (fail) throw new Error('lost')
      },
    }
    return { renderer: renderer as unknown as WebGLRenderer, drawn, screen, target: () => target }
  }
  const hidden = () => {
    const drops = new Mesh(new InstancedBufferGeometry(), new MeshBasicMaterial())
    drops.geometry.instanceCount = 0; drops.visible = false
    return drops
  }

  it('draws hidden and empty meshes once to the target, and leaves everything as it was', () => {
    const { renderer, drawn, screen, target } = setup(), small = new WebGLRenderTarget(8, 8)
    const drops = hidden(), quad = new Mesh(new PlaneGeometry(), new MeshBasicMaterial())
    warmPrograms(renderer, new Camera(), small, [drops, quad])
    expect(drawn.map(d => d.mesh)).toEqual([drops, quad])
    expect(drawn[0]).toMatchObject({ target: small, visible: true, count: 1 })
    expect(drops.visible).toBe(false); expect(drops.geometry.instanceCount).toBe(0); expect(quad.visible).toBe(true)
    expect(target()).toBe(screen); expect(renderer.autoClear).toBe(true)
  })

  it('restores the renderer and the mesh when a draw fails', () => {
    const { renderer, screen, target } = setup(true), drops = hidden()
    expect(() => warmPrograms(renderer, new Camera(), null, [drops])).toThrow('lost')
    expect(drops.visible).toBe(false); expect(drops.geometry.instanceCount).toBe(0)
    expect(target()).toBe(screen); expect(renderer.autoClear).toBe(true)
  })
})
