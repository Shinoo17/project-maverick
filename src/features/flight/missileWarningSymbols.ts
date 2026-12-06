/*
Incoming missile warning on the HUD glass (user request 6 Dec 2026), drawn by hudPainter from the
warning gear's picture (rwrFrame.ts):

- One red chevron per missile on a ring around the middle of the frame, pointing the way the
  missile is, as the flight camera sees it: right of the view on the right, behind the camera
  toward the bottom. Missile level only: a launch on datalink (the launcher's radar) gets none.
- MISSILE under the ring, blinking, while a missile is shown this tick.

Direction only, never range (user decision 25 Oct 2026, kept 6 Dec 2026): the chevrons do not grow,
move in or blink faster as a missile closes. A symbol the gear stopped showing fades with its RWR
mark (HOLD) on the direction it was last seen.

Blinks run on simulation seconds, so pause freezes them. Strokes and fills only; nothing
allocated per frame.
*/
import { Quaternion, Vector3, type Camera } from 'three'
import type { RwrDisplay } from '../../render/rwrFrame'
import type { Pen } from './gunnerySymbols'

export interface MissileWarning {
  display: RwrDisplay
  /** Simulation seconds, for the blinks. */
  seconds: number
}

/** Ring radius as a share of the glass's half-size, kept within these pixels. */
const RING = { share: 0.3, min: 100, max: 150 } as const
/** Chevron: tip-to-back length and half-width, in pixels. */
const CHEVRON = { length: 16, half: 11 } as const
/** Blinks per second: the chevrons pulse, the word flashes on and off (the RWR scope's 4 Hz). */
const BLINK_HZ = 4

const view = new Vector3(), cameraTurn = new Quaternion()

export function drawMissileWarning(pen: Pen, warning: MissileWarning, camera: Camera, cx: number, cy: number, half: number) {
  const { ctx } = pen
  const { display, seconds } = warning
  const red = pen.locked
  const r = Math.min(RING.max, Math.max(RING.min, half * RING.share))
  const on = Math.floor(seconds * BLINK_HZ * 2) % 2 === 0
  camera.getWorldQuaternion(cameraTurn).invert()
  let any = false
  for (const mark of display.marks) {
    if (mark.level !== 'missile') continue
    any = true
    // The way to the missile in the camera's view: x right, y up, z out of the screen (behind).
    view.set(mark.direction.x, mark.direction.y, mark.direction.z).applyQuaternion(cameraTurn)
    const sx = view.x, sy = -view.y
    const a = Math.hypot(sx, sy) > 0.05 ? Math.atan2(sy, sx) : view.z > 0 ? Math.PI / 2 : -Math.PI / 2
    const cos = Math.cos(a), sin = Math.sin(a)
    const tipX = cx + cos * (r + CHEVRON.length), tipY = cy + sin * (r + CHEVRON.length)
    const backX = cx + cos * r, backY = cy + sin * r
    const notchX = cx + cos * (r + CHEVRON.length * 0.4), notchY = cy + sin * (r + CHEVRON.length * 0.4)
    ctx.globalAlpha = mark.strength * (on ? 1 : 0.55)
    ctx.beginPath()
    ctx.moveTo(tipX, tipY)
    ctx.lineTo(backX - sin * CHEVRON.half, backY + cos * CHEVRON.half)
    ctx.lineTo(notchX, notchY)
    ctx.lineTo(backX + sin * CHEVRON.half, backY - cos * CHEVRON.half)
    ctx.closePath()
    ctx.fillStyle = red.color
    ctx.fill()
    pen.luminous(() => ctx.stroke(), 1.4, red.color, red.bloom)
  }
  // The word only while a missile is shown this tick, not while its symbol fades.
  if (any && display.top === 'missile' && on) {
    ctx.globalAlpha = 1
    pen.text('MISSILE', cx, cy + r + CHEVRON.length + 22, pen.font(16, 700), red.color, 'center')
  }
  ctx.globalAlpha = 1
}
