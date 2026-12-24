/*
Out of the flight zone (game/flight/flightEdge.ts): the picture drains to grey while the seconds
left count down in the middle of the screen, with the order to turn back. At zero the flight ends.
The grey is a CSS filter on the scene and the HUD (`zoneGrey`, flight.css), so this plate, drawn
over both, keeps its red. It is read from the 10 Hz telemetry; CSS eases between the readings.
*/
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { leftBy, zoneRules } from '../../game/flight/flightEdge'
import type { AircraftState } from '../../game/state/WorldState'

/** How grey the picture is, 0 to 1. It stays grey behind the menu once the zone has ended the flight. */
export function zoneGrey(state: AircraftState | null) {
  if (!state?.outsideSeconds || !(state.alive || state.stopReason === 'boundary')) return 0
  return Math.min(1, state.outsideSeconds / zoneRules.graceSeconds)
}
/** Whole seconds left, 10 to 1; null inside the zone, or once the flight is over. */
export function zoneCountdown(state: AircraftState | null) {
  if (!state?.alive || !state.outsideSeconds) return null
  return Math.max(1, Math.ceil(zoneRules.graceSeconds - state.outsideSeconds - 1e-6))
}

export function ZoneWarning({ state }: { state: AircraftState | null }) {
  const { t } = useTranslation()
  const seconds = zoneCountdown(state)
  if (seconds === null || !state) return null
  return <div className="zone-warning" style={{ '--left': 1 - zoneGrey(state) } as CSSProperties}>
    <p role="alert"><strong>{t('zoneOutside')}</strong><span>{t(leftBy(state) === 'ceiling' ? 'zoneDescend' : 'zoneTurnBack')}</span></p>
    <output key={seconds} aria-live="off">{seconds}</output>
    <i aria-hidden="true" />
  </div>
}
