import { MathUtils, Vector3, type Camera, type PerspectiveCamera } from 'three'
import { neutralCommand, type PilotCommand } from '../runtime/commands'
import { WORLD_STEP } from '../runtime/clock'
import type { AircraftState } from '../state/WorldState'
import type { CoreAssist, CoreProfile } from '../flightCore/profile'
import { CAMERA, MOUSE } from '../control/config'
import { FlightControls, type ControlKeys } from '../control/ControlAxes'
import { ControlMixer } from '../control/ControlMixer'
import { MouseAim } from '../control/MouseAim'
import { aimAtRay, createInstructor, followTarget, instruct, measureAim, resetInstructor, settleAim, trackLead, type CursorRay } from '../control/Instructor'
import { drawnReticle, gunMountOf, solveGun, type GunMount } from '../combat/gunSolution'
import { rangeShare } from '../combat/aimAssist'
import { applyGunAssist, createGunAssist, gunAssistTuning, handShare, resetGunAssist, stepGunAssist } from '../combat/gunAssist'
import { StateAircraft } from '../control/controlAircraft'
import { approachAim } from '../arcadeCore/landing'
import { defaultMouseSettings, type MouseSettings } from '../control/mouseSettings'
import { levelOffset } from '../control/levelView'
import { actionForCode, defaultKeyboardSettings, missileSelectActions, type FlightAction, type KeyboardSettings } from './keyBindings'
export type { InputPreset } from './keyBindings'
import type { InputPreset } from './keyBindings'

const NEUTRAL = { pitch: 0, roll: 0, yaw: 0 }
/*
Screen steering's rest. The × is a rate control: any offset from the reticle is a turn that never
ends, and one pixel is about 0.08°, half a degree a second. The reticle's place on the window also
drifts by a pixel or so as the chase camera breathes with speed and load, so hands off the jet
crept (0.25°/s measured, 2.4°/s before the × started on the reticle). So within `REST_DEG` of the
nose the aim is drawn onto the nose: at a third of that the turn is a tenth of what it was, at
twice it nothing is taken off. Fine aim is left: the reticle still closes on the ×, only slower
over the last tenth of a degree.
*/
const REST_DEG = 0.35
/** How fast (1/s) a world aim leaves a surface the jet slides along (slideAim). Provisional. */
const SLIDE_AIM_RATE = 6
const REST_NOSE = new Vector3()
function restOnNose(aim: Vector3, pose: AircraftState) {
  const o = pose.orientation, x = o.x, y = o.y, z = o.z, w = o.w
  // Body +X in the world.
  REST_NOSE.set(1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w))
  const ratio = MathUtils.radToDeg(REST_NOSE.angleTo(aim)) / REST_DEG
  if (ratio >= 3) return aim
  return aim.lerp(REST_NOSE, Math.exp(-ratio * ratio)).normalize()
}
const wrapPi = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI))

/*
The player's flight input, ported from example/flight-control (docs/MOUSE_CONTROL_SPEC.md there).

  keys    → FlightControls (progressive axes: a tap nudges, a hold ramps to full, a release
            decays; W/S a smoothed thrust command, released = hold speed)
  mouse   → MouseAim (a world aim direction, turned about the rendered view's axes)
  both    → ControlMixer: per axis, a key is 100 % manual and the aim controller takes the axis
            back after release; Space turns the mouse into a virtual stick (PSM)
          → PilotCommand

The aim controller is the instructor of the feat/p4-gun-duel branch (control/Instructor.ts),
plugged into the mixer in place of the example's AimController outside its PSM regime: the owner
found the example's jerky and late against it (2026-11-16). Each tick this class measures the
aim's own turn for its feed-forward and hands it the aircraft's state and rate limits.

Screen steering (Settings › Controls › Mouse steering = Screen position; that branch's 'cursor'
mode). The × is a place on the window, in pixels from the middle, and stays where the hand
leaves it. Every command tick the aim is read off it: the nose that puts the gun reticle under
the × (`aimAtRay`, through the camera as last rendered, `cursorRay`). The camera follows the
nose, so a × held off the reticle keeps the jet turning toward it, the further off the harder;
on the reticle the jet flies straight. On a target's lead the lead's own turn is fed forward
(`trackLead`). While the gun lock holds (`aimHeld`) the × is the lock's: it rides a world
direction (`cursorAim`), which the mouse turns as under world aim, and the scene draws the ×
where that direction shows.

Mouse + Keyboard is the 'mouse' preset, Keyboard Only the 'keyboard' preset (the mixer is a
pass-through there). The aim controller reads the aircraft through controlAircraft.ts, which
divides by the flight core's own available rates, so it follows whatever physics the core has.

Determinism: the axes and the mixer step once per command tick, with dt = ticks × WORLD_STEP,
never per rendered frame, and the recorded command carries their output, so a replay or another
frame rate flies the same. Mouse motion turns the aim as it arrives, like the example.

What this project keeps around it: key bindings with hold/toggle, the weapon and target actions,
the left/right mouse buttons, free look (C) and look back (R), and the gun aim assist, which
draws the same aim direction (FlightScene, gunLock.ts).
*/
export class FlightInput {
  readonly held = new Set<string>()
  mouse: MouseSettings
  keyboard: KeyboardSettings
  /** Left mouse held while the pointer is locked to the flight surface. */
  mouseGun = false
  /** The new flight core's tuned profile (set by the flight scene from the Flight Lab), or null:
   * the aim controller then reads the aircraft's untuned core profile. */
  core: { profile: CoreProfile; assist: CoreAssist } | null = null
  /** The last command built, for the Flight Lab overlay. */
  lastCommand: PilotCommand | null = null
  /** The aircraft as of the last simulation tick. Set by the flight scene. */
  pose: AircraftState | null = null
  /** Set by the flight scene each frame: the camera is still turned off the chase shot (easing back after a release). */
  viewAway = false
  /** Set by the flight scene: the gun lock's magnet flies the nose (arcade core), so the aim
   * controller keeps off the stick and only held keys move it. No bank-to-turn rolls the jet. */
  gunTracking = false
  /** Set by the flight scene: the gun lock holds the aim on the lead. Under screen steering the × then rides `cursorAim`. */
  aimHeld = false
  /** The selected target as of the last simulation tick (set by the flight scene): screen steering
   * aims the reticle the HUD draws, at the target's range, and the instructor turns with it. */
  target: AircraftState | null = null
  /** Set by the flight scene: the view keeps a level horizon and only leans with the bank (Horizon lock,
   * Aim lock), so the hand steers along the horizon, not along the leaning picture (control/levelView.ts). */
  levelView = false
  /** Screen steering: the × in pixels from the middle of the flight surface (x right, y down). */
  readonly cursor = { px: 0, py: 0 }
  /** Screen steering: the ray through the × from the last rendered frame (set by the flight scene). */
  cursorRay: CursorRay | null = null
  /** Screen steering: the world direction under the ×, for the gun lock (the flight scene reads it
   * off the × each frame; while the lock holds, the mouse turns it and the × is drawn on it). */
  readonly cursorAim = new MouseAim()
  /** Gun assist prototype (gunAssist.ts), when `mouse.assistModel` is 'proto'. Its `weight` is the share it acts with now. */
  readonly gunAssist = createGunAssist()
  /** The prototype assist runs (mouse preset, 'proto' model). */
  get protoAssist() { return this.mouse.assistModel === 'proto' }
  // Prototype assist: hand motion since the assist last stepped (pixels of mouse, after sensitivity), and
  // the carry it last gave the × under screen steering (rad/s, world), for the instructor's feed-forward.
  private handPx = 0
  private readonly cursorCarry = new Vector3()
  private cursorFeed = 0
  private leadPixel: { px: number; py: number } | null = null
  // Prototype assist: the carry this tick (rad/s, world, weighted), and the aim turned ahead along it for the instructor.
  private readonly carryNow = new Vector3()
  private readonly ahead = new Vector3()
  private readonly approach = new Vector3()

  /** Keyboard axes and what the aircraft flies (example: FlightControls → ControlMixer). */
  readonly controls = new FlightControls()
  readonly mixer = new ControlMixer(this.controls)
  private readonly aircraft = new StateAircraft()
  // The rendered view without shake or free look, which the mouse aims through. Set by the scene.
  private view: Camera | null = null
  private stepTick = -1
  // Put the aim back on the nose at the next command: after a reset, a respawn or a resume.
  private resync = true
  // A next-target press waiting for the next command tick. One press is one action.
  private nextTarget = false
  // The missile slot picked since the last command (keys 1–4), or null.
  private select: number | null = null
  // A missile launch pressed since the last command (K, or the right mouse button).
  private launch = false
  // A countermeasure salvo pressed since the last command (F).
  private dispense = false
  private gear = false
  private actionId = 1
  // Afterburner/airbrake/PSM switched on by a toggle-mode key press.
  private readonly latched = new Set<FlightAction>()
  // Free look: the view's turn off the chase shot from mouse motion while the key is held (radians).
  private look = { yaw: 0, pitch: 0 }
  waterLook?: (yaw: number, elevation: number) => void
  private readonly instructor = createInstructor()
  // Degrees of aim the hand has moved the mouse sideways since the instructor last flew (right positive).
  private handAside = 0
  private takeHandAside() { const moved = this.handAside; this.handAside = 0; return moved }
  private readonly limits = new Vector3()
  private mount: { aircraftId: string; gun: GunMount } | null = null
  // Screen steering: the lens the × was last read through (setLens).
  private lensFov = 0
  private width = 1280
  private height = 720

  constructor(mouse: MouseSettings = defaultMouseSettings, keyboard: KeyboardSettings = defaultKeyboardSettings) {
    this.mouse = { ...mouse }; this.keyboard = keyboard
    this.mixer.instructor = dt => this.instruct(dt)
  }

  /** The right mouse button under the mouse preset: one missile launch, like a press of the launch key. */
  pressLaunch() { this.launch = true }
  /** A key went down. Repeats keep a held key held but never flip a toggle again. */
  press(code: string, repeat = false) {
    this.held.add(code)
    const bound = repeat ? null : actionForCode(this.keyboard.bindings, code)
    if (bound?.action === 'nextTarget') this.nextTarget = true
    const slot = bound ? (missileSelectActions as readonly string[]).indexOf(bound.action) : -1
    if (slot >= 0) this.select = slot
    if (bound?.action === 'fireMissile') this.launch = true
    if (bound?.action === 'countermeasure') this.dispense = true
    if (bound?.action === 'gear') this.gear = true
    if (bound && (bound.action === 'afterburner' || bound.action === 'airbrake' || bound.action === 'psm') && this.keyboard[bound.action] === 'toggle') {
      if (this.latched.has(bound.action)) this.latched.delete(bound.action)
      else this.latched.add(bound.action)
    }
  }
  /** True while any key bound to the action is held. */
  holds(action: FlightAction) { return this.keyboard.bindings[action].some(code => code !== null && this.held.has(code)) }
  private switched(action: 'afterburner' | 'airbrake' | 'psm') { return this.keyboard[action] === 'toggle' ? this.latched.has(action) : this.holds(action) }

  /** While free look or look back is held the mouse moves the camera, not the aim, and the aim holds
   * its world direction, so the jet flies on to where it was aimed and holds that line. Let go, the
   * controls answer at once: the view easing home (`viewAway`) does not hold them, since the aim
   * reads the look-free chase view. */
  get lookingAway() { return this.holds('freeLook') || this.holds('lookBack') }
  /** Where the camera looks off the chase shot: the free look while its key is held, plus a half turn for look back.
   * Yaw > 0 turns the view left, pitch > 0 up. Once per rendered frame. */
  lookTarget() {
    const held = this.lookingAway
    if (this.lookWasHeld && !held) this.lookReleased = true
    this.lookWasHeld = held
    if (!this.holds('freeLook')) this.look = { yaw: 0, pitch: 0 }
    if (!held && this.freeScreen && !this.lookReleased && !this.resync && !this.mixer.stickMode) {
      // Pan only by the angle beyond the window. Steering still reads the unturned view.
      const focal = this.height / (2 * Math.tan(MathUtils.degToRad(this.lensFov || CAMERA.fovBase) / 2))
      const pan = (p: number, edge: number) => Math.atan(MathUtils.clamp(p, -edge, edge) / focal) - Math.atan(p / focal)
      return { yaw: pan(this.cursor.px, this.width / 2), pitch: pan(this.cursor.py, this.height / 2) }
    }
    return { yaw: wrapPi(this.look.yaw + (this.holds('lookBack') ? Math.PI : 0)), pitch: this.look.pitch }
  }

  /** The mouse aim as the HUD, the camera and the aim assist read it. `direction` is the mixer's own
   * vector: the aim assist turns it in place. `rides`: it only rides on the nose this step (PSM
   * virtual stick, RECOVERY before the hand moves), so the camera does not look after it. */
  get aim() {
    const synced = !this.resync && !!this.pose?.alive
    return { direction: this.mixer.aim.dir, share: this.mixer.aimShare, synced, rides: this.mixer.aimRides }
  }
  /** The PSM virtual stick (screen −1..1 per axis, y up), while the mouse is flying it. */
  get virtualStick() { return this.mixer.stickMode && this.mixer.stick.active ? this.mixer.stick : null }
  /** The gun trigger, held on a key or the mouse. */
  get triggerHeld() { return this.holds('fireGun') || this.mouseGun }

  /** Put the aim back on the nose at the next command. */
  resyncAim() { this.resync = true }
  /** World aim while an immortal player slides along a surface (game/playground/slide.ts): an aim
   * that points into it eases onto it. Under screen steering the × is a place on the screen, and stays. */
  slideAim(normal: { x: number; y: number; z: number }, dt: number) {
    if (this.screenAim || !this.aim.synced) return
    const dir = this.mixer.aim.dir, depth = dir.x * normal.x + dir.y * normal.y + dir.z * normal.z
    // Pointing straight in there is no way along it to ease to: the nose, on its way out, finds one.
    if (depth >= 0) return
    if (depth < -0.95) { this.resyncAim(); return }
    dir.addScaledVector(this.scratch.set(normal.x, normal.y, normal.z), -depth * (1 - Math.exp(-SLIDE_AIM_RATE * dt))).normalize()
  }
  /** The surface has taken the pointer: the aim starts on the nose. */
  engage() { this.resync = true }
  clear() {
    this.mouseGun = false; this.nextTarget = false; this.select = null; this.launch = false; this.dispense = false; this.gear = false
    this.held.clear(); this.latched.clear(); this.controls.reset(); this.stepTick = -1; this.resync = true
    this.pose = null; this.look = { yaw: 0, pitch: 0 }; this.viewAway = false; this.lookWasHeld = this.lookReleased = false; this.gunTracking = false; this.aimHeld = false; this.target = null; this.cursor.px = this.cursor.py = 0; this.cursorRay = null; this.lensFov = 0; resetInstructor(this.instructor)
    resetGunAssist(this.gunAssist); this.leadPixel = null; this.handPx = 0; this.cursorCarry.set(0, 0, 0); this.cursorFeed = 0
  }

  /** The rendered view the mouse aims through, without shake or free look (the chase shot). */
  setView(camera: Camera) { this.view = camera }
  /** The flight surface in pixels: half of it is full virtual stick travel on each axis. */
  setViewport(width: number, height: number) {
    if (!(width > 0 && height > 0)) return
    this.mixer.viewport.w = width; this.mixer.viewport.h = height
    this.width = width; this.height = height
    this.holdCursor()
  }

  /** Mouse motion (pixels): free look while its key is held, else the aim (or the PSM virtual stick). */
  move(x: number, y: number) {
    if (this.waterLook) {
      const k = CAMERA.freeLookDegPerPx * Math.PI / 180
      this.waterLook(-x * k, (this.mouse.invertPitch ? -y : y) * k)
      return
    }
    if (this.holds('freeLook') || this.holds('lookBack')) {
      if (!this.holds('freeLook')) return
      const k = CAMERA.freeLookDegPerPx * Math.PI / 180, most = CAMERA.freeLookMaxPitchDeg * Math.PI / 180
      this.look.yaw = wrapPi(this.look.yaw - x * k)
      this.look.pitch = MathUtils.clamp(this.look.pitch - (this.mouse.invertPitch ? -y : y) * k, -most, most)
      return
    }
    if (this.resync || !this.view || !this.pose?.alive || (!x && !y)) return
    this.mixer.setStickMode(this.switched('psm'))
    if (!this.mixer.stickMode && !this.holds('pitchUp') && !this.holds('pitchDown') && !this.holds('yawLeft') && !this.holds('yawRight')) {
      this.mixer.takeAim()
    }
    this.mixer.aim.level = this.cursorAim.level = this.levelView
    // Prototype assist: the hand's motion is measured, and scaled down near the lead (friction).
    if (this.protoAssist && !this.mixer.stickMode) {
      this.handPx += Math.hypot(x, y) * this.mouse.sensitivity
      const share = handShare(this.gunAssist, this.mouse.aimAssist)
      x *= share; y *= share
    }
    const k = this.mouse.sensitivity
    // Sideways motion only: a move up or down with a few stray pixels across is not a move against the bank.
    if (Math.abs(x) > 2 * Math.abs(y)) this.handAside += x * k * MOUSE.sensitivityDegPerPx
    if (this.screenAim && !this.mixer.stickMode) {
      // The gun lock has the ×: the hand turns the direction it rides, as under world aim.
      if (this.aimHeld) { this.cursorAim.rotate(x * k, (this.mouse.invertPitch ? -y : y) * k, this.view); this.mixer.handMoved(); return }
      this.cursor.px += x * k; this.cursor.py += (this.mouse.invertPitch ? -y : y) * k
      this.holdCursor()
      if (x || y) { this.mixer.aim.idle = 0; this.mixer.handMoved() }
      return
    }
    this.mixer.mouseMove(x * k, (this.mouse.invertPitch ? -y : y) * k, this.view)
  }

  /*
  Screen steering, once per rendered frame after the view is set: the look key was just let go.
  The × is put where the held aim shows through the look-free `camera`, so the jet carries on along
  the line it was flying and the hand takes over from there, with no jump to the old ×.
  */
  resumeCursor(camera: PerspectiveCamera) {
    if (!this.lookReleased) return
    this.lookReleased = false
    if (!this.screenAim || this.aimHeld || this.resync || this.mixer.stickMode || !this.pose?.alive) return
    this.cursorAim.dir.copy(this.mixer.aim.dir)
    this.placeCursor(camera)
  }
  private lookWasHeld = false
  private lookReleased = false

  /** Screen steering is chosen (Settings › Controls › Mouse steering). */
  get screenAim() { return this.mouse.aimMode === 'screen' }
  private get freeScreen() { return this.screenAim && this.mouse.aimLimit === 'free' && this.mixer.mode === 'mouse' }
  // A small amount of extra travel in free range keeps an edge turn easy to unwind.
  private holdCursor() {
    const reach = this.freeScreen ? CAMERA.orbit.screenTravel : 1
    this.cursor.px = MathUtils.clamp(this.cursor.px, -reach * this.width / 2, reach * this.width / 2)
    this.cursor.py = MathUtils.clamp(this.cursor.py, -reach * this.height / 2, reach * this.height / 2)
  }
  /** Project the steering direction through the actual lens while the orbit catches up. */
  drawnCursor(steer: Camera, lens: Camera) {
    const w = this.width / 2, h = this.height / 2
    const { px, py } = this.cursor
    if (steer === lens && Math.abs(px) <= w && Math.abs(py) <= h) return this.cursor
    const at = this.scratch.set(px / w, -py / h, 0.5).unproject(steer).sub(steer.position)
      .normalize().multiplyScalar(1000).add(lens.position).project(lens)
    if (at.z > 1 || !Number.isFinite(at.x + at.y)) return { px: MathUtils.clamp(px, -w, w), py: MathUtils.clamp(py, -h, h) }
    return { px: MathUtils.clamp(at.x, -1, 1) * w, py: -MathUtils.clamp(at.y, -1, 1) * h }
  }
  /*
  Screen steering, once per rendered frame. The × is a direction through the lens, so when the
  field of view changes (speed, burner, the gun zoom) it is moved to keep its angle: a zoom
  while firing must not swing the aim off the target under it.
  */
  setLens(fovDeg: number) {
    if (!this.screenAim || !(fovDeg > 0)) return
    const previous = this.lensFov
    this.lensFov = fovDeg
    if (!(previous > 0) || previous === fovDeg) return
    const scale = Math.tan(previous * Math.PI / 360) / Math.tan(fovDeg * Math.PI / 360)
    this.cursor.px *= scale; this.cursor.py *= scale
    this.holdCursor()
  }
  /** Screen steering: the world direction under the × through `camera` (world matrix current), into `cursorAim`. */
  readCursor(camera: Camera) {
    const dir = this.cursorAim.dir, eye = this.scratch.setFromMatrixPosition(camera.matrixWorld)
    dir.set(this.cursor.px / (this.width / 2), -this.cursor.py / (this.height / 2), 0.5).unproject(camera).sub(eye).normalize()
  }
  /** Screen steering: puts the × where `cursorAim` shows through `camera`. Left alone when that is behind the lens. */
  placeCursor(camera: PerspectiveCamera) {
    const at = this.scratch.setFromMatrixPosition(camera.matrixWorld).addScaledVector(this.cursorAim.dir, 1000).project(camera)
    if (at.z > 1 || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return
    this.cursor.px = at.x * this.width / 2; this.cursor.py = -at.y * this.height / 2
    this.holdCursor()
  }
  /*
  Prototype assist under screen steering, once per rendered frame, after the hand's motion and
  before the cursor ray is taken, through the camera the hand saw (world matrix current). The ×
  is moved in pixels: carried by the lead's own motion as it shows on this frame's picture (not
  by the camera's turn, which a × fixed on the window already follows), and pulled toward the
  lead's marker while the trigger is held.
  */
  assistCursor(camera: PerspectiveCamera, dt: number) {
    const pose = this.pose, target = this.target?.alive && !this.lookingAway ? this.target : null
    if (!this.protoAssist || !this.screenAim || this.mixer.stickMode || this.resync || !pose?.alive || !(dt > 0)) { this.cursorFeed = 0; this.cursorCarry.set(0, 0, 0); this.handPx = 0; return }
    const handDeg = this.handPx * (this.lensFov > 0 ? this.lensFov : 60) / this.height
    this.handPx = 0
    this.readCursor(camera)
    const eye = this.scratch.setFromMatrixPosition(camera.matrixWorld).clone()
    const result = stepGunAssist(this.gunAssist, { level: this.mouse.aimAssist, shooter: pose, target, mount: this.gunOf(pose.aircraftId), frame: 'eye', eye,
      aim: this.cursorAim.dir, dt, firing: this.triggerHeld, handDegPerSecond: handDeg / dt, maxRate: this.aircraft.rateLimits(this.limits).x })
    this.cursorFeed = result.weight; this.cursorCarry.copy(result.carry)
    const last = this.leadPixel
    this.leadPixel = null
    if (!result.lead) return
    const pixel = (dir: Vector3) => {
      const at = eye.clone().addScaledVector(dir, 1000).project(camera)
      return at.z > 1 || !Number.isFinite(at.x) ? null : { px: at.x * this.width / 2, py: -at.y * this.height / 2 }
    }
    const lead = pixel(result.lead)
    this.leadPixel = lead
    if (result.weight <= 0 || !lead) return
    // Carried by the lead's motion on the window since the last frame (its own and the camera's turn
    // together: a × fixed on the window has to make up both), at the carry's share, within the jet's rate.
    if (last) {
      const share = this.mouse.aimAssist === 'off' ? 0 : gunAssistTuning.levels[this.mouse.aimAssist].carry * result.weight
      let dx = (lead.px - last.px) * share, dy = (lead.py - last.py) * share
      const most = this.aircraft.rateLimits(this.limits).x * MathUtils.RAD2DEG * dt * this.height / (this.lensFov > 0 ? this.lensFov : 60)
      const length = Math.hypot(dx, dy)
      if (length > most) { dx *= most / length; dy *= most / length }
      this.cursor.px += dx; this.cursor.py += dy
    }
    if (result.pull > 0) { this.cursor.px += (lead.px - this.cursor.px) * result.pull; this.cursor.py += (lead.py - this.cursor.py) * result.pull }
    this.holdCursor()
  }

  /*
  Screen steering, once per rendered frame, after the camera is placed: after a re-sync (the
  pointer taken, a respawn) the × starts on the gun reticle as `camera` draws it. The reticle is
  not in the middle of the window (the chase camera sits above the jet, so the reticle shows a few
  pixels under the middle), and a × left in the middle was a standing error: hands off, the jet
  pitched up at over 2° a second.
  */
  settleCursor(camera: Camera) {
    const pose = this.pose
    if (!this.homing || !this.screenAim || !pose?.alive) return
    this.homing = false
    const { reticle } = drawnReticle(pose, this.gunOf(pose.aircraftId), this.target?.alive ? this.target : null)
    const at = this.scratch.set(reticle.x, reticle.y, reticle.z).project(camera)
    if (at.z > 1 || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return
    this.cursor.px = at.x * this.width / 2; this.cursor.py = -at.y * this.height / 2
    this.holdCursor()
  }
  /*
  Screen steering: the place on the window the jet is steered to, for the scene's `cursorRay`. It is
  the ×, with its offset from the gun reticle read along the horizon where the view leans with the
  bank (`levelView`): a × held straight to the side of the reticle is a level turn, not a spiral
  down the leaning picture. On the reticle the two are the same place, so the reticle still ends
  under the ×. The gun lock reads the × itself (readCursor).
  */
  steerPoint(camera: Camera) {
    const pose = this.pose
    if (!this.levelView || !pose?.alive) return this.cursor
    const { reticle } = drawnReticle(pose, this.gunOf(pose.aircraftId), this.target?.alive && !this.lookingAway ? this.target : null)
    const at = this.scratch.set(reticle.x, reticle.y, reticle.z).project(camera)
    if (at.z > 1 || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return this.cursor
    this.steer.px = at.x * this.width / 2; this.steer.py = -at.y * this.height / 2
    return levelOffset(camera, this.cursor.px, this.cursor.py, this.steer, this.steer)
  }
  private readonly steer = { px: 0, py: 0 }
  // Screen steering: the × waits to be put on the reticle (settleCursor).
  private homing = true
  private readonly scratch = new Vector3()
  private gunOf(aircraftId: string) {
    if (this.mount?.aircraftId !== aircraftId) this.mount = { aircraftId, gun: gunMountOf(aircraftId) }
    return this.mount.gun
  }
  // The mixer's aim controller (ControlMixer.instructor): the instructor on the last pose.
  private instruct(dt: number) {
    const pose = this.pose
    if (!pose) return NEUTRAL
    const lim = this.aircraft.rateLimits(this.limits)
    // Prototype assist: the instructor flies the aim turned ahead along the carry by its own lag.
    let aim = this.mixer.aim.dir
    const turn = this.carryNow.length() * gunAssistTuning.aheadSeconds
    if (turn > 1e-9) aim = this.ahead.copy(aim).applyAxisAngle(this.scratch.copy(this.carryNow).normalize(), turn)
    // Gear down on the approach the flight path, not the nose, goes onto the aim (landing.ts).
    aim = approachAim(pose, aim, this.approach)
    return instruct(this.instructor, aim, pose, { pitch: lim.x, yaw: lim.y, roll: lim.z }, dt, this.controls.rollAxis.active, this.takeHandAside())
  }

  command(tick: number, entityId: string, preset: InputPreset) {
    const c = neutralCommand(tick, entityId)
    const has = (action: FlightAction) => this.holds(action)
    const psm = this.switched('psm')
    if (tick !== this.stepTick) {
      // A tick that goes backwards is a runtime reset: start again from neutral.
      if (tick < this.stepTick) { this.controls.reset(); this.resync = true }
      const ticks = this.stepTick < 0 || tick < this.stepTick ? 1 : tick - this.stepTick
      this.stepTick = tick
      this.step(ticks * WORLD_STEP, preset, psm, has)
    }
    const stick = this.gunTracking && preset === 'mouse' ? this.controls : this.mixer
    c.pitch = stick.pitch; c.roll = stick.roll; c.yaw = stick.yaw
    c.speedAdjust = this.controls.thrust
    c.airbrake = this.switched('airbrake')
    c.afterburner = this.switched('afterburner')
    c.psm = psm
    c.gunHeld = has('fireGun') || (preset === 'mouse' && this.mouseGun)
    if (this.nextTarget) { this.nextTarget = false; c.actions.push({ id: this.actionId++, type: 'next-target' }) }
    if (this.select !== null) { c.actions.push({ id: this.actionId++, type: 'select-secondary', slot: this.select }); this.select = null }
    if (this.launch) { this.launch = false; c.actions.push({ id: this.actionId++, type: 'fire-missile' }) }
    if (this.dispense) { this.dispense = false; c.actions.push({ id: this.actionId++, type: 'countermeasure' }) }
    if (this.gear) { this.gear = false; c.actions.push({ id: this.actionId++, type: 'gear' }) }
    this.lastCommand = c
    return c
  }

  /*
  One command tick of the example's per-step input (Game.simulate: controls.update, then
  mixer.step). The FCS itself is part of the arcade flight core and steps after the command.
  */
  private step(dt: number, preset: InputPreset, psm: boolean, has: (action: FlightAction) => boolean) {
    const keys: ControlKeys = {
      pitchUp: has('pitchUp'), pitchDown: has('pitchDown'),
      rollLeft: has('rollLeft'), rollRight: has('rollRight'),
      yawLeft: has('yawLeft'), yawRight: has('yawRight'),
      throttleUp: has('speedUp'), throttleDown: has('speedDown'),
      airbrake: this.switched('airbrake'), afterburner: this.switched('afterburner'), psm,
    }
    this.controls.update(keys, dt)
    const mixer = this.mixer
    if (mixer.mode !== preset) { mixer.mode = preset; this.resync = true }
    mixer.aimLimit = this.mouse.aimLimit
    const pose = this.pose
    // A wreck has no nose to aim: the controls pass through until the respawn re-syncs the aim.
    if (!pose?.alive) { mixer.mode = 'keyboard'; mixer.step(this.aircraft, dt); mixer.mode = preset; this.resync = true; return }
    this.aircraft.read(pose, this.core?.profile)
    if (this.resync) { mixer.reset(this.aircraft); this.resync = false; this.cursor.px = this.cursor.py = 0; this.homing = true; this.cursorRay = null; resetInstructor(this.instructor) }
    // The arcade core runs the example's FCS: the mixer reads its mode and w as the example's did
    // (the last step's). The other cores have none, so the PSM key stands in, at full weight.
    const fcs = pose.arcadeFlight?.fcs
    const aim = mixer.aim.dir
    if (keys.pitchUp || keys.pitchDown || keys.yawLeft || keys.yawRight) mixer.takeKeys()
    const flying = preset === 'mouse', steered = flying && this.screenAim
    const target = flying && this.target?.alive && !this.lookingAway ? this.target : null
    const mount = this.gunOf(pose.aircraftId)
    // Screen steering: the aim is read off the × afresh, or off the direction the gun lock holds it on.
    // Not while looking away: the jet holds its course.
    if (steered && !this.lookingAway && !mixer.stickMode) {
      if (this.aimHeld) aim.copy(this.cursorAim.dir)
      else if (this.cursorRay) {
        aimAtRay(aim, pose, this.cursorRay, mount, target)
        // The rest is for a hand off the mouse; while the prototype assist holds the × on a lead it would pull the nose off it.
        if (!(this.protoAssist && this.cursorFeed > 0)) restOnNose(aim, pose)
      }
    }
    // The aim's own turn, for the instructor's feed-forward: the hand's (and the gun lock's) under
    // world aim; under screen steering the lead's while the × is on it. A key flying the nose is no turn.
    const proto = flying && this.protoAssist
    // Prototype assist under world aim: the aim is carried and pulled here, before it is measured,
    // so the instructor reads the carry as the aim's own turn and feeds it forward.
    if (proto && !steered && !mixer.stickMode) {
      const handDeg = this.handPx * MOUSE.sensitivityDegPerPx
      this.handPx = 0
      const result = stepGunAssist(this.gunAssist, { level: this.mouse.aimAssist, shooter: pose, target, mount, frame: 'nose', aim, dt,
        firing: this.triggerHeld, handDegPerSecond: handDeg / dt, maxRate: this.aircraft.rateLimits(this.limits).x })
      applyGunAssist(aim, result, dt)
      this.carryNow.copy(result.carry)
    }
    if (!proto || mixer.stickMode) this.carryNow.set(0, 0, 0)
    else if (steered) this.carryNow.copy(this.cursorCarry)
    measureAim(this.instructor, aim, dt, steered && !this.aimHeld || mixer.keysSteering)
    if (proto) {
      // No lead tracking, no close-in follow, no gain boost and no banking for it: the instructor flies
      // the aim in its direct range. Under screen steering the × the assist carries is fed forward at
      // the carry's own rate (the aim read off the × has no turn of its own).
      this.instructor.tracking = 0; this.instructor.following = 0
      if (steered) this.instructor.rate.copy(this.cursorCarry)
    } else {
      if (steered && !this.aimHeld && this.mouse.leadTracking) {
        trackLead(this.instructor, aim, pose, target, mount, dt)
        // The lead's turn is fed forward only where the rounds reach, fading out with the other aids'
        // range (assistRange). Past it the raw lead swings on the target's acceleration and rolled the
        // jet from side to side in a head-on pass from 4 km (2026-11-29).
        if (target) {
          const solution = solveGun(pose, mount, target)
          const gate = solution?.reachable ? rangeShare(solution.range) : 0
          this.instructor.tracking *= gate; this.instructor.rate.multiplyScalar(gate)
        }
      } else this.instructor.tracking = 0
      if (this.mouse.closeFollow) followTarget(this.instructor, aim, pose, target, mount, dt)
      else this.instructor.following = 0
    }
    // Under a level camera the PSM virtual stick goes by the screen; Aircraft lock rolls with the jet.
    mixer.stickView = this.levelView ? this.view : null
    mixer.step(this.aircraft, dt, fcs ? { mode: fcs.mode, wHigh: fcs.wHigh, sigma: pose.arcadeFlight!.model.air.sigma } : { mode: psm ? 'PSM' : 'NORMAL', wHigh: 1 })
    // After the mixer's syncs and limits, which follow the jet and are not the aim's own turn.
    settleAim(this.instructor, aim)
  }
}
