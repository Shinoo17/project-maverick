import { PerspectiveCamera, Vector3 } from 'three'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createWeatherSound, rainLevels, THUNDER, thunderOf } from '../src/render/audio/weatherSound'
import type { AudioMixer } from '../src/render/audio/mixer'
import type { Stroke } from '../src/render/weather/clouds/lightning'

const total = ({ light, heavy }: { light: number; heavy: number }) => Math.hypot(light, heavy)

vi.mock('../src/render/audio/soundBank', () => ({ weatherSounds: [], loadSounds: () => {}, sound: (id: string) => ({ id, duration: 10 }) }))

describe('rain by ear', () => {
  it('is silent when dry and climbs all the way to a downpour', () => {
    expect(rainLevels(0, 250)).toEqual({ light: 0, heavy: 0 })
    let last = 0
    for (let rain = 0.05; rain <= 1.001; rain += 0.05) {
      const now = total(rainLevels(rain, 200))
      expect(now).toBeGreaterThan(last)
      last = now
    }
  })
  it('is the light recording in light rain and the heavy one in a storm', () => {
    const drizzle = rainLevels(0.2, 200), storm = rainLevels(0.96, 200)
    expect(drizzle.heavy).toBeCloseTo(0, 6)
    expect(storm.light).toBeCloseTo(0, 6)
    expect(total(storm)).toBeGreaterThan(total(drizzle) * 2)
  })
  it('drums harder with airspeed', () => {
    expect(total(rainLevels(0.5, 250))).toBeGreaterThan(total(rainLevels(0.5, 0)))
    expect(total(rainLevels(0.5, 900))).toBeCloseTo(total(rainLevels(0.5, 250)), 6)
  })
})

describe('thunder', () => {
  it('comes later, quieter and duller from further off', () => {
    const near = thunderOf(3000, 1, false, 0), mid = thunderOf(4500, 1, false, 0), far = thunderOf(7000, 1, false, 0)
    expect([near.id, mid.id, far.id]).toEqual(['thunderNear', 'thunderMid1', 'thunderFar'])
    expect(near.delay).toBeLessThan(mid.delay); expect(mid.delay).toBeLessThan(far.delay)
    expect(near.level).toBeGreaterThan(mid.level); expect(mid.level).toBeGreaterThan(far.level)
    expect(thunderOf(4500, 1, false, 0.99).id).toBe('thunderMid2')
    expect(thunderOf(3000, 1, true, 0).level).toBeLessThan(near.level)
  })
})

describe('the weather voice', () => {
  const param = () => ({ value: 0, setTargetAtTime(value: number) { this.value = value }, cancelScheduledValues() {} })
  const started: string[] = [], stopped: string[] = [], pans: { value: number }[] = []
  const node = () => ({ connect: (to: unknown) => to, disconnect() {} })
  const context = {
    currentTime: 0,
    createGain: () => ({ ...node(), gain: param() }),
    createStereoPanner: () => { const pan = param(); pans.push(pan); return { ...node(), pan } },
    createBufferSource: () => ({ ...node(), buffer: null as { id: string } | null, loop: false, playbackRate: param(), start() { started.push(this.buffer!.id) }, stop() { stopped.push(this.buffer!.id) } }),
  }
  const made = vi.fn(() => context)
  const mixer = { context: made, bus: () => node() } as unknown as AudioMixer
  const camera = new PerspectiveCamera(); camera.updateMatrixWorld()
  const stroke = (id: number, x = 3000): Stroke => ({ id, position: new Vector3(x, 0, 0), power: 1, inside: false })
  const frame = (rain: number, next: Stroke | null = null) => ({ rain, stroke: next, speed: 200, camera })
  beforeEach(() => { started.length = stopped.length = pans.length = 0; context.currentTime = 0; made.mockClear() })

  it('makes no audio context in clear weather', () => {
    const voice = createWeatherSound(mixer)
    for (let i = 0; i < 5; i++) voice.update(frame(0))
    expect(made).not.toHaveBeenCalled()
  })
  it('starts each rain bed once and stops it when the rain is over', () => {
    const voice = createWeatherSound(mixer)
    for (let i = 0; i < 5; i++) voice.update(frame(0.5))
    expect(started).toEqual(['rainLight', 'rainHeavy'])
    voice.update(frame(0)); voice.update(frame(0))
    expect(stopped).toEqual(['rainLight', 'rainHeavy'])
  })
  it('answers each stroke once, after its delay, from its side', () => {
    const voice = createWeatherSound(mixer)
    voice.update(frame(0))
    for (let i = 0; i < 3; i++) voice.update(frame(0, stroke(1)))
    expect(started).toEqual([])
    context.currentTime = 3000 / THUNDER.speed + 0.01
    for (let i = 0; i < 3; i++) voice.update(frame(0, stroke(1)))
    expect(started).toEqual(['thunderNear'])
    expect(pans[0].value).toBeCloseTo(THUNDER.pan, 6)
  })
  it('leaves out a stroke from before it began, and thunder still coming at a reset', () => {
    const voice = createWeatherSound(mixer)
    voice.update(frame(0, stroke(7)))
    context.currentTime = 60; voice.update(frame(0, stroke(7)))
    voice.update(frame(0, stroke(8))); voice.reset()
    context.currentTime = 120; voice.update(frame(0, stroke(8)))
    expect(started).toEqual([])
  })
})
