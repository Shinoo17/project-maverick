import { MathUtils, Vector3, type Camera } from 'three';
import { DEG2RAD, MOUSE, type FcsMode } from './config';
import { AimController } from './AimController';
import type { ControlAircraft } from './controlAircraft';
import type { ControlState, FlightControls } from './ControlAxes';
import { leveled } from './levelView';
import { MouseAim, type AimView } from './MouseAim';

export type InputMode = 'mouse' | 'keyboard';
export type AimLimit = typeof MOUSE.aimLimit;

/**
 * The `ControlState` the aircraft actually flies: keyboard axes and the aim
 * controller arbitrated per axis.
 *
 *   - Held keys always win. During decay a fresh mouse move can take over.
 *   - Once it is released the aim controller takes it back over
 *     `MOUSE.handbackTime`, so nothing snaps.
 *   - Roll input keeps the aim where it is (a barrel roll ends on the same
 *     heading). Pitch / yaw input drags the aim along with the nose until that
 *     body rate has settled, so the nose never springs back afterwards.
 *   - Roll the controller adds on its own (bank-and-yank) is unwound once the
 *     mouse rests; roll from A / D or from a pure pitch loop is left alone
 *     (see `MOUSE.rollOut`).
 *   - PSM (docs/PSM_SPEC.md §9): with the PSM key held, moving the mouse
 *     turns it into a virtual stick: the cursor's place on the whole screen
 *     rectangle is the stick (centre = 0, edges = full), up / down a pitch
 *     and left / right a yaw rate command, like the keys. The cursor starts
 *     where the aim reticle was, so nothing jumps, and stays where it is put:
 *     flick up and back to centre is a Cobra that holds, hold it up and the
 *     nose keeps going round, pull it down to come back to the flight path.
 *     Until the mouse moves the aim controller keeps flying, in its direct
 *     regime (`psmWeight`, faded in with w so it does nothing where the key
 *     does nothing), so the PSM key alone changes nothing. In RECOVERY the
 *     aim follows the nose and the FCS flies; the mouse takes over again
 *     `RECOVERY_HANDBACK_TIME` after. Roll-out stops counting in PSM /
 *     RECOVERY and starts from zero back in NORMAL.
 *
 * In keyboard mode it is a pass-through of `FlightControls`.
 */
export class ControlMixer implements ControlState {
  readonly aim = new MouseAim();
  readonly autopilot = new AimController();
  /**
   * This project's (not in the example): when set, it flies the aim in place of `autopilot`
   * outside the PSM direct regime (game/control/Instructor.ts, set by FlightInput). Called once
   * per step with `dt`; returns pitch, roll and yaw, −1..1.
   */
  instructor: ((dt: number) => { pitch: number; roll: number; yaw: number }) | null = null;
  mode: InputMode = 'mouse';
  /** `limited` keeps the aim within `MOUSE.coneDeg` of the nose; `free` lets it go anywhere. */
  aimLimit: AimLimit = MOUSE.aimLimit;
  /** 0..1, how far the aim controller is in its PSM direct regime. */
  psmWeight = 0;
  /** 0..1, share of the stick the aim controller has (0 in RECOVERY). */
  aimShare = 1;
  /**
   * PSM virtual stick: cursor position on the screen, -1..1 per axis from
   * centre to edge (x right = nose right, y up = nose up). `active` once the
   * mouse has moved it during this press of the PSM key.
   */
  readonly stick = { x: 0, y: 0, active: false };
  /** Viewport size (px): half of it is full stick travel on each axis. */
  readonly viewport = { w: 1280, h: 720 };
  /** The PSM key is held, so mouse movement drives `stick` instead of the aim. */
  stickMode = false;
  /**
   * This project's (not in the example): the view the hand sees, set by FlightInput while the
   * camera keeps a level horizon (Aim lock, Horizon lock); null in Aircraft lock, which rolls with
   * the jet. With it the virtual stick is read along the screen, not along the body: hand up is
   * nose up on screen whatever the bank. The example flew it in body axes, 37° off the hand at
   * 45° of bank and 78° at 90° (measured 2026-12-23).
   */
  stickView: Camera | null = null;
  /** The jet's bank as the hand sees it (rad, right wing down positive): what the stick is turned by. */
  stickBank = 0;
  /**
   * This project's (not in the example): the hand has moved the aim since RECOVERY began, so the
   * aim stops riding on the nose and the hand-back flies to where the player points. The example
   * synced the aim to the nose all through RECOVERY and threw the hand's motion away.
   */
  private handInRecovery = false;
  /**
   * The aim rides on the nose during a manual PSM pull or recovery before the hand moves.
   */
  aimRides = false;

  pitch = 0;
  roll = 0;
  yaw = 0;

  /** Manual share per axis, 1 = keyboard only. */
  private readonly manualShare = { pitch: 1, roll: 1, yaw: 1 };
  private pitchSync = false;
  private yawSync = false;
  private takingAim = false;
  /** `autoRoll`: body roll (rad) the controller has made since the last manual roll. */
  private readonly rollOut = { weight: 0, autoRoll: 0 };
  /** Roll-out was paused by PSM / RECOVERY; reset it on the way back to NORMAL. */
  private rollOutHeld = false;
  private readonly manual: FlightControls;
  private readonly _nose = new Vector3();
  private readonly _p = new Vector3();
  private readonly _right = new Vector3();
  private readonly _up = new Vector3();
  private readonly _lim = new Vector3();

  constructor(manual: FlightControls) {
    this.manual = manual;
  }

  get thrust() {
    return this.manual.thrust;
  }
  get afterburner() {
    return this.manual.afterburner;
  }
  get airbrake() {
    return this.manual.airbrake;
  }
  get psm() {
    return this.manual.psm;
  }

  /** Pointer events can arrive between key-up and the next simulation step. */
  setStickMode(active: boolean): void {
    this.stickMode = active;
    if (!active) this.resetStick();
  }

  /** Keep the new point immediately, but fade the remaining manual command. */
  takeAim(): void {
    if (this.pitchSync || this.yawSync) this.takingAim = true;
  }

  get keysSteering(): boolean {
    return !this.takingAim && (this.manual.pitchAxis.active || this.manual.yawAxis.active);
  }

  /**
   * Mouse movement (px): the virtual stick while the PSM key is held, the aim
   * otherwise. `camera` is the view without shake (`ChaseCamera.steady`), so
   * shake never reaches the controls.
   */
  mouseMove(dx: number, dy: number, camera: AimView): void {
    if (!this.stickMode) {
      this.aim.rotate(dx, dy, camera);
      this.handMoved();
      return;
    }
    const st = this.stick;
    if (!st.active) this.anchorStick(camera);
    // Banked, a sideways hand is the pull (up to a full one at 90°), so it takes the travel of an upward one.
    const pull = Math.sin(this.stickBank) ** 2;
    const across = MathUtils.lerp(this.viewport.w, Math.min(this.viewport.w, this.viewport.h), pull);
    st.x = MathUtils.clamp(st.x + dx / (across / 2), -1, 1);
    st.y = MathUtils.clamp(st.y + (MOUSE.invertY ? dy : -dy) / (this.viewport.h / 2), -1, 1);
    st.active = true;
  }

  /** The hand moved the aim (world aim here, or the screen steering ×): in RECOVERY the aim stops riding on the nose. */
  handMoved(): void {
    if (!this.stickMode) this.handInRecovery = true;
  }

  /**
   * Start the virtual stick cursor where the aim reticle is on screen (centre
   * if the aim is behind the camera), so taking the stick does not jump.
   */
  anchorStick(camera: Camera): void {
    // Behind = not in front of the view axis (camera looks down its -Z).
    const behind = this._p.copy(this.aim.dir).transformDirection(camera.matrixWorldInverse).z >= 0;
    const p = this._p.copy(camera.position).add(this.aim.dir).project(camera);
    this.stick.x = behind ? 0 : MathUtils.clamp(p.x, -1, 1);
    this.stick.y = behind ? 0 : MathUtils.clamp(p.y, -1, 1);
  }

  /**
   * Call once per fixed step, after the keyboard axes have been updated.
   * `fcs` is the FCS mode (and w on the high-speed side) from the last step, and σ (rad), the
   * nose off the flight path.
   */
  step(fm: ControlAircraft, dt: number, fcs: { mode: FcsMode; wHigh: number; sigma?: number } = NORMAL_FCS): void {
    const m = this.manual;
    const nose = fm.forward(this._nose);
    const recovering = fcs.mode === 'RECOVERY';
    const psmTarget = fcs.mode === 'ARMED' || fcs.mode === 'PSM' ? fcs.wHigh : 0;
    this.psmWeight = approach(this.psmWeight, psmTarget, dt / PSM_BLEND_TIME);
    this.aimShare = recovering ? 0 : approach(this.aimShare, 1, dt / RECOVERY_HANDBACK_TIME);
    // Only motion made in this RECOVERY counts: a move before it (or in the stick) is not a new aim.
    // The FCS still reports PSM on the release tick, before it enters recovery.
    if (!recovering && (m.psm || fcs.mode === 'NORMAL')) this.handInRecovery = false;
    this.setStickMode(this.mode === 'mouse' && m.psm);

    if (this.mode === 'keyboard') {
      this.aimRides = false;
      this.aim.syncTo(nose);
      this.autopilot.reset();
      this.manualShare.pitch = this.manualShare.roll = this.manualShare.yaw = 1;
      this.pitch = m.pitch;
      this.roll = m.roll;
      this.yaw = m.yaw;
      return;
    }

    const banking = this.readBank(fm, fcs.sigma ?? 0, dt);
    const settle = MOUSE.syncRateDeg * DEG2RAD;
    this.pitchSync = !this.takingAim && (m.pitchAxis.active || (this.pitchSync && Math.abs(fm.rates.x) > settle));
    this.yawSync = !this.takingAim && (m.yawAxis.active || (this.yawSync && Math.abs(fm.rates.y) > settle));
    this.aim.idle += dt;
    // RECOVERY and the virtual stick: the aim rides on the nose, so it does
    // not fight the FCS and is where the nose is when the mouse aims again.
    // In RECOVERY only until the hand moves it (this project's): from then on it is the player's.
    const riding = recovering && !this.handInRecovery;
    this.aimRides = riding || this.stick.active || ((this.pitchSync || this.yawSync) && fcs.mode !== 'NORMAL');
    if (this.pitchSync || this.yawSync || riding || this.stick.active) this.aim.syncTo(nose);
    if (this.aimLimit === 'limited') this.aim.clampToCone(nose);

    // Roll made by hand is the player's; only the controller's own roll is unwound.
    const ro = this.rollOut;
    const R = MOUSE.rollOut;
    if (fcs.mode === 'PSM' || recovering) {
      this.rollOutHeld = true;
      ro.weight = 0;
    } else {
      if (fcs.mode === 'NORMAL' && this.rollOutHeld) {
        this.rollOutHeld = false;
        ro.autoRoll = 0;
      }
      ro.autoRoll = m.rollAxis.active ? 0 : wrapPi(ro.autoRoll + fm.rates.z * dt);
      ro.weight =
        R.enabled && !m.rollAxis.active ? MathUtils.smoothstep(this.aim.idle, R.idleTime, R.idleTime + 0.3) : 0;
    }

    const ap = this.autopilot;
    ap.update(fm, this.aim.dir, ro, this.psmWeight);
    let apPitch = ap.pitch;
    let apRoll = ap.roll;
    let apYaw = ap.yaw;
    if (this.instructor) {
      // The example's controller keeps its PSM direct regime; the instructor has everything else.
      const flown = this.instructor(dt);
      const w = this.psmWeight;
      apPitch = flown.pitch + (apPitch - flown.pitch) * w;
      apRoll = flown.roll + (apRoll - flown.roll) * w;
      apYaw = flown.yaw + (apYaw - flown.yaw) * w;
    }
    if (this.stick.active) {
      // Virtual stick: dead zone at centre, then a curve for fine control near it.
      const x = shapeStick(this.stick.x);
      const y = shapeStick(this.stick.y);
      // From the screen's axes to the body's: at 90° of right bank a hand to the right is a pull.
      const c = Math.cos(this.stickBank);
      const s = Math.sin(this.stickBank);
      apPitch = MathUtils.clamp(y * c + x * s, -1, 1);
      apYaw = MathUtils.clamp(x * c - y * s, -1, 1);
      // Banked, the part of the hand across the wings would be left to the rudder, which is slow
      // (F-22 ~15°/s against ~130°/s of pitch): the canopy is rolled toward the hand as well, the
      // more so the weaker the yaw. Near wings level there is none, so a flat pedal turn stays flat.
      const lim = fm.rateLimits(this._lim);
      const weakYaw = lim.x > 1e-6 ? MathUtils.clamp(1 - lim.y / lim.x, 0, 1) : 0;
      const S = MOUSE.psmStick;
      const banked = MathUtils.smoothstep(Math.abs(s), Math.sin(S.rollFromDeg[0] * DEG2RAD), Math.sin(S.rollFromDeg[1] * DEG2RAD));
      // Less the roll already on, so the canopy stops at the hand instead of swinging past it.
      const rolling = lim.z > 1e-6 ? fm.rates.z / lim.z : 0;
      apRoll = MathUtils.clamp((S.rollAssist * apYaw - S.rollDamping * rolling) * banked * weakYaw * banking, -1, 1);
      // The pull waits for that roll, or the quick pitch is spent along the old canopy line first.
      const hand = Math.hypot(x, y);
      if (hand > 1e-6) apPitch *= MathUtils.lerp(1, Math.pow(Math.min(1, Math.abs(y * c + x * s) / hand), MOUSE.psmStick.pullGate), Math.abs(s) * weakYaw * banking);
    }

    const fade = dt / MOUSE.handbackTime;
    const noseFade = this.takingAim ? dt / MOUSE.mouseTakeoverTime : fade;
    const s = this.manualShare;
    s.pitch = this.pitchSync && m.pitchAxis.active ? 1 : Math.max(0, s.pitch - noseFade);
    s.roll = m.rollAxis.active ? 1 : Math.max(0, s.roll - fade);
    s.yaw = this.yawSync && m.yawAxis.active ? 1 : Math.max(0, s.yaw - noseFade);
    const a = this.aimShare;
    this.pitch = s.pitch * m.pitch + (1 - s.pitch) * a * apPitch;
    this.roll = s.roll * m.roll + (1 - s.roll) * a * apRoll;
    this.yaw = s.yaw * m.yaw + (1 - s.yaw) * a * apYaw;
  }

  /**
   * Follows the jet's bank as the hand sees it (`stickBank`) and returns how far it is being read,
   * 1..0. Read off the wing line, which a pitch-up leaves where it is, so a Cobra or a Kulbit does
   * not turn the stick round. With the nose well off the flight path a roll no longer shows as a
   * bank (standing on its tail the jet spins in place), so there the last bank is kept.
   */
  private readBank(fm: ControlAircraft, sigma: number, dt: number): number {
    if (!this.stickView) {
      this.stickBank = 0;
      return 0;
    }
    leveled(this.stickView, this._right, this._up);
    // Body right is -X.
    const wing = this._p.set(-1, 0, 0).applyQuaternion(fm.quaternion);
    const x = wing.dot(this._right);
    const y = wing.dot(this._up);
    const S = MOUSE.psmStick;
    // Outside the stick there is nothing to jump: take the bank as it is.
    const read = this.stick.active ? 1 - MathUtils.smoothstep(sigma / DEG2RAD, S.bankFadeDeg[0], S.bankFadeDeg[1]) : 1;
    // Wing line along the view: no bank to see.
    if (Math.hypot(x, y) < 0.3) return 0;
    const k = this.stick.active ? 1 - Math.exp(-S.bankRate * read * dt) : 1;
    this.stickBank = wrapPi(this.stickBank + wrapPi(Math.atan2(-y, x) - this.stickBank) * k);
    return read;
  }

  takeKeys(): void {
    this.takingAim = false;
  }

  private resetStick(): void {
    this.stick.x = this.stick.y = 0;
    this.stick.active = false;
  }

  /** Aim on the nose, no pending hand-back. Call on spawn and on mode switches. */
  reset(fm: ControlAircraft): void {
    this.aim.syncTo(fm.forward(this._nose));
    this.autopilot.reset();
    this.manualShare.pitch = this.manualShare.roll = this.manualShare.yaw = this.mode === 'keyboard' ? 1 : 0;
    this.pitchSync = this.yawSync = false;
    this.takingAim = false;
    this.rollOut.weight = 0;
    this.rollOut.autoRoll = 0;
    this.rollOutHeld = false;
    this.psmWeight = 0;
    this.aimShare = 1;
    this.stickMode = false;
    this.stickBank = 0;
    this.handInRecovery = false;
    this.aimRides = false;
    this.resetStick();
    this.pitch = this.roll = this.yaw = 0;
  }
}

const NORMAL_FCS = { mode: 'NORMAL' as FcsMode, wHigh: 0 };
/** Seconds for the aim controller to blend into / out of its PSM direct regime. */
const PSM_BLEND_TIME = 0.25;
/**
 * Seconds for the mouse to take back over after RECOVERY. The example's was 0.4
 * (`PSM.recovery.handbackTime`); this project's is shorter, so control is back at once after a
 * turnaround (2026-11-29).
 */
const RECOVERY_HANDBACK_TIME = 0.15;

/** One virtual stick axis (-1..1) through the dead zone and response curve. */
function shapeStick(v: number): number {
  const S = MOUSE.psmStick;
  const a = Math.abs(v);
  if (a <= S.deadzone) return 0;
  return Math.sign(v) * Math.pow(Math.min((a - S.deadzone) / (1 - S.deadzone), 1), S.curve);
}

function approach(v: number, target: number, step: number) {
  return v < target ? Math.min(v + step, target) : Math.max(v - step, target);
}

function wrapPi(a: number): number {
  return a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
}
