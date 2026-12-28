import { readFile } from 'node:fs/promises'
import { Vector3 } from 'three'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { flightMapIds } from '../src/content/maps'
import { alpsCourse } from '../src/content/maps/alpsCourse'
import { installAlps } from '../src/content/maps/alpsWorld'
import { fallsRoutes, installFalls } from '../src/content/maps/fallsWorld'
import { groundAt, mapBox, terrainOf } from '../src/features/studio/places'
import { routesOf } from '../src/features/studio/routes/catalog'
import { RouteDesk } from '../src/features/studio/routes/desk'
import { buildLine, fitWaypoints, inspect, STEP, through, type Waypoint } from '../src/features/studio/routes/line'
import { createRide, createRoutePose, routePose, shotAlong } from '../src/features/studio/routes/ride'
import { parseStore, parseWaypoints, saveStudio, studioStore } from '../src/features/studio/store'
import { createStudioView } from '../src/render/studio/studioView'
import { groundIsland } from './alpineIsland'

beforeAll(async () => {
  await groundIsland()
  await installAlps(new Uint8Array(await readFile('public/alps/terrain.bin')))
  await installFalls(new Uint8Array(await readFile('public/falls/terrain.bin')))
})
beforeEach(() => saveStudio({ routes: {}, routeView: {} }))

const built = () => flightMapIds.flatMap(mapId => {
  const { routes, parts, passages } = routesOf(mapId)
  return routes.map(route => ({ name: `${mapId} ${route.id}`, mapId, map: terrainOf(mapId), points: route.parts.flatMap(part => parts[part]), clearance: route.clearance, passages }))
})
const open = (mapId: string) => { const desk = new RouteDesk(); desk.load(mapId); desk.setReady(true); desk.setOpen(true); return desk }
const flat: Waypoint[] = [{ x: 0, z: 0 }, { x: 4000, z: 1500 }, { x: 8000, z: 0 }]

describe('the routes the maps come with', () => {
  it('covers Alps Valley, Worldsend Falls and the ring courses', () => {
    expect(built().map(route => route.name).sort()).toEqual(['alps checkpoint', 'alps strike', 'falls gorge', 'falls valley', 'flat-range easy', 'flat-range hard', 'flat-range normal'])
  })
  it('are clear of the ground and of everything built, inside the map', () => {
    for (const { name, mapId, map, points, clearance, passages } of built()) {
      const line = buildLine(points, map, clearance, passages), report = inspect(line, 250), box = mapBox(mapId)
      expect(report.hits, name).toEqual([])
      expect(report.lowest, name).toBeGreaterThan(10)
      expect(line.marks, name).toHaveLength(points.length)
      for (const { x, z } of points) expect(x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1, name).toBe(true)
    }
  })
  it('seen from above, is the curve the game itself uses', () => {
    const { parts } = routesOf('alps'), course = alpsCourse(parts.checkpoint.map(({ x, z }) => [x, z])), line = buildLine(parts.checkpoint, terrainOf('alps'), 110)
    const a = { x: 0, y: 0, z: 0 }, b = { x: 0, z: 0 }
    for (let s = 0; s < line.length; s += 777) { line.at(s, a); course.at(s, b); expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(.01) }
  })
  it('keeps the plan of the falls with far fewer points', () => {
    const plan = fallsRoutes.shared, points = fitWaypoints(plan, 14), line = buildLine(points, terrainOf('falls'), 150), at = { x: 0, y: 0, z: 0 }
    expect(points.length).toBeLessThan(plan.length / 3)
    // The plan goes straight up the falls, which a line measured over the map can only lean into.
    let aside = 0, off = 0
    for (const [x, y, z] of plan) {
      const s = line.nearest(x, z)
      let near = Infinity
      for (let d = -100; d <= 100; d += 5) { line.at(Math.min(line.length, Math.max(0, s + d)), at); near = Math.min(near, Math.hypot(at.x - x, at.y - y, at.z - z)); if (!d) aside = Math.max(aside, Math.hypot(at.x - x, at.z - z)) }
      off = Math.max(off, near)
    }
    expect(aside).toBeLessThan(20); expect(off).toBeLessThan(90)
  })
})

describe('the height of a line', () => {
  const map = {}
  it('follows the ground at the route’s clearance, or at the waypoint’s own', () => {
    const line = buildLine([flat[0], { ...flat[1], agl: 400 }, flat[2]], map, 150)
    const over = (i: number) => line.at(line.marks[i], { x: 0, y: 0, z: 0 }).y - line.groundAt(line.marks[i])
    expect(over(0)).toBeCloseTo(150, 0); expect(over(1)).toBeCloseTo(400, 0); expect(over(2)).toBeCloseTo(150, 0)
  })
  it('passes a waypoint at its altitude, whatever is under it', () => {
    const { alps } = { alps: terrainOf('alps') }, line = buildLine([{ x: -3000, z: 0, y: 5200 }, { x: 0, z: 2000, y: 4800 }, { x: 4000, z: 2000, y: 5000 }], alps, 110)
    expect([0, 1, 2].map(i => Math.round(line.at(line.marks[i], { x: 0, y: 0, z: 0 }).y / 10))).toEqual([520, 480, 500])
  })
  it('never overshoots between two altitudes', () => {
    const height = through([0, 1000, 2000, 3000], [100, 100, 900, 900])
    for (let t = 0; t <= 3000; t += 50) { const y = height(Math.min(2, Math.floor(t / 1000)), t); expect(y).toBeGreaterThanOrEqual(99.9); expect(y).toBeLessThanOrEqual(900.1) }
  })
  it('tells where it runs into the ground', () => {
    const map = terrainOf('alps'), x = 0, z = 0, y = groundAt(map, x, z) - 30
    expect(inspect(buildLine([{ x, z, y }, { x: x + 1500, z, y }], map, 110), 250).hits.length).toBeGreaterThan(0)
  })
  it('works with waypoints on one spot, and with a route of a few metres', () => {
    for (const points of [[flat[0], flat[0]], [flat[0], { x: 3, z: 20 }], [flat[0], flat[1], flat[1], flat[2]]]) {
      const line = buildLine(points, map, 150), report = inspect(line, 250)
      expect([...line.points, line.length, line.flown, report.load, report.lowest].every(Number.isFinite)).toBe(true)
    }
  })
})

describe('editing a route', () => {
  it('moves a shared waypoint on both routes, and only there', () => {
    const desk = open('falls'), own = routesOf('falls').parts.shared.length
    desk.select('gorge')
    expect(desk.sharedWith(3).map(route => route.id)).toEqual(['valley'])
    expect(desk.sharedWith(own)).toEqual([])
    const { x, z } = desk.waypoints()[3]
    desk.begin(); desk.move(3, x + 200, z)
    expect(desk.waypoints('valley')[3].x).toBe(x + 200)
    expect(desk.routes().map(route => route.edited)).toEqual([true, true])
    desk.undo()
    expect(desk.waypoints()[3].x).toBe(x)
    desk.redo()
    expect(desk.waypoints()[3].x).toBe(x + 200)
    desk.reset()
    expect(desk.routes().map(route => route.edited)).toEqual([false, false])
  })
  it('lifts an altitude over a hill in one drag, and lets it down past it', () => {
    const desk = open('alps')
    desk.setMode(5, 'altitude')
    const before = desk.waypoints()[5], map = terrainOf('alps')
    let hill = { x: 0, z: 0, y: -Infinity }
    for (let x = -8000; x <= 8000; x += 500) for (let z = -8000; z <= 8000; z += 500) { const y = groundAt(map, x, z); if (y > hill.y) hill = { x, z, y } }
    desk.begin(); desk.move(5, hill.x, hill.z, false)
    expect(desk.waypoints()[5].y).toBeGreaterThan(groundAt(map, hill.x, hill.z) + 30)
    desk.move(5, before.x, before.z, false)
    expect(desk.waypoints()[5]).toEqual(before)
  })
  it('changes how a height is named without moving the line', () => {
    const desk = open('alps'), y = desk.place(8)!.y
    desk.setMode(8, 'altitude'); expect(desk.place(8)!.y).toBeCloseTo(y, -1)
    desk.setMode(8, 'ground'); expect(Math.abs(desk.place(8)!.y - y)).toBeLessThan(3)
    desk.raise(8, y + 300); expect(Math.abs(desk.place(8)!.y - y - 300)).toBeLessThan(3)
  })
  it('shows players no waypoint until it is chosen, and keeps the choice through every other edit', () => {
    const desk = open('falls'), line = desk.line()!, seen = () => desk.waypoints().flatMap((point, i) => point.guide ? [i] : [])
    expect(seen()).toEqual([])
    desk.setGuide(4, true); desk.setGuide(9, true)
    expect(seen()).toEqual([4, 9]); expect(desk.line()!.points).toEqual(line.points)
    desk.setMode(4, 'ground'); desk.raise(4, desk.place(4)!.y + 50); desk.setMode(4, 'auto'); desk.setMode(4, 'altitude')
    desk.begin(); desk.move(4, desk.waypoints()[4].x + 100, desk.waypoints()[4].z)
    expect(seen()).toEqual([4, 9])
    desk.insert((desk.line()!.marks[5] + desk.line()!.marks[6]) / 2)
    expect(seen()).toEqual([4, 10])
    desk.setGuide(4, false); expect(seen()).toEqual([10]); expect(desk.waypoints()[4]).not.toHaveProperty('guide')
    desk.undo(); expect(seen()).toEqual([4, 10])
    expect(parseWaypoints(JSON.parse(JSON.stringify(desk.waypoints())))).toEqual(desk.waypoints())
    expect(parseWaypoints([{ x: 1, z: 2, guide: 'yes' }, { x: 3, z: 4, guide: false }])).toEqual([{ x: 1, z: 2 }, { x: 3, z: 4 }])
  })
  it('puts a waypoint on the line where it was asked for', () => {
    const desk = open('falls'), line = desk.line()!, s = (line.marks[20] + line.marks[21]) / 2, on = line.at(s, { x: 0, y: 0, z: 0 }), count = desk.waypoints().length
    desk.insert(s)
    expect(desk.point).toBe(21); expect(desk.waypoints()).toHaveLength(count + 1)
    const at = desk.place(21)!
    expect(Math.hypot(at.x - on.x, at.y - on.y, at.z - on.z)).toBeLessThan(3)
    desk.remove(21)
    expect(desk.waypoints()).toEqual(routesOf('falls').parts.shared.concat(routesOf('falls').parts.gorge))
  })
  it('keeps waypoints inside the map, and two of them at least', () => {
    const desk = open('alps')
    desk.begin(); desk.move(0, 1e9, -1e9)
    const { x1, z0 } = mapBox('alps')
    expect(desk.waypoints()[0]).toMatchObject({ x: Math.round(x1), z: Math.round(z0) })
    desk.add('Mine', { x: 0, z: 0 }, { x: 3000, z: 0 })
    expect(desk.canRemove(0)).toBe(false)
    desk.append(5000, 2000)
    expect(desk.canRemove(0)).toBe(true)
  })
  it('draws, names and removes a route of its own, on a map without any', () => {
    const desk = open('alpine-island')
    expect(desk.routes()).toEqual([]); expect(desk.line()).toBeNull()
    desk.setEdit('top'); expect(desk.edit).toBe('off')
    desk.add('First', { x: 0, z: 0 }, { x: 5000, z: 1000 }); desk.rename('Lake run')
    expect(desk.route()?.name).toBe('Lake run'); expect(desk.line()!.length).toBeGreaterThan(5000)
    desk.removeRoute(); expect(desk.routes()).toEqual([])
    desk.undo(); expect(desk.routes()).toHaveLength(1)
  })
  it('takes a whole route from outside and cuts it where the shared part ends', () => {
    const desk = open('falls'), list = desk.waypoints().map(point => ({ ...point })), { shared } = routesOf('falls').parts, valley = desk.waypoints('valley')
    list[2].x += 100
    expect(desk.replace(list)).toBe(true)
    expect(desk.waypoints()).toEqual(list)
    expect(desk.waypoints('valley')).toHaveLength(valley.length)
    expect(desk.waypoints('valley')[shared.length]).toEqual(valley[shared.length])
    expect(desk.replace([list[0]])).toBe(false)
  })
  it('keeps the edits for the next visit', () => {
    const desk = open('alps')
    desk.begin(); desk.move(4, 1000, 1200); desk.setClearance(200); desk.showRoute('strike', false)
    const kept = parseStore(JSON.stringify(studioStore()))
    saveStudio({ routes: {} }); saveStudio({ routes: kept.routes })
    const next = open('alps')
    expect(next.waypoints()[4]).toEqual({ x: 1000, z: 1200 })
    expect(next.routes().map(({ clearance, shown }) => [clearance, shown])).toEqual([[200, true], [110, false]])
  })
  it('does not lose an edit to another window that keeps saving its camera', () => {
    let kept: string | null = null
    vi.stubGlobal('localStorage', { getItem: () => kept, setItem: (_: string, value: string) => { kept = value } })
    try {
      saveStudio({ mapId: 'alps' })
      const desk = open('alps')
      desk.setClearance(300)
      // The other window reads, then writes with a shot of its own.
      kept = JSON.stringify({ ...JSON.parse(kept!), shots: { falls: { x: 1, y: 2, z: 3, heading: 4, pitch: 5 } } })
      saveStudio({ speed: 500 })
      expect(JSON.parse(kept!)).toMatchObject({ speed: 500, shots: { falls: { x: 1 } }, routes: { alps: { clearance: { checkpoint: 300 } } } })
    } finally { vi.unstubAllGlobals() }
  })
  it('reads waypoints in both forms and refuses the rest', () => {
    expect(parseWaypoints([{ x: 1, z: 2 }, [3, 4, 90], { x: 5, z: 6, y: 700, agl: 3 }])).toEqual([{ x: 1, z: 2 }, { x: 3, z: 4, agl: 90 }, { x: 5, z: 6, y: 700 }])
    for (const bad of [null, [], {}, [{ x: 1 }], [{ x: 'a', z: 2 }]]) expect(parseWaypoints(bad)).toBeNull()
    expect(parseStore('{"routes":{"alps":{"own":[{"id":"a","name":"A"}],"parts":{"a":[[0,0]]},"clearance":{"a":"x"},"hidden":[3]}}}').routes.alps).toEqual({ parts: { a: [{ x: 0, z: 0 }] }, clearance: {}, own: [], hidden: [] })
  })
})

describe('the flight along a route', () => {
  it('points down the line and banks into the turn', () => {
    const line = buildLine(flat, {}, 150), pose = createRoutePose(), s = line.marks[1]
    routePose(line, s, 250, pose)
    // Heading north and turning left, to the west: the lift leans that way.
    expect(pose.ahead.x).toBeGreaterThan(.9); expect(pose.up.z).toBeLessThan(-.05); expect(pose.up.y).toBeGreaterThan(.3)
    expect(new Vector3(1, 0, 0).applyQuaternion(pose.orientation).distanceTo(pose.ahead)).toBeLessThan(1e-3)
  })
  it('flies on its back only where the line bends down hard, and rolls there no faster than a jet can', () => {
    const inverted: Record<string, number> = {}
    for (const { name, map, points, clearance, passages } of built()) {
      const line = buildLine(points, map, clearance, passages), pose = createRoutePose()
      let last = 0, back = false
      inverted[name] = 0
      for (let s = 0; s <= line.length; s += 5) {
        routePose(line, s, 250, pose)
        if (s) expect(Math.abs(pose.bank - last) * 250 / 5, `${name} at ${s}`).toBeLessThan(260 * Math.PI / 180)
        last = pose.bank
        const now = Math.cos(pose.bank) < -.8
        if (now && !back) inverted[name]++
        // The roll begins and ends within half a kilometre of the bend that asks for it.
        if (now) expect(Math.min(...Array.from({ length: 41 }, (_, i) => line.turn(Math.min(line.length, Math.max(0, s - 500 + i * 25))).y)), `${name} at ${s}`).toBeLessThan(0)
        back = now
      }
    }
    // Over the top of the falls, and never round rings that lie level.
    expect(inverted['falls gorge']).toBeGreaterThan(0); expect(inverted['falls gorge']).toBeLessThan(6)
    expect(inverted['flat-range easy']).toBe(0); expect(inverted['flat-range hard']).toBe(0)
    expect(inverted['alps checkpoint']).toBeLessThan(16)
  })
  it('stays upright when it flies too slowly for the bend to be hard', () => {
    const { map, points, clearance, passages } = built().find(route => route.name === 'alps checkpoint')!, line = buildLine(points, map, clearance, passages), pose = createRoutePose()
    for (let s = 0; s <= line.length; s += 25) { routePose(line, s, 90, pose); expect(Math.cos(pose.bank), `${s}`).toBeGreaterThan(0) }
  })
  it('flies to the end at the speed that was set, then stops there', () => {
    const desk = open('alps'), view = createStudioView(), ride = createRide(desk, view, () => { })
    desk.play()
    for (let i = 0; i < 60; i++) ride.step(1 / 60)
    expect(desk.ride.s).toBeGreaterThan(200); expect(desk.ride.s).toBeLessThan(255)
    expect(view.camera).toBe('ride'); expect(view.eye.distanceTo(ride.pose.position)).toBeLessThan(60)
    desk.seek(desk.line()!.length - STEP); desk.play()
    for (let i = 0; i < 60; i++) ride.step(1 / 60)
    expect(desk.ride).toMatchObject({ playing: false, on: true, s: desk.line()!.length })
  })
  it('slides along the route while it is edited, without starting the flight', () => {
    const desk = open('alps')
    desk.setEdit('scene'); desk.seek(12_000)
    expect(desk.ride).toMatchObject({ s: 12_000, on: false, playing: false }); expect(desk.edit).toBe('scene')
    desk.seek(1e9); expect(desk.ride.s).toBe(desk.line()!.length)
    desk.seek(12_000); desk.play()
    expect(desk.ride).toMatchObject({ s: 12_000, on: true }); expect(desk.edit).toBe('off')
  })
  it('looks at a place from over the line before it, off both ends too', () => {
    for (const { name, map, points, clearance, passages } of built()) {
      const line = buildLine(points, map, clearance, passages)
      for (const s of [0, line.length / 3, line.length]) {
        const { eye, at } = shotAlong(line, s), far = Math.hypot(eye.x - at.x, eye.z - at.z)
        expect(far, name).toBeGreaterThan(100); expect(far, name).toBeLessThan(490)
      }
    }
  })
  it('gives the camera up as soon as something else moves it', () => {
    const desk = open('alps'), view = createStudioView()
    let ended = 0
    const ride = createRide(desk, view, () => { ended++ })
    desk.play(); ride.step(1 / 60); ride.step(1 / 60)
    view.eye.x += 500; ride.step(1 / 60)
    expect(ended).toBe(1); expect(desk.ride.on).toBe(false); expect(view.ride).toBeNull(); expect(view.camera).toBe('free')
  })
})
