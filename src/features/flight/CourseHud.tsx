/*
The ring course panel (src/game/playground/course.ts), top right where the lesson panel sits:
course and level, rings passed, the clock, and the distance to the next ring. The clock reads
the simulation, so a pause stops it. At the finish it shows the time against the best time on
this device for the level (localStorage; a private window simply has none).
*/
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { courses, type CourseLevel, type CourseProgress } from '../../game/playground/course'
import type { Vec3 } from '../../game/state/WorldState'

// Keep old times in place. Only the canyon route has changed.
const BEST_KEY = 'maverick.courseBest.v2'
type Bests = Partial<Record<CourseLevel, number>>
function readBests(): Bests {
  try {
    const current = localStorage.getItem(BEST_KEY)
    if (current) return JSON.parse(current) ?? {}
    const { easy, normal } = JSON.parse(localStorage.getItem('maverick.courseBest.v1') ?? '{}')
    return { easy, normal }
  } catch { return {} }
}
function writeBests(bests: Bests) {
  try { localStorage.setItem(BEST_KEY, JSON.stringify(bests)) } catch { /* no storage: the best lasts this page only */ }
}

/** m:ss.t while flying, m:ss.cc at the finish. */
export function courseClock(seconds: number, finished: boolean) {
  const minutes = Math.floor(seconds / 60), rest = seconds - minutes * 60
  const digits = finished ? 2 : 1
  const text = rest.toFixed(digits).padStart(3 + digits, '0')
  return `${minutes}:${text}`
}

export function CourseHud({ progress, position }: { progress: CourseProgress | null; position: Vec3 | null }) {
  const { t } = useTranslation()
  const [bests, setBests] = useState(readBests)
  // A finish faster than the stored best replaces it, once per run.
  const finishedTime = progress?.finished ? progress.time : null
  const level = progress?.level
  const [newBest, setNewBest] = useState(false)
  useEffect(() => {
    if (finishedTime === null || !level) { setNewBest(false); return }
    const stored = readBests()
    if (stored[level] === undefined || finishedTime < stored[level]!) {
      const next = { ...stored, [level]: finishedTime }
      writeBests(next); setBests(next); setNewBest(true)
    }
  }, [finishedTime, level])
  if (!progress) return null
  const rings = courses[progress.level]
  const ring = rings[progress.next]
  const distance = ring && position ? Math.hypot(ring.centre.x - position.x, ring.centre.y - position.y, ring.centre.z - position.z) : null
  const best = bests[progress.level]
  return <section className="flight-course" data-finished={progress.finished || undefined} aria-label={t('courseTitle')}>
    <span>{t('courseTitle')} · {t(`course_${progress.level}`)}</span>
    <strong role="timer">{courseClock(progress.time, progress.finished)}</strong>
    {progress.finished
      ? <small role="status">{newBest ? t('courseNewBest') : best !== undefined ? `${t('courseBest')} ${courseClock(best, true)}` : t('courseFinished')}</small>
      : <small>{t('courseRing', { ring: Math.min(progress.next + 1, rings.length), count: rings.length })}{distance !== null && ` · ${(distance / 1000).toFixed(1)} km`}{!progress.started && ` · ${t('courseStartHint')}`}</small>}
    {!progress.finished && best !== undefined && <small>{t('courseBest')} {courseClock(best, true)}</small>}
  </section>
}
