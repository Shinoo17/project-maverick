import { describe, expect, it } from 'vitest'
import { bedTexture } from '../src/render/water/shallows'

describe('caustic tile', () => {
  const { data: packed, width: n } = bedTexture().image as { data: Uint8Array; width: number }
  // The light is the red channel; green and blue are the reefs and the meadows.
  const data = packed.filter((_, i) => i % 4 === 0)

  it('repeats without a seam', () => {
    // A step across the tile edge is no larger than the steps inside it.
    const step = (a: number, b: number) => {
      let sum = 0
      for (let i = 0; i < n; i++) sum += Math.abs(data[i * n + a] - data[i * n + b]) + Math.abs(data[a * n + i] - data[b * n + i])
      return sum / (2 * n)
    }
    const inside = [20, 77, 140, 201].map(k => step(k, k + 1))
    expect(step(n - 1, 0)).toBeLessThan(1.5 * Math.max(...inside))
  })

  it('has thin bright lines on a dark ground', () => {
    const bright = data.filter(v => v > 150).length / data.length
    expect(bright).toBeGreaterThan(.02)
    expect(bright).toBeLessThan(.3)
  })
})
