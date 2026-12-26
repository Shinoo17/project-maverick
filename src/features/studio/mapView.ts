/*
A window on a map seen from above, north (+X) up: the minimap, and the top view the routes are edited on.
It moves and zooms, and draws the relief (relief.ts) under whatever the caller draws over it. The whole map
comes first; once the hand rests, the window on screen is drawn again in its own detail.
*/
import type { TerrainMap } from '../../game/flight/terrain'
import { mapBox, terrainOf, type MapBox } from './places'
import { drawRelief, type MapWindow, type Relief } from './relief'

/** Closest zoom, metres from the centre to each side. */
const MIN_HALF = 300
/** Picture of a whole map, and milliseconds of relief a frame. */
const PIXELS = 300, SLICE = 5

/** Drawn pictures of whole maps, so coming back to one is instant. */
const whole = new Map<string, Relief>()

function paint(relief: Relief) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = relief.size
  canvas.getContext('2d')!.putImageData(new ImageData(relief.pixels, relief.size, relief.size), 0, 0)
  return { canvas, window: relief.window }
}

export class MapView {
  readonly map: TerrainMap
  readonly box: MapBox
  readonly full: MapWindow
  /** `half` belongs to the shorter side of the canvas. */
  window: MapWindow
  private moved = 0
  private layers: ReturnType<typeof paint>[]
  private work: Generator<undefined, Relief> | null = null
  private wanted: string
  /** Of the last frame: canvas pixels a metre, a CSS pixel, and the canvas. */
  scale = 1; unit = 1; width = 1; height = 1

  /** `detail`: pixels of the picture of the window. More than the whole map's: that is drawn again too.
   * `framed`: the map alone, without the land around it. */
  constructor(private readonly mapId: string, private readonly detail = PIXELS, private readonly framed = false) {
    this.map = terrainOf(mapId)
    const box = this.box = mapBox(mapId)
    this.full = { x: (box.x0 + box.x1) / 2, z: (box.z0 + box.z1) / 2, half: Math.max(box.x1 - box.x0, box.z1 - box.z0) / 2 }
    this.window = { ...this.full }
    const kept = whole.get(mapId)
    this.layers = kept ? [paint(kept)] : []
    this.wanted = kept ? 'whole' : ''
  }
  get isWhole() { return this.window.half === this.full.half && this.window.x === this.full.x && this.window.z === this.full.z }
  /** `now`: draw its detail without waiting for the hand to rest. */
  show(window: MapWindow, now = false) { this.window = window; this.moved = now ? 0 : performance.now() }
  px(z: number) { return (z - this.window.z) * this.scale + this.width / 2 }
  py(x: number) { return this.height / 2 - (x - this.window.x) * this.scale }
  /** The place under a point of the canvas, in CSS pixels from its corner. */
  at(left: number, top: number) { return { x: this.window.x + (this.height / 2 - top * this.unit) / this.scale, z: this.window.z + (left * this.unit - this.width / 2) / this.scale } }
  drag(dx: number, dy: number) { const k = this.unit / this.scale; this.show({ ...this.window, x: this.window.x + dy * k, z: this.window.z - dx * k }) }
  /** Zooms about a point of the canvas. */
  zoom(factor: number, left = this.width / this.unit / 2, top = this.height / this.unit / 2) {
    const half = Math.min(this.full.half, Math.max(MIN_HALF, this.window.half * factor)), about = this.at(left, top), k = half / this.window.half
    this.show(half === this.full.half ? { ...this.full } : { x: about.x + (this.window.x - about.x) * k, z: about.z + (this.window.z - about.z) * k, half })
  }
  wheel(deltaY: number, left: number, top: number) { this.zoom(Math.exp(Math.max(-60, Math.min(60, deltaY)) * .006), left, top) }

  /** Fits the canvas to its element, draws the relief, and carries on with the next picture. False while the element has no size. */
  draw(element: HTMLCanvasElement, context: CanvasRenderingContext2D) {
    const { clientWidth, clientHeight } = element, ratio = Math.min(2, devicePixelRatio), width = Math.round(clientWidth * ratio), height = Math.round(clientHeight * ratio)
    if (!width || !height) return false
    if (element.width !== width || element.height !== height) { element.width = width; element.height = height }
    const { window, box } = this, short = Math.min(width, height), stretch = Math.max(width, height) / short, now = performance.now()
    this.width = width; this.height = height; this.unit = width / clientWidth; this.scale = short / (2 * window.half)
    const key = this.isWhole && this.detail <= PIXELS ? 'whole' : `${window.x}/${window.z}/${window.half * stretch}`
    if (!this.work && this.wanted !== key && (!this.layers.length || key !== 'whole') && now - this.moved > 220) {
      const inside = (x: number, z: number) => x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1
      this.wanted = this.layers.length ? key : 'whole'
      this.work = this.wanted === 'whole' ? drawRelief(this.map, this.full, PIXELS, inside) : drawRelief(this.map, { ...window, half: this.isWhole ? window.half : window.half * stretch }, this.detail, inside)
    } else if (this.work && this.wanted !== key && this.wanted !== 'whole') this.work = null
    for (const until = now + SLICE; this.work && performance.now() < until;) {
      const next = this.work.next()
      if (!next.done) continue
      if (this.wanted === 'whole') whole.set(this.mapId, next.value)
      this.layers = [...this.layers.slice(0, 1), paint(next.value)]
      this.work = null
    }
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.fillStyle = '#0c141b'; context.fillRect(0, 0, width, height)
    context.save()
    if (this.framed) { context.beginPath(); context.rect(this.px(box.z0), this.py(box.x1), (box.z1 - box.z0) * this.scale, (box.x1 - box.x0) * this.scale); context.clip() }
    for (const { canvas, window: at } of this.layers) {
      const side = 2 * at.half * this.scale
      context.drawImage(canvas, this.px(at.z - at.half), this.py(at.x + at.half), side, side)
    }
    context.restore()
    context.lineWidth = this.unit; context.strokeStyle = 'rgba(174,201,211,.5)'
    context.strokeRect(this.px(box.z0), this.py(box.x1), (box.z1 - box.z0) * this.scale, (box.x1 - box.x0) * this.scale)
    return true
  }
}

/** The free camera and what it sees. */
export function drawEye(context: CanvasRenderingContext2D, map: MapView, view: { eye: { x: number; z: number }; heading: number; fov: number }, colour: string) {
  context.save(); context.translate(map.px(view.eye.z), map.py(view.eye.x)); context.rotate(view.heading * Math.PI / 180); context.scale(map.unit, map.unit)
  const spread = Math.min(1.3, view.fov * Math.PI / 360 * 1.5)
  context.fillStyle = 'rgba(154,215,232,.28)'; context.beginPath(); context.moveTo(0, 0); context.arc(0, 0, 46, -Math.PI / 2 - spread, -Math.PI / 2 + spread); context.fill()
  context.fillStyle = colour; context.strokeStyle = '#050709'; context.lineWidth = 1.5; context.beginPath(); context.arc(0, 0, 4.5, 0, 7); context.fill(); context.stroke(); context.restore()
}
/** An aircraft from above. */
export function drawJet(context: CanvasRenderingContext2D, map: MapView, at: { x: number; z: number }, heading: number, colour: string) {
  context.save(); context.translate(map.px(at.z), map.py(at.x)); context.rotate(heading); context.scale(map.unit, map.unit)
  context.fillStyle = colour; context.strokeStyle = 'rgba(5,7,9,.8)'; context.lineWidth = 1
  context.beginPath(); context.moveTo(0, -8); context.lineTo(5, 6); context.lineTo(0, 3); context.lineTo(-5, 6); context.closePath(); context.fill(); context.stroke(); context.restore()
}
