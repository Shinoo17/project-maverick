/*
The match's own tones (docs/game-design/23-match-loop.md, M2), synthesised like lockTone.ts on the
flight's shared context, in the warning channel:

- Kill confirmed: a quick rising three-note figure when a death is scored to the player, a crash
  inside the credit window included. It answers `match-kill`, not `aircraft-destroyed`, whose
  source is empty for a credited crash.
- 30 seconds left: three even beeps the moment the clock crosses WARN_SECONDS while playing, the
  same moment the HUD clock turns amber (MatchHud.tsx).

Driven from the render loop with the frame's drained events and the live match. Silent while the
flight is paused or the page is hidden.
*/
import type { AudioMixer } from './audio/mixer'
import type { GameEvent } from '../game/runtime/events'
import { secondsLeft, type MatchState } from '../game/match/match'
import { WARN_SECONDS } from '../features/flight/MatchHud'

/** Provisional values, waiting on playtest. */
const TONE = {
  gain: 0.05,
  /** Kill: three notes (Hz), each `killNote` s, `killEvery` s apart. */
  killHz: [988, 1319, 1976] as const, killNote: 0.09, killEvery: 0.075,
  /** Time warning: `warnCount` beeps at `warnHz`, `warnEvery` s apart. */
  warnHz: 740, warnNote: 0.14, warnEvery: 0.32, warnCount: 3,
} as const

export function createMatchTones(mixer: AudioMixer) {
  let audio: AudioContext | null = null, out: GainNode | null = null
  // Seconds left on the last frame, to catch the crossing once.
  let lastLeft = Infinity

  function blip(at: number, hz: number, seconds: number, gain: number, type: OscillatorType) {
    if (!audio || !out) return
    const osc = audio.createOscillator(), envelope = audio.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(hz, at)
    envelope.gain.setValueAtTime(0, at)
    envelope.gain.linearRampToValueAtTime(gain, at + 0.006)
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + seconds)
    osc.connect(envelope).connect(out)
    osc.start(at); osc.stop(at + seconds + 0.02)
  }

  /** One rendered frame. `playerId`: the player's slot. */
  function update(events: readonly GameEvent[], match: MatchState | null | undefined, tick: number, playerId: string, active: boolean) {
    if (!match) { lastLeft = Infinity; return }
    const left = match.phase === 'playing' ? secondsLeft(match, tick) : Infinity
    const crossed = lastLeft > WARN_SECONDS && left <= WARN_SECONDS
    lastLeft = left
    const kill = events.some(event => event.type === 'match-kill' && event.killerId === playerId)
    if (!active || !kill && !crossed) return
    audio = mixer.context(); out = mixer.bus('warning')
    if (!audio || !out) return
    const now = audio.currentTime
    if (kill) TONE.killHz.forEach((hz, index) => blip(now + index * TONE.killEvery, hz, TONE.killNote, TONE.gain * 1.2, 'triangle'))
    if (crossed) for (let beep = 0; beep < TONE.warnCount; beep++) blip(now + beep * TONE.warnEvery, TONE.warnHz, TONE.warnNote, TONE.gain, 'square')
  }

  /** A new match or flight: the warning may sound again. */
  function reset() { lastLeft = Infinity }

  return { update, reset }
}
