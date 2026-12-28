/*
Weather: every value of the air and of how the sky is drawn, on top of a preset. The values are
src/game/weather/tuning.ts; the game itself only ever uses the presets. The time of day is the dock's.
*/
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUpRight, Cloud, CloudLightning, CloudRain, CloudSun, Droplets, Gauge, Sparkles, Sun, Volume2, X, Zap } from 'lucide-react'
import { eclipseKinds } from '../../game/weather/eclipse'
import { weatherKeys, weatherPresets, type WeatherKey } from '../../game/weather/presets'
import { auroraPalettes, defaultLook, lookControls, weatherControls, type SkyLook } from '../../game/weather/tuning'
import { CopyButton, Group, openTab, Pick, Segments, Slider, TabPanel, Toggle, useStudioText } from './controls'
import { GlassTab } from './GlassTab'
import { CloudDrawing, FrameCost, MapPick, SnowLine, WeatherGrid } from './SceneParts'
import { sunOf } from './sky'
import { newId, saveStudio, studioStore } from './store'
import type { Studio } from './StudioFlight'

function without<T extends object>(patch: T | undefined, key: keyof T) { const next = { ...patch } as T; delete next[key]; return next }

/** The controls carry their English names; these are the Thai ones. */
const thai: Record<WeatherKey | keyof SkyLook, string> = {
  cover: 'ปริมาณเมฆ', density: 'ความหนาแน่นเมฆ', base: 'ความสูงฐานเมฆ', thick: 'ความหนาเมฆ', scale: 'ขนาดก้อนเมฆ', sheet: 'เมฆแผ่น', storm: 'หอเมฆพายุ',
  rain: 'ปริมาณฝน หิมะ ฝุ่น', ice: 'สัดส่วนหิมะ', sand: 'สัดส่วนฝุ่น', humidity: 'ความชื้น', fog: 'หมอก', bank: 'หมอกเกาะพื้น', visibility: 'ระยะมองเห็น', bow: 'รุ้ง',
  wind: 'ความเร็วลม', turb: 'ความปั่นป่วน', evolve: 'ความเร็วการก่อตัวของเมฆ',
  sunPower: 'แสงอาทิตย์', ambient: 'แสงรอบด้าน', scatter: 'การกระเจิงแสง', cloudShadows: 'เงาเมฆ', godRays: 'ลำแสงทะลุเมฆ',
  autoLightning: 'ฟ้าผ่าอัตโนมัติ', lightningRate: 'ความถี่ฟ้าผ่า', lightningPower: 'ความสว่างฟ้าผ่า',
  auroraPower: 'ความสว่าง', auroraCover: 'พื้นที่บนฟ้า', auroraSpeed: 'ความเร็ว', auroraTurb: 'ความพลิ้ว', auroraHeight: 'ความสูงขอบล่าง', auroraPalette: 'ชุดสี',
  temporal: 'ใช้ภาพเฟรมก่อนช่วยลดเม็ด', cloudScale: 'ความละเอียดเมฆ (0 = ตามคุณภาพ)', cloudSteps: 'จำนวนก้าวต่อรังสี (0 = ตามคุณภาพ)', cloudLightSteps: 'จำนวนก้าวแสง (0 = ตามคุณภาพ)',
  refined: 'แสงอาทิตย์แบบละเอียด', starDetail: 'เส้นแสงละเอียดในแฉก', sunHaze: 'หมอกแดดทางดวงอาทิตย์', backlight: 'แสงย้อนจากด้านหลัง', landDepth: 'มิติของพื้นดิน',
  adaptation: 'การปรับตัวของสายตา', adaptTime: 'เวลาปรับสายตา', eclipseKind: 'ชนิดสุริยุปราคา',
}

/** The switch of the refined sunlight, and what it switches. */
const fineLight = ['refined', 'starDetail', 'sunHaze', 'backlight', 'landDepth', 'adaptation', 'adaptTime'] as const

export function WeatherPanel({ studio }: { studio: Studio }) {
  const t = useStudioText(), { t: game } = useTranslation()
  const { view, kind, tuning, tune } = studio
  const preset = weatherPresets[kind], weather = { ...preset, ...tuning.weather }, look = { ...defaultLook, ...tuning.look }, sun = sunOf(studio)
  const [rate, setRate] = useState(view.skyRate), [saved, setSaved] = useState(studioStore().weather)
  const keep = (next: typeof saved) => { setSaved(next); saveStudio({ weather: next }) }
  const changes = Object.keys(tuning.weather ?? {}).length + Object.keys(tuning.look ?? {}).length + (tuning.sun ? 1 : 0)
  const changed = (...keys: (WeatherKey | keyof SkyLook)[]) => keys.some(key => key in (tuning.weather ?? {}) || key in (tuning.look ?? {}))

  const air = (...keys: WeatherKey[]) => keys.map(key => {
    const control = weatherControls[key]
    if ('toggle' in control) return null
    return <Slider key={key} label={t(control.label, thai[key])} min={control.min} max={control.max} step={control.step} unit={control.unit} base={preset[key]} value={weather[key]}
      onChange={value => tune({ ...tuning, weather: value === preset[key] ? without(tuning.weather, key) : { ...tuning.weather, [key]: value } })} />
  })
  const sky = (...keys: (keyof SkyLook)[]) => keys.map(key => {
    const control = lookControls[key], label = t(control.label, thai[key]), value = look[key], set = (next: number | boolean) => tune({ ...tuning, look: next === defaultLook[key] ? without(tuning.look, key) : { ...tuning.look, [key]: next } })
    if (key === 'auroraPalette') return <Pick key={key} label={label} value={String(value)} onChange={next => set(Number(next))} options={auroraPalettes.map(([name], i) => ({ value: String(i), name }))} />
    if (key === 'eclipseKind') return <Pick key={key} label={label} value={String(value)} onChange={next => set(Number(next))}
      options={eclipseKinds.map((kind, i) => ({ value: String(i), name: { total: t('Total', 'เต็มดวง'), annular: t('Annular', 'วงแหวน'), partial: t('Partial', 'บางส่วน') }[kind] }))} />
    if ('toggle' in control) return <Toggle key={key} label={label} checked={value as boolean} onChange={set} />
    return <Slider key={key} label={label} min={control.min} max={control.max} step={control.step} unit={control.unit} base={defaultLook[key] as number} value={value as number} onChange={set} />
  })
  const save = () => { keep([...saved, { id: newId(), name: `${game(`weather_${kind}`)} ${saved.length + 1}`, kind, tuning }]); openTab('weather', 'weather') }

  return <TabPanel system="weather" foot={<>
    <span>{changes ? t(`${changes} changed`, `แก้ ${changes} ค่า`) : t('As the preset', 'ตรงตาม preset')}</span>
    <button type="button" className="st-button" disabled={!changes} onClick={() => tune({})}>{t('Reset', 'คืนค่า')}</button>
    <button type="button" className="st-button is-accent" onClick={save}>{t('Save', 'บันทึก')}</button>
  </>} tabs={[
    { id: 'weather', icon: <CloudSun />, name: t('Weather', 'อากาศ'), body: <>
      <Group><MapPick studio={studio} /><WeatherGrid studio={studio} />
        <Toggle label={t('Change over 7 s, as in flight', 'ค่อย ๆ เปลี่ยน 7 วินาที เหมือนตอนบิน')} checked={studio.gradual} onChange={studio.setGradual} />
        <SnowLine studio={studio} /></Group>
      <Group title={t('Saved weather', 'ชุดที่บันทึก')}>
        {!saved.length && <p className="st-hint">{t('Change some values, then press Save.', 'ปรับค่าแล้วกดบันทึก ชุดค่าจะอยู่ตรงนี้')}</p>}
        {saved.map(entry => <div className="st-mark" key={entry.id}>
          <button type="button" aria-label={`${t('Use', 'ใช้')} ${entry.name}`} onClick={() => studio.chooseKind(entry.kind, entry.tuning)}><ArrowUpRight size={17} aria-hidden="true" /></button>
          <input type="text" value={entry.name} aria-label={t('Name', 'ชื่อ')} onChange={e => keep(saved.map(other => other.id === entry.id ? { ...other, name: e.target.value } : other))} />
          <button type="button" aria-label={`${t('Remove', 'ลบ')} ${entry.name}`} onClick={() => keep(saved.filter(other => other.id !== entry.id))}><X size={16} aria-hidden="true" /></button>
        </div>)}
        <div className="st-row">
          <CopyButton text={() => JSON.stringify({ weather: kind, when: studio.when, tuning }, null, 2)}>{t('Copy JSON', 'คัดลอก JSON')}</CopyButton>
          <CopyButton text={() => `[${weatherKeys.map(key => weather[key]).join(', ')}],`}>{t('Copy for presets.ts', 'คัดลอกลง presets.ts')}</CopyButton>
        </div>
      </Group>
    </> },
    { id: 'clouds', icon: <Cloud />, name: t('Clouds', 'เมฆ'), changed: changed('cover', 'density', 'base', 'thick', 'scale', 'sheet', 'storm', 'evolve', 'cloudShadows', 'cloudScale', 'cloudSteps', 'cloudLightSteps'), body: <>
      <Group title={t('Resolution', 'ความละเอียดเมฆ')}><CloudDrawing studio={studio} /></Group>
      <Group title={t('Amount', 'ปริมาณ')}>{air('cover', 'density', 'base', 'thick', 'scale')}</Group>
      <Group title={t('Shape', 'รูปทรง')}>{air('sheet', 'storm', 'evolve')}{sky('cloudShadows')}</Group>
      <Group title={t('Sky speed', 'ความเร็วของท้องฟ้า')}><Segments label={t('Sky speed', 'ความเร็วของท้องฟ้า')} value={rate} onChange={value => { view.skyRate = value; setRate(value) }} options={[{ value: 0, name: t('Stop', 'หยุด') }, ...[1, 10, 60].map(value => ({ value, name: `×${value}` }))]} /></Group>
    </> },
    { id: 'air', icon: <CloudRain />, name: t('Air', 'ฝน ลม'), changed: changed('rain', 'ice', 'sand', 'fog', 'bank', 'visibility', 'humidity', 'bow', 'wind', 'turb'), body: <>
      <Group title={t('Rain, snow, dust', 'ฝน หิมะ ฝุ่น')}>{air('rain', 'ice', 'sand', 'bow')}</Group>
      <Group title={t('Fog', 'หมอก')}>{air('fog', 'bank', 'visibility', 'humidity')}</Group>
      <Group title={t('Wind', 'ลม')}>{air('wind', 'turb')}</Group>
    </> },
    { id: 'glass', icon: <Droplets />, name: t('Glass', 'น้ำบนกระจก'), changed: !!studio.glass.show || !!Object.keys(studio.glass.presets ?? {}).length || !!Object.keys(studio.glass.look ?? {}).length, body: <GlassTab studio={studio} /> },
    { id: 'light', icon: <Sun />, name: t('Light', 'แสง'), changed: !!tuning.sun || changed('sunPower', 'ambient', 'scatter', 'godRays', ...fineLight, 'eclipseKind'), body: <>
      <Group>{sky('sunPower', 'ambient', 'scatter', 'godRays')}</Group>
      <Group title={t('Fine light', 'แสงละเอียด')}>{look.refined ? sky(...fineLight) : sky('refined')}</Group>
      <Group title={t('Eclipse', 'สุริยุปราคา')}>{sky('eclipseKind')}</Group>
      <Group title={t('Place the sun by hand', 'วางดวงอาทิตย์เอง')}>
        <Slider label={t('Height', 'ความสูง')} min={-30} max={90} unit="°" value={sun.elevation} onChange={elevation => tune({ ...tuning, sun: { ...sun, elevation } })} />
        <Slider label={t('Compass direction', 'ทิศ')} min={0} max={360} unit="°" value={sun.azimuth} onChange={azimuth => tune({ ...tuning, sun: { ...sun, azimuth } })} />
        {tuning.sun ? <button type="button" className="st-button" onClick={() => { const { sun: _, ...rest } = tuning; tune(rest) }}>{t('Back to the time of day', 'กลับไปใช้เวลาของวัน')}</button>
          : <p className="st-hint">{t('It follows the time slider until you move one of these.', 'ตำแหน่งตามแถบเวลา จนกว่าจะเลื่อนค่าตรงนี้')}</p>}
      </Group>
    </> },
    { id: 'lightning', icon: <Zap />, name: t('Lightning', 'ฟ้าผ่า'), changed: changed('autoLightning', 'lightningRate', 'lightningPower'), body: <>
      <Group title={t('Call it up', 'เสกเอง')}>
        <div className="st-kinds">
          <button type="button" disabled={!rate} onClick={() => { view.summons = 'flash' }}><CloudLightning aria-hidden="true" />{t('Flash', 'ฟ้าแลบ')}</button>
          <button type="button" onClick={() => { view.summons = 'thunder' }}><Volume2 aria-hidden="true" />{t('Thunder', 'ฟ้าร้อง')}</button>
          <button type="button" disabled={!rate} onClick={() => { view.summons = 'strike' }}><Zap aria-hidden="true" />{t('Strike', 'ฟ้าผ่า')}</button>
        </div>
        <p className="st-hint">{rate ? t('A flash is light in the cloud alone, thunder is sound alone. A strike hits the ground ahead and its thunder follows. Works in any weather.', 'ฟ้าแลบมีแต่แสงในเมฆ ฟ้าร้องมีแต่เสียง ฟ้าผ่าลงพื้นด้านหน้าแล้วเสียงตามมา ใช้ได้ทุกสภาพอากาศ')
          : t('The sky is stopped, so there is no light. Set its speed under Clouds.', 'ท้องฟ้าหยุดอยู่ จึงไม่มีแสง ตั้งความเร็วของท้องฟ้าในหมวดเมฆ')}</p>
      </Group>
      <Group title={t('By itself', 'เกิดเอง')}>{sky('autoLightning', 'lightningRate', 'lightningPower')}
        {weather.storm < .05 && <p className="st-hint">{t('This weather has no storm. Raise Storm towers, or pick Thunderstorm.', 'อากาศนี้ไม่มีพายุ เพิ่มหอเมฆพายุ หรือเลือกพายุฝนฟ้าคะนอง')}</p>}</Group>
    </> },
    { id: 'aurora', icon: <Sparkles />, name: t('Aurora', 'แสงเหนือ'), changed: changed('auroraPower', 'auroraCover', 'auroraSpeed', 'auroraTurb', 'auroraHeight', 'auroraPalette'), body:
      <Group>
        {studio.when.time !== 'aurora' && <button type="button" className="st-button" onClick={() => studio.chooseWhen({ day: studio.when.day, time: 'aurora' })}>{t('Go to an aurora night', 'ไปคืนที่มีแสงเหนือ')}</button>}
        {sky('auroraPower', 'auroraCover', 'auroraSpeed', 'auroraTurb', 'auroraHeight', 'auroraPalette')}
      </Group> },
    { id: 'drawing', icon: <Gauge />, name: t('Drawing', 'การวาด'), changed: changed('temporal'), body: <>
      <Group>{sky('temporal')}</Group>
      <Group title={t('Frame cost', 'ภาระการวาด')}><FrameCost studio={studio} /></Group>
    </> },
  ]} />
}
