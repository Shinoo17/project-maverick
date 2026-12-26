/*
Weather, tab Glass: the water on the glass. It shows what the weather makes of it, or any rain or cloud
put there by hand while the sky stays dry. The presets are the game's own rows (render/weather/glassWater.ts):
editing one changes the rain between its neighbours too, and "Copy" gives the lines to put back in that file.
*/
import { Cloud, CloudDrizzle, CloudFog, CloudRain, CloudRainWind, Droplet, Plane, SunMedium, Waves } from 'lucide-react'
import type { ReactNode } from 'react'
import { defaultGlassLook, glassControls, glassKinds, glassLook, glassPresets, glassRow, lookControls, type GlassKind, type GlassLook, type GlassShow, type GlassWater } from '../../render/weather/glassWater'
import { CopyButton, Group, Readout, Segments, Slider, useStudioText } from './controls'
import type { Studio } from './StudioFlight'

const kindNames: Record<GlassKind, [en: string, th: string, icon: ReactNode]> = {
  drizzle: ['Drizzle', 'ละอองฝน', <Droplet />], light: ['Light rain', 'ฝนเบา', <CloudDrizzle />], rain: ['Rain', 'ฝนตก', <CloudRain />],
  heavy: ['Heavy rain', 'ฝนหนัก', <CloudRainWind />], downpour: ['Downpour', 'ฝนกระหน่ำ', <Waves />],
  cloudThin: ['Thin cloud', 'ในเมฆบาง', <CloudFog />], cloudThick: ['Thick cloud', 'ในเมฆหนา', <Cloud />],
}
const waterNames: Record<keyof GlassWater, [en: string, th: string]> = {
  film: ['Film of water', 'ฟิล์มน้ำ'], beads: ['Small beads', 'จำนวนเม็ดเล็ก'], beadMin: ['Small beads, smallest', 'เม็ดเล็ก ขนาดต่ำสุด'], beadMax: ['Small beads, largest', 'เม็ดเล็ก ขนาดสูงสุด'],
  drops: ['Large drops', 'จำนวนหยดใหญ่'], dropMin: ['Large drops, smallest', 'หยดใหญ่ ขนาดต่ำสุด'], dropMax: ['Large drops, largest', 'หยดใหญ่ ขนาดสูงสุด'],
  trail: ['Drops left in a track', 'เม็ดที่ทิ้งตามทาง'], cling: ['Hold on the glass', 'แรงเกาะกระจก'], air: ['Share of the airflow', 'สัดส่วนลมที่โดน'],
}
const lookNames: Record<keyof GlassLook, [en: string, th: string]> = {
  refraction: ['Bend in the drops', 'การหักเหในหยด'], filmRefraction: ['Bend in the tracks', 'การหักเหในทางน้ำ'], specular: ['Shine', 'ประกาย'], blur: ['Blur of the film', 'ความเบลอของฟิล์ม'],
  haze: ['Haze at the edges', 'ฝ้าขอบจอ'], vignette: ['Dark corners', 'ขอบมืด'], gravity: ['Gravity', 'แรงโน้มถ่วง'], turbulence: ['Gusts', 'ลมกระโชก'], drying: ['Drying', 'ความเร็วแห้ง'],
}
const near = (a: number, b: number) => Math.abs(a - b) < .001
/** The preset on the glass, if the amounts are exactly one's. */
function kindOf({ rain, cloud }: GlassShow): GlassKind | undefined {
  return glassKinds.find(kind => { const { of, at } = glassPresets[kind]; return near(of === 'rain' ? rain : cloud, at) && near(of === 'rain' ? cloud : rain, 0) })
}
const spell = (values: object) => Object.entries(values).map(([key, value]) => `${key}: ${value}`).join(', ')

export function GlassTab({ studio: { view, session, glass, setGlass } }: { studio: Studio }) {
  const t = useStudioText(), { show } = glass, look = glassLook(glass), kind = show && kindOf(show), pass = !!show && show.pass !== null
  const put = (next: Partial<GlassShow>) => setGlass({ ...glass, show: { rain: 0, cloud: 0, speed: 200, wind: 0, pass: null, ...show, ...next } })
  const edit = (of: GlassKind, key: keyof GlassWater, value: number) => {
    const patch = { ...glass.presets?.[of], [key]: value }
    if (value === glassPresets[of].water[key]) delete patch[key]
    const presets = { ...glass.presets, [of]: patch }
    if (!Object.keys(patch).length) delete presets[of]
    setGlass({ ...glass, presets })
  }
  const draw = (key: keyof GlassLook, value: number) => {
    const patch = { ...glass.look, [key]: value }
    if (value === defaultGlassLook[key]) delete patch[key]
    setGlass({ ...glass, look: patch })
  }
  const edited = Object.keys(glass.presets ?? {}) as GlassKind[], looks = Object.keys(glass.look ?? {}).length
  const lines = () => [
    ...(edited.length ? edited : kind ? [kind] : glassKinds).map(name => { const { of, at } = glassPresets[name]; return `${name}: { of: '${of}', at: ${at}, water: row(${Object.values(glassRow(name, glass)).join(', ')}) },` }),
    ...(looks ? [`// defaultGlassLook\n${spell(glass.look!)}`] : []),
  ].join('\n')
  const button = (name: string, icon: ReactNode, on: boolean, next: Partial<GlassShow>) => <button key={name} type="button" aria-pressed={on} onClick={() => put({ rain: 0, cloud: 0, pass: null, ...next })}>{icon}<span>{name}</span></button>

  return <>
    <Group>
      <Segments label={t('Water from', 'น้ำมาจาก')} value={show ? 'hand' : 'weather'} options={[{ value: 'weather', name: t('The weather', 'ตามอากาศ') }, { value: 'hand', name: t('By hand', 'ตั้งเอง') }]}
        onChange={from => from === 'weather' ? setGlass({ ...glass, show: undefined }) : show || put({ rain: glassPresets.rain.at })} />
      {!show && !session.graphics.screenDrops && <p className="st-hint">{t('Water drops on the screen are off in Settings. By hand still shows them here.', 'Settings ปิดหยดน้ำบนจออยู่ แต่ตั้งเองยังแสดงที่นี่ได้')}</p>}
      <div className="st-kinds" role="group" aria-label={t('Water presets', 'Preset น้ำ')}>
        {button(t('Dry', 'แห้ง'), <SunMedium />, !!show && !show.rain && !show.cloud, {})}
        {glassKinds.map(name => { const [en, th, icon] = kindNames[name], { of, at } = glassPresets[name]; return button(t(en, th), icon, name === kind && !pass, { [of]: at }) })}
        {button(t('Dash through cloud', 'พุ่งผ่านเมฆ'), <Plane />, pass, { cloud: 1, pass: view.clock })}
      </div>
    </Group>
    {show && <Group title={t('Amount', 'ปริมาณ')}>
      <Slider label={t('Rain', 'ความแรงฝน')} min={0} max={100} unit="%" value={Math.round(show.rain * 100)} onChange={value => put({ rain: value / 100 })} />
      <Slider label={t('Cloud', 'ความหนาเมฆ')} min={0} max={100} unit="%" value={Math.round(show.cloud * 100)} onChange={value => put({ cloud: value / 100 })} />
      <Slider label={t('Airspeed', 'ความเร็วเครื่อง')} min={0} max={700} step={5} unit="m/s" base={200} value={show.speed} onChange={speed => put({ speed })} />
      <Slider label={t('Side wind, + to the right', 'ลมข้าง + ไปทางขวา')} min={-12} max={12} step={.5} unit="m/s" base={0} value={show.wind} onChange={wind => put({ wind })} />
    </Group>}
    <Group title={t('On the glass now', 'บนกระจกตอนนี้')}>
      <Readout label={t('On the glass now', 'บนกระจกตอนนี้')} rows={() => {
        const now = view.glass
        return now ? [[t('Rain', 'ฝน'), `${Math.round(now.rain * 100)} %`], [t('Cloud', 'เมฆ'), `${Math.round(now.cloud * 100)} %`], [t('Film of water', 'ฟิล์มน้ำ'), now.wetness.toFixed(2)],
          [t('Small beads', 'เม็ดเล็ก'), now.water.beads.toFixed(0)], [t('Largest drop', 'หยดใหญ่สุด'), `${now.water.dropMax.toFixed(0)} px`], [t('Drops on the glass', 'หยดที่เกาะอยู่'), String(now.drops)]] : []
      }} />
    </Group>
    {kind ? <Group title={t(`Values of ${kindNames[kind][0]}`, `ค่าของ ${kindNames[kind][1]}`)}>
      {(Object.keys(glassControls) as (keyof GlassWater)[]).map(key => { const [min, max, step] = glassControls[key]; return <Slider key={key} label={t(...waterNames[key])} min={min} max={max} step={step} base={glassPresets[kind].water[key]} value={glassRow(kind, glass)[key]} onChange={value => edit(kind, key, value)} /> })}
    </Group> : <p className="st-hint st-group">{t('Pick a preset to change its values. Amounts between two presets blend them.', 'เลือก preset เพื่อแก้ค่าของมัน ปริมาณที่อยู่ระหว่าง preset จะผสมค่าสองข้างให้')}</p>}
    <Group title={t('Look, for all water', 'หน้าตา ใช้กับน้ำทุกแบบ')}>
      {(Object.keys(lookControls) as (keyof GlassLook)[]).map(key => { const [min, max, step] = lookControls[key]; return <Slider key={key} label={t(...lookNames[key])} min={min} max={max} step={step} base={defaultGlassLook[key]} value={look[key]} onChange={value => draw(key, value)} /> })}
    </Group>
    <div className="st-row">
      <button type="button" className="st-button" disabled={!edited.length && !looks} onClick={() => setGlass({ show })}>{t('Reset water', 'คืนค่าน้ำ')}</button>
      <CopyButton text={lines}>{t('Copy for glassWater.ts', 'คัดลอกลง glassWater.ts')}</CopyButton>
    </div>
  </>
}
