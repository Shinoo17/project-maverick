/*
The missile lock on the HUD glass (doc 07), drawn by hudPainter over the gun marks. Everything is
driven by the seeker's progress (game/combat/seeker.ts, render/lockFrame.ts), never by a fixed
timeline: a lock that stalls halfway stays halfway, and one that slips steps back out.

Four corner brackets close on the target in three steps (user request 6 Dec 2026):
- SEARCH (no progress): nothing; the gun box draws its own brackets.
- Step 1, TRACKING: green brackets well clear of the aircraft (1.8x).
- Step 2, ACQUIRING (progress >= seekerRules.acquiring): amber, closer (1.35x).
- Step 3, LOCKED: red, tight on the airframe, with longer and heavier arms.
The brackets never wander: the search is heard, not seen (lockTone.ts beeps; user request 6 Dec 2026).
Between steps the brackets hold their size; each step snaps in on a spring with a small
overshoot and a short brighter stroke. The lock adds a red rectangle that grows out and fades.
Stepping back out of ACQUIRING waits for the progress to fall a little under the threshold, so a
seeker sitting on the line does not flicker.
- LOCK LOST: blinks under the target while the brackets step back out.
- SHOOT replaces LOCK while the target is inside the missile's launch range (MissileProfile).

The frame comes from 3D anchor points on the target projected through the camera, so it follows
its position, attitude and drawn size.

Colour: amber and red join the glass's phosphor green for the lock (user request 25 Oct 2026).
Amber and red are the gun's lock colours too (gunnerySymbols.ts): red marks a lock there as well,
so a missile lock and a gun solution can both show red at once.

Strokes only, no fills, and nothing allocated per frame: the buffers and springs live in the
painter. Springs, blinks and flashes run on simulation time, so pause freezes them. Reduced
motion (marks.still) drops the flashes and the springs.
*/
import type { Camera } from 'three'
import { Vector3 } from 'three'
import { WORLD_STEP } from '../../game/runtime/clock'
import { seekerRules } from '../../game/combat/seeker'
import type { LockMarks } from '../../render/lockFrame'
import type { Pen } from './gunnerySymbols'

/** The lock's steps: 0 hidden (search), 1 tracking, 2 acquiring, 3 locked. */
type Step = 0 | 1 | 2 | 3
/** Per step: frame size as a multiple of the aircraft's drawn size, bracket arm as a share of the
 * frame's smaller half-size, and stroke width. */
const SCALE = [1.8, 1.8, 1.35, 1] as const
const ARM = [0.25, 0.25, 0.35, 0.5] as const
const WIDTH = [1.2, 1.2, 1.5, 2] as const
/** A new target's frame (or one coming back on the glass) opens in from a little wider than step 1. */
const OPEN_SCALE = 2.2
/** Progress below `seekerRules.acquiring` that step 2 holds on to before stepping back out. */
const STEP_DOWN = 0.05
/** Pixels: the aircraft box is never smaller than this half-size, nor the frame larger. */
const MIN_HALF = 9, MAX_HALF = 220
/** Spring stiffness (1/s²) and damping ratio. Each step snaps in with a small overshoot. */
const SNAP = { k: 420, zeta: 0.42 }, SLIDE = { k: 90, zeta: 1 }
const STEP_FLASH_SECONDS = 0.14, LOCK_FLASH_SECONDS = 0.28
const TAGS = { search: 'SRCH', tracking: 'TRK', acquiring: 'ACQ', locked: 'LOCK' } as const
const STEP_TAG = ['search', 'tracking', 'acquiring', 'locked'] as const
/** Corner directions: top left, top right, bottom right, bottom left. */
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const

type Spring = { x: number; v: number }
function spring(s: Spring, goal: number, { k, zeta }: { k: number; zeta: number }, dt: number) {
  // Semi-implicit Euler in small steps: stable for these stiffnesses at any frame rate.
  for (let left = dt; left > 1e-6; left -= 1 / 240) {
    const h = Math.min(left, 1 / 240)
    s.v += (k * (goal - s.x) - 2 * zeta * Math.sqrt(k) * s.v) * h
    s.x += s.v * h
  }
}
const ease = (t: number) => 1 - (1 - t) * (1 - t)

export function createLockPainter(maxAnchors = 128) {
  const screen = new Float32Array(maxAnchors * 2)
  const view = new Vector3()
  let targetId: string | null = null, lastNow = -1, step: Step = 0, stepAt: number | null = null
  const scale: Spring = { x: SCALE[1], v: 0 }, slideX: Spring = { x: 0, v: 0 }, slideY: Spring = { x: 0, v: 0 }
  // The frame's centre last drawn, so a switch to another target glides across.
  let lastX = 0, lastY = 0, shown = false

  /** Projects the anchors; false when any is behind the camera or the whole box is off the frame. */
  function project(marks: LockMarks, camera: Camera, width: number, height: number) {
    for (let i = 0; i < marks.count; i++) {
      view.set(marks.anchors[i * 3], marks.anchors[i * 3 + 1], marks.anchors[i * 3 + 2]).applyMatrix4(camera.matrixWorldInverse)
      if (view.z > -0.5) return false
      view.applyMatrix4(camera.projectionMatrix)
      screen[i * 2] = (view.x * 0.5 + 0.5) * width
      screen[i * 2 + 1] = (-view.y * 0.5 + 0.5) * height
    }
    return marks.count > 0
  }

  /** The step for this progress, holding step 2 a little under its threshold. */
  function stepFor(marks: LockMarks): Step {
    if (marks.targetId === null) return 0
    if (marks.phase === 'locked') return 3
    const floor = step >= 2 ? seekerRules.acquiring - STEP_DOWN : seekerRules.acquiring
    if (marks.progress >= floor) return 2
    return marks.progress > 0 ? 1 : 0
  }

  function reset() { targetId = null; lastNow = -1; step = 0; stepAt = null; shown = false }

  /** Draws the lock. Returns the half-size in pixels that the lock's marks keep inside at any
   * progress (the step 1 frame), so the gun box can set its text outside it without it moving as the
   * frame steps in; 0 when the frame is not on the glass (the gun box then draws its own brackets). */
  function draw(pen: Pen, marks: LockMarks, camera: Camera, width: number, height: number): number {
    const dt = lastNow < 0 || marks.now < lastNow ? 0 : Math.min(0.1, (marks.now - lastNow) * WORLD_STEP)
    lastNow = marks.now
    const next = stepFor(marks)
    if (next > step && next > 1) stepAt = marks.now
    step = next

    const onGlass = step > 0 && project(marks, camera, width, height)
    let cx = width / 2, cy = height / 2 + 70, halfY = 0, reach = 0
    let drawn = false
    if (onGlass) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      for (let i = 0; i < marks.count; i++) {
        const x = screen[i * 2], y = screen[i * 2 + 1]
        if (x < minX) minX = x; if (x > maxX) maxX = x
        if (y < minY) minY = y; if (y > maxY) maxY = y
      }
      const boxX = (minX + maxX) / 2, boxY = (minY + maxY) / 2
      // The aircraft's box, never a sliver: a jet seen side-on is wide and short.
      const hw = Math.max(MIN_HALF, (maxX - minX) / 2), hh = Math.max(MIN_HALF, (maxY - minY) / 2)
      const aw = Math.max(hw, hh * 0.6), ah = Math.max(hh, hw * 0.45)
      const offFrame = maxX < 0 || minX > width || maxY < 0 || minY > height
      if (!offFrame) {
        const goal = SCALE[step]
        const fresh = marks.targetId !== targetId
        if (fresh || !shown) {
          // Another live target straight after this one: slide across from the old frame. Otherwise open in.
          const glide = fresh && shown && targetId !== null && !marks.still
          slideX.x = glide ? lastX - boxX : 0; slideY.x = glide ? lastY - boxY : 0
          slideX.v = slideY.v = 0
          if (!glide) { scale.x = marks.still ? goal : OPEN_SCALE; scale.v = 0 }
          targetId = marks.targetId
        }
        if (marks.still) { scale.x = goal; scale.v = 0; slideX.x = slideY.x = 0 }
        else {
          spring(scale, goal, SNAP, dt)
          spring(slideX, 0, SLIDE, dt); spring(slideY, 0, SLIDE, dt)
        }
        cx = boxX + slideX.x; cy = boxY + slideY.x
        const halfX = Math.min(MAX_HALF, aw * scale.x + 3)
        halfY = Math.min(MAX_HALF, ah * scale.x + 3)
        lastX = cx; lastY = cy; drawn = true
        reach = Math.min(MAX_HALF, Math.max(aw, ah) * SCALE[1] + 3)
        drawFrame(pen, marks, cx, cy, halfX, halfY)
      }
    }
    shown = drawn
    if (marks.targetId === null) targetId = null
    if (marks.lost !== null) {
      // Blinks for its first second, then holds until it clears.
      if (marks.lost > 1 || Math.floor(marks.lost * 6) % 2 === 0) {
        pen.text('LOCK LOST', cx, shown ? cy + Math.max(halfY, reach) + 36 : cy, pen.font(12, 700), pen.locked.color, 'center')
      }
    }
    pen.ctx.globalAlpha = 1
    pen.ctx.setLineDash([])
    return shown ? reach : 0
  }

  function drawFrame(pen: Pen, marks: LockMarks, cx: number, cy: number, halfX: number, halfY: number) {
    const { ctx } = pen
    const tone = step === 3 ? pen.locked : step === 2 ? pen.captured : { color: pen.green, bloom: undefined }
    // A step just taken strokes brighter and heavier for a moment.
    const since = stepAt === null || marks.still ? 1 : (marks.now - stepAt) * WORLD_STEP / STEP_FLASH_SECONDS
    const kick = since < 1 ? 1 - ease(Math.max(0, since)) : 0

    // Corner brackets: the frame itself.
    const arm = Math.max(5, Math.min(halfX, halfY) * ARM[step])
    ctx.globalAlpha = 1
    pen.luminous(() => {
      ctx.beginPath()
      for (let i = 0; i < 4; i++) {
        const [sx, sy] = CORNERS[i]
        const x = cx + sx * halfX, y = cy + sy * halfY
        ctx.moveTo(x - sx * arm, y); ctx.lineTo(x, y); ctx.lineTo(x, y - sy * arm)
      }
      ctx.stroke()
    }, WIDTH[step] + 1.2 * kick, tone.color, tone.bloom)

    // Locked: a rectangle growing out of the frame and fading, as the brackets snap in.
    if (step === 3 && stepAt !== null && !marks.still) {
      const flash = (marks.now - stepAt) * WORLD_STEP / LOCK_FLASH_SECONDS
      if (flash >= 0 && flash < 1) {
        const grow = 1 + 0.7 * ease(flash)
        ctx.globalAlpha = 1 - flash
        pen.luminous(() => { ctx.beginPath(); ctx.rect(cx - halfX * grow, cy - halfY * grow, halfX * grow * 2, halfY * grow * 2); ctx.stroke() }, 2, tone.color, tone.bloom)
      }
    }

    // The missile and the step, left of the frame (the gun's range and closure sit to its right).
    // A lock bleeding away with the target outside the seeker reads as searching again, dimmed.
    const left = cx - halfX
    ctx.globalAlpha = 1
    const slipping = !marks.tracking && step !== 3
    pen.text(marks.missile, left - 8, cy - 7, pen.font(11, 700), tone.color, 'right')
    if (slipping) ctx.globalAlpha = 0.6
    pen.text(slipping ? TAGS.search : step === 3 && marks.shoot ? 'SHOOT' : TAGS[STEP_TAG[step]], left - 8, cy + 8, pen.font(10, 700), tone.color, 'right')
    ctx.globalAlpha = 1
  }

  return { draw, reset }
}
