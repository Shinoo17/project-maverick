/*
Maneuvers flown from code on the live simulation, for the exhaust and vapor page: the same stick every
time, so two looks can be compared. A maneuver is the stick as a function of its own time and of the
aircraft; past its end the jet is flown level.
*/
import type { LocalizedText } from '../../content/schemas'
import { flightAttitude } from '../flight/telemetry'
import { neutralCommand, type PilotCommand } from '../../game/runtime/commands'
import type { AircraftState } from '../../game/state/WorldState'

type Stick = Partial<Pick<PilotCommand, 'pitch' | 'roll' | 'yaw' | 'speedAdjust' | 'airbrake' | 'afterburner' | 'psm'>>
export interface Maneuver {
  id: string
  name: LocalizedText
  /** Metres per second at the start, and seconds until it starts again. */
  speed: number
  seconds: number
  stick: (seconds: number, state: AircraftState) => Stick
}

const limit = (value: number) => Math.max(-1, Math.min(1, value))
/** Roll stick toward a bank, degrees, the short way round. */
const bankTo = (state: AircraftState, bank: number) => {
  const now = flightAttitude(state.orientation).bank ?? bank
  return limit(((bank - now + 540) % 360 - 180) / 35)
}
const level = (state: AircraftState): Stick => ({ roll: bankTo(state, 0), pitch: limit(-(flightAttitude(state.orientation).pitch) / 25) })

export const maneuvers: readonly Maneuver[] = [
  { id: 'level', name: { en: 'Level', th: 'บินตรง' }, speed: 250, seconds: 12, stick: (_, state) => level(state) },
  { id: 'burner', name: { en: 'Burner dash', th: 'เร่ง Afterburner' }, speed: 200, seconds: 10, stick: (t, state) => ({ ...level(state), afterburner: t > 1, speedAdjust: t > 1 ? 1 : 0 }) },
  { id: 'turn', name: { en: 'Break turn', th: 'เลี้ยวหักศอก' }, speed: 270, seconds: 9, stick: (t, state) => t < .5 ? level(state) : { roll: bankTo(state, 78), pitch: t > 1.1 ? 1 : 0, afterburner: true } },
  { id: 'loop', name: { en: 'Loop', th: 'ตีลังกา' }, speed: 270, seconds: 14, stick: (t, state) => t < .8 ? level(state) : { pitch: 1, afterburner: true } },
  { id: 'roll', name: { en: 'Roll', th: 'ม้วนตัว' }, speed: 250, seconds: 7, stick: (t, state) => t < .8 || t > 5 ? level(state) : { roll: 1 } },
  { id: 'cobra', name: { en: 'Cobra', th: 'Cobra' }, speed: 139, seconds: 7, stick: (t, state) => t < 1 ? level(state) : t < 2 ? { pitch: 1, psm: true } : { speedAdjust: 1, afterburner: true } },
  { id: 'push', name: { en: 'Push over', th: 'กดหัวลง' }, speed: 250, seconds: 6, stick: (t, state) => t < .8 || t > 2 ? level(state) : { pitch: -1 } },
  { id: 'yaw', name: { en: 'Rudder sweep', th: 'ส่ายหาง' }, speed: 220, seconds: 8, stick: (t, state) => ({ ...level(state), yaw: Math.sin(t * Math.PI / 2) }) },
  { id: 'brake', name: { en: 'Airbrake', th: 'เบรกอากาศ' }, speed: 270, seconds: 6, stick: (t, state) => ({ ...level(state), ...(t > 1 ? { airbrake: true, speedAdjust: -1 } : {}) }) },
]
export const getManeuver = (id: string) => maneuvers.find(maneuver => maneuver.id === id) ?? maneuvers[0]

/** The commands of one run. `time` is read by the page to start it again. */
export function flyManeuver(maneuver: Maneuver) {
  let first = -1
  const run = {
    time: 0,
    command(tick: number, entityId: string, state: AircraftState): PilotCommand {
      if (first < 0) first = tick
      run.time = (tick - first) / 60
      return { ...neutralCommand(tick, entityId), ...(run.time < maneuver.seconds ? maneuver.stick(run.time, state) : level(state)) }
    },
  }
  return run
}
