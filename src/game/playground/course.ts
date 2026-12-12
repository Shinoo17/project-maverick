/*
Ring courses on the flat training range (Training · pause menu › COURSE). Fly through the
rings in order; the clock starts as ring 1 is crossed and stops at the last ring.

Rings come close together, as in example/flight-control's obstacle course (~420 m apart there):
a ring every 1.8–2.2 s at the arcade core's ~230 m/s cruise. Each course is a smooth path, and
its rings are points on it, so the turns between rings stay inside what the jet can pull.

  easy    a wide left-hand sweep from the spawn, 400 m up, gentle waves; big rings
  normal  a full left-hand circle that weaves in and out and climbs and dives; smaller rings
  hard    straight ahead into the canyon (src/content/maps/canyon.ts) and its whole length:
          follow the river under five bridges, past the rock stacks and through both tunnels

Each ring is a circle: a centre, the way it faces (from the ring before toward the ring after,
so it is square to the line through it), and a radius. A ring counts when the aircraft's path
crosses its plane front to back inside the radius, and only the next ring counts: a missed ring
must be turned back for.
*/
import { bridges, CANYON, centreZ, spires } from '../../content/maps/canyon'
import type { Vec3 } from '../state/WorldState'

export const courseLevels = ['easy', 'normal', 'hard'] as const
export type CourseLevel = typeof courseLevels[number]
export const isCourseLevel = (value: unknown): value is CourseLevel => courseLevels.includes(value as CourseLevel)

export interface CourseRing { centre: Vec3; normal: Vec3; radius: number }

/** Where the course is entered from: the free-flight spawn. */
const ENTRY: Vec3 = { x: 0, y: 400, z: 0 }

/** Easy: a left-hand arc from the spawn (heading +x, turning toward −z). */
function easyPoints(): Vec3[] {
  const R = 3200, spacing = 480
  return Array.from({ length: 24 }, (_, i) => {
    const s = 900 + i * spacing, a = s / R
    return { x: R * Math.sin(a), y: 400 + 40 * Math.sin(s / 900), z: -R * (1 - Math.cos(a)) }
  })
}

/** Normal: a full left-hand circle about (0, −R), weaving in and out of it and climbing and diving. */
function normalPoints(): Vec3[] {
  const R = 2200, spacing = 420
  return Array.from({ length: 30 }, (_, i) => {
    const s = 800 + i * spacing, a = s / R
    const r = R + 80 * Math.sin(2 * Math.PI * s / 2400)
    return { x: r * Math.sin(a), y: 270 + 110 * Math.sin(2 * Math.PI * s / 2600 + 0.4), z: -R + r * Math.cos(a) }
  })
}

// The fast line holds close to the river centre. Place a gate at each
// landmark, with even spacing between them and a gentle approach and exit.
function hardPoints(): Vec3[] {
  const anchors = [
    900, ...bridges.map(b => b.x), ...CANYON.tunnels.flat(), ...spires.map(s => s.x), 22100,
  ].sort((a, b) => a - b)
  const points: Vec3[] = []
  for (let i = 0; i < anchors.length; i++) {
    const x0 = anchors[i - 1] ?? anchors[0], span = anchors[i] - x0
    const count = Math.max(1, Math.ceil(span / 450))
    for (let j = 1; j <= count; j++) {
      const x = x0 + span * j / count
      const descent = Math.min(1, x / 4060)
      const climb = Math.max(0, (x - 19700) / 2400)
      const y = 99 + 301 * (.5 + .5 * Math.cos(Math.PI * descent)) + 8 * Math.sin(x / 1100) + 68 * climb * climb
      points.push({ x, y, z: centreZ(x) })
    }
  }
  return points
}

const layouts: Record<CourseLevel, { radius: number; points: () => Vec3[] }> = {
  easy: { radius: 55, points: easyPoints },
  normal: { radius: 40, points: normalPoints },
  hard: { radius: 44, points: hardPoints },
}

function unit(v: Vec3): Vec3 { const l = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l } }
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })

function build(level: CourseLevel): CourseRing[] {
  const { radius, points } = layouts[level]
  const centres = points()
  return centres.map((centre, i) => {
    const before = centres[i - 1] ?? ENTRY
    const after = centres[i + 1]
    // Square to the line from the ring before to the ring after; the last ring faces the way in.
    const normal = unit(after ? sub(after, before) : sub(centre, before))
    return { centre, normal, radius }
  })
}
export const courses: Record<CourseLevel, readonly CourseRing[]> = { easy: build('easy'), normal: build('normal'), hard: build('hard') }

/** One run of a course, in world state: replays and resets carry it. */
export interface CourseProgress {
  level: CourseLevel
  /** The ring to fly through next; equal to the ring count once finished. */
  next: number
  /** Seconds since ring 1 was crossed (to the substep's crossing point); final once finished. */
  time: number
  started: boolean
  finished: boolean
}
export function createCourseProgress(level: CourseLevel): CourseProgress {
  return { level, next: 0, time: 0, started: false, finished: false }
}

/** Where along the step from `from` to `to` (0..1) it crosses `ring` front to back inside its radius, or null. */
export function crossing(ring: CourseRing, from: Vec3, to: Vec3): number | null {
  const n = ring.normal, c = ring.centre
  const s0 = (from.x - c.x) * n.x + (from.y - c.y) * n.y + (from.z - c.z) * n.z
  const s1 = (to.x - c.x) * n.x + (to.y - c.y) * n.y + (to.z - c.z) * n.z
  if (!(s0 < 0 && s1 >= 0)) return null
  const t = s0 / (s0 - s1)
  const x = from.x + (to.x - from.x) * t - c.x, y = from.y + (to.y - from.y) * t - c.y, z = from.z + (to.z - from.z) * t - c.z
  return Math.hypot(x, y, z) <= ring.radius ? t : null
}

/** One flight substep of `dt` seconds, the aircraft moving from `from` to `to`. */
export function stepCourse(progress: CourseProgress, from: Vec3, to: Vec3, dt: number) {
  if (progress.finished) return
  if (progress.started) progress.time += dt
  const rings = courses[progress.level]
  const t = crossing(rings[progress.next], from, to)
  if (t === null) return
  if (!progress.started) { progress.started = true; progress.time = (1 - t) * dt }
  progress.next++
  if (progress.next === rings.length) { progress.finished = true; progress.time -= (1 - t) * dt }
}
