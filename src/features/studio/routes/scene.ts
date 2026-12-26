/*
The routes in the world: a line of constant width on the screen for each, dim where the ground hides it. Under
the route being edited in the scene hangs a thin curtain down to the ground, which shows how high the line runs.
Drawn by the flight scene with everything else (StudioView.overlay), so clouds and haze lie over it as over a jet.
*/
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshBasicMaterial, type Group } from 'three'
import { Line2 } from 'three/examples/jsm/lines/Line2.js'
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import type { RouteDesk } from './desk'
import type { RouteLine } from './line'
import { BLOCKED } from './plan'

interface Drawn { line: RouteLine | null; colour: string; geometry: LineGeometry; seen: Line2; hidden: Line2 }

export function createRouteLines(desk: RouteDesk, group: Group) {
  const drawn = new Map<string, Drawn>(), blocked = new Color(BLOCKED)
  const curtain = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ transparent: true, opacity: .2, side: DoubleSide, depthWrite: false, fog: false }))
  curtain.frustumCulled = false; curtain.visible = false; curtain.renderOrder = 18
  group.add(curtain)
  let hung: RouteLine | null = null

  const make = (): Drawn => {
    const geometry = new LineGeometry()
    const of = (opacity: number, depthTest: boolean, order: number) => {
      const line = new Line2(geometry, new LineMaterial({ vertexColors: true, transparent: true, opacity, depthTest, depthWrite: false, fog: false }))
      line.frustumCulled = false; line.renderOrder = order
      group.add(line)
      return line
    }
    return { line: null, colour: '', geometry, seen: of(.95, true, 20), hidden: of(.2, false, 19) }
  }
  const drop = ({ geometry, seen, hidden }: Drawn) => {
    group.remove(seen, hidden)
    geometry.dispose(); seen.material.dispose(); hidden.material.dispose()
  }
  const paint = (entry: Drawn, line: RouteLine, colour: string) => {
    const own = new Color(colour), n = line.ground.length, colours = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) (line.blocked[i] ? blocked : own).toArray(colours, i * 3)
    // The geometry keeps the size of its first buffers, so another count needs another one.
    if (entry.line && entry.line.ground.length !== n) { entry.geometry.dispose(); entry.geometry = entry.seen.geometry = entry.hidden.geometry = new LineGeometry() }
    entry.geometry.setPositions(line.points); entry.geometry.setColors(colours)
    entry.line = line; entry.colour = colour
  }
  const hang = (line: RouteLine) => {
    const n = line.ground.length, positions = new Float32Array(n * 6), index = new Uint32Array((n - 1) * 6)
    for (let i = 0; i < n; i++) {
      const [x, y, z] = line.points.subarray(i * 3, i * 3 + 3)
      positions.set([x, y, z, x, Math.min(y, line.ground[i]), z], i * 6)
      if (i < n - 1) index.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3], i * 6)
    }
    curtain.geometry.dispose(); curtain.geometry = new BufferGeometry()
    curtain.geometry.setAttribute('position', new BufferAttribute(positions, 3)); curtain.geometry.setIndex(new BufferAttribute(index, 1))
    hung = line
  }

  return {
    /** Once a frame: brings what is drawn up to date with the desk. */
    update() {
      const lines = desk.active && desk.view.lines, routes = lines ? desk.routes().filter(route => route.shown) : []
      for (const [id, entry] of drawn) if (!routes.some(route => route.id === id)) { drop(entry); drawn.delete(id) }
      for (const route of routes) {
        const line = desk.line(route.id)
        if (!line) continue
        let entry = drawn.get(route.id)
        if (!entry) drawn.set(route.id, entry = make())
        if (entry.line !== line || entry.colour !== route.colour) paint(entry, line, route.colour)
        const own = route.id === desk.selected
        entry.seen.material.linewidth = own ? 4 : 2.5; entry.hidden.material.linewidth = own ? 3 : 1.5
        entry.seen.renderOrder = own ? 21 : 20
      }
      const own = desk.edit === 'scene' && lines ? desk.route() : undefined, line = own ? desk.line() : null
      curtain.visible = !!line
      if (line && line !== hung) hang(line)
      if (own) curtain.material.color.set(own.colour)
    },
    dispose() {
      drawn.forEach(drop); drawn.clear()
      group.remove(curtain); curtain.geometry.dispose(); curtain.material.dispose()
    },
  }
}
