/* Map and weather: the same choices on every page that uses the flight scene. The day and time are the dock's (DayDock.tsx). */
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Cloud, CloudDrizzle, CloudFog, CloudHail, CloudLightning, CloudRain, CloudRainWind, CloudSnow, CloudSun, Cloudy, Rainbow, Sun, Wind } from 'lucide-react'
import { maps } from '../../content/maps'
import { cloudQualities } from '../../render/graphicsSettings'
import { weatherKinds, type WeatherKind } from '../../game/weather/presets'
import { Pick, Readout, useStudioText } from './controls'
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

export function CloudQualityPick({ studio }: { studio: Studio }) {
  const t = useStudioText(), names = { off: t('Off, flat sheet', 'ปิด ใช้แผ่นเรียบ'), low: t('Low', 'ต่ำ'), medium: t('Medium', 'กลาง'), high: t('High', 'สูง') } as Record<string, string>
  return <Pick label={t('Cloud quality', 'คุณภาพเมฆ')} value={studio.clouds} onChange={studio.setClouds} options={cloudQualities.map(value => ({ value, name: names[value] ?? value }))} />
}

export const whole = (value: number) => Math.round(value).toLocaleString('en-US')
/** What the frame on screen costs, all its passes together. */
export function FrameCost({ studio: { view } }: { studio: Studio }) {
  const t = useStudioText()
  return <Readout every={500} label={t('Frame cost', 'ภาระการวาด')} rows={() => [['FPS', String(view.cost.fps)], ['Draw calls', whole(view.cost.calls)], ['Triangles', whole(view.cost.triangles)], ['Geometries', whole(view.cost.geometries)], ['Textures', whole(view.cost.textures)]]} />
}
