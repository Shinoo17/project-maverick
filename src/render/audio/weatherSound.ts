/*
Rain and thunder, from the weather that is drawn (weather/FlightWeather.ts), into the `air` volume channel.

- Rain: a light and a heavy recording, mixed by the same strength (0–1) that sets the streaks and the
  water on the glass. Silent above the clouds and in snow, as the glass is dry there. Airspeed drives
  the drops harder into the canopy: a little louder and higher.
- Thunder: one for every stroke of lightning, after the delay its distance gives. The recording is
  picked by distance, near to far, and panned to where the stroke was. The delay is counted on the
  audio clock, so a pause holds thunder that is still on its way.

Apart from flightSound.ts because the Studio's sky runs with nobody flying. Nothing is loaded, and no
context made, before the first rain or stroke. Levels are provisional, set by measurement.
*/
import { Vector3, type Camera } from 'three'
import type { Stroke } from '../weather/clouds/lightning'
import type { AudioMixer } from './mixer'
import { loadSounds, sound, weatherSounds, type SoundId } from './soundBank'

/** Linear gains; the rain files are levelled to -20 dBFS RMS, the thunder to -1 dBFS peak. `still`: the
 * share of the rain's level left at rest; `full`: the airspeed (m/s) that gives all of it. */
const RAIN = { level: 0.34, still: 0.65, full: 250, pitch: 0.12 } as const
/** `speed`: how fast thunder travels here, m/s. Faster than sound (343): strokes are 3–7 km away and come
 * every few seconds, so true delays of 8–20 s would pair each clap with a later flash.
 * `tiers`: recordings by distance (m). `inside`: a stroke hidden in its cloud is this much quieter. */
export const THUNDER = {
  level: 0.6, speed: 1200, reference: 2800, inside: 0.7, pan: 0.6, spread: 0.08,
  tiers: [{ within: 3800, ids: ['thunderNear'] }, { within: 5600, ids: ['thunderMid1', 'thunderMid2'] }, { within: Infinity, ids: ['thunderFar'] }],
} as const satisfies { tiers: readonly { within: number; ids: readonly SoundId[] }[] } & Record<string, unknown>

/** Seconds a due thunder waits for its recording to load. */
const LATE = 3

export interface WeatherSoundFrame {
  /** Rain around the camera, 0–1 (FlightWeather.shower). */
  rain: number
  /** The latest stroke of lightning, if any. */
  stroke: Stroke | null
  /** Airspeed, m/s. */
  speed: number
  camera: Camera
}

const share = (value: number, from: number, to: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/** Gains of the light and the heavy recording for rain of this strength (0–1) at this airspeed (m/s). */
export function rainLevels(rain: number, speed: number) {
  if (rain <= 0) return { light: 0, heavy: 0 }
  const drive = RAIN.still + (1 - RAIN.still) * Math.min(1, Math.max(0, speed) / RAIN.full)
  const level = RAIN.level * Math.min(1, rain) ** 0.6 * drive, mix = share(rain, 0.2, 0.8) * Math.PI / 2
  // Equal power: the two beds are unrelated noise at one loudness.
  return { light: level * Math.cos(mix), heavy: level * Math.sin(mix) }
}

/** The thunder of a stroke `distance` m away: seconds until it is heard, how loud, and which recording (`random` in [0, 1)). */
export function thunderOf(distance: number, power: number, inside: boolean, random: number): { delay: number; level: number; id: SoundId } {
  const { ids } = THUNDER.tiers.find(tier => distance < tier.within)!
  return {
    delay: distance / THUNDER.speed,
    level: Math.min(0.75, THUNDER.level * power * (inside ? THUNDER.inside : 1) * Math.sqrt(THUNDER.reference / Math.max(distance, THUNDER.reference))),
    id: ids[Math.floor(random * ids.length)],
  }
}

type Bed = { source: AudioBufferSourceNode; gain: GainNode }

export function createWeatherSound(mixer: AudioMixer) {
  let built: AudioContext | null = null
  let light: Bed | null = null, heavy: Bed | null = null
  /** The newest stroke taken; null before the first frame, so one already past stays silent. */
  let heard: number | null = null
  let coming: { at: number; level: number; id: SoundId; place: Vector3 }[] = []
  let claps = new Set<AudioBufferSourceNode>()
  const right = new Vector3(), towards = new Vector3()

  /** Brings one bed to `level`, starting and stopping it as needed. */
  function bed(ctx: AudioContext, to: AudioNode, current: Bed | null, id: SoundId, level: number, rate: number) {
    const now = ctx.currentTime
    if (level < 1e-4) { if (current) stop(ctx, current, 1.2); return null }
    if (!current) {
      const buffer = sound(id)
      if (!buffer) return null
      const source = ctx.createBufferSource(), gain = ctx.createGain()
      source.buffer = buffer; source.loop = true; gain.gain.value = 0
      source.connect(gain).connect(to)
      source.start(now, Math.random() * buffer.duration)
      current = { source, gain }
    }
    current.gain.gain.setTargetAtTime(level, now, 0.3)
    current.source.playbackRate.setTargetAtTime(rate, now, 0.4)
    return current
  }

  function stop(ctx: AudioContext, { source, gain }: Bed, seconds: number) {
    const now = ctx.currentTime
    gain.gain.cancelScheduledValues(now)
    gain.gain.setTargetAtTime(0, now, seconds / 4)
    source.onended = () => gain.disconnect()
    source.stop(now + seconds)
  }

  function clap(ctx: AudioContext, to: AudioNode, { id, level, place }: typeof coming[number], camera: Camera) {
    const buffer = sound(id)
    if (!buffer) return
    const source = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner()
    source.buffer = buffer; source.playbackRate.value = 1 + (Math.random() * 2 - 1) * THUNDER.spread
    gain.gain.value = level
    // From where the stroke was, as the camera looks now.
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    pan.pan.value = towards.copy(place).sub(camera.position).normalize().dot(right) * THUNDER.pan
    source.connect(gain).connect(pan).connect(to)
    claps.add(source)
    source.onended = () => { claps.delete(source); gain.disconnect(); pan.disconnect() }
    source.start()
  }

  /** One rendered frame. Not called while paused or hidden: the mixer has suspended the context. */
  function update({ rain, stroke, speed, camera }: WeatherSoundFrame) {
    const newest = stroke?.id ?? 0, struck = heard !== null && newest > heard ? stroke : null
    heard = newest
    if (rain <= 0 && !struck && !coming.length && !light && !heavy) return
    const ctx = mixer.context(), air = mixer.bus('air')
    if (!ctx || !air) return
    if (ctx !== built) { drop(null); built = ctx; loadSounds(ctx, weatherSounds) }
    const levels = rainLevels(rain, speed), rate = 1 + RAIN.pitch * (Math.min(1, speed / RAIN.full) - 0.5)
    light = bed(ctx, air, light, 'rainLight', levels.light, rate)
    heavy = bed(ctx, air, heavy, 'rainHeavy', levels.heavy, rate)
    if (struck) {
      const { delay, level, id } = thunderOf(struck.position.distanceTo(camera.position), struck.power, struck.inside, Math.random())
      coming.push({ at: ctx.currentTime + (struck.now ? 0 : delay), level, id, place: struck.position.clone() })
    }
    if (!coming.length) return
    const now = ctx.currentTime
    coming = coming.filter(next => {
      // The first thunder of a clear sky may be due before its recording has arrived.
      if (next.at > now || !sound(next.id) && now < next.at + LATE) return true
      clap(ctx, air, next, camera)
      return false
    })
  }

  /** Forgets every node; stops them first unless the context they were on is gone. */
  function drop(ctx: AudioContext | null) {
    if (ctx) {
      for (const each of [light, heavy]) if (each) stop(ctx, each, 0.05)
      for (const source of claps) source.stop()
    }
    light = heavy = null; coming = []; claps = new Set()
  }

  /** Stops every sound: a reset of the flight, or the scene going away. */
  function reset() { drop(built); heard = null }

  return { update, reset }
}
