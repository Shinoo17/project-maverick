/*
Who is who over the other aircraft in a match (docs/game-design/23-match-loop.md, M3): an IFF
mark above every other living aircraft on screen, so a 2v2 reads at a glance.

- A teammate: a small blue caret pointing down at it, its callsign above. Never boxed, never locked.
- An enemy: a small red diamond above it, its callsign above that. The one in the target box
  has the box and its own label instead (gunnerySymbols.ts), so it is left out.

Blue and red stand outside the HUD's green on purpose: the same colours as the radar scope
and the match score. The marks sit a fixed few pixels above where the aircraft projects, and fade
out past `FAR` metres, where the radar carries the picture.
*/
import type { Pen, Vec3Like } from './gunnerySymbols'

export interface IffMark { id: string; position: Vec3Like; ally: boolean; label: string; range: number }

const ALLY = 'rgba(154, 215, 232, 0.95)', ENEMY = 'rgba(255, 110, 100, 0.95)'
/** Pixels above the aircraft's projected centre; the mark's half size. Provisional. */
const LIFT = 18, SIZE = 5
/** Metres: full strength out to NEAR, gone by FAR. */
const NEAR = 4000, FAR = 7000

export function drawIff(pen: Pen, marks: readonly IffMark[], targetId: string | null) {
  const { ctx } = pen
  for (const mark of marks) {
    if (mark.id === targetId && !mark.ally) continue
    const at = pen.project(mark.position)
    if (!at) continue
    const fade = 1 - Math.min(1, Math.max(0, (mark.range - NEAR) / (FAR - NEAR)))
    if (fade <= 0) continue
    const color = mark.ally ? ALLY : ENEMY, x = at.x, y = at.y - LIFT
    ctx.save()
    ctx.globalAlpha = fade
    ctx.setLineDash([])
    ctx.lineWidth = 1.6; ctx.strokeStyle = color
    ctx.beginPath()
    if (mark.ally) { ctx.moveTo(x - SIZE, y - SIZE); ctx.lineTo(x, y + SIZE * 0.6); ctx.lineTo(x + SIZE, y - SIZE) }
    else { ctx.moveTo(x, y - SIZE); ctx.lineTo(x + SIZE, y); ctx.lineTo(x, y + SIZE); ctx.lineTo(x - SIZE, y); ctx.closePath() }
    ctx.stroke()
    pen.text(mark.label, x, y - SIZE - 4, pen.font(11, 700), color, 'center', 'bottom')
    ctx.restore()
  }
}
