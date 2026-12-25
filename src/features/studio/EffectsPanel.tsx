/*
Exhaust and vapor on the real airframe, in two ways:

- Wind tunnel: the aircraft stands still in chosen air. Engine, nozzles, stick, attitude and every vapor
  value are sliders (the vapor values are the Vapor Lab's, render/vapor/config.ts). The wind blows level,
  so the angle of attack and the sideslip follow from the attitude, and the other way round.
- Live physics: the simulation flies a maneuver from code, or the keyboard flies it, in the air of the
  map and weather. The effects follow from the flight.

The look of the vapor and the exhaust can be changed in both; the camera circles the aircraft (its shots and plane: Details.tsx).
*/
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, Droplets, Flame, Gamepad2, Layers, Mountain, Pause, Play, Rotate3d, StepForward } from 'lucide-react'
import { playgroundAircraft } from '../../content/aircraft'
import { readFlight } from '../../game/flight/readout'
import type { AircraftState } from '../../game/state/WorldState'
import { qualityPresets } from '../../render/graphicsSettings'
import { resolveExhaustStyle, type ExhaustStyle } from '../../render/exhaust/style'
import { attitudeInFlow, tunnelFlow, type TunnelAttitude, type WindTunnel } from '../../render/studio/studioView'
import { createVaporLab, layerCount, presetInputs, vaporFields, vaporLayers, vaporOverlays, vaporPresets, type VaporLabState } from '../../render/vapor/config'
import { defaultVaporSettings, flightVaporConditions, type VaporConditions, type VaporSettings } from '../../render/vapor/conditions'
import { labConditions, moistAir } from '../../render/vapor/mistModel'
import { CopyButton, Fold, Group, Pick, Readout, Segments, Slider, TabPanel, Toggle, useStudioText } from './controls'
import { flyManeuver, getManeuver, maneuvers } from './maneuvers'
import { groundAt, mapBox, terrainOf } from './places'
import { CloudQualityPick, FrameCost, MapPick, WeatherGrid } from './SceneParts'
import type { Studio } from './StudioFlight'

const intoWind: TunnelAttitude = { pitch: 0, roll: 0, yaw: 0 }
const presetAttitude = (preset: number) => attitudeInFlow(intoWind, presetInputs(preset))
const restTunnel: WindTunnel = { throttle: 1, burner: true, nozzlePitch: 0, nozzleSplit: 0, pitch: 0, roll: 0, yaw: 0, attitude: presetAttitude(3) }
/** Multipliers of the game's own vapor, except the fade in seconds. In the tunnel the air has its own density and turbulence. */
const vaporSliders: readonly [key: keyof VaporSettings, en: string, th: string, min: number, max: number, unit: string, live?: boolean][] = [
  ['density', 'Density', 'ความหนา', 0, 2, '×', true], ['turbulence', 'Turbulence', 'ความปั่นป่วน', 0, 4, '×', true],
  ['noise', 'Fine detail', 'รายละเอียด', 0, 2, '×'], ['airflow', 'Flow speed', 'ความเร็วการไหล', 0, 2, '×'], ['fade', 'Fade time', 'เวลาจางหาย', .05, 1, 's'],
]
const DEG = 180 / Math.PI

/** The single numbers of the look that are worth a slider, by path: first those that shape the flame, then its parts. */
type StyleSlider = readonly [label: string, path: string, min: number, max: number, step: number]
const flameSliders: readonly StyleSlider[] = [
  ['Flame length', 'flameLength', .1, 3, .05], ['Flame brightness', 'flameBrightness', 0, 4, .05], ['Turbulence', 'turbulence', 0, 1.5, .01],
  ['Mach diamonds', 'shock.intensity', 0, 3, .05], ['Mach diamond count', 'shock.cells', 1, 12, 1], ['Nozzle glow', 'nozzleGlow', 0, 3, .05], ['Heat haze', 'haze.strength', 0, 3, .05],
]
const partSliders: readonly StyleSlider[] = [
  ['Flame start', 'flameStart', 0, 4, .05], ['Glow inside nozzle', 'insideAxial', 0, 1, .01],
  ['Outer glow', 'layers.glow.intensity', 0, 3, .05], ['Cone', 'layers.cone.intensity', 0, 3, .05], ['Core', 'layers.core.intensity', 0, 3, .05], ['Sheath', 'layers.sheath.intensity', 0, 3, .05],
  ['Nozzle interior', 'interior.intensity', 0, 3, .05], ['Halo', 'halo.intensity', 0, 3, .05], ['Halo size', 'halo.scale', 0, 4, .05], ['Hot spot', 'hotspot.intensity', 0, 3, .05],
  ['Ray-marched cavity', 'volumeCavity', 0, 1, .01],
]
const readPath = (style: ExhaustStyle, path: string) => path.split('.').reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], style) as number
export function writePath<T extends object>(base: T, path: string, value: unknown): T {
  const [key, ...rest] = path.split('.')
  return { ...base, [key]: rest.length ? writePath((base as Record<string, object>)[key], rest.join('.'), value) : value }
}

/** What the vapor and the flame are fed, in the same rows for both ways. */
function conditionRows(c: VaporConditions): [string, string][] {
  const air = moistAir(c)
  return [['Mach', c.mach.toFixed(2)], ['α, β', `${c.aoa.toFixed(1)}°, ${(c.sideslip * DEG).toFixed(1)}°`], ['Load', `${c.g.toFixed(1)} G`], ['RH', `${Math.round(c.humidity * 100)} %`],
    ['Air', `${c.temperatureC.toFixed(0)} °C, ${(air.pressure / 1000).toFixed(1)} kPa`], ['Density', `${air.rho.toFixed(3)} kg/m³`], ['Dynamic pressure', `${(air.q / 1000).toFixed(1)} kPa`]]
}

/** The last seconds of one value, drawn as a line; the scale is fixed so two runs compare. */
function Trace({ label, unit, min, max, read }: { label: string; unit: string; min: number; max: number; read: () => number }) {
  const canvas = useRef<HTMLCanvasElement>(null), output = useRef<HTMLElement>(null), source = useRef(read); source.current = read
  useEffect(() => {
    const values: number[] = [], length = 120
    const id = setInterval(() => {
      const element = canvas.current, value = source.current()
      if (!element) return
      values.push(value); if (values.length > length) values.shift()
      const width = element.width = element.clientWidth * 2, height = element.height = element.clientHeight * 2, context = element.getContext('2d')!
      const y = (v: number) => height - 2 - (Math.min(max, Math.max(min, v)) - min) / (max - min) * (height - 4)
      if (min < 0) { context.fillStyle = 'rgba(174,201,211,.3)'; context.fillRect(0, y(0), width, 1) }
      context.strokeStyle = '#9ad7e8'; context.lineWidth = 2; context.beginPath()
      values.forEach((v, i) => context.lineTo(width - (values.length - 1 - i) / (length - 1) * width, y(v)))
      context.stroke()
      if (output.current) output.current.textContent = `${value.toFixed(max - min > 20 ? 0 : 1)}${unit}`
    }, 80)
    return () => clearInterval(id)
  }, [min, max, unit])
  return <div className="st-trace"><span>{label}</span><canvas ref={canvas} aria-hidden="true" /><b ref={output as never} /></div>
}

export function EffectsPanel({ studio }: { studio: Studio }) {
  const t = useStudioText()
  const { session, view, ready, aircraftId, mapId, flown, run, stop, place, way, setWay } = studio
  const [lab, setLab] = useState<VaporLabState>(() => createVaporLab(session.graphics.vapor === 'off' ? 'high' : session.graphics.vapor))
  const [tunnel, setTunnel] = useState<WindTunnel>(restTunnel), flow = useMemo(() => tunnelFlow(tunnel.attitude), [tunnel.attitude])
  const inputs = useMemo(() => ({ ...lab.inputs, ...flow }), [lab.inputs, flow])
  const [vapor, setVapor] = useState<VaporSettings>(defaultVaporSettings), [cone, setCone] = useState(true)
  const [style, setStyle] = useState<ExhaustStyle | null>(null), [styleOf, setStyleOf] = useState(aircraftId)
  // A look belongs to its airframe: the nozzles differ.
  if (styleOf !== aircraftId) { setStyleOf(aircraftId); setStyle(null) }
  const own = useMemo(() => resolveExhaustStyle(aircraftId), [aircraftId]), look = style ?? own
  const [maneuverId, setManeuverId] = useState('turn'), [repeat, setRepeat] = useState(true), [rate, setRate] = useState(1)
  const [altitude, setAltitude] = useState(3000)
  const maneuver = getManeuver(maneuverId)

  // The scene reads these every frame; the page's own cleanup takes them away with the system.
  useEffect(() => { if (!ready) return; session.vaporLab = way === 'tunnel' ? { ...lab, inputs } : undefined; view.tunnel = way === 'tunnel' ? tunnel : null }, [ready, session, view, way, lab, inputs, tunnel])
  useEffect(() => { if (ready) view.vapor = { quality: lab.quality, layers: lab.layers, debug: lab.debug, settings: vapor, cone } }, [ready, view, lab, vapor, cone])
  useEffect(() => { if (ready) view.exhaustStyle = style }, [ready, view, style])
  useEffect(() => { if (ready) session.timeScale = way === 'live' ? rate : 1 }, [ready, session, way, rate])

  const state = (): AircraftState | undefined => session.runtime?.snapshot().aircraft[0]
  const script = useRef<ReturnType<typeof flyManeuver> | null>(null)
  /** The keyboard flew last, so Play gives the jet back to it. */
  const byHand = useRef(false)
  const launch = useCallback((speed: number) => {
    const { x0, x1, z0, z1 } = mapBox(mapId), x = (x0 + x1) / 2 - (x1 - x0) * .2, z = (z0 + z1) / 2
    // Never into the ground: clear of the highest summits near the start.
    place({ x, y: Math.max(altitude, groundAt(terrainOf(mapId), x, z) + 600), z }, { x: 1, y: 0, z: 0 }, speed)
  }, [mapId, altitude, place])
  const start = useCallback((id: string) => {
    const next = getManeuver(id)
    launch(next.speed); byHand.current = false
    script.current = flyManeuver(next); view.command = script.current.command
    run('script')
  }, [launch, view, run])
  // Watched from outside the simulation: an aircraft cannot be replaced in the middle of its own tick.
  useEffect(() => {
    if (flown !== 'script' || !repeat) return
    const id = setInterval(() => { if ((script.current?.time ?? 0) >= maneuver.seconds) start(maneuver.id) }, 100)
    return () => clearInterval(id)
  }, [flown, repeat, maneuver, start])

  const patch = (changes: Partial<VaporLabState>) => setLab(last => ({ ...last, ...changes })), steer = (changes: Partial<WindTunnel>) => setTunnel(last => ({ ...last, ...changes }))
  /** Turned by hand, the air is no longer the preset's. */
  const face = (attitude: TunnelAttitude) => { steer({ attitude }); patch({ preset: -1 }) }
  const samples = vaporLayers.reduce((sum, _, i) => sum + layerCount(lab.quality, i), 0)
  const styleRows = (sliders: readonly StyleSlider[]) => sliders.map(([label, path, min, max, step]) => <Slider key={path} label={label} min={min} max={max} step={step} value={readPath(look, path)} base={readPath(own, path)} onChange={value => setStyle(writePath(look, path, value))} />)
  const play = () => { if (flown !== 'still') stop(); else if (view.command) run('script'); else if (byHand.current && state()?.alive) run('pilot'); else start(maneuverId) }

  const vaporTab = { id: 'vapor', icon: <Layers />, name: 'Vapor', changed: lab.layers.some(layer => !layer.enabled || layer.weight !== 100) || lab.debug.some(Boolean) || !cone || vaporSliders.some(([key]) => vapor[key] !== defaultVaporSettings[key]), body: <>
      <Group title={t('Quality', 'คุณภาพ')} note={`${samples} samples`}><Segments label={t('Quality', 'คุณภาพ')} value={lab.quality} onChange={quality => patch({ quality })} options={qualityPresets.map(value => ({ value, name: value }))} /></Group>
      <Group title={t('Layers', 'ชั้น')}>
        {vaporLayers.map(([name], i) => {
          const item = lab.layers[i], drawn = layerCount(lab.quality, i) > 0, change = (values: Partial<typeof item>) => patch({ layers: lab.layers.map((layer, j) => i === j ? { ...layer, ...values } : layer) })
          return <div key={name}><Toggle label={drawn ? name : `${name} (${t('not at this quality', 'ไม่มีในคุณภาพนี้')})`} disabled={!drawn} checked={drawn && item.enabled} onChange={enabled => change({ enabled })} />
            {drawn && item.enabled && <Slider label={t('Strength', 'ความแรง')} min={0} max={200} unit="%" base={100} value={item.weight} onChange={weight => change({ weight })} />}</div>
        })}
        {way === 'live' && <Toggle label={layerCount(lab.quality, 0) ? t('Mach cone', 'กรวย Mach') : `${t('Mach cone', 'กรวย Mach')} (${t('not at this quality', 'ไม่มีในคุณภาพนี้')})`} checked={cone} onChange={setCone} />}
      </Group>
      <Group title={t('Look', 'หน้าตา')}>
        {vaporSliders.map(([key, en, th, min, max, unit, live]) => (!live || way === 'live') && <Slider key={key} label={t(en, th)} min={min} max={max} step={key === 'fade' ? .01 : .05} unit={unit} base={defaultVaporSettings[key]} value={vapor[key]} onChange={value => setVapor(last => ({ ...last, [key]: value }))} />)}
      </Group>
      <Fold title={t('Flow lines and marks', 'เส้นการไหลและเครื่องหมาย')}>
        {vaporOverlays.map((name, i) => <Toggle key={name} label={name} checked={lab.debug[i]} onChange={on => patch({ debug: lab.debug.map((value, j) => j === i ? on : value) })} />)}
      </Fold>
    </> }

  // The two ways share the places of their tabs, so the panel stays where it was when the way changes.
  const live = [
    { id: 'drive', icon: <Gamepad2 />, name: t('Flight', 'การบิน'), body: <>
      <Group>
        <div className="st-rows is-two">{maneuvers.map(entry => <button key={entry.id} type="button" disabled={!ready} aria-pressed={flown !== 'pilot' && entry.id === maneuverId} onClick={() => { setManeuverId(entry.id); start(entry.id) }}>{t(entry.name)}</button>)}</div>
        <Toggle label={t('Repeat the maneuver', 'บินท่าซ้ำ')} checked={repeat} onChange={setRepeat} />
        <Slider label={t('Start altitude', 'ความสูงเริ่ม')} min={200} max={15000} step={100} unit="m" value={altitude} base={3000} onChange={setAltitude} />
      </Group>
      <Group title={t('By hand', 'บินเอง')}>
        <button type="button" className="st-button" disabled={!ready} aria-pressed={flown === 'pilot'} onClick={() => { launch(250); view.command = null; byHand.current = true; run('pilot') }}>{t('Fly by keyboard', 'บินด้วยคีย์บอร์ด')}</button>
        <p className="st-hint">{t('The keys are the game’s own, from Settings. Esc pauses.', 'ใช้ปุ่มเดียวกับในเกม ตั้งได้ใน Settings กด Esc เพื่อหยุด')}</p>
      </Group>
    </> },
    { id: 'air', icon: <Activity />, name: t('Readings', 'ค่าที่อ่าน'), body: <Group>
      {ready && <>
        <Trace label="α" unit="°" min={-30} max={110} read={() => { const s = state(); return s ? readFlight(s).alphaDeg : 0 }} />
        <Trace label="G" unit="" min={-6} max={10} read={() => { const s = state(); return s ? readFlight(s).g : 0 }} />
        <Trace label="Power" unit="" min={0} max={2} read={() => { const s = state(); return s ? readFlight(s).power : 0 }} />
      </>}
      <Readout label={t('Conditions', 'สภาวะ')} every={120} rows={() => {
        const s = state()
        if (!s) return []
        const flight = readFlight(s)
        return [...conditionRows(flightVaporConditions(s, view.air ?? undefined)), ['Speed', `${Math.round(flight.hudSpeed)} km/h`], ['Altitude', `${Math.round(s.position.y)} m`],
          ['Burner', flight.burner.status], ['Nozzles', flight.nozzle ? `${flight.nozzle.left.toFixed(0)}°, ${flight.nozzle.right.toFixed(0)}°` : t('fixed', 'ไม่ขยับ')]]
      }} />
    </Group> },
    vaporTab,
  ]
  const still = [
    { id: 'drive', icon: <Gamepad2 />, name: t('Engine', 'เครื่องยนต์'), body: <>
      <Group>
        <Slider label={t('Thrust', 'แรงขับ')} min={0} max={100} unit="%" base={100} value={tunnel.throttle * 100} onChange={value => steer({ throttle: value / 100 })} />
        <Toggle label="Afterburner" checked={tunnel.burner} onChange={burner => steer({ burner })} />
      </Group>
      <Group title={t('Nozzles', 'ปากท่อ')}>
        <Slider label={t('Up and down', 'ขึ้น ลง')} min={-25} max={25} unit="°" base={0} value={tunnel.nozzlePitch} onChange={nozzlePitch => steer({ nozzlePitch })} />
        <Slider label={t('Left against right', 'ซ้ายสวนขวา')} min={-15} max={15} unit="°" base={0} value={tunnel.nozzleSplit} onChange={nozzleSplit => steer({ nozzleSplit })} />
      </Group>
      <Group title={t('Stick', 'คันบังคับ')}>
        {([['pitch', 'Pitch', 'เชิด ก้ม'], ['roll', 'Roll', 'ม้วน'], ['yaw', 'Yaw', 'หันซ้ายขวา']] as const).map(([axis, en, th]) => <Slider key={axis} label={t(en, th)} min={-1} max={1} step={.05} base={0} value={tunnel[axis]} onChange={value => steer({ [axis]: value })} />)}
      </Group>
    </> },
    { id: 'attitude', icon: <Rotate3d />, name: t('Attitude', 'ท่าทาง'), body: <>
      <Group title={t('Against the wind', 'เทียบกับลม')}>
        <Slider label={t('Angle of attack', 'มุมปะทะ (AoA)')} min={-90} max={90} unit="°" value={flow.aoa} base={lab.preset >= 0 ? presetInputs(lab.preset).aoa : undefined} onChange={aoa => face(attitudeInFlow(tunnel.attitude, { ...flow, aoa }))} />
        <Slider label={t('Sideslip', 'ลมปะทะข้าง (Sideslip)')} min={-90} max={90} unit="°" value={flow.beta} base={lab.preset >= 0 ? presetInputs(lab.preset).beta : undefined} onChange={beta => face(attitudeInFlow(tunnel.attitude, { ...flow, beta }))} />
      </Group>
      <Group title={t('Against the horizon', 'เทียบกับขอบฟ้า')}>
        {([['pitch', 'Pitch, nose up', 'Pitch เชิดหัว', 90], ['roll', 'Roll, right wing down', 'Roll เอียงขวา', 180], ['yaw', 'Yaw, nose right', 'Yaw หันขวา', 90]] as const).map(([axis, en, th, most]) =>
          <Slider key={axis} label={t(en, th)} min={-most} max={most} unit="°" value={tunnel.attitude[axis]} onChange={value => face({ ...tunnel.attitude, [axis]: value })} />)}
        <button type="button" className="st-button" onClick={() => face(intoWind)}>{t('Level, into the wind', 'ระดับ หัวตรงลม')}</button>
        <p className="st-hint">{t('The wind blows level, so both groups move together.', 'ลมพัดแนวราบ ค่าสองกลุ่มจึงขยับตามกัน')}</p>
      </Group>
    </> },
    { id: 'air', icon: <Droplets />, name: t('Air', 'อากาศ'), body: <>
      <Group>
        <Pick label="Preset" value={String(lab.preset)} onChange={value => { const preset = Number(value); patch({ preset, inputs: presetInputs(preset) }); steer({ attitude: presetAttitude(preset) }) }}
          options={[{ value: '-1', name: t('Set by hand', 'ตั้งเอง'), disabled: true }, ...vaporPresets.map(([name], i) => ({ value: String(i), name }))]} />
        {vaporFields.filter(([key]) => key !== 'aoa' && key !== 'beta').map(([key, label, min, max, unit]) => <Slider key={key} label={label} min={min} max={max} unit={unit.trim()} value={lab.inputs[key]} base={lab.preset >= 0 ? presetInputs(lab.preset)[key] : undefined}
          onChange={value => patch({ preset: -1, inputs: { ...lab.inputs, [key]: value } })} />)}
      </Group>
      <Group title={t('What that makes', 'ผลที่คำนวณได้')}><Readout label={t('Conditions', 'สภาวะ')} rows={() => conditionRows(labConditions(inputs))} /></Group>
    </> },
    vaporTab,
  ]
  const paused = way === 'live' ? flown === 'still' : lab.paused, speed = way === 'live' ? rate : lab.rate
  return <TabPanel system="effects"
    head={<>
      <Segments label={t('Way', 'วิธี')} value={way} options={[{ value: 'tunnel', name: t('Wind tunnel', 'อุโมงค์ลม') }, { value: 'live', name: t('Live physics', 'ฟิสิกส์จริง') }]}
        onChange={next => { if (next === way) return; stop(); view.command = null; setWay(next); if (next === 'live' && ready) start(maneuverId) }} />
      <div className="st-transport">
        <button type="button" className="st-button" disabled={!ready} aria-label={paused ? t('Play', 'เล่น') : t('Pause', 'หยุด')} onClick={() => way === 'live' ? play() : patch({ paused: !lab.paused })}>{paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}</button>
        {way === 'live' && <button type="button" className="st-button" disabled={!ready || flown !== 'still'} aria-label={t('One tick', 'ทีละ tick')} title={t('One tick', 'ทีละ tick')} onClick={() => { session.runtime?.singleStep(view.command && session.runtime ? view.command(session.runtime.snapshot().tick, state()!.id, state()!) : undefined) }}><StepForward size={16} aria-hidden="true" /></button>}
        <Segments label={t('Speed of time', 'ความเร็วเวลา')} value={speed} onChange={value => way === 'live' ? setRate(value) : patch({ rate: value })} options={[.1, .25, .5, 1].map(value => ({ value, name: `×${value}` }))} />
      </div>
    </>}
    tabs={[...(way === 'live' ? live : still),
      { id: 'exhaust', icon: <Flame />, name: t('Exhaust', 'ไอพ่น'), changed: !!style, body: <>
        <Group>{styleRows(flameSliders)}<Toggle label={t('Draw the heat haze', 'วาดไอร้อน')} checked={look.haze.enabled} onChange={on => setStyle(writePath(look, 'haze.enabled', on))} /></Group>
        <Fold title={t('Parts of the flame', 'ส่วนประกอบของเปลว')}>{styleRows(partSliders)}
          <Toggle label={t('Older ray-marched plume', 'เปลวแบบ ray-march เดิม')} checked={look.volumePlume} onChange={on => setStyle(writePath(look, 'volumePlume', on))} /></Fold>
        <div className="st-row"><button type="button" className="st-button" disabled={!style} onClick={() => setStyle(null)}>{t('Reset look', 'คืนค่าหน้าตา')}</button><CopyButton text={() => JSON.stringify(look, null, 2)}>{t('Copy JSON', 'คัดลอก JSON')}</CopyButton></div>
      </> },
      { id: 'scene', icon: <Mountain />, name: t('Scene', 'ฉาก'), body: <>
        <Group>
          <Pick label={t('Aircraft', 'เครื่องบิน')} value={aircraftId} onChange={studio.chooseAircraft} options={playgroundAircraft.map(entry => ({ value: entry.id, name: `${entry.designation} ${entry.name}` }))} />
          <MapPick studio={studio} />
        </Group>
        <Group title={t('Weather', 'สภาพอากาศ')}><WeatherGrid studio={studio} /><CloudQualityPick studio={studio} /></Group>
        <Group title={t('Frame cost', 'ภาระการวาด')}><FrameCost studio={studio} /></Group>
      </> },
    ]} />
}
