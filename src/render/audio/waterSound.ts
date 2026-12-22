/** Filtered surf with a short, heavier transient when the airframe goes in.
 * Created on the first wet frame, using the flight's existing audio buses. */
export function createWaterSound(ctx: AudioContext, air: AudioNode, impacts: AudioNode) {
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  const source = ctx.createBufferSource(), flow = ctx.createBiquadFilter(), gain = ctx.createGain()
  source.buffer = noise
  source.loop = true
  flow.type = 'lowpass'
  gain.gain.value = 0
  source.connect(flow).connect(gain).connect(air)
  source.start()
  let under = false
  /** Air rushing past the lens: a flurry of short rising chirps that thins out. */
  function gurgle(now: number) {
    for (let i = 0; i < 46; i++) {
      const at = now + 2.6 * Math.random() ** 1.9, length = .035 + .07 * Math.random(), pitch = 170 + 620 * Math.random() ** 2
      const tone = ctx.createOscillator(), level = ctx.createGain()
      tone.frequency.setValueAtTime(pitch, at)
      tone.frequency.exponentialRampToValueAtTime(pitch * (1.35 + .8 * Math.random()), at + length)
      level.gain.setValueAtTime(0, at)
      level.gain.linearRampToValueAtTime(.05 + .13 * Math.random(), at + .006)
      level.gain.exponentialRampToValueAtTime(.001, at + length)
      tone.connect(level).connect(air)
      tone.start(at)
      tone.stop(at + length + .02)
    }
  }
  return {
    update(spray: number, splash: boolean, underwater: boolean) {
      const now = ctx.currentTime
      flow.frequency.setTargetAtTime(underwater ? 210 : 950 + spray * 3300, now, .09)
      gain.gain.setTargetAtTime(underwater ? .54 : spray * .27, now, .08)
      if (underwater && !under) gurgle(now)
      under = underwater
      if (!splash) return
      const burst = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), volume = ctx.createGain()
      burst.buffer = noise
      filter.frequency.setValueAtTime(5400, now)
      filter.frequency.exponentialRampToValueAtTime(140, now + 1.35)
      volume.gain.setValueAtTime(.88, now)
      volume.gain.exponentialRampToValueAtTime(.003, now + 1.55)
      burst.connect(filter).connect(volume).connect(impacts)
      burst.start()
    },
    dispose() { source.stop(); gain.disconnect() },
  }
}
