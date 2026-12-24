// STACK V1. The sight stays level while the weapon cards bank with the aircraft.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { AIRCRAFT_HP } from '../../game/combat/damage'
import { gunCooling, type PlayerStatus } from '../../game/playground/playerStatus'
import type { InputPreset, KeyBindings } from '../../game/input/keyBindings'
import type { AircraftState } from '../../game/state/WorldState'
import { bindingNames } from '../settings/KeyPrompt'
import { gunReadout, weaponSlots, type MissileRow, type Refusal, type WeaponSlot } from './weaponSlots'
import './weaponPanel.css'

type Keys = ReturnType<typeof bindingNames>
const digits = (n: number) => String(n).padStart(2, '0')
const segments = 20
const refusalWord: Record<Refusal, string> = { empty: 'EMPTY', wait: 'WAIT', nolock: 'NO LOCK' }

// Matches the wpn-hit animation in weaponPanel.css.
const SHAKE_MS = 420
// How long a refused press holds its word (NO LOCK, WAIT); outlasts wpn-refuse (450 ms) in weaponPanel.css.
const REFUSE_MS = 600
// How long the barrels show recoil past the last telemetry update with new shots.
const FIRING_MS = 200
// A counter as alternating a/b, so every change restarts its CSS animation.
const pulse = (count: number) => count % 2 ? 'a' : count ? 'b' : undefined

/** Refused presses on one slot: how many so far and why the last one was. */
export interface SlotRefusal { count: number; reason: Refusal }

/** A card's own refused presses as a/b for REFUSE_MS after each new one, then nothing. The count
 * the card mounts with is already spent, so a remounted card never replays an old refusal. */
function useRefusal(count: number) {
  const seen = useRef(count)
  const [shown, setShown] = useState<'a' | 'b' | undefined>(undefined)
  useEffect(() => {
    if (count === seen.current) return
    seen.current = count
    setShown(pulse(count))
    const timer = setTimeout(() => setShown(undefined), REFUSE_MS)
    return () => clearTimeout(timer)
  }, [count])
  return shown
}

/** True while `shots` keeps rising: the cannon recoils. Telemetry lands every 100 ms, so the effect
 * holds FIRING_MS past the last rise before it stops. */
function useFiring(shots: number) {
  const last = useRef(shots), [firing, setFiring] = useState(false)
  useEffect(() => {
    const rose = shots > last.current
    last.current = shots
    setFiring(rose)
    if (!rose) return
    const timer = setTimeout(() => setFiring(false), FIRING_MS)
    return () => clearTimeout(timer)
  }, [shots])
  return firing
}

export function Profile({ radar }: { radar: boolean }) {
  return <svg className="wpn-profile" viewBox="0 0 104 26" aria-hidden="true">
    <path fill="currentColor" d={radar
      ? 'M4 11 1 2H12L22 11H41L36 5H47L54 11H83Q96 11 103 13Q96 15 83 15H54L47 21H36L41 15H22L12 24H1L4 15Z'
      : 'M5 11 2 3H13L21 11H73L71 6H76L82 11H92L102 13 92 15H82L76 20H71L73 15H21L13 23H2L5 15Z'} />
    <path stroke="#071519" strokeWidth="1.4" d="M10 11V15M27 11V15M30 11V15M63 11V15M86 11V15" />
  </svg>
}

export function Station({ slot, keys, mouse, refusal, compact = false, unlimited = false }: {
  slot: WeaponSlot; keys: Keys; mouse: boolean; refusal?: SlotRefusal; compact?: boolean; unlimited?: boolean
}) {
  const denied = useRefusal(refusal?.count ?? 0)
  const reason = denied && refusal?.reason
  const blocked = reason ?? slot.blocked
  const status = blocked ? refusalWord[blocked] : 'LOCKED'
  const { i18n } = useTranslation()
  const radar = slot.kind === 'radar'
  const thai = i18n.language === 'th'
  const fullName = slot.weapon?.name[thai ? 'th' : 'en']
  const name = slot.weapon?.id.startsWith('training-')
    ? (thai ? 'มิสไซล์ฝึก' : 'Training missile') : fullName
  const shortName = slot.weapon?.id.startsWith('training-') ? (radar ? 'TRN-R' : 'TRN-IR') : name?.split(' ')[0]
  return <div className="wpn-row wpn-station" aria-current={slot.selected} data-denied={denied} data-refused={reason} data-empty={!slot.count || undefined}>
    <div className="wpn-wing">
      <Profile radar={radar} />
      <span className="wpn-rounds" aria-hidden="true">{Array.from({ length: slot.capacity }, (_, i) => <i key={i} data-lit={i < slot.count || undefined} />)}</span>
    </div>
    <div className="wpn-info">
      <div className="wpn-title">{slot.select && <kbd>{keys[slot.select]}</kbd>}<span aria-label={fullName}>{compact ? shortName : name}</span></div>
      <div className="wpn-meta">{radar ? 'RADAR' : 'IR'}
        {(slot.selected || !slot.count || reason) && <b data-locked={!blocked || undefined}>{status}</b>}
        {slot.selected && !!slot.count && <span>{mouse && keys[slot.fire].length <= 3 && 'RMB / '}{keys[slot.fire]}</span>}
      </div>
    </div>
    <strong>{unlimited ? '∞' : digits(slot.count)}</strong>
  </div>
}

// One centred fill. Its hue follows heat continuously, independent of the lockout.
export function SightHeat({ gun, firing, still }: { gun: WeaponSlot; firing: boolean; still: boolean }) {
  const heat = Math.max(0, Math.min(1, gun.fill))
  const hue = 138 - 138 * heat
  return <div className="sight-heat" aria-hidden="true" data-still={still || undefined}
    data-active={firing || heat > 0 || gun.blocked === 'wait' || undefined}>
    <i style={{ transform: `scaleX(${heat})`, backgroundColor: `hsl(${hue} 96% 65%)` }} />
  </div>
}

export function Cannon({ active }: { active: boolean }) {
  return <svg className="wpn-cannon" viewBox="0 0 72 26" aria-hidden="true" fill="currentColor">
    <g className="wpn-recoil">
      <path d="M2 8H8V5H24L29 8V19H19L15 24H9L12 19H8V16H2Z"/>
      <path className="wpn-barrel" d="M29 9H61M29 13H61M29 17H61M39 7V19M56 7V19" strokeWidth="2.6"/>
      <circle cx="17" cy="12" r="3.5" fill="#102029"/>
    </g>
    {active && <g className="wpn-muzzle">
      <path fill="#ffbe66" d="M61 11 69 2 68 9 82 6 75 12 88 13 72 16 78 21 67 17 69 24 61 15Z"/>
      <path fill="#fff9df" d="M60 11 66 9 65 12 78 13 65 14 67 17 60 15Z"/>
    </g>}
  </svg>
}

function GunGauge({ gun, firing, fireKey, refusal, cooling }: { gun: WeaponSlot; firing: boolean; fireKey: string; refusal?: SlotRefusal; cooling: number }) {
  const denied = useRefusal(refusal?.count ?? 0)
  const { heat, seconds, locked, hot, active, label } = gunReadout(gun, firing, cooling)
  return <div className="wpn-gun" data-denied={denied} data-refused={denied && refusal?.reason} data-hot={hot || undefined} data-locked={locked || undefined} data-firing={active || undefined}
    style={{ '--heat': heat + '%' } as CSSProperties}>
    <Cannon active={active} />
    <div className="wpn-gun-name">
      <span><kbd>{fireKey}</kbd>{fireKey.length === 1 && `${gun.weapon?.calibreMm} MM`}</span>
      <span>{label}</span>
    </div>
    <strong>{locked ? seconds.toFixed(1) : heat}<small>{locked ? 's' : '%'}</small></strong>
  </div>
}

export function Flares({ cm, fireKey, refusal, name = 'FLARE' }: {
  cm: WeaponSlot; fireKey: string; refusal?: SlotRefusal; name?: string
}) {
  const denied = useRefusal(refusal?.count ?? 0)
  const blocked = (denied && refusal?.reason) || cm.blocked
  return <div className="wpn-cm" data-refused={denied && refusal?.reason} data-denied={denied} data-wait={!!cm.fill || undefined} data-empty={!cm.count || undefined} aria-label="Flare + Chaff">
    <kbd data-wide={fireKey.length > 3 || undefined}>{fireKey}</kbd>
    <svg viewBox="0 0 36 28" aria-hidden="true" fill="currentColor">
      <path fill="none" stroke="currentColor" strokeWidth="1.7" d="M15 3Q6 7 5 15M18 4V21M21 3Q30 7 31 15"/>
      <path d="m5 11 1.4 4.5L11 17l-4.6 1.5L5 23l-1.4-4.5L0 17l3.6-1.5ZM18 16l1.5 4.5L24 22l-4.5 1.5L18 28l-1.5-4.5L12 22l4.5-1.5ZM31 11l1.4 4.5L36 17l-3.6 1.5L31 23l-1.4-4.5L25 17l4.6-1.5Z"/>
    </svg>
    {(blocked || name) && <span>{blocked ? refusalWord[blocked] : name}</span>}
    <strong>{digits(cm.count)}</strong>
  </div>
}

export function Health({ hp, health }: { hp: number; health: string }) {
  return <div className="wpn-row wpn-hp" data-health={health}>
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path fill="currentColor" d="M24 1 27 9 28 15 32 14 33 18 45 28 45 33 33 30 33 34 39 41 39 45 28 42 27 44H21L20 42 9 45 9 41 15 34 15 30 3 33 3 28 15 18 16 14 20 15 21 9Z"/>
      <path stroke="#16282c" fill="none" strokeWidth="1.3" d="M24 10V19M19 24 21 38M29 24 27 38M24 32V44M12 27 17 25M36 27 31 25"/>
    </svg>
    <div className="wpn-info">
      <div className="wpn-title">HP <span>{health}</span></div>
      <div className="wpn-meter" role="meter" aria-label="HP" aria-valuemin={0} aria-valuemax={AIRCRAFT_HP} aria-valuenow={hp}>
        {Array.from({ length: segments }, (_, i) => <i key={i} data-lit={i < hp * segments / AIRCRAFT_HP || undefined} />)}
      </div>
    </div>
    <strong>{hp}</strong>
  </div>
}

export function panelReadings(state: AircraftState | null) {
  const hp = Math.max(0, Math.min(AIRCRAFT_HP, Math.round(state?.hp ?? AIRCRAFT_HP)))
  const health = hp < 30 ? 'critical' : hp < 60 ? 'damaged' : 'nominal'
  const bank = Math.max(-2, Math.min(2, -(state?.rates.roll ?? 0) * 1.6))
  return { hp, health, motion: { '--bank': bank + 'deg' } as CSSProperties }
}

export function WeaponPanel({ aircraftId, state, tick, refusals = {}, missiles, preset, bindings, reducedMotion, previewFiring, status }: {
  aircraftId: string; state: AircraftState | null
  /** The world tick `state` was taken on; without it nothing reads as waiting. */
  tick?: number
  /** Refused presses by slot id (FlightPage); a change to one slot's entry plays on that card only. */
  refusals?: Readonly<Record<string, SlotRefusal>>
  /** Preview only: missile stations in place of the aircraft's own. */
  missiles?: readonly MissileRow[]
  previewFiring?: boolean
  /** The Playground player status: ∞ in place of missile counts, and the faster cooling countdown. */
  status?: PlayerStatus
  preset: InputPreset; bindings: KeyBindings; reducedMotion: boolean
}) {
  const { t } = useTranslation()
  const keys = bindingNames(bindings), mouse = preset === 'mouse'
  const slots = weaponSlots(aircraftId, state, tick, missiles)

  const gun = slots[0], cm = slots[slots.length - 1]
  const stations = slots.slice(1, -1)
  const shooting = useFiring(gun.shots ?? 0)
  const firing = previewFiring ?? shooting
  const { hp, health, motion } = panelReadings(state)

  // A drop in HP shakes the column. Damage lands every telemetry update under sustained fire, so
  // a shake never restarts before the last one ends.
  const last = useRef({ hp: state?.hp ?? AIRCRAFT_HP, shook: -SHAKE_MS })
  const [hits, setHits] = useState(0)
  useEffect(() => {
    if (!state) return
    const now = performance.now()
    if (state.hp < last.current.hp && now - last.current.shook > SHAKE_MS) { setHits(count => count + 1); last.current.shook = now }
    last.current.hp = state.hp
  }, [state])

  return <>
    <SightHeat gun={gun} firing={firing} still={reducedMotion} />
    <section className="wpn wpn-panel" aria-label={t('weaponPanel')} data-layout="stack" data-hit={pulse(hits)}
      data-many={stations.length > 2 || undefined} data-still={reducedMotion || undefined}>
      <div className="wpn-stack" style={motion}>
        <Health hp={hp} health={health} />
        {stations.map(slot => <Station key={slot.id} slot={slot} keys={keys} mouse={mouse} refusal={refusals[slot.id]} unlimited={status?.unlimited} />)}
        <div className="wpn-aux">
          <GunGauge gun={gun} fireKey={keys.fireGun} firing={firing} refusal={refusals[gun.id]} cooling={gunCooling(status)} />
          <Flares cm={cm} fireKey={keys.countermeasure} refusal={refusals[cm.id]} />
        </div>
      </div>
    </section>
  </>
}
