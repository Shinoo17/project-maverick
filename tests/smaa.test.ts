import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SRGBColorSpace, WebGLRenderTarget, type Vector2, type WebGLRenderer } from 'three'
import { SmoothEdges } from '../src/render/smaa'

describe('SMAA', () => {
  beforeEach(() => { vi.stubGlobal('Image', class { src = '' }) })
  afterEach(() => { vi.unstubAllGlobals() })
  function setup() {
    let target: WebGLRenderTarget | null = null
    const drawnTo: (WebGLRenderTarget | null)[] = []
    const renderer = {
      getRenderTarget: () => target, setRenderTarget: (next: WebGLRenderTarget | null) => { target = next },
      getDrawingBufferSize: (out: Vector2) => out.set(300, 200), render: () => { drawnTo.push(target) }, clear: () => {},
    } as unknown as WebGLRenderer
    return { renderer, drawnTo, target: () => target }
  }

  it('leaves the canvas to the picture when it is off', () => {
    const { renderer, drawnTo, target } = setup()
    new SmoothEdges().render(renderer, false, () => expect(target()).toBeNull())
    expect(drawnTo).toEqual([])
  })

  it('draws the picture in display colours at full size, and ends on the canvas', () => {
    const { renderer, drawnTo, target } = setup()
    new SmoothEdges().render(renderer, true, () => {
      // What makes three.js tone map and encode, and keeps the GPU from encoding once more.
      expect(target()).toMatchObject({ width: 300, height: 200, isXRRenderTarget: true, texture: { colorSpace: SRGBColorSpace, internalFormat: 'RGBA8' } })
    })
    expect(drawnTo).toHaveLength(3); expect(drawnTo[2]).toBeNull(); expect(target()).toBeNull()
  })

  it('gives the canvas back when the picture fails', () => {
    const { renderer, target } = setup()
    expect(() => new SmoothEdges().render(renderer, true, () => { throw new Error('lost') })).toThrow('lost')
    expect(target()).toBeNull()
  })
})
