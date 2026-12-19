import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { qualityPresets } from '../../render/graphicsSettings'
import { createVaporLab, layerCount, presetInputs, vaporFields, vaporLayers, vaporOverlays, vaporPresets, type VaporLabState } from '../../render/vapor/config'
import { labConditions, moistAir } from '../../render/vapor/mistModel'
import type { FlightSession } from './session'
import './vaporLab.css'

export function VaporLab({ session, close }: { session: FlightSession; close: () => void }) {
  const { t } = useTranslation()
  const [lab, setLab] = useState(() => createVaporLab(session.graphics.vapor === 'off' ? 'high' : session.graphics.vapor))
  const [tab, setTab] = useState('Atmosphere')
  const patch = (changes: Partial<VaporLabState>) => setLab(last => ({ ...last, ...changes }))
  useEffect(() => {
    session.vaporLab = lab
    session.invalidate?.()
  }, [session, lab])
  useEffect(() => () => {
    delete session.vaporLab
    session.invalidate?.()
  }, [session])
  const c = labConditions(lab.inputs), air = moistAir(c)
  const count = vaporLayers.reduce((sum, _, i) => sum + layerCount(lab.quality, i), 0)
  const zoom = (delta: number) => patch({ distance: Math.min(85, Math.max(10, lab.distance * Math.exp(delta * .001))) })
  return <div className="vapor-lab">
    <div className="vapor-orbit" onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={e => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) patch({
          yaw: lab.yaw - e.movementX * .009,
          elevation: Math.max(-1.51, Math.min(1.51, lab.elevation + e.movementY * .009)),
        })
      }} onWheel={e => zoom(e.deltaY)} />
    <div className="vapor-camera">
      <button onClick={() => patch({ yaw: .85, elevation: .55, distance: 22 })}>Orbit</button>
      <button onClick={() => patch({ yaw: 0, elevation: .16, distance: 22 })}>Rear</button>
      <button onClick={() => patch({ yaw: Math.PI / 2, elevation: .07, distance: 27 })}>Side</button>
      <button onClick={() => patch({ yaw: 0, elevation: 1.51, distance: 25 })}>Top</button>
      <button aria-label="Zoom in" onClick={() => zoom(-150)}>+</button>
      <button aria-label="Zoom out" onClick={() => zoom(150)}>−</button>
    </div>
    <section>
      <header><h1 id="flight-menu-title">Vapor Lab</h1>
        <button autoFocus onClick={close}>{t('pauseClose')} · Esc</button></header>
      <div className="vapor-options">
        <select aria-label="Vapor preset" value={lab.preset} onChange={e => {
          const preset = Number(e.target.value)
          patch({ preset, inputs: presetInputs(preset) })
        }}>
          {lab.preset === -1 && <option disabled value="-1">Custom</option>}
          {vaporPresets.map(([name], i) => <option key={name} value={i}>{name}</option>)}
        </select>
        <div className="vapor-buttons">
          {qualityPresets.map(quality => <button key={quality} aria-pressed={lab.quality === quality} onClick={() => patch({ quality })}>{quality}</button>)}
        </div>
        <div className="vapor-readings">M {c.mach.toFixed(2)} · {(air.pressure / 1000).toFixed(1)} kPa · {air.rho.toFixed(3)} kg/m³ · {count} samples</div>
        <div className="vapor-buttons">
          {['Atmosphere', 'Effects', 'Debug'].map(name => <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}
        </div>
      </div>
      <div className="vapor-fields" key={tab}>
        {tab === 'Atmosphere' && vaporFields.map(([key, label, min, max, unit]) => <label key={key}>
          <span>{label}<output>{lab.inputs[key]}{unit}</output></span>
          <input type="range" aria-label={label} min={min} max={max} value={lab.inputs[key]}
            onChange={e => patch({ preset: -1, inputs: { ...lab.inputs, [key]: Number(e.target.value) } })} />
        </label>)}
        {tab === 'Effects' && vaporLayers.map(([name], i) => {
          const item = lab.layers[i], available = layerCount(lab.quality, i) > 0
          const change = (values: Partial<typeof item>) => patch({ layers: lab.layers.map((l, j) => i === j ? { ...l, ...values } : l) })
          return <div key={name} data-available={available}>
            <label><input type="checkbox" disabled={!available} checked={available && item.enabled} onChange={e => change({ enabled: e.target.checked })} />
              {name}<output>{available ? item.weight + '%' : '—'}</output></label>
            {available && <input type="range" min="0" max="200" disabled={!item.enabled} value={item.weight} aria-label={name + ' strength'}
              onChange={e => change({ weight: Number(e.target.value) })} />}
          </div>
        })}
        {tab === 'Debug' && vaporOverlays.map((name, i) => <label key={name}>
          <input type="checkbox" checked={lab.debug[i]} onChange={() => patch({ debug: lab.debug.map((v, j) => j === i ? !v : v) })} />{name}
        </label>)}
      </div>
      <footer>
        <button onClick={() => patch({ paused: !lab.paused })}>{lab.paused ? 'Play' : 'Pause'}</button>
        <select aria-label="Flow speed" value={lab.rate} onChange={e => patch({ rate: Number(e.target.value) })}>
          {[.1, .25, .5, 1, 2].map(n => <option key={n} value={n}>{n}×</option>)}
        </select>
        <button onClick={() => setLab(createVaporLab(lab.quality))}>Reset</button>
      </footer>
    </section>
  </div>
}
