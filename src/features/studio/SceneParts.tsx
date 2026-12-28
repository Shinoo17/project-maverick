/* Map and weather: the same choices on every page that uses the flight scene. The day and time are the dock's (DayDock.tsx). */
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Cloud, CloudDrizzle, CloudFog, CloudHail, CloudLightning, CloudRain, CloudRainWind, CloudSnow, CloudSun, Cloudy, Rainbow, Sun, Wind } from 'lucide-react'
import { findMap, maps } from '../../content/maps'
import { cloudQualities, qualityPresets, type CloudQuality } from '../../render/graphicsSettings'
import { cloudDrawing, cloudShare } from '../../render/weather/clouds/WeatherLayer'
import { weatherKinds, type WeatherKind } from '../../game/weather/presets'
import { tunedLook, type SkyLook } from '../../game/weather/tuning'
import { Pick, Readout, Slider, useStudioText } from './controls'
import type { Studio } from './StudioFlight'

export const weatherIcons: Record<WeatherKind, ReactNode> = {
  clear: <Sun />, 'partly-cloudy': <CloudSun />, overcast: <Cloud />, 'pre-rain': <Cloudy />, 'light-rain': <CloudDrizzle />, rain: <CloudRain />, 'heavy-rain': <CloudRainWind />,
  thunderstorm: <CloudLightning />, 'post-rain': <Rainbow />, fog: <CloudFog />, snow: <CloudSnow />, blizzard: <CloudHail />, sandstorm: <Wind />,
}

export function MapPick({ studio }: { studio: Studio }) {
  const t = useStudioText()
  return <Pick label={t('Map', 'แผนที่')} value={studio.mapId} onChange={studio.chooseMap}
    options={maps.map(map => ({ value: map.id, name: map.flight ? t(map.name) : `${t(map.name)} (${t('not built', 'ยังไม่สร้าง')})`, disabled: !map.flight }))} />
}

export function WeatherGrid({ studio }: { studio: Studio }) {
  const t = useStudioText(), { t: game } = useTranslation()
  return <div className="st-kinds" role="group" aria-label={t('Weather', 'สภาพอากาศ')}>
    {weatherKinds.map(kind => <button key={kind} type="button" aria-pressed={kind === studio.kind} onClick={() => studio.chooseKind(kind)}>{weatherIcons[kind]}<span>{game(`weather_${kind}`)}</span></button>)}
  </div>
}

/** On maps with snow: how high it starts. */
export function SnowLine({ studio: { mapId, snowLine, setSnowLine } }: { studio: Studio }) {
  const t = useStudioText(), snow = findMap(mapId)?.snow
  return snow && <Slider label={t('Snow line', 'แนวหิมะ')} unit="m" min={snow.min} max={snow.max} step={snow.step} base={snow.line} value={snowLine ?? snow.line} onChange={next => setSnowLine(next === snow.line ? undefined : next)} />
}

type ByHand = globalThis.Pick<SkyLook, 'cloudScale' | 'cloudSteps' | 'cloudLightSteps'>
function qualityNames(t: ReturnType<typeof useStudioText>): Record<CloudQuality, string> {
  return { off: t('Off, flat sheet', 'ปิด ใช้แผ่นเรียบ'), low: t('Low', 'ต่ำ'), medium: t('Medium', 'กลาง'), high: t('High', 'สูง'), ultra: t('Ultra', 'สูงสุด') }
}
/** Some of the clouds' numbers are set by hand, in place of the level's. */
const byHand = (look?: Partial<SkyLook>) => !!(look?.cloudScale || look?.cloudSteps || look?.cloudLightSteps)
const cloudsByHand = ({ clouds, tuning }: Studio) => clouds !== 'off' && byHand(tuning.look)

export function CloudQualityPick({ studio }: { studio: Studio }) {
  const t = useStudioText(), names = qualityNames(t), { view, clouds, setClouds, tuning, tune } = studio
  const choose = (next: CloudQuality | 'custom') => {
    const { cloudScale: _, cloudSteps: __, cloudLightSteps: ___, ...look } = tuning.look ?? {}
    if (next !== 'custom') { setClouds(next); if (byHand(tuning.look)) tune({ ...tuning, look }); return }
    if (cloudsByHand(studio)) return
    // Custom starts from what is on screen, so nothing jumps.
    const level = clouds === 'off' ? 'medium' : clouds, drawing = cloudDrawing(level)
    setClouds(level)
    tune({ ...tuning, look: { ...look, cloudScale: percentDrawn(drawing, view.clouds), cloudSteps: drawing.steps, cloudLightSteps: drawing.lightSteps } })
  }
  return <Pick label={t('Cloud quality', 'คุณภาพเมฆ')} value={cloudsByHand(studio) ? 'custom' : clouds} onChange={choose}
    options={[...cloudQualities.map(value => ({ value, name: names[value] })), { value: 'custom' as const, name: t('Custom', 'กำหนดเอง') }]} />
}
function percentDrawn(drawing: ReturnType<typeof cloudDrawing>, drawn: Studio['view']['clouds']) {
  return Math.max(10, Math.round((drawn ? cloudShare(drawing, drawn.fullWidth, drawn.fullHeight) : drawing.share) * 100))
}

/** The clouds' quality with the numbers behind it, and those numbers as sliders under Custom. */
export function CloudDrawing({ studio }: { studio: Studio }) {
  const t = useStudioText(), names = qualityNames(t), { view, clouds, setClouds, tuning, tune } = studio
  if (clouds === 'off') return <CloudQualityPick studio={studio} />
  const level = cloudDrawing(clouds), now = cloudDrawing(clouds, tunedLook(tuning))
  const set = (patch: Partial<ByHand>) => tune({ ...tuning, look: { ...tuning.look, ...patch } })
  return <>
    <CloudQualityPick studio={studio} />
    {cloudsByHand(studio) && <>
      <Slider label={t('Resolution', 'ความละเอียด')} min={10} max={100} unit="%" value={percentDrawn(now, view.clouds)} onChange={cloudScale => set({ cloudScale })} />
      <Slider label={t('Ray casting steps', 'Ray casting step')} min={8} max={156} base={level.steps} value={now.steps} onChange={cloudSteps => set({ cloudSteps })} />
      <Slider label={t('Light steps', 'Light step')} min={1} max={8} base={level.lightSteps} value={now.lightSteps} onChange={cloudLightSteps => set({ cloudLightSteps })} />
      <Pick label={t('Fine shape and shadow map from', 'รายละเอียดผิวและแผนที่เงาจากระดับ')} value={clouds} onChange={setClouds} options={qualityPresets.map(value => ({ value, name: names[value] }))} />
    </>}
    <Readout every={300} label={t('What the clouds are drawn with', 'ค่าที่ใช้วาดเมฆ')} rows={() => {
      const drawn = view.clouds
      return [
        [t('Cloud pixels', 'พิกเซลเมฆ'), drawn ? `${drawn.width} × ${drawn.height} (${Math.round(drawn.width / drawn.fullWidth * 100)}%)` : t('No volume now', 'ตอนนี้ไม่มีเมฆปริมาตร')],
        [t('Ray casting', 'Ray casting'), t(`up to ${now.steps} steps`, `สูงสุด ${now.steps} step`)],
        [t('Light', 'Light'), t(`${now.lightSteps} steps`, `${now.lightSteps} step`)],
      ]
    }} />
    <p className="st-hint">{t('Ray casting: steps along each pixel’s ray; short rays take fewer, storm walls more. Light: steps towards the sun, taken at about every second cloud sample.',
      'Ray casting คือจำนวนก้าวตามรังสีของแต่ละพิกเซล รังสีสั้นใช้น้อยกว่า ผนังเมฆพายุใช้มากกว่า ส่วน Light คือจำนวนก้าวไปทางดวงอาทิตย์ คิดราวทุก 2 จุดตัวอย่างในเมฆ')}</p>
  </>
}

export const whole = (value: number) => Math.round(value).toLocaleString('en-US')
/** What the frame on screen costs, all its passes together. */
export function FrameCost({ studio: { view } }: { studio: Studio }) {
  const t = useStudioText()
  return <Readout every={500} label={t('Frame cost', 'ภาระการวาด')} rows={() => [['FPS', String(view.cost.fps)], ['Draw calls', whole(view.cost.calls)], ['Triangles', whole(view.cost.triangles)], ['Geometries', whole(view.cost.geometries)], ['Textures', whole(view.cost.textures)]]} />
}
