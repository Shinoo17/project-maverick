import { describe, expect, it } from 'vitest'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { neutralCommand } from '../src/game/runtime/commands'
import { FLIGHT_STEP } from '../src/game/runtime/clock'
import { courses, createCourseProgress, crossing, stepCourse, type CourseRing } from '../src/game/playground/course'
import { bridgeSolids, CANYON, centreZ, gorgePoint, hitsRock, spireSolids, terrainHeight, tunnelAt } from '../src/content/maps/canyon'
import { validateSession } from '../src/content/validate'

describe('ring course', () => {
  const tilted: CourseRing = { centre: { x: 0, y: 0, z: 0 }, normal: { x: Math.SQRT1_2, y: 0, z: Math.SQRT1_2 }, radius: 10 }
  it('counts a crossing of an angled ring front to back inside its radius only', () => {
    expect(crossing(tilted, { x: -5, y: 1, z: -5 }, { x: 5, y: 1, z: 5 })).toBeCloseTo(0.5)
    // Back to front does not count.
    expect(crossing(tilted, { x: 5, y: 1, z: 5 }, { x: -5, y: 1, z: -5 })).toBeNull()
    // Through the plane, but outside the ring.
    expect(crossing(tilted, { x: -5, y: 30, z: -5 }, { x: 5, y: 30, z: 5 })).toBeNull()
    // Not reaching the plane.
    expect(crossing(tilted, { x: -5, y: 0, z: -5 }, { x: -1, y: 0, z: -1 })).toBeNull()
  })

  it('starts the clock at ring 1, takes rings only in order, and stops at the last', () => {
    const rings = courses.easy, progress = createCourseProgress('easy')
    const through = (ring: CourseRing, fraction = 0.5) => {
      const n = ring.normal, c = ring.centre
      return [{ x: c.x - n.x * fraction, y: c.y - n.y * fraction, z: c.z - n.z * fraction }, { x: c.x + n.x * (1 - fraction), y: c.y + n.y * (1 - fraction), z: c.z + n.z * (1 - fraction) }] as const
    }
    stepCourse(progress, { x: 0, y: 400, z: 0 }, { x: 1, y: 400, z: 0 }, FLIGHT_STEP)
    expect(progress).toMatchObject({ next: 0, started: false, time: 0 })
    // Ring 2 before ring 1 counts for nothing.
    stepCourse(progress, ...through(rings[1]), FLIGHT_STEP)
    expect(progress.next).toBe(0)
    stepCourse(progress, ...through(rings[0], 0.25), FLIGHT_STEP)
    expect(progress).toMatchObject({ next: 1, started: true })
    expect(progress.time).toBeCloseTo(0.75 * FLIGHT_STEP)
    for (let i = 0; i < 100; i++) stepCourse(progress, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, FLIGHT_STEP)
    expect(progress.time).toBeCloseTo(100.75 * FLIGHT_STEP)
    for (let i = 1; i < rings.length; i++) stepCourse(progress, ...through(rings[i]), FLIGHT_STEP)
    expect(progress).toMatchObject({ next: rings.length, finished: true })
    const final = progress.time
    stepCourse(progress, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, FLIGHT_STEP)
    expect(progress.time).toBe(final)
  })

  it('every ring of every course is in open air, and hard runs through both tunnels', () => {
    for (const rings of Object.values(courses)) for (const ring of rings) {
      // Its rim never touches rock.
      for (let a = 0; a < 16; a++) {
        const angle = a / 16 * Math.PI * 2
        // A vector square to the normal, turned around it.
        const n = ring.normal, side = Math.abs(n.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 }
        const u = { x: n.y * side.z - n.z * side.y, y: n.z * side.x - n.x * side.z, z: n.x * side.y - n.y * side.x }
        const ul = Math.hypot(u.x, u.y, u.z)
        const v = { x: n.y * u.z - n.z * u.y, y: n.z * u.x - n.x * u.z, z: n.x * u.y - n.y * u.x }
        const r = ring.radius / ul
        const p = { x: ring.centre.x + (u.x * Math.cos(angle) + v.x / ul * Math.sin(angle)) * r, y: ring.centre.y + (u.y * Math.cos(angle) + v.y / ul * Math.sin(angle)) * r, z: ring.centre.z + (u.z * Math.cos(angle) + v.z / ul * Math.sin(angle)) * r }
        expect(hitsRock(p.x, p.y, p.z), `ring at ${JSON.stringify(ring.centre)}`).toBe(false)
      }
    }
    for (const tunnel of CANYON.tunnels) expect(courses.hard.some(ring => tunnelAt(ring.centre.x, ring.centre.z) === tunnel)).toBe(true)
    // Hard passes under every bridge, between its piers, and beside every spire.
    for (const { deck } of bridgeSolids) expect(courses.hard.some(ring => Math.hypot(ring.centre.x - deck.x, ring.centre.z - deck.z) < 120 && ring.centre.y + ring.radius < deck.y)).toBe(true)
    for (const spire of spireSolids) expect(courses.hard.some(ring => Math.hypot(ring.centre.x - spire.x, ring.centre.z - spire.z) < 100)).toBe(true)
  })

  it('has rings close together, as in example/flight-control', () => {
    for (const rings of Object.values(courses)) for (let i = 1; i < rings.length; i++) {
      const a = rings[i - 1].centre, b = rings[i].centre
      expect(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)).toBeLessThan(560)
    }
  })

  it('is set through the session and the runtime, and only where the map has courses', () => {
    expect(() => validateSession({ mode: 'playground', mapId: 'mountains', aircraftIds: ['f22'], course: 'easy' })).toThrow(/course/)
    const runtime = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: ['f22'], course: 'hard' })
    expect(runtime.snapshot().practice.course).toMatchObject({ level: 'hard', next: 0 })
    runtime.setCourse(null)
    expect(runtime.snapshot().practice.course).toBeNull()
    runtime.setCourse('normal')
    expect(runtime.exportReplay().config.course).toBe('normal')
  })
})

describe('canyon', () => {
  it('has a flat floor on the centreline, walls and mesa beside it, and open ground far away', () => {
    expect(terrainHeight(10000, centreZ(10000))).toBe(0)
    expect(terrainHeight(10000, centreZ(10000) + 600)).toBeGreaterThan(200)
    // The gorge opens straight ahead of the spawn.
    expect(terrainHeight(CANYON.start + 200, 0)).toBe(0)
    expect(terrainHeight(CANYON.start + 200, 600)).toBeGreaterThan(100)
    expect(terrainHeight(0, 0)).toBe(0)
    expect(terrainHeight(10000, -3000)).toBe(0)
  })

  it('stops an aircraft that flies into a wall or a tunnel roof, and lets it fly the gorge', () => {
    const fly = (from: { x: number; y: number; z: number }, velocity: { x: number; y: number; z: number }) => {
      const runtime = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: ['f22'], flightCore: 'arcade' })
      const world = (runtime as unknown as { world: { aircraft: { position: unknown; velocity: unknown; orientation: unknown; arcadeFlight?: unknown }[] } }).world
      // Level, the nose along the velocity's ground track (a yaw about +Y).
      const yaw = Math.atan2(-velocity.z, velocity.x || (velocity.z ? 0 : 1))
      Object.assign(world.aircraft[0], { position: { ...from }, velocity: { ...velocity }, orientation: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) } })
      delete world.aircraft[0].arcadeFlight
      runtime.start()
      for (let i = 0; i < 120; i++) runtime.advance(1 / 60, (tick, id) => neutralCommand(tick, id))
      return runtime.snapshot().aircraft[0]
    }
    // Square at the wall, 100 m up.
    const wall = fly({ x: 10000, y: 100, z: centreZ(10000) }, { x: 0, y: 0, z: 230 })
    expect(wall).toMatchObject({ alive: false, stopReason: 'terrain' })
    // Climbing inside the first tunnel into its roof.
    const middle = (CANYON.tunnels[0][0] + CANYON.tunnels[0][1]) / 2
    const roof = fly({ x: middle, y: 90, z: centreZ(middle) }, { x: 0, y: 120, z: 0 })
    expect(roof).toMatchObject({ alive: false, stopReason: 'terrain' })
    // Into a bridge pier, low along the gorge.
    const pier = bridgeSolids[1].piers[0], before = gorgePoint(bridgeSolids[1].bridge.x - 300, bridgeSolids[1].bridge.piers[0])
    const intoPier = fly({ x: before.x, y: 30, z: before.z }, { x: (pier.x - before.x) / 300 * 230, y: 0, z: (pier.z - before.z) / 300 * 230 })
    expect(intoPier).toMatchObject({ alive: false, stopReason: 'terrain' })
    // No edge on the flat range: far out, still flying.
    const far = fly({ x: 30000, y: 2000, z: -30000 }, { x: 230, y: 0, z: 0 })
    expect(far.alive).toBe(true)
  })
})
