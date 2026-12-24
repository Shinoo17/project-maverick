/*
Builds the small 3D map of an Arcade stage: a picture of the ground draped over its heights, with
the mission on top. Both pictures and the mission's data come from scripts/arcade-charts.ts.
It is a light stand-in until the stages are built: one unlit mesh, and thin tubes for the lines.
Cyan is the player, red the threat, white the ground to hold.

The map is 16 units wide, x to the picture's right, z to its foot, y up. `place` turns picture
pixels and metres into that space.
*/
import { BufferAttribute, CatmullRomCurve3, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, QuadraticBezierCurve3, Shape, ShapeGeometry, SRGBColorSpace, Texture, TubeGeometry, Vector2, Vector3, type Curve } from 'three'
import type { ArcadeModeId } from '../../content/arcade/modes'
import { chartSize, type StageChart } from '../../content/arcade/missions'
import { jetShape } from '../../features/arcade/missionFlight'

const own = 0x9ad7e8, hostile = 0xff8a80, white = 0xdae2e6
const pixels = 16 / chartSize.width

/** `role` picks the label's look (mission.css) and its text (MissionMap). Earlier marks win when two labels meet. */
export interface MapMark { role: 'start' | 'finish' | 'peak' | 'distance' | 'point' | 'radar' | 'zone' | 'wave'; value?: number; at: Vector3 }
export interface MissionMapModel {
  group: Group
  marks: MapMark[]
  /** The route, and the jet that flies it. */
  route?: Curve<Vector3>
  jet?: Mesh
  /** Missiles on their way in, each on its own curve. */
  missiles: { mesh: Mesh; path: Curve<Vector3> }[]
  rotors: Group[]
  /** Map units per metre along the ground. */
  unitsPerMetre: number
  /** Shrinks a long mission so it stays between the page's two text columns. */
  fit: number
  dispose(): void
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`missionMap: could not load "${url}"`))
    image.src = url
  })
}

export async function loadMissionMap(chart: StageChart, modeId: ArcadeModeId, pictureUrl: string, heightUrl: string): Promise<MissionMapModel> {
  const [picture, heights] = await Promise.all([loadImage(pictureUrl), loadImage(heightUrl)])
  const { width: columns, height: rows } = heights
  const canvas = document.createElement('canvas')
  canvas.width = columns; canvas.height = rows
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('missionMap: no 2D canvas to read the heights with')
  context.drawImage(heights, 0, 0)
  const grey = context.getImageData(0, 0, columns, rows).data

  const unitsPerMetre = pixels / chart.metresPerPixel, up = unitsPerMetre * chart.lift
  const { width, height } = chartSize
  /** Ground height in metres at a picture pixel. */
  const ground = (x: number, y: number) => {
    const i = Math.min(columns - 1, Math.max(0, Math.floor(x / width * columns))), j = Math.min(rows - 1, Math.max(0, Math.floor(y / height * rows)))
    return grey[(j * columns + i) * 4] / 255 * chart.peak
  }
  const place = (x: number, y: number, metres: number) => new Vector3((x - width / 2) * pixels, metres * up, (y - height / 2) * pixels)

  const group = new Group(), marks: MapMark[] = [], missiles: MissionMapModel['missiles'] = [], rotors: Group[] = []
  const garbage: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(item: T) => { garbage.push(item); return item }
  const paint = (color: number, opacity = 1) => keep(new MeshBasicMaterial({ color, side: DoubleSide, transparent: opacity < 1, opacity }))

  // Ground
  const terrain = keep(new PlaneGeometry(16, 16 * height / width, columns - 1, rows - 1).rotateX(-Math.PI / 2))
  const position = terrain.attributes.position as BufferAttribute
  for (let i = 0; i < position.count; i++) position.setY(i, grey[i * 4] / 255 * chart.peak * up)
  const texture = keep(new Texture(picture))
  texture.colorSpace = SRGBColorSpace; texture.anisotropy = 8; texture.needsUpdate = true
  group.add(new Mesh(terrain, keep(new MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.01 }))))

  /** A line that shows faintly through the rock in front of it. */
  const line = (curve: Curve<Vector3>, color: number, radius: number, closed = false) => {
    const tube = keep(new TubeGeometry(curve, closed ? 120 : 300, radius, 6, closed))
    const ghost = new Mesh(tube, keep(new MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthTest: false })))
    ghost.renderOrder = 1
    group.add(new Mesh(tube, paint(color)), ghost)
  }
  const jetGeometry = keep(new ShapeGeometry(new Shape().setFromPoints(jetShape.slice(1, -1).split('L').map(pair => { const [x, y] = pair.split(' ').map(Number); return new Vector2(x, y) }))).rotateX(-Math.PI / 2).scale(0.017, 0.017, 0.017))
  const addJet = (color: number, at?: Vector3) => {
    const jet = new Mesh(jetGeometry, keep(new MeshBasicMaterial({ color, side: DoubleSide, transparent: true, depthTest: false })))
    jet.renderOrder = 3
    if (at) jet.position.copy(at)
    group.add(jet)
    return jet
  }
  const reach: Vector3[] = []

  let route: Curve<Vector3> | undefined, jet: Mesh | undefined
  if (chart.route) {
    const path = chart.route.slice(1).split('L').map(pair => pair.split(' ').map(Number)), last = path.length - 1
    const { profile, points } = chart
    // Heights along the way: the example flight, else the points' heights, else a smooth line over the ground.
    const along = (points ?? []).map(point => ({ alt: point.alt, i: path.reduce((best, p, i) => Math.hypot(p[0] - point.x, p[1] - point.y) < Math.hypot(path[best][0] - point.x, path[best][1] - point.y) ? i : best, 0) }))
    const around = (i: number, reach: number) => path.slice(Math.max(0, i - reach), i + reach + 1)
    const cruise = path.map((_, i) => Math.max(...around(i, 6).map(([x, y]) => ground(x, y))) + 150)
    const metres = path.map((_, i) => {
      if (profile) return profile.flight[Math.round(i / last * (profile.flight.length - 1))]
      if (!along.length) { const near = cruise.slice(Math.max(0, i - 9), i + 10); return near.reduce((sum, h) => sum + h, 0) / near.length }
      const next = along.findIndex(point => point.i >= i), b = along[next < 0 ? along.length - 1 : next], a = along[Math.max(0, (next < 0 ? along.length : next) - 1)]
      return b.i <= a.i ? b.alt : a.alt + (b.alt - a.alt) * (i - a.i) / (b.i - a.i)
    })
    const way = path.map(([x, y], i) => place(x, y, metres[i] + 30))
    route = new CatmullRomCurve3(way)
    line(route, modeId === 'interception' ? hostile : own, 0.02)
    reach.push(...way)
    if (modeId !== 'interception') marks.push({ role: 'start', at: way[0] })
    if (modeId !== 'interception' && modeId !== 'silent-strike') marks.push({ role: 'finish', at: way[last] })
    if (profile && modeId === 'terrain-hugging') {
      const top = profile.walls.indexOf(Math.max(...profile.walls)), [cx, cy] = path[Math.round(top / (profile.walls.length - 1) * last)], r = 400 / chart.metresPerPixel
      let best = { x: cx, y: cy, metres: 0 }
      for (let x = cx - r; x <= cx + r; x += 3) for (let y = cy - r; y <= cy + r; y += 3) if (Math.hypot(x - cx, y - cy) <= r && ground(x, y) > best.metres) best = { x, y, metres: ground(x, y) }
      marks.push({ role: 'peak', value: profile.walls[top], at: place(best.x, best.y, best.metres) })
      const step = distanceStep(chart.length!)
      for (let d = step; d < chart.length! * 0.94; d += step) marks.push({ role: 'distance', value: d / 1000, at: route.getPointAt(d / chart.length!) })
    }
    points?.forEach((point, i) => marks.push({ role: 'point', value: i + 1, at: place(point.x, point.y, point.alt + 30) }))
    jet = addJet(modeId === 'interception' ? hostile : 0xffffff)
  }

  const { zone } = chart
  if (zone) {
    // Level, so rock on the way does not dent it; it shows through where rock is higher.
    const spots = Array.from({ length: 48 }, (_, i) => { const a = i / 48 * Math.PI * 2; return [zone.x + Math.cos(a) * zone.r, zone.y + Math.sin(a) * zone.r] })
    const level = spots.map(([x, y]) => ground(x, y)).sort((a, b) => a - b)[24] + 60
    const ring = spots.map(([x, y]) => place(x, y, level))
    line(new CatmullRomCurve3(ring, true), modeId === 'interception' ? own : white, 0.016, true)
    reach.push(...ring)
    if (modeId === 'interception') marks.push({ role: 'zone', at: place(zone.x, zone.y, ground(zone.x, zone.y) + 40) })
  }
  if (chart.start) { const at = place(chart.start.x, chart.start.y, ground(chart.start.x, chart.start.y) + 200); addJet(own, at); reach.push(at) }
  else if (zone) addJet(own, place(zone.x, zone.y, ground(zone.x, zone.y) + 250)).rotation.y = Math.PI / 2

  const cone = keep(new ConeGeometry(0.1, 0.22, 4)), dart = keep(new ConeGeometry(0.035, 0.2, 6).rotateX(Math.PI / 2))
  chart.sites?.forEach((site, i) => {
    const from = place(site.x, site.y, ground(site.x, site.y)), into = place(zone!.x, zone!.y, ground(zone!.x, zone!.y) + 250), way = into.clone().sub(from)
    const launcher = new Mesh(cone, paint(hostile))
    launcher.position.copy(from).y += 0.11
    group.add(launcher)
    // Ends short of the aircraft, bent to one side and over the ground between.
    const end = from.clone().addScaledVector(way, 0.86), bend = from.clone().addScaledVector(way, 0.5).add(new Vector3(-way.z, 0, way.x).multiplyScalar(i % 2 ? 0.16 : -0.16))
    bend.y = Math.max(from.y, into.y) + 0.7
    const path = new QuadraticBezierCurve3(from, bend, end)
    group.add(new Mesh(keep(new TubeGeometry(path, 60, 0.008, 5)), paint(hostile, 0.5)))
    const mesh = new Mesh(dart, paint(hostile))
    group.add(mesh); missiles.push({ mesh, path }); reach.push(from)
  })

  const arrow = keep(new ShapeGeometry(new Shape([[0, 0.34], [0.2, 0], [0.07, 0.04], [0.07, -0.34], [-0.07, -0.34], [-0.07, 0.04], [-0.2, 0]].map(([x, y]) => new Vector2(x, y)))).rotateX(-Math.PI / 2))
  chart.waves?.forEach((wave, i) => {
    // The angle runs clockwise from the picture's top; the arrow points into the arena.
    const a = wave.angle * Math.PI / 180, r = zone!.r + 0.5 / pixels, x = zone!.x + Math.sin(a) * r, y = zone!.y - Math.cos(a) * r
    const at = place(x, y, Math.max(ground(x, y), ground(zone!.x, zone!.y)) + 200), mesh = new Mesh(arrow, keep(new MeshBasicMaterial({ color: hostile, side: DoubleSide, transparent: true, depthTest: false })))
    mesh.position.copy(at); mesh.rotation.y = Math.PI - a; mesh.renderOrder = 2
    group.add(mesh); marks.push({ role: 'wave', value: i + 1, at: at.clone().add(new Vector3(Math.sin(a), 0, -Math.cos(a)).multiplyScalar(0.55)) }); reach.push(at)
  })

  if (chart.radar) {
    const at = place(chart.radar.x, chart.radar.y, ground(chart.radar.x, chart.radar.y)), mast = new Mesh(keep(new CylinderGeometry(0.012, 0.03, 0.4, 6)), paint(hostile))
    mast.position.copy(at).y += 0.2
    group.add(mast); marks.push({ role: 'radar', at: at.clone().setY(at.y + 0.4) })
  }

  if (chart.dots) {
    // Wind turbines, drawn larger than life.
    const mast = keep(new CylinderGeometry(0.007, 0.014, 0.36, 6)), blade = keep(new PlaneGeometry(0.018, 0.19).translate(0, 0.095, 0)), metal = paint(white)
    for (const dot of chart.dots) {
      const turbine = new Group(), rotor = new Group(), tower = new Mesh(mast, metal)
      turbine.position.copy(place(dot.x, dot.y, ground(dot.x, dot.y)))
      tower.position.y = 0.18; rotor.position.set(0, 0.36, 0.02)
      for (let k = 0; k < 3; k++) { const arm = new Mesh(blade, metal); arm.rotation.z = k * Math.PI * 2 / 3; rotor.add(arm) }
      turbine.add(tower, rotor); group.add(turbine); rotors.push(rotor)
    }
  }

  // Centre the mission between the text columns. What lies nearer the camera appears wider.
  const xs = reach.map(at => at.x * (1 + at.z * 0.07)), left = Math.min(...xs), right = Math.max(...xs)
  group.position.x = -(left + right) / 2
  return { group, marks, route, jet, missiles, rotors, unitsPerMetre, fit: Math.min(1, 9.1 / (right - left)), dispose: () => garbage.forEach(item => item.dispose()) }
}

/** Metres between two distance marks. */
export const distanceStep = (length: number) => length > 12_000 ? 4000 : 2000
