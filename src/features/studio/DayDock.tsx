/*
The time slider. Its track is the day itself: the sky's colour at each hour under the weather on screen, and
the path the sun takes over the horizon at this time of year. Any hour can be picked; the game's own presets
are in the menu under the clock.
*/
import { useMemo, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { Eclipse, Sparkles } from 'lucide-react'
import { clockText, dayPresets, hourOf, timeNear, timePresets, type TimePreset } from '../../game/weather/daytime'
import { ECLIPSE_SECONDS } from '../../game/weather/eclipse'
import { weatherPresets } from '../../game/weather/presets'
import { tunedLook, tunedWeather } from '../../game/weather/tuning'
import { Segments, useStudioText } from './controls'
import { dayStrip } from './sky'
import type { Studio } from './StudioFlight'

/** Five minutes. */
const STEP = 1 / 12
/** Height on the track, percent from the top, of a sun this many degrees up. */
const heightOf = (elevation: number) => 62 - elevation / 90 * 52

export function DayDock({ studio }: { studio: Studio }) {
  const t = useStudioText(), { t: game } = useTranslation()
  const { when, chooseWhen, eclipse, setEclipse, kind, tuning } = studio, hour = hourOf(when), aurora = when.time === 'aurora'
  const strip = useMemo(() => dayStrip(when.day, tunedWeather(weatherPresets[kind], tuning), tunedLook(tuning)), [when.day, kind, tuning])
  const track = useMemo(() => ({
    sky: `linear-gradient(90deg, ${strip.colours.join(',')})`,
    path: strip.elevations.map((elevation, i) => `${i ? 'L' : 'M'}${(i / (strip.elevations.length - 1) * 240).toFixed(1)} ${heightOf(elevation).toFixed(1)}`).join(''),
  }), [strip])
  const at = hour / 24 * (strip.elevations.length - 1), low = Math.floor(at), elevation = strip.elevations[low] + ((strip.elevations[low + 1] ?? strip.elevations[low]) - strip.elevations[low]) * (at - low)
  const near = timeNear(when.day, hour), exact = when.hour === undefined
  return <section className="st-dock" aria-label={t('Day and time', 'วันและเวลา')} data-night={elevation < -6 || undefined}>
    <div className="st-clock">
      <output>{clockText(hour)}</output>
      <select aria-label={t('Time preset', 'ช่วงเวลา')} value={exact ? when.time : 'any'} onChange={e => chooseWhen({ day: when.day, time: e.target.value as TimePreset })}>
        {!exact && <option value="any" disabled>{game(`time_${near}`)}</option>}
        {timePresets.map(time => <option key={time} value={time}>{game(`time_${time}`)}</option>)}
      </select>
    </div>
    <div className="st-day" data-by-hand={tuning.sun ? true : undefined} style={{ '--at': hour / 24, '--sun': `${heightOf(elevation)}%` } as CSSProperties}>
      <div className="st-day-track" style={{ background: track.sky }}>
        <svg viewBox="0 0 240 100" preserveAspectRatio="none" aria-hidden="true"><path className="st-day-ground" d={`M0 62H240V100H0Z`} /><path d={track.path} vectorEffect="non-scaling-stroke" /></svg>
        <i aria-hidden="true" />
        <input type="range" min={0} max={24} step={STEP} value={hour} aria-label={t('Time of day', 'เวลาของวัน')} aria-valuetext={clockText(hour)}
          onChange={e => chooseWhen({ day: when.day, time: aurora ? 'aurora' : near, hour: Math.round(Number(e.target.value) * 12) / 12 })} />
      </div>
      <div className="st-day-hours" aria-hidden="true">{[0, 3, 6, 9, 12, 15, 18, 21, 24].map(value => <span key={value} style={{ left: `${value / 24 * 100}%` }}>{String(value).padStart(2, '0')}</span>)}</div>
    </div>
    <div className="st-season">
      <Segments label={t('Time of year', 'ฤดู')} value={when.day} onChange={day => chooseWhen({ ...when, day })} options={dayPresets.map(day => ({ value: day, name: { summer: t('Summer', 'ฤดูร้อน'), equinox: t('Equinox', 'วิษุวัต'), winter: t('Winter', 'ฤดูหนาว') }[day] }))} />
      <button type="button" className="st-chip" aria-pressed={aurora} title={t('Seen only in the dark', 'เห็นเฉพาะตอนมืด')} onClick={() => chooseWhen({ day: when.day, time: aurora ? near : 'aurora', ...(aurora || elevation < -6 ? { hour } : {}) })}><Sparkles size={15} aria-hidden="true" />{t('Aurora', 'แสงเหนือ')}</button>
      <button type="button" className="st-chip" aria-pressed={eclipse} title={t(`The moon takes ${ECLIPSE_SECONDS} s to cover the sun`, `ดวงจันทร์ใช้เวลา ${ECLIPSE_SECONDS} วินาทีเพื่อบังดวงอาทิตย์`)} onClick={() => setEclipse(!eclipse)}><Eclipse size={15} aria-hidden="true" />{t('Eclipse', 'สุริยุปราคา')}</button>
    </div>
  </section>
}
