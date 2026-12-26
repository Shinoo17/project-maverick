/* The routes seen from above, for the minimap and the top view. */
import type { MapView } from '../mapView'
import type { RouteDesk } from './desk'
import { STEP, type RouteLine } from './line'

/** Runs into something. Always with words beside it. */
export const BLOCKED = '#ff5d52'
/** A waypoint that players do not see: how strongly it is drawn, how large against the others, and in what colour. */
export const FAINT = { alpha: .62, size: .82, colour: (route: string) => `color-mix(in srgb, ${route} 30%, #d3dade)` } as const

/** Traces a line, or only its stretches that `only` picks. */
function trace(context: CanvasRenderingContext2D, map: MapView, line: RouteLine, only?: (i: number) => boolean) {
  const { points } = line, n = points.length / 3, skip = Math.max(1, Math.floor(2 * map.unit / (STEP * map.scale)))
  context.beginPath()
  let pen = false
  for (let i = 0; i < n; i += only ? 1 : i + skip >= n && i < n - 1 ? n - 1 - i : skip) {
    if (only && !only(i)) { pen = false; continue }
    const x = map.px(points[i * 3 + 2]), y = map.py(points[i * 3])
    if (pen) context.lineTo(x, y); else context.moveTo(x, y)
    pen = true
  }
}

/** Every route that is shown, the selected one last and wider. */
export function drawRoutes(context: CanvasRenderingContext2D, map: MapView, desk: RouteDesk, width: number) {
  const routes = desk.routes().filter(route => route.shown).sort((a, b) => Number(a.id === desk.selected) - Number(b.id === desk.selected))
  context.save(); context.lineJoin = context.lineCap = 'round'
  for (const route of routes) {
    const line = desk.line(route.id), own = route.id === desk.selected
    if (!line) continue
    trace(context, map, line)
    context.strokeStyle = 'rgba(6,10,14,.75)'; context.lineWidth = (own ? 4.5 : 3.2) * width * map.unit; context.stroke()
    context.strokeStyle = route.colour; context.lineWidth = (own ? 2.4 : 1.4) * width * map.unit; context.stroke()
    if (!own) continue
    trace(context, map, line, i => !!line.blocked[i])
    context.strokeStyle = BLOCKED; context.lineWidth = 4 * width * map.unit; context.stroke()
  }
  context.restore()
}
