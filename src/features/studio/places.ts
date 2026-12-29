/*
What the Studio knows about each map: how far it reaches, and the places worth going to. Everything is
read from the map's own content, so a place moves with the thing it names. A new map works without an
entry here: it gets the default square, its centre and its runway.
*/
import { alpsApproach, alpsHalfWidth, alpsSite } from '../../content/maps/alpsWorld'
import alpsData from '../../content/maps/alps.json'
import { fallsApproach, fallsHalfWidth, fallsRadars } from '../../content/maps/fallsWorld'
import { atBase, islandDish, islandHarbour, islandLake, islandPeak, islandStations, islandVillage } from '../../content/maps/islandLayout'
import { islandApproach, islandHalfWidth } from '../../content/maps/islandWorld'
import { bridges, CANYON, centreDirection, centreZ } from '../../content/maps/canyon'
import { crimsonApproach, crimsonBasins, crimsonHalfWidth, tributaries, vaults } from '../../content/maps/crimson'
import { findMap, trainingMap } from '../../content/maps'
import { coastline, solar, turbines } from '../../content/maps/saltwind'
import type { LocalizedText } from '../../content/schemas'
import { surfaceBelow, waterLevel, type TerrainMap } from '../../game/flight/terrain'
import { EYE_CEILING, EYE_CLEARANCE, eyeFloor, lookAtPlace, type StudioView } from '../../render/studio/studioView'

export interface MapBox { x0: number; x1: number; z0: number; z1: number }
export interface Place {
  id: string
  name: LocalizedText
  x: number
  z: number
  /** Metres over the ground of the point looked at. */
  above: number
  /** Where the camera stands: metres away, and the compass bearing from the place to it. */
  distance: number
  from: number
  /** Metres the camera stands over the point looked at. */
  rise: number
  /** Looked at from inside a passage: `above` is measured under any roof lower than this height. */
  under?: number
  /** Looked at from under water: metres of the camera below the surface. */
  depth?: number
}

/** The part of the simulation's map flags that terrain queries read. */
export function terrainOf(mapId: string): TerrainMap {
  const { island, crimson, canyon, alps, falls } = findMap(mapId)?.world ?? {}
  return { ...(island ? { island: true as const } : {}), ...(crimson ? { crimson: 'free' as const } : {}), ...(canyon ? { canyon: true as const } : {}), ...(alps ? { alps: true as const } : {}), ...(falls ? { falls: true as const } : {}) }
}

const square = (half: number): MapBox => ({ x0: -half, x1: half, z0: -half, z1: half })
export function mapBox(mapId: string): MapBox {
  const { island, crimson, canyon, alps, falls } = findMap(mapId)?.world ?? {}
  if (alps) return square(alpsHalfWidth)
  if (falls) return square(fallsHalfWidth)
  if (island) return square(islandHalfWidth)
  if (crimson) return square(crimsonHalfWidth)
  if (canyon) return { x0: coastline.x - coastline.rx, x1: coastline.x + coastline.rx + 1000, z0: -coastline.rz, z1: coastline.rz }
  return square(trainingMap.radius)
}

const bearing = (x: number, z: number) => (Math.atan2(z, x) * 180 / Math.PI + 360) % 360
const place = (id: string, en: string, th: string, x: number, z: number, above = 20, distance = 900, from = 200, rise = distance * .35): Place =>
  ({ id, name: { en, th }, x, z, above, distance, from, rise })

const gateNames: Record<string, [string, string]> = {
  low: ['Low bridge', 'สะพานต่ำ'], viaduct: ['Viaduct', 'สะพานรถไฟ'], arch: ['Arch bridge', 'สะพานโค้ง'],
  rockarch: ['Rock arch', 'ซุ้มหิน'], dam: ['Dam', 'เขื่อน'], cable: ['Cable bridge', 'สะพานแขวน'],
}

function saltwindPlaces(): Place[] {
  const inGorge = (id: string, en: string, th: string, x: number, height: number, distance: number, rise: number): Place => {
    const { x: dx, z: dz } = centreDirection(x)
    return { ...place(id, en, th, x, centreZ(x), height, distance, bearing(-dx, -dz), rise), under: height + 1 }
  }
  return [
    place('solar', 'Solar tower', 'หอรับแสงอาทิตย์', solar.x, solar.z, solar.height * .6, 900, 235),
    place('turbines', 'Wind farm', 'ฟาร์มกังหันลม', turbines[5].x, turbines[5].z, turbines[5].height, 1700, 250, 200),
    ...bridges.map((bridge, i) => inGorge(`bridge-${i + 1}`, `Canyon bridge ${i + 1}`, `สะพานหุบเขา ${i + 1}`, bridge.x, bridge.deck - 30, 620, 60)),
    ...CANYON.tunnels.map(([from], i) => inGorge(`tunnel-${i + 1}`, `Canyon tunnel ${i + 1}`, `อุโมงค์หุบเขา ${i + 1}`, from, 90, 520, 40)),
    place('buoys', 'River channel buoys', 'ทุ่นร่องน้ำปากแม่น้ำ', 25800, -420, 3, 34, 30, 5),
    { ...place('dive', 'Coast sea bed (dive)', 'พื้นทะเลชายฝั่ง (ดำน้ำ)', 25800, -600, 0, 26, 40, 0), depth: 8 },
    place('delta', 'River delta', 'ปากแม่น้ำ', 23200, -310, 0, 2600, 250),
  ]
}
function islandPlaces(): Place[] {
  const base = atBase(0, -500)
  return [
    place('approach', 'Start over the sea', 'จุดเริ่มเหนือทะเล', islandApproach.x, islandApproach.z, 700, 1200, 100, 200),
    place('base', 'Air base', 'ฐานทัพอากาศ', base.x, base.z, 0, 1300, 200, 380),
    place('dish', 'Giant dish', 'จานยักษ์', islandDish.x, islandDish.z, islandDish.hub, 1500, 55, 260),
    place('peak', 'Summit', 'ยอดเขาสูงสุด', islandPeak.x, islandPeak.z, 0, 3600, 60, 500),
    place('lake', 'Mountain lake', 'ทะเลสาบบนเขา', islandLake.x, islandLake.z, 0, 2600, 95, 420),
    place('village', 'Lake village', 'หมู่บ้านริมทะเลสาบ', islandVillage.x, islandVillage.z, 0, 520, 230, 170),
    { ...place('reef', 'Shallow sea bed (dive)', 'พื้นทะเลน้ำตื้น (ดำน้ำ)', -10720, -1040, 0, 26, 40, 0), depth: 4 },
    place('buoys', 'Harbour channel buoys', 'ทุ่นร่องน้ำท่าเรือ', 2705, 10060, 3, 34, 60, 5),
    place('harbour', 'Harbour', 'ท่าเรือ', islandHarbour.x, islandHarbour.z, 10, 800, 60, 230),
    ...islandStations.map(({ x, z }, i) => place(`station-${i + 1}`, `Radar station ${i + 1}`, `สถานีเรดาร์ ${i + 1}`, x, z, 0, 700, 100)),
  ]
}
function crimsonPlaces(): Place[] {
  return [
    place('approach', 'West approach', 'ทางเข้าทิศตะวันตก', crimsonApproach.x, crimsonApproach.z, 120, 900, 270, 90),
    ...crimsonBasins.map(basin => place(`basin-${basin.id}`, basin.name, basin.name, basin.x, basin.z, 60, 1300, 225)),
    ...vaults.map((vault, i): Place => ({ ...place(`arch-${i + 1}`, `Great arch ${i + 1}`, `ซุ้มหินยักษ์ ${i + 1}`, vault.x, vault.z, vault.opening * .45, vault.span * 1.5, vault.alongX ? 270 : 180, 40), under: vault.opening * .5 })),
    ...tributaries.map((creek, i): Place => {
      const x = creek.sign * creek.entry
      return { ...place(`tunnel-${i + 1}`, `${creek.name} tunnel`, `อุโมงค์ ${creek.name}`, x, creek.z(creek.entry), 70, 420, creek.sign > 0 ? 180 : 0, 30), under: 100 }
    }),
  ]
}
function alpsPlaces(): Place[] {
  return [
    place('approach', 'South lake start', 'จุดเริ่มเหนือทะเลสาบใต้', alpsApproach.x, alpsApproach.z, 80, 900, 160, 60),
    ...alpsData.gates.map(gate => place(`gate-${gate.n}`, ...(gateNames[gate.n] ?? [gate.n, gate.n]), gate.x, gate.z, gate.top ? gate.top * .6 : 30, 560, bearing(-gate.dx, -gate.dz), 70)),
    place('strike', 'Strike clearing', 'ลานเป้าหมายโจมตี', alpsSite.x, alpsSite.z, 5, 1100, bearing(-alpsSite.dx, -alpsSite.dz)),
    ...alpsData.radars.map(([x, z], i) => place(`ridge-${i + 1}`, `Radar ridge ${i + 1}`, `สันเขาเรดาร์ ${i + 1}`, x, z, 0, 700, 225)),
    ...alpsData.falls.slice(0, 3).map((fall, i) => place(`falls-${i + 1}`, `Waterfall ${i + 1}`, `น้ำตก ${i + 1}`, fall[0][0], fall[0][2], 0, 900, bearing(fall[fall.length - 1][0] - fall[0][0], fall[fall.length - 1][2] - fall[0][2]))),
  ]
}
function fallsPlaces(): Place[] {
  return [
    place('approach', 'Start above the plain', 'จุดเริ่มเหนือที่ราบ', fallsApproach.x, fallsApproach.z, 900, 1500, 150, 500),
    place('falls', 'Worldsend Falls', 'น้ำตกสุดขอบโลก', -300, 7300, 900, 4200, 95, 500),
    place('lip', 'Lip of the falls', 'ปากน้ำตก', -1100, 7000, 0, 900, 210, 260),
    place('shadowfall', 'Shadowfall', 'น้ำตกเงา', 5500, 1700, 900, 2600, 20, 400),
    place('split', 'Split of the routes', 'จุดแยกเส้นทาง', -2200, 2954, 0, 1800, 110, 500),
    place('island', 'Roundabout island', 'เกาะวงเวียน', 600, 950, 0, 4200, 100, 900),
    place('gorge', 'Narrow gorge', 'หุบแคบ', 8760, 7430, 100, 1500, 290, 260),
    place('gorge-end', 'End of the gorge', 'ปากหุบ', 9300, 15100, 60, 2400, 100, 420),
    place('rapids', 'Stepped rapids', 'แก่งขั้นบันได', -2600, -11600, 0, 1900, 95, 420),
    place('lake', 'Headwater lake', 'ทะเลสาบต้นน้ำ', -700, -14600, 0, 1500, 90, 160),
    ...fallsRadars.map(({ x, z }, i) => place(`radar-${i + 1}`, `Radar site ${i + 1}`, `จุดวางเรดาร์ ${i + 1}`, x, z, 0, 700, 225)),
  ]
}

export function placesOf(mapId: string): Place[] {
  const { island, crimson, canyon, alps, falls, airfield } = findMap(mapId)?.world ?? {}
  const own = alps ? alpsPlaces() : falls ? fallsPlaces() : crimson ? crimsonPlaces() : island ? islandPlaces() : canyon ? saltwindPlaces() : [place('centre', 'Map centre', 'กลางแผนที่', 0, 0, 0, 1200)]
  if (!airfield) return own
  const { x0, x1, z0, z1, turn = 0 } = airfield.runway, along = x1 - x0 > z1 - z0, length = Math.max(x1 - x0, z1 - z0)
  return [place('runway', 'Runway', 'รันเวย์', (x0 + x1) / 2, (z0 + z1) / 2, 0, length * .8, (along ? 205 : 300) + turn * 180 / Math.PI, length * .22), ...own]
}

/** Ground or water a camera stands over. `y`: seen from this height, so a roof above it does not count. */
export const groundAt = (map: TerrainMap, x: number, z: number, y = Infinity) => Math.max(waterLevel(map, x, z), surfaceBelow(map, x, y, z))

const clampEye = (view: StudioView, map: TerrainMap) => {
  const floor = groundAt(map, view.eye.x, view.eye.z, view.eye.y) + EYE_CLEARANCE
  view.eye.y = Math.min(Math.max(floor, EYE_CEILING), Math.max(floor, view.eye.y))
}

/** Moves the free camera to a point of the map: it keeps its height over the ground and the way it looks. */
export function warp(view: StudioView, map: TerrainMap, x: number, z: number) {
  const above = view.eye.y - groundAt(map, view.eye.x, view.eye.z, view.eye.y)
  view.eye.set(x, groundAt(map, x, z) + Math.max(EYE_CLEARANCE, above), z)
  clampEye(view, map)
}

/** Stands the free camera before a place, looking at it. */
export function visit(view: StudioView, map: TerrainMap, { x, z, above, distance, from, rise, under, depth }: Place) {
  const y = groundAt(map, x, z, under) + above, bearing = from * Math.PI / 180
  view.eye.set(x + Math.cos(bearing) * distance, y + rise, z + Math.sin(bearing) * distance)
  if (depth) {
    // Under water: at that depth, or just over a bed that is higher, looking a little down.
    const { x: ex, z: ez } = view.eye, level = waterLevel(map, x, z)
    view.eye.y = Math.max(level - depth, eyeFloor(map, ex, level, ez))
    return lookAtPlace(view, { x, y: view.eye.y - 2.5, z })
  }
  clampEye(view, map)
  lookAtPlace(view, { x, y, z })
}

/** Over the south edge at a height that shows the whole map. */
export function overview(view: StudioView, mapId: string) {
  const { x0, x1, z0, z1 } = mapBox(mapId), wide = Math.min(x1 - x0, z1 - z0)
  view.eye.set((x0 + x1) / 2 - wide * .55, Math.min(EYE_CEILING, wide * .38), (z0 + z1) / 2)
  lookAtPlace(view, { x: (x0 + x1) / 2, y: 0, z: (z0 + z1) / 2 })
}
