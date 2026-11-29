import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { FlightInput } from '../src/game/input/FlightInput'
import { cursorRay } from '../src/game/control/Instructor'
import { defaultMouseSettings, type AimMode, type AssistModel } from '../src/game/control/mouseSettings'
import { gunLine, gunMountOf, solveGun } from '../src/game/combat/gunSolution'
import { createGunLock, stepGunLock, trackGoal } from '../src/game/combat/gunLock'
import type { AimAssistLevel } from '../src/game/combat/aimAssist'
import { MOUSE } from '../src/game/control/config'
import type { AircraftState } from '../src/game/state/WorldState'

/*
Gun assist A/B under mouse aim (prototype, feat/gun-assist-proto). Two models:
  lock    gun lock + core magnet (gunTrack), screen steering's lead tracking kept inside gun reach,
          close-in follow
  proto   gunAssist.ts: one filtered lead, carry + friction + pull on the aim, nothing past reach
(Before 2026-11-29 the lead tracking ran at any range: 12.7°/s roll RMS and 1,024 ticks past reach
in the head-on here; the gate made it 0 and 0 with every hit unchanged.)
The FlightScene wiring is reproduced: the lock (or the prototype's cursor assist) per frame,
gunTrack per tick. Same targets, same fire rule, same hands for every model.

Hands, fixed before any result was read:
  real     sees the target 150 ms late, puts its marker on the lead marker the HUD draws (raw
           solveGun) at 6/s, at most 150°/s, with a small tremor. Checked: with the assist off it
           still acquires and fires in every scenario.
  perfect  its marker on the true lead every tick, no lag, no tremor: the pipeline's own ceiling.
  release  perfect, then hands off for 3 s: what the assist holds on its own.

Prints the tables. Assertions guard only what the prototype and the gate are for.
*/
const W = 1280, H = 720, FOV = 62, DT = 1 / 60
const mount = gunMountOf('f22')
const DEG = Math.PI / 180
const WINGSPAN = 13.6
type Hand = 'real' | 'perfect' | 'release'
type Scenario = 'headon' | 'chase' | 'crossing'
const RELEASE_AT = { chase: 6, crossing: 3, headon: 0 } as const

function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 } }
const forwardOf = (q: { x: number; y: number; z: number; w: number }) => new Vector3(1, 0, 0).applyQuaternion(new Quaternion(q.x, q.y, q.z, q.w))
const v3 = (p: { x: number; y: number; z: number }) => new Vector3(p.x, p.y, p.z)

interface Metrics {
  farTicks: number; rollRateSq: number; stickJitter: number; reversals: number; outsideActive: number
  shots: number; hits: number; errors: number[]; held: number[]; mergePeakRoll: number
}
const empty = (): Metrics => ({ farTicks: 0, rollRateSq: 0, stickJitter: 0, reversals: 0, outsideActive: 0, shots: 0, hits: 0, errors: [], held: [], mergePeakRoll: 0 })

function run(model: AssistModel, aimMode: AimMode, scenario: Scenario, hand: Hand, variant = 0, level: AimAssistLevel = 'standard'): Metrics {
  const runtime = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: ['f22'], flightCore: 'arcade', targetDrone: scenario === 'headon' ? 'bot' : 'still' })
  runtime.start()
  const world = (runtime as unknown as { world: { aircraft: AircraftState[] } }).world
  const me = world.aircraft[0], drone = world.aircraft.find(a => a.id === 'drone-1')!
  // Scripted target (chase, crossing): position, heading (unit), speed.
  const script = { pos: new Vector3(), dir: new Vector3(1, 0, 0), speed: 200, t: 0 }
  if (scenario === 'headon') {
    // The bot spawns 3 km ahead, head-on: push it out to 6 km.
    drone.position = { x: me.position.x + 6000, y: me.position.y + 100, z: me.position.z + (variant ? 150 : 0) }
  } else if (scenario === 'chase') {
    script.pos.set(me.position.x + 500, me.position.y + 20, me.position.z)
  } else {
    const side = variant & 1 ? 1 : -1, up = variant & 2 ? 120 : 0
    script.pos.set(me.position.x + 750, me.position.y + up, me.position.z - side * 300); script.dir.set(0.6, 0, side * 0.8); script.speed = 160
  }
  const placeDrone = () => {
    drone.position = { x: script.pos.x, y: script.pos.y, z: script.pos.z }
    drone.velocity = { x: script.dir.x * script.speed, y: script.dir.y * script.speed, z: script.dir.z * script.speed }
    const q = new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), script.dir)
    drone.orientation = { x: q.x, y: q.y, z: q.z, w: q.w }
  }
  if (scenario !== 'headon') placeDrone()
  const stepScript = () => {
    script.t += DT
    if (scenario === 'chase') {
      const yawRate = 11 * DEG * Math.sin(2 * Math.PI * script.t / 7), pitchRate = 4 * DEG * Math.sin(2 * Math.PI * script.t / 5)
      script.dir.applyAxisAngle(new Vector3(0, 1, 0), yawRate * DT)
      const right = new Vector3().crossVectors(script.dir, new Vector3(0, 1, 0)).normalize()
      script.dir.applyAxisAngle(right, pitchRate * DT).normalize()
      script.speed = Math.max(150, v3(world.aircraft[0].velocity).length())
    }
    script.pos.addScaledVector(script.dir, script.speed * DT)
    placeDrone()
  }

  const input = new FlightInput({ ...defaultMouseSettings, aimMode, assistModel: model, aimAssist: level, invertPitch: false })
  input.setViewport(W, H)
  const view = new PerspectiveCamera(FOV, W / H, 0.5, 20000)
  const lock = createGunLock()
  const random = rng(0xa11 + variant * 977)
  const history: { position: Vector3; velocity: Vector3; acceleration: Vector3 }[] = []
  const tremor = { x: 0, y: 0 }
  const m = empty()
  let lastStick: { pitch: number; roll: number; yaw: number } | null = null
  let previousShots = 0
  let releasedAt = -1, held = -1
  const placeView = (live: AircraftState) => {
    const nose = forwardOf(live.orientation)
    view.position.copy(v3(live.position)).addScaledVector(nose, -25).add(new Vector3(0, 4, 0))
    view.up.set(0, 1, 0); view.lookAt(view.position.clone().add(nose)); view.updateMatrixWorld()
  }
  const pixel = (point: Vector3) => {
    const at = point.clone().project(view)
    return at.z > 1 ? null : { px: at.x * W / 2, py: -at.y * H / 2 }
  }
  /** What the hand puts its marker on, for target motion `seen`: screen, the lead point (the HUD's lead
   * marker, which the reticle is flown to); world, the aim circle where the nose must point. */
  const leadPoint = (live: AircraftState, seen: { position: Vector3; velocity: Vector3; acceleration: Vector3 }) => {
    const solution = solveGun(live, mount, seen)
    if (!solution) return seen.position.clone()
    if (aimMode === 'screen') return v3(solution.lead)
    const wing = new Vector3(0, 0, 1).applyQuaternion(new Quaternion(live.orientation.x, live.orientation.y, live.orientation.z, live.orientation.w))
    return view.position.clone().addScaledVector(v3(solution.aim).applyAxisAngle(wing, -mount.elevationDeg * DEG), 1000)
  }
  const seconds = scenario === 'headon' ? 26 : scenario === 'chase' ? 25 : 9
  input.setLens(FOV)

  for (let tick = 0; tick < seconds * 60; tick++) {
    const snap = runtime.snapshot()
    const live = snap.aircraft[0], target = snap.aircraft.find(a => a.id === 'drone-1')
    if (!live.alive) break
    placeView(live)
    input.pose = live; input.setView(view)
    if (target?.alive) history.push({ position: v3(target.position), velocity: v3(target.velocity), acceleration: v3(target.acceleration) })
    const range = target ? v3(target.position).sub(v3(live.position)).length() : Infinity
    const releasing = hand === 'release' && tick >= RELEASE_AT[scenario] * 60
    if (releasing && releasedAt < 0) releasedAt = tick

    // The hand, after the first 0.3 s.
    if (tick > 18 && target?.alive && !releasing) {
      const real = hand === 'real'
      const seen = real ? history[Math.max(0, history.length - 1 - 9)] : history[history.length - 1]
      const marker = aimMode === 'screen' ? { px: input.cursor.px, py: input.cursor.py } : pixel(view.position.clone().addScaledVector(input.aim.direction, 1000))
      const goal = pixel(leadPoint(live, seen))
      if (real) { tremor.x = tremor.x * 0.97 + (random() - 0.5) * 1.2; tremor.y = tremor.y * 0.97 + (random() - 0.5) * 1.2 }
      if (marker && goal) {
        let ex = goal.px + (real ? tremor.x : 0) - marker.px, ey = goal.py + (real ? tremor.y : 0) - marker.py
        const degPerPx = FOV / H
        if (real) {
          ex *= 6 * DT; ey *= 6 * DT
          const most = 150 / degPerPx * DT, length = Math.hypot(ex, ey)
          if (length > most) { ex *= most / length; ey *= most / length }
        }
        const counts = aimMode === 'screen' ? 1 : degPerPx / MOUSE.sensitivityDegPerPx
        input.move(ex * counts, ey * counts)
      }
    }
    // Fire: inside 250–1000 m with the target within 6° of the gun line, the same for every model.
    const line = v3(gunLine(live.orientation, mount.elevationDeg))
    const toTarget = target ? v3(target.position).sub(v3(live.position)).normalize() : null
    input.mouseGun = !!target?.alive && range > 250 && range < 1000 && !!toTarget && line.angleTo(toTarget) < 6 * DEG

    // Per frame: the gun lock, or the prototype's cursor assist.
    const steered = input.screenAim
    if (model !== 'proto') {
      if (steered && !input.aimHeld) input.readCursor(view)
      stepGunLock(lock, { level, shooter: live, target: target?.alive ? target : null, mount, aim: steered ? input.cursorAim.dir : input.aim.direction, dt: tick > 0 ? DT : 0 })
      if (steered && !input.aimHeld && !lock.locked && lock.charging) input.placeCursor(view)
      input.aimHeld = steered && lock.locked
      if (steered && input.aimHeld) input.placeCursor(view)
    } else if (steered) input.assistCursor(view, DT)
    if (steered) input.settleCursor(view)
    input.cursorRay = steered ? cursorRay(view, input.cursor.px, input.cursor.py, W, H, live.position) : null

    runtime.advance(DT, (t, id) => {
      const now = runtime.snapshot(), pose = now.aircraft[0], aim = now.aircraft.find(a => a.id === 'drone-1')
      input.pose = pose; input.target = aim?.alive ? aim : null
      const tracking = model !== 'proto' && lock.locked
      input.gunTracking = tracking
      const command = input.command(t, id, 'mouse')
      const track = tracking && aim?.alive ? trackGoal(lock, pose, aim, mount, DT) : null
      if (track) command.gunTrack = track
      if (scenario !== 'headon') stepScript()
      return command
    })
    drone.hp = 1e9; world.aircraft[0].hp = 1e9

    // Measures.
    const pose = runtime.snapshot().aircraft[0]
    const events = runtime.drainEvents()
    m.hits += events.filter(e => e.type === 'damage-applied' && e.sourceId === pose.id).length
    m.shots += pose.gun.shots - previousShots; previousShots = pose.gun.shots
    const stick = input.lastCommand!
    const instructor = (input as unknown as { instructor: { tracking: number; following: number } }).instructor
    const acting = model !== 'proto' ? lock.locked || instructor.tracking > 0 || instructor.following > 0 : input.gunAssist.weight > 0
    const solution = target?.alive ? solveGun(live, mount, target) : null
    if (range > 1500 && range < 6000) {
      m.farTicks++
      m.rollRateSq += (pose.rates.roll / DEG) ** 2
      if (lastStick) {
        m.stickJitter += Math.abs(stick.pitch - lastStick.pitch) + Math.abs(stick.roll - lastStick.roll) + Math.abs(stick.yaw - lastStick.yaw)
        if (stick.roll * lastStick.roll < 0 && Math.abs(stick.roll - lastStick.roll) > 0.05) m.reversals++
      }
    }
    if (acting && (!solution?.reachable || range > 1100)) m.outsideActive++
    const error = solution ? line.angleTo(v3(solution.aim)) : Infinity
    if (range < 1000 && range > 250 && solution) m.errors.push(error / DEG)
    // Hands off: how long the gun line stays within a wingspan of the lead.
    if (releasedAt >= 0 && held < 0 && (error * range > WINGSPAN || tick - releasedAt >= 180)) held = (tick - releasedAt) / 60
    if (scenario === 'headon' && range < 1000) m.mergePeakRoll = Math.max(m.mergePeakRoll, Math.abs(pose.rates.roll / DEG))
    lastStick = { pitch: stick.pitch, roll: stick.roll, yaw: stick.yaw }
    if (process.env.GA_TRACE && tick % 20 === 0) {
      const ins = input as unknown as { instructor: { tracking: number }; handPx: number; carryNow: Vector3 }
      console.log(`${(tick / 60).toFixed(2)} r=${range.toFixed(0)} w=${input.gunAssist.weight.toFixed(2)} err=${(error / DEG).toFixed(2)} carry=${(ins.carryNow.length() / DEG).toFixed(1)} roll=${(pose.rates.roll / DEG).toFixed(1)} stick=${stick.pitch.toFixed(2)},${stick.roll.toFixed(2)},${stick.yaw.toFixed(2)}`)
    }
  }
  if (releasedAt >= 0) m.held.push(Math.max(0, held < 0 ? 0 : held))
  return m
}

const fmt = (value: number, digits = 1) => Number.isFinite(value) ? value.toFixed(digits) : '-'
const sum = (list: Metrics[]): Metrics => list.reduce((a, b) => ({
  farTicks: a.farTicks + b.farTicks, rollRateSq: a.rollRateSq + b.rollRateSq, stickJitter: a.stickJitter + b.stickJitter, reversals: a.reversals + b.reversals,
  outsideActive: a.outsideActive + b.outsideActive, shots: a.shots + b.shots, hits: a.hits + b.hits, errors: [...a.errors, ...b.errors], held: [...a.held, ...b.held],
  mergePeakRoll: Math.max(a.mergePeakRoll, b.mergePeakRoll),
}), empty())
const percentile = (values: number[], p: number) => { if (!values.length) return NaN; const sorted = [...values].sort((x, y) => x - y); return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] }
const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN
const MODELS: AssistModel[] = ['lock', 'proto']
const variantsOf = (scenario: Scenario) => scenario === 'crossing' ? [0, 1, 2, 3] : [0, 1]

describe.runIf(!!process.env.GA_TRACE)('trace', () => {
  it('trace', () => { const [model, mode, scenario, hand] = process.env.GA_TRACE!.split(','); run(model as AssistModel, mode as AimMode, scenario as Scenario, hand as Hand) }, 60000)
})
describe.skipIf(!process.env.GA_BENCH)('gun assist A/B (set GA_BENCH=1 to run)', () => {
  for (const aimMode of ['screen', 'world'] as AimMode[]) {
    it(`head-on from 6 km against the bot, real hand (${aimMode})`, () => {
      const rows: Record<string, object> = {}, result: Record<string, Metrics> = {}
      for (const [model, level] of [...MODELS.map(model => [model, 'standard'] as const), ['lock', 'off'] as const]) {
        const key = level === 'off' ? `${model} (assist Off)` : model
        const m = result[key] = sum(variantsOf('headon').map(v => run(model, aimMode, 'headon', 'real', v, level)))
        rows[key] = {
          'far s (1.5–6 km)': fmt(m.farTicks / 60), 'roll RMS °/s': fmt(Math.sqrt(m.rollRateSq / Math.max(1, m.farTicks))),
          'stick change /s': fmt(m.stickJitter / Math.max(1, m.farTicks) * 60, 2), 'roll reversals /s': fmt(m.reversals / Math.max(1, m.farTicks) * 60, 2),
          'assist past reach (ticks)': m.outsideActive, 'merge peak roll °/s': fmt(m.mergePeakRoll, 0),
        }
      }
      console.log(`\nHEAD-ON, ${aimMode}`); console.table(rows)
      expect(result.proto.outsideActive).toBe(0)
      expect(Math.sqrt(result.lock.rollRateSq / result.lock.farTicks)).toBeLessThan(2)
    }, 120000)
    for (const scenario of ['chase', 'crossing'] as const) it(`${scenario}: real, perfect and hands-off (${aimMode})`, () => {
      const rows: Record<string, object> = {}
      for (const model of MODELS) {
        const real = sum(variantsOf(scenario).map(v => run(model, aimMode, scenario, 'real', v)))
        const perfect = sum(variantsOf(scenario).map(v => run(model, aimMode, scenario, 'perfect', v)))
        const release = sum(variantsOf(scenario).map(v => run(model, aimMode, scenario, 'release', v)))
        rows[model] = {
          'real: hit %': fmt(100 * real.hits / Math.max(1, real.shots)), 'real: hits': real.hits, 'real: err p50 °': fmt(percentile(real.errors, 0.5), 2),
          'perfect: hit %': fmt(100 * perfect.hits / Math.max(1, perfect.shots)), 'perfect: err mean °': fmt(mean(perfect.errors), 2), 'perfect: err p95 °': fmt(percentile(perfect.errors, 0.95), 2),
          'hands-off held s (of 3)': fmt(mean(release.held), 2),
        }
      }
      console.log(`\n${scenario.toUpperCase()}, ${aimMode}`); console.table(rows)
    }, 120000)
  }
  it('the real hand acquires and fires with the assist off (hand check)', () => {
    const rows: Record<string, object> = {}
    for (const aimMode of ['screen', 'world'] as AimMode[]) for (const scenario of ['chase', 'crossing'] as const) {
      const m = sum(variantsOf(scenario).map(v => run('lock', aimMode, scenario, 'real', v, 'off')))
      rows[`${scenario} ${aimMode}`] = { shots: m.shots, hits: m.hits, 'hit %': fmt(100 * m.hits / Math.max(1, m.shots)) }
      expect(m.shots).toBeGreaterThan(0)
    }
    console.log('\nREAL HAND, ASSIST OFF'); console.table(rows)
  }, 120000)
})
