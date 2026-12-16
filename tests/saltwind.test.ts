import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { neutralCommand } from '../src/game/runtime/commands'
import { CELL, hitsRange, landscape, mouthArc, rangeElevation, region, riverCentre, riverWidth, solar, turbines } from '../src/content/maps/saltwind'
import { bridgeSolids, canyonBounds, CANYON, centreZ, gorgePoint, terrainHeight } from '../src/content/maps/canyon'
import { courses } from '../src/game/playground/course'
import { flatRange } from '../src/content/maps/flatRange'

describe('Saltwind Range', () => {
  it('leaves the runway, the lake and the sea at zero, with no wall at the edge of the tiles', () => {
    for (let x = -100; x <= 1300; x += 50) {
      expect(landscape(x, 0).height).toBe(0)
      expect(landscape(x, 0).shore).toBeGreaterThan(100)
      expect(hitsRange(x, 5, 0)).toBe(false)
    }
    expect(landscape(0, -3200).shore).toBeLessThan(-500)
    for (const x of [region.west - 1, region.west, region.east - 1, region.east + 1]) {
      expect(landscape(x, 0).height).toBe(0)
      expect(landscape(x, 0).shore).toBeLessThan(0)
      expect(hitsRange(x, 4, 0)).toBe(false)
      expect(hitsRange(x, 2, 0)).toBe(true)
    }
  })

  it('uses the same diagonal as the two rendered triangles, including in negative coordinates', () => {
    const x = -69 * CELL, z = -51 * CELL
    const h = (u: number, v: number) => landscape(x + u * CELL, z + v * CELL).height
    expect(h(0, 0)).toBeGreaterThan(100)
    expect(h(.25, .25)).toBeCloseTo(.5 * h(0, 0) + .25 * (h(1, 0) + h(0, 1)), 6)
    expect(h(.75, .75)).toBeCloseTo(.5 * h(1, 1) + .25 * (h(1, 0) + h(0, 1)), 6)
    expect(hitsRange(x, h(0, 0) + 2, z)).toBe(true)
    expect(hitsRange(x, h(0, 0) + 4, z)).toBe(false)
    expect(rangeElevation(x, 2300, z)).toBe(h(0, 0))
    expect(rangeElevation(7900, 80, centreZ(7900))).toBe(0)
    expect(rangeElevation(7900, 400, centreZ(7900))).toBeGreaterThan(200)
  })

  it('keeps course lines and match starts clear while towers are solid', () => {
    expect(hitsRange(solar.x, 110, solar.z)).toBe(true)
    for (const t of turbines) expect(hitsRange(t.x, landscape(t.x, t.z).height + t.height / 2, t.z)).toBe(true)
    for (const p of Object.values(flatRange.match!.spawns).flat()) expect(hitsRange(p.x, p.y, p.z)).toBe(false)
    for (const rings of Object.values(courses)) {
      let previous = { x: 0, y: 400, z: 0 }
      for (const { centre } of rings) {
        for (let i = 1; i <= 20; i++) {
          const lerp = (k: 'x' | 'y' | 'z') => previous[k] + (centre[k] - previous[k]) * i / 20
          expect(hitsRange(lerp('x'), lerp('y'), lerp('z'))).toBe(false)
        }
        previous = centre
      }
    }
  })
  it('joins the lake around the solar island', () => {
    for (let i = 0; i <= 100; i++) {
      const a = i * Math.PI / 200
      const x = mouthArc.x - Math.sin(a) * mouthArc.radius, z = (Math.cos(a) - 1) * mouthArc.radius
      const channel = Math.abs(z - riverCentre(x)) - riverWidth(x)
      expect(Math.min(landscape(x, z).shore, channel)).toBeLessThan(-30)
      expect(hitsRange(x, 100, z)).toBe(false)
    }
  })

  it('keeps the inside bank clear of rock where the river turns into the canyon', () => {
    // The ground shader can shift the sampled shoreline by up to 28.5 m.
    for (let x = canyonBounds.minX; x <= CANYON.start; x += 25) {
      for (let z = -mouthArc.radius; z <= 0; z += 25) {
        if (landscape(x, z).shore <= 30) expect(terrainHeight(x, z), `rock at ${x}, ${z}`).toBe(0)
      }
    }
  })

  it('makes every curved rib solid and leaves a fast lane through each span', () => {
    for (const { bridge, beams } of bridgeSolids) {
      for (const b of beams) {
        const p = gorgePoint(bridge.x, (b.u0 + b.u1) / 2)
        expect(hitsRange(p.x, (b.y0 + b.y1) / 2, p.z)).toBe(true)
      }
      for (const offset of [-100, 0, 100]) {
        const p = gorgePoint(bridge.x, offset)
        expect(hitsRange(p.x, 100, p.z)).toBe(false)
      }
    }
  })

  it('flies the whole Hard course at speed using only normal arcade inputs', () => {
    const game = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: ['f22'], flightCore: 'arcade', course: 'hard' })
    game.start()
    const rings = courses.hard
    let world = game.snapshot(), index = 0, lowest = Infinity
    const clamp = (x: number) => Math.max(-1, Math.min(x, 1))
    // Aim 1.25 seconds along the interpolated gate line. Never move the
    // aircraft directly or skip a missed ring in the runtime.
    for (let frame = 0; frame < 60 * 85 && !world.practice.course?.finished; frame++) {
      const aircraft = world.aircraft[0], p = aircraft.position, v = aircraft.velocity
      if (!aircraft.alive || p.x > 22300) break
      const speed = Math.hypot(v.x, v.y, v.z), ahead = speed * 1.25
      if (p.x > 3500) lowest = Math.min(lowest, speed)
      while (index < rings.length - 1 && rings[index].centre.x < p.x + ahead) index++
      const a = rings[index - 1]?.centre ?? { x: 0, y: 400, z: 0 }, b = rings[index].centre
      const t = (p.x + ahead - a.x) / (b.x - a.x)
      const local = new Vector3(ahead, a.y + t * (b.y - a.y) - p.y, a.z + t * (b.z - a.z) - p.z)
        .normalize().applyQuaternion(new Quaternion().copy(aircraft.orientation).invert())
      game.advance(1 / 60, (tick, id) => ({
        ...neutralCommand(tick, id), yaw: clamp(local.z * 6.25), pitch: clamp(local.y * 2.3),
        speedAdjust: clamp((320 - speed) * .12),
      }))
      world = game.snapshot()
    }
    expect(world.aircraft[0].alive).toBe(true)
    expect(world.practice.course).toMatchObject({ finished: true, next: rings.length })
    expect(lowest).toBeGreaterThan(310)
  })
})
