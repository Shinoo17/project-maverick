import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { createAircraft } from '../benchmarks/flight/harness'
import { createLandWake, dustShare } from '../src/render/vfx/landWake'
import { createParticleLayer, type ParticleSpec } from '../src/render/vfx/particles'
import { randomStream } from '../src/render/vfx/effects'
import { surfaceBelow } from '../src/game/flight/terrain'

/** A jet flown level `height` m over the flat range for `seconds` at `fps`. */
function skim(height: number, speed: number, fps = 60, seconds = 1, patch: (state: ReturnType<typeof createAircraft>, i: number) => void = () => {}) {
  const smoke = createParticleLayer({ capacity: 4000, additive: false, order: 0 }), glow = createParticleLayer({ capacity: 10, additive: true, order: 0 })
  const puffs: ParticleSpec[] = [], spawn = smoke.spawn
  smoke.spawn = (spec, now) => { puffs.push(spec); return spawn(spec, now) }
  const wake = createLandWake({ smoke, glow }, randomStream(3)), state = createAircraft('f22')
  state.velocity = { x: speed, y: 0, z: 0 }
  for (let i = 0; i <= fps * seconds; i++) {
    state.position = new Vector3(speed * i / fps, 0, 0)
    state.position.y = surfaceBelow(state, state.position.x, 0, 0) + height
    patch(state, i)
    wake.pass(state, state.position, i / fps)
  }
  return puffs
}

describe('dust from a low pass', () => {
  it('comes only low and fast, and grows as the jet gets lower', () => {
    expect(dustShare(5, 300)).toBe(1)
    expect(dustShare(20, 300)).toBeGreaterThan(0); expect(dustShare(20, 300)).toBeLessThan(dustShare(10, 300))
    expect(dustShare(40, 300)).toBe(0); expect(dustShare(5, 90)).toBe(0)
    expect(skim(50, 300)).toHaveLength(0)
  })

  it('is laid by distance, the same at any frame rate, in two rows clear of the middle', () => {
    const slow = skim(8, 300, 30), fast = skim(8, 300, 144)
    expect(slow.length).toBeGreaterThan(60)
    expect(Math.abs(slow.length - fast.length)).toBeLessThanOrEqual(8)
    for (const puff of fast) { expect(Math.abs(puff.position.z)).toBeGreaterThan(2); expect(Math.sign(puff.velocity!.z)).toBe(Math.sign(puff.position.z)) }
  })

  it('stays within bounds for a Mach 6 jet, and leaves no line across a respawn', () => {
    expect(skim(8, 2050).length).toBeLessThanOrEqual(210)
    const jump = skim(8, 300, 60, 1, (state, i) => { if (i > 30) state.position.z = 4000 })
    for (const puff of jump) expect(Math.min(Math.abs(puff.position.z), Math.abs(puff.position.z - 4000))).toBeLessThan(10)
  })

  it('needs a living jet in the air', () => {
    expect(skim(8, 300, 60, 1, state => { state.alive = false })).toHaveLength(0)
  })
})
