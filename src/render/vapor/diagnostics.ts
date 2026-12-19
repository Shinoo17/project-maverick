import { BufferGeometry, Color, Float32BufferAttribute, LineBasicMaterial, LineSegments, Vector3 } from 'three'
import { getAircraft } from '../../content/aircraft'
import type { VaporLabState } from './config'
import { getVaporProfile, mistStations } from './profile'

// Static inspection guides in the same aircraft frame as the layer emitters.
// Rebuild only when the airflow or overlay selection changes.
export function vaporGuides(aircraft: string, lab: VaporLabState, flow: Vector3) {
  const flags = lab.debug, wing = getVaporProfile(aircraft)
  const stations = mistStations[getAircraft(aircraft).presentationId]
  const cyan = new Color(0x54edff), amber = new Color(0xffac30), green = new Color(0x75ff86), violet = new Color(0xdd88ff)
  const vertices: number[] = [], colors: number[] = []
  const line = (a: Vector3, b: Vector3, color: Color) => {
    vertices.push(a.x, a.y, a.z, b.x, b.y, b.z)
    colors.push(color.r, color.g, color.b, color.r, color.g, color.b)
  }
  const arrow = (p: Vector3, dir: Vector3, color: Color) => {
    const end = p.clone().addScaledVector(dir, 14)
    line(p, end, color)
    for (const sign of [-1, 1]) for (const axis of ['y', 'z'] as const) {
      const point = end.clone().addScaledVector(dir, -.72)
      point[axis] += sign * .26
      line(end, point, color)
    }
  }
  if (flags[0]) for (let i = -8; i <= 8; i++) {
    const along = (d: number) => {
      const near = Math.exp(-d * d / 38)
      const y = near * (1.7 - Math.abs(i) * .16 - d * flow.y * .64)
      return new Vector3(0, y, i * 1.1 * (1 + .06 * near)).addScaledVector(flow, d)
    }
    for (let j = -28; j < 50; j++) line(along(j / 2), along((j + 1) / 2), cyan)
  }
  for (const s of [-1, 1]) {
    const mirror = (p: number[]) => new Vector3(p[0], p[1], s * p[2])
    const tip = new Vector3().fromArray(s < 0 ? wing.origins.left : wing.origins.right)
    const fin = mirror(stations.fin), apex = mirror(wing.lex.points[0])
    const path = (d: number) => tip.clone().addScaledVector(flow, d).add(new Vector3(0, -.009*d, -s*.015*d))
    if (flags[1]) {
      line(tip, path(34), amber)
      const downstream = new Vector3(-1, 0, 0).sub(flow)
      line(fin, fin.clone().addScaledVector(flow, 14).addScaledVector(downstream, .16 * 9), amber)
      const core = (d: number) => apex.clone().addScaledVector(flow, d).addScaledVector(downstream, .78 * Math.min(d, 9))
        .add(new Vector3(0, .09 + .31 * (1 - Math.exp(-.48*d)), s * (.63 * (1 - Math.exp(-.38*d)) + .066*d)))
      for (let i = 0; i < 30; i++) line(core(i / 2), core((i + 1) / 2), amber)
    }
    if (flags[2]) {
      const marker = (p: Vector3) => {
        for (const axis of ['x', 'y', 'z'] as const) {
          const delta = new Vector3()
          delta[axis] = .115
          line(p.clone().sub(delta), p.clone().add(delta), amber)
        }
      }
      marker(tip); marker(fin); marker(apex)
      for (let i = 0; i <= 12; i++) {
        marker(mirror(stations.leading).lerp(mirror(stations.outer), i / 12))
        if (i % 2 === 0) marker(mirror(stations.stabilizer).addScaledVector(new Vector3(-2.38, 0, s * 2.26), i / 12))
      }
    }
    if (flags[7]) for (let d = 0; d < 119; d += 2) line(path(d), path(d + 1), violet)
  }
  if (flags[3]) arrow(new Vector3(7, 1, -7.8), flow, cyan)
  if (flags[4]) arrow(new Vector3(-6, 1, 7.8), flow.clone().negate(), green)
  if (flags[5]) {
    const p = new Vector3(0, 1.4, 0)
    const arc = (fraction: number, radius = 4.2) => {
      const a = fraction * lab.inputs.aoa * Math.PI / 180
      return p.clone().addScaledVector(new Vector3(Math.cos(a), -Math.sin(a), 0), radius)
    }
    line(p, arc(0, 8), new Color(0xffffff)); line(p, arc(1, 8), green)
    for (let i = 0; i < 40; i++) line(arc(i / 40), arc((i + 1) / 40), amber)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  const lines = new LineSegments(geometry, new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: .84, depthWrite: false, depthTest: false }))
  lines.renderOrder = 4
  return lines
}
