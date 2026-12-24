/*
The small 3D map that fills the Arcade map page: the stage's ground, the mission on it, and
labels that follow their place on the map. Its content is built in render/menu/missionMap.ts.
The labels are HTML, moved every frame; one that would cover another, or reach the text column
on the right, fades out.
*/
import { useEffect, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useTranslation } from 'react-i18next'
import { Vector3, type Group, type PerspectiveCamera } from 'three'
import { arcadeChartPicture, arcadeHeightPicture, type ArcadeModeId, type ArcadeStage } from '../../content/arcade/modes'
import type { StageChart } from '../../content/arcade/missions'
import { distanceStep, loadMissionMap, type MapMark, type MissionMapModel } from '../../render/menu/missionMap'
import { flightAt, flightProgress } from './missionFlight'

interface MissionMapProps { stage: ArcadeStage; chart: StageChart; modeId: ArcadeModeId; still: boolean; uiScale: number; paused: boolean; dpr: number | [number, number] }

export default function MissionMap({ stage, chart, modeId, still, uiScale, paused, dpr }: MissionMapProps) {
  const { t } = useTranslation()
  const [model, setModel] = useState<MissionMapModel | null>(null), [failed, setFailed] = useState(false)
  const labels = useRef<HTMLDivElement>(null), compass = useRef<SVGSVGElement>(null), scale = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true, loaded: MissionMapModel | undefined
    setFailed(false)
    loadMissionMap(chart, modeId, arcadeChartPicture(stage), arcadeHeightPicture(stage)).then(result => {
      if (!live) return result.dispose()
      loaded = result
      setModel(result)
    }, error => { console.error(error); if (live) setFailed(true) })
    return () => { live = false; setModel(null); loaded?.dispose() }
  }, [stage, chart, modeId])

  const text = (mark: MapMark) => ({
    start: t('arcadeStart'), finish: t('arcadeFinish'), radar: t('arcadeRadar'), zone: t('arcadeZone'), peak: t('arcadePeak', { metres: mark.value ?? 0 }),
    distance: mark.value, point: mark.value, wave: mark.value,
  })[mark.role]

  return <>
    <Canvas flat dpr={dpr} frameloop={paused ? 'never' : still ? 'demand' : 'always'} camera={{ fov: 30, near: 0.1, far: 60 }} gl={{ antialias: true }}>
      {model && <Scene key={stage.id} model={model} chart={chart} modeId={modeId} still={still} uiScale={uiScale} labels={labels} compass={compass} scale={scale} />}
    </Canvas>
    {failed && <p className="mission-map-status" role="alert">{t('arcadeMapLoadFailed')}</p>}
    <div className="mission-labels" ref={labels} aria-hidden="true">
      {model?.marks.map((mark, i) => <span key={i} data-role={mark.role}><b>{text(mark)}</b></span>)}
      {model?.jet && chart.profile && <span data-role="jet"><b /></span>}
    </div>
    <div className="mission-bearings" aria-hidden="true">
      <svg className="mission-compass" ref={compass} viewBox="-36 -36 72 72">
        {['N', 'E', 'S', 'W'].map(point => <g key={point}><path d={point === 'N' ? 'M0 -18L5 -5H-5Z' : 'M0 -17V-10'} /><text dy="4">{point}</text></g>)}
      </svg>
      <div className="mission-scale" ref={scale}>{distanceStep(chart.length ?? 0) / 1000} km</div>
    </div>
  </>
}

/** What the text columns take from the window's sides at UI scale 1 (mission.css), px. */
const leftColumn = 316, rightColumn = 368
/** At full size a mission is this wide, as a share of the window's height. */
const missionWidth = 1.14
const at = new Vector3(), tangent = new Vector3()

function Scene({ model, chart, modeId, still, uiScale, labels, compass, scale }: Pick<MissionMapProps, 'chart' | 'modeId' | 'still' | 'uiScale'> & {
  model: MissionMapModel; labels: React.RefObject<HTMLDivElement | null>; compass: React.RefObject<SVGSVGElement | null>; scale: React.RefObject<HTMLDivElement | null>
}) {
  const { t } = useTranslation()
  const table = useRef<Group>(null), born = useRef<number | null>(null)
  const { camera, size } = useThree()
  const free = { left: leftColumn * uiScale, right: size.width - rightColumn * uiScale }
  const middle = (free.left + free.right) / 2

  useEffect(() => {
    const view = camera as PerspectiveCamera
    view.position.set(0, chart.steep ? 12.6 : 8.8, chart.steep ? 7.2 : 11.6)
    view.lookAt(0, 0, 0)
    // Up, clear of the strip along the bottom, and midway between the columns.
    view.setViewOffset(size.width, size.height, size.width / 2 - middle, size.height * 0.075, size.width, size.height)
    return () => view.clearViewOffset()
  }, [camera, chart, size, middle])

  useFrame(() => {
    if (!table.current) return
    const now = performance.now(), progress = flightProgress(now, still)
    born.current ??= now
    // The ground rises when a map is chosen, then the map sways slowly.
    const risen = still ? 1 : 1 - (1 - Math.min(1, (now - born.current) / 700)) ** 3, turn = still ? -0.06 : Math.sin(now / 11_000) * 0.1
    const fit = model.fit * Math.max(0.2, Math.min(1, (free.right - free.left) / size.height / missionWidth))
    table.current.rotation.y = turn
    table.current.scale.set(0.92 * fit, (0.02 + 0.98 * risen) * fit, 1.02 * fit)

    if (model.route && model.jet) {
      model.route.getPointAt(progress, model.jet.position); model.route.getTangentAt(progress, tangent)
      model.jet.rotation.y = Math.atan2(-tangent.z, tangent.x)
    }
    model.missiles.forEach(({ mesh, path }, i) => {
      const flown = still ? 0.6 : (now / 3600 + i * 0.27) % 1
      path.getPointAt(flown, mesh.position); path.getTangentAt(flown, tangent)
      mesh.quaternion.setFromUnitVectors(at.set(0, 0, 1), tangent)
    })
    model.rotors.forEach((rotor, i) => { rotor.rotation.z = still ? i : now / 900 + i })
    table.current.updateMatrixWorld(true)

    drawLabels(progress)
    if (compass.current) {
      const base = (chart.up === 'west' ? 90 : 0) - turn * 180 / Math.PI
      Array.from(compass.current.children).forEach((point, i) => {
        point.setAttribute('transform', `rotate(${base + i * 90})`)
        point.lastElementChild!.setAttribute('transform', `translate(0 -25) rotate(${-base - i * 90})`)
      })
    }
    if (scale.current) {
      const half = (x: number) => at.set(x, 0, 0).project(camera).x / 2 * size.width
      const start = half(0)
      scale.current.style.width = `${half(distanceStep(chart.length ?? 0) * model.unitsPerMetre * 0.92 * fit) - start}px`
    }
  })

  function drawLabels(progress: number) {
    const spans = labels.current ? Array.from(labels.current.children) as HTMLElement[] : []
    const jetLabel = spans[model.marks.length], jetText = jetLabel?.firstElementChild
    if (jetText && chart.profile) {
      const flight = flightAt(chart.profile, chart.seen, progress)
      jetText.textContent = `${Math.round(flight.above)} m`
      const detail = modeId === 'silent-strike' ? t(flight.seen ? 'arcadeSeen' : 'arcadeHidden') : `+${t('arcadePerSecond', { points: Math.round(flight.rate) })}`
      jetText.setAttribute('data-detail', detail)
      jetLabel.toggleAttribute('data-alert', flight.seen)
    }
    // The aircraft's label first, then the marks in their order.
    const kept: { left: number; right: number; top: number; bottom: number }[] = []
    const order = jetLabel ? [model.marks.length, ...model.marks.keys()] : [...model.marks.keys()]
    for (const i of order) {
      const span = spans[i], label = span?.firstElementChild as HTMLElement | null | undefined
      if (!label) continue
      at.copy(i === model.marks.length ? model.jet!.position : model.marks[i].at).applyMatrix4(model.group.matrixWorld).project(camera)
      const x = (at.x + 1) / 2 * size.width, y = (1 - at.y) / 2 * size.height
      span.style.transform = `translate(${x}px, ${y}px)`
      const box = { left: x + label.offsetLeft, right: x + label.offsetLeft + label.offsetWidth + 6, top: y + label.offsetTop, bottom: y + label.offsetTop + label.offsetHeight }
      const clear = box.right < free.right && !kept.some(other => box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom)
      span.style.opacity = clear ? '1' : '0'
      if (clear) kept.push(box)
    }
  }

  return <group ref={table}><primitive object={model.group} dispose={null} /></group>
}
