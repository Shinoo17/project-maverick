// Only the preview loads the alternate layouts and simulated controls.
import { useEffect, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { getWeapon } from '../../content/weapons'
import { startBurst } from '../../game/combat/countermeasures'
import { AIRCRAFT_HP } from '../../game/combat/damage'
import { stepGun, type GunState } from '../../game/combat/gun'
import { FixedClock, WORLD_STEP } from '../../game/runtime/clock'
import { defaultBindings } from '../../game/input/keyBindings'
import type { AircraftState } from '../../game/state/WorldState'
import { bindingNames } from '../settings/KeyPrompt'
import { WeaponPanel, Health, Flares, Cannon, Station, SightHeat, Profile, panelReadings } from './WeaponPanel'
import { gunReadout, weaponSlots, type MissileRow, type WeaponSlot } from './weaponSlots'
import './weaponStudy.css'
import './weaponLayouts.css'
import './stackV2.css'

const keys = bindingNames(defaultBindings)
const digits = (n: number) => String(n).padStart(2, '0')
const layouts = ['stack', 'arc', 'strip', 'rail', 'stack-v2'] as const
type Layout = typeof layouts[number]

// Until the trigger is touched the URL fixture owns heat. Afterwards run only
// the gun on a copy, including while the flight preview's clock is frozen.
function useGunDemo(fixture: GunState, fixtureFiring: boolean) {
  const [held, setHeld] = useState(false)
  const [gun, setGun] = useState<GunState>()
  const profile = getWeapon(fixture.weaponId).gun!
  const running = !!gun && (held || gun.heat > 0 || gun.cooldown > 0)
  useEffect(() => {
    if (!running) return
    const clock = new FixedClock()
    let last = performance.now()
    const timer = window.setInterval(() => {
      const now = performance.now()
      let ticks = 0
      clock.advance((now - last) / 1000, () => { ticks++ })
      last = now
      setGun(current => {
        if (!current) return current
        const next = { ...current }
        for (let i = 0; i < ticks; i++) stepGun(next, profile, held, WORLD_STEP)
        return next
      })
    }, 50)
    return () => clearInterval(timer)
  }, [running, profile, held])
  return {
    gun: gun ?? fixture, held, firing: gun ? held : fixtureFiring,
    press: () => {
      if (held) return
      // A tap may end before the next 50 ms sample.
      setGun(current => {
        const next = { ...(current ?? fixture) }
        stepGun(next, profile, true, WORLD_STEP)
        return next
      })
      setHeld(true)
    },
    release: () => setHeld(false),
    reset: () => { setHeld(false); setGun(undefined) },
  }
}

function MinimalStation({ slot }: { slot: WeaponSlot }) {
  const radar = slot.kind === 'radar'
  const { i18n } = useTranslation()
  const fullName = slot.weapon?.name[i18n.language === 'th' ? 'th' : 'en']
  const shortName = slot.weapon?.id.startsWith('training-') ? (radar ? 'TRN-R' : 'TRN-IR') : fullName?.split(' ')[0]
  const status = slot.blocked === 'empty' ? 'EMPTY' : slot.blocked === 'wait' ? 'WAIT' : slot.blocked === 'nolock' ? 'NO LOCK' : 'LOCKED'
  return <div className="v2-line v2-station" aria-current={slot.selected} data-empty={!slot.count || undefined}>
    <Profile radar={radar} />
    <span aria-label={fullName}>{shortName}</span>
    <small>{!slot.count || (slot.selected && slot.blocked !== 'nolock') ? status : ''}</small>
    <strong>{digits(slot.count)}</strong>
  </div>
}

// Keep Arc as the dial comparison. Stack conveys heat through its barrel and number.
function HeatDial({ fill, threshold }: { fill: number; threshold: number }) {
  return <svg className="wpn-dial" viewBox="0 0 128 128" aria-hidden="true" fill="none">
    <g transform="rotate(135 64 64)">
      <circle cx="64" cy="64" r="54" pathLength="360" stroke="#c8e1e633" strokeWidth="8" strokeDasharray="270 90" />
      <circle cx="64" cy="64" r="54" pathLength="360" stroke="currentColor" strokeWidth="8" strokeDasharray={`${270 * fill} 360`} />
      {Array.from({ length: 31 }, (_, i) => <path key={i} transform={`rotate(${i * 9} 64 64)`}
        d={i % 5 ? 'M124 64h2' : 'M123 64h5'} stroke="#d5ebef" strokeWidth={i % 5 ? 1 : 2} />)}
      <path d="M111 64h13" transform={`rotate(${threshold * 270} 64 64)`} stroke="#ffd08a" strokeWidth="3" />
    </g>
  </svg>
}

function GunGauge({ gun, layout, firing }: { gun: WeaponSlot; layout: Layout; firing: boolean }) {
  const profile = gun.weapon!.gun!
  const { heat, seconds, locked, hot, active, label } = gunReadout(gun, firing)
  if (layout === 'stack-v2') return <div className="v2-gun" data-locked={locked || undefined} data-firing={active || undefined}>
    GUN <span>{locked ? seconds.toFixed(1) + 's' : active ? 'FIRING' : gun.weapon?.calibreMm + ' MM'}</span>
  </div>
  return <div className="wpn-gun" data-hot={hot || undefined} data-locked={locked || undefined} data-firing={active || undefined}
    style={{ '--heat': heat + '%' } as CSSProperties}>
    {layout === 'arc' && <HeatDial fill={gun.fill} threshold={profile.lockHeat} />}
    <Cannon active={active} />
    <span><kbd>{keys.fireGun}</kbd>{label}</span>
    <strong>{locked ? seconds.toFixed(1) : heat}<small>{locked ? 's' : '%'}</small></strong>
    {(layout === 'strip' || layout === 'rail') && <i role="meter" aria-label="Gun heat" aria-valuemin={0} aria-valuemax={100} aria-valuenow={heat}>
      <em style={{ transform: layout === 'rail' ? `scaleY(${gun.fill})` : `scaleX(${gun.fill})` }} />
      <b style={{ [layout === 'rail' ? 'bottom' : 'left']: profile.lockHeat * 100 + '%' }} />
    </i>}
  </div>
}

type Sample = { aircraftId: string; state: AircraftState; missiles: MissileRow[]; tick?: number }
function LayeredPanel({ aircraftId, state, missiles, tick, still, layout, firing }: Sample & { still: boolean; layout: Layout; firing: boolean }) {
  const { t } = useTranslation()
  const slots = weaponSlots(aircraftId, state, tick, missiles)
  const gun = slots[0], cm = slots[slots.length - 1]
  const { hp, health, motion } = panelReadings(state)
  const stations = slots.slice(1, -1).map(slot => layout === 'stack-v2'
    ? <MinimalStation key={slot.id} slot={slot} />
    : <Station key={slot.id} slot={slot} keys={keys} mouse compact />)
  if (layout === 'stack-v2') return <>
    <SightHeat gun={gun} firing={firing} still={still} />
    <section className="wpn stack-v2" aria-label={t('weaponPanel')} data-layout={layout}
      data-many={missiles.length > 2 || undefined} data-still={still || undefined}>
      <div className="v2-plane" style={motion}>
        <div className="v2-line v2-hp" data-health={health}>
          HP
          <div role="meter" aria-label="HP" aria-valuemin={0} aria-valuemax={AIRCRAFT_HP} aria-valuenow={hp}>
            <i style={{ transform: `scaleX(${hp / AIRCRAFT_HP})` }} />
          </div>
          <strong>{hp}</strong>
        </div>
        {stations}
        <div className="v2-foot">
          <GunGauge gun={gun} layout={layout} firing={firing} />
          <div className="v2-flare" data-wait={!!cm.fill || undefined} aria-label="Flare + Chaff">
            FLARE {cm.fill > 0 && <small>WAIT</small>}<strong>{digits(cm.count)}</strong>
          </div>
        </div>
      </div>
    </section>
  </>
  return <section className="wpn wpn-panel" aria-label={t('weaponPanel')} data-layout={layout} data-many={missiles.length > 2 || undefined} data-still={still || undefined}>
    <div className="wpn-stack" style={motion}>
      <Health hp={hp} health={health} />
      {stations}
      <div className="wpn-aux">
        <GunGauge gun={gun} layout={layout} firing={firing} />
        <Flares cm={cm} fireKey={keys.countermeasure} name={layout === 'strip' ? '' : layout === 'rail' ? 'FLARE + CHAFF' : 'FLARE'} />
      </div>
    </div>
  </section>
}

export function WeaponStudy({ aircraftId, state, missiles, params }: Sample & { params: URLSearchParams }) {
  const [layout, setLayout] = useState<Layout>(() => layouts.find(value => value === params.get('layered')) ?? 'stack')
  const isStack = layout === 'stack' || layout === 'stack-v2'
  const compareStacks = () => {
    setLayout(current => current === 'stack-v2' ? 'stack' : 'stack-v2')
  }
  const cycleLayout = () => {
    setLayout(current => layouts[(layouts.indexOf(current) + 1) % layouts.length])
  }
  useEffect(() => {
    params.set('layered', layout)
    history.replaceState(history.state, '', '?' + params.toString() + location.hash)
  }, [layout, params])
  const [damage, setDamage] = useState(0)
  const [selection, setSelection] = useState<number>()
  const [spent, setSpent] = useState<Record<string, number>>({})
  const [storm, setStorm] = useState(params.get('weather') === 'storm')
  const demo = useGunDemo(state.gun, params.has('firing') || params.get('heat') === 'cycle')
  const [burst, setBurst] = useState<{ left: number; readyAt: number }>()
  // The preview publishes telemetry every 100 ms even when the flight pose is frozen.
  const remaining = burst ? Math.max(0, Math.ceil((burst.readyAt - performance.now()) / (WORLD_STEP * 1000))) : 0
  const flares = burst ? { ...state.countermeasures, bursts: burst.left, readyTick: remaining } : state.countermeasures
  const drop = () => {
    const next = { ...flares }
    if (startBurst(next, 0, WORLD_STEP)) setBurst({ left: next.bursts, readyAt: performance.now() + next.readyTick * WORLD_STEP * 1000 })
  }
  const selected = selection ?? Math.min(state.targeting.seeker.slot, missiles.length - 1)
  const current = missiles[selected]?.station.id
  const sample = {
    aircraftId, missiles, tick: burst || params.has('wait') ? 0 : undefined,
    state: {
      ...state, gun: demo.gun, countermeasures: flares, hp: Math.max(0, state.hp - damage),
      targeting: { ...state.targeting, seeker: { ...state.targeting.seeker, slot: selected } },
      stores: state.stores.map(store => ({ ...store, count: Math.max(0, store.count - (spent[store.stationId] ?? 0)) })),
    },
  }
  const empty = !sample.state.stores.some(store => store.stationId === current && store.count > 0)
  const reset = () => { setDamage(0); setSelection(undefined); setSpent({}); setBurst(undefined); demo.reset() }
  const hit = () => setDamage(value => value + 20)
  const spendRound = () => setSpent(values => ({ ...values, [current]: (values[current] ?? 0) + 1 }))
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || (e.target instanceof Element && e.target.closest('.hud-settings'))) return
      const index = Number(e.code.replace('Digit', '')) - 1
      if (missiles[index]) setSelection(index)
      if (e.code === defaultBindings.fireGun[0]) demo.press()
      if (e.code === defaultBindings.countermeasure[0]) drop()
      if (e.code === 'KeyH' && sample.state.hp) hit()
      if (e.code === 'KeyK' && !empty) spendRound()
      if (e.code === 'KeyD') cycleLayout()
      if (e.code === 'KeyV') compareStacks()
      if (e.code === 'KeyR') reset()
    }
    const release = (e: KeyboardEvent) => { if (e.code === defaultBindings.fireGun[0]) demo.release() }
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', demo.release)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', demo.release)
    }
  }, [missiles, current, empty, sample.state.hp, state.gun, flares.bursts, flares.readyTick])
  const weather = import.meta.env.DEV && ['sunny', 'storm'].includes(params.get('weather') ?? '')
  return <>
    {weather && <div className="study-scene" style={{ backgroundImage: 'url(/artifacts/weather/' + (storm ? 'storm' : 'sunny') + '.png)' }} />}
    {!params.has('nopanel') && <nav className="study-tools" aria-label="ทดลองแผงอาวุธ">
      <button className="study-cycle" onClick={cycleLayout} title="สลับดีไซน์" aria-keyshortcuts="D"><kbd>D</kbd>{isStack ? layout === 'stack' ? 'STACK V1' : 'STACK V2' : layout.toUpperCase()} ›</button>
      {isStack && <button onClick={compareStacks} aria-keyshortcuts="V"><kbd>V</kbd>ดู {layout === 'stack' ? 'V2' : 'V1'}</button>}
      {missiles.map((row, index) => <button key={row.station.id} aria-pressed={selected === index} onClick={() => setSelection(index)}><kbd>{index + 1}</kbd>{row.weapon.kind === 'radar' ? 'Radar' : 'IR'}</button>)}
      <button disabled={!sample.state.hp} onClick={hit}><kbd>H</kbd>−20 HP</button>
      <button aria-pressed={demo.held} onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); demo.press() }}
        onLostPointerCapture={demo.release} onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') demo.press() }}
        onKeyUp={demo.release} onBlur={demo.release}><kbd>{keys.fireGun}</kbd>กดค้างยิง</button>
      <button disabled={!flares.bursts || flares.readyTick > 0} onClick={drop}><kbd>{keys.countermeasure}</kbd>Flare</button>
      <button disabled={empty} onClick={spendRound}><kbd>K</kbd>−1 นัด</button>
      <button onClick={reset}><kbd>R</kbd>รีเซ็ต</button>
      {weather && <button onClick={() => setStorm(!storm)}>{storm ? 'ฟ้าใส' : 'พายุ'}</button>}
    </nav>}
    {layout === 'stack'
      ? <WeaponPanel {...sample} previewFiring={demo.firing} preset="mouse" bindings={defaultBindings} reducedMotion={params.has('still')} />
      : <LayeredPanel {...sample} firing={demo.firing} still={params.has('still')} layout={layout} />}
  </>
}
