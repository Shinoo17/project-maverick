/*
System 4 of the Studio: every model the game draws, one at a time, with its size and what it costs.
The list is src/render/studio/modelCatalog.ts.
*/
import { useCallback, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { catalog, modelGroups, type ModelGroup } from '../../render/studio/modelCatalog'
import { ModelViewer, type ModelLook, type ModelSide, type ModelState } from '../../render/studio/ModelViewer'
import { CopyButton, Group, Segments, Slider, Toggle, useStudioText } from './controls'
import { saveStudio, studioStore } from './store'

const firstLook: ModelLook = { side: { name: 'angle' }, backdrop: 'sky', sunHeading: 40, sunHeight: 45, wireframe: false, hitboxes: false, grid: true, person: false, turning: false, motions: {} }
const metres = (value: number) => value >= 1000 ? `${(value / 1000).toFixed(2)} km` : `${value.toFixed(value < 100 ? 2 : 0)} m`

export function ModelsStudio() {
  const t = useStudioText()
  const [id, setId] = useState(() => studioStore().modelId ?? catalog[0].id), [search, setSearch] = useState('')
  const [look, setLook] = useState(firstLook), [state, setState] = useState<ModelState>({ status: 'loading' })
  const entry = catalog.find(entry => entry.id === id) ?? catalog[0], change = (patch: Partial<ModelLook>) => setLook(look => ({ ...look, ...patch }))
  const onState = useCallback((next: ModelState) => setState(next), [])
  const groups = useMemo(() => {
    const wanted = search.trim().toLowerCase()
    return (Object.keys(modelGroups) as ModelGroup[]).map(group => ({ group, entries: catalog.filter(entry => entry.group === group && `${entry.name.en} ${entry.name.th} ${entry.id} ${modelGroups[group].en} ${modelGroups[group].th}`.toLowerCase().includes(wanted)) })).filter(({ entries }) => entries.length)
  }, [search])
  const choose = (next: string) => {
    if (next === entry.id) return
    setId(next); saveStudio({ modelId: next })
    change({ side: { name: 'angle' }, motions: {} })
  }
  const facts = state.status === 'ready' ? state.facts : null
  const sides: [ModelSide, string][] = [['angle', t('Angle', 'เฉียง')], ['nose', t('Front', 'หน้า')], ['tail', t('Rear', 'หลัง')], ['side', t('Side', 'ข้าง')], ['top', t('Top', 'บน')], ['under', t('Under', 'ใต้')]]

  return <div className="st-models">
    <nav className="st-list" aria-label={t('Models', 'โมเดล')}>
      <label><Search size={16} aria-hidden="true" /><input type="search" value={search} placeholder={t('Find a model', 'ค้นหาโมเดล')} aria-label={t('Find a model', 'ค้นหาโมเดล')} onChange={e => setSearch(e.target.value)} /></label>
      <div>
        {groups.map(({ group, entries }) => <section key={group} aria-label={t(modelGroups[group])}>
          <h2>{t(modelGroups[group])}</h2>
          {entries.map(item => <button key={item.id} type="button" aria-current={item === entry ? 'true' : undefined} onClick={() => choose(item.id)}>{t(item.name)}</button>)}
        </section>)}
        {!groups.length && <p className="st-hint">{t('No model has that name.', 'ไม่มีโมเดลชื่อนี้')}</p>}
      </div>
    </nav>
    <div className="st-stage">
      <ModelViewer entry={entry} look={look} label={t(entry.name)} onState={onState} />
      <section className="st-details" aria-label={t('On screen now', 'ที่แสดงอยู่')}>
        <h1>{t(entry.name)}</h1>
        <p>{t(modelGroups[entry.group])}</p>
        <dl className="st-stats">{([[t('Length', 'ยาว'), facts && metres(facts.size[0])], [t('Height', 'สูง'), facts && metres(facts.size[1])], [t('Width', 'กว้าง'), facts && metres(facts.size[2])], ['Triangles', facts?.triangles.toLocaleString('en')], ['Draw calls', facts?.draws]] as const).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value || '–'}</dd></div>)}</dl>
      </section>
      <div className="st-shots"><div role="group" aria-label={t('Side', 'ด้าน')}>{sides.map(([name, label]) => <button key={name} type="button" onClick={() => change({ side: { name }, turning: false })}>{label}</button>)}</div></div>
      {state.status !== 'ready' && <p className="st-status" role={state.status === 'failed' ? 'alert' : 'status'}>{state.status === 'loading' ? `${t('Loading', 'กำลังโหลด')}…` : `${t('This model did not load', 'โหลดโมเดลนี้ไม่ได้')}: ${state.reason}`}</p>}
    </div>
    <aside className="st-panel" aria-label={t('Model controls', 'ตัวควบคุมโมเดล')}><div className="st-sheet"><div className="st-body">
      <Group title={t('View', 'มุมมอง')}>
        <Toggle label={t('Turn slowly', 'หมุนช้าๆ')} checked={look.turning} onChange={turning => change({ turning })} />
        <Toggle label={t('Metre grid', 'ตารางเมตร')} checked={look.grid} onChange={grid => change({ grid })} />
        <Toggle label={t('Person, 1.8 m', 'คนสูง 1.8 ม.')} checked={look.person} onChange={person => change({ person })} />
        <Toggle label="Wireframe" checked={look.wireframe} onChange={wireframe => change({ wireframe })} />
        {state.status === 'ready' && state.hitboxes && <Toggle label="Hitbox" checked={look.hitboxes} onChange={hitboxes => change({ hitboxes })} />}
      </Group>
      {state.status === 'ready' && state.motions.length > 0 && <Group title={t('Moving parts', 'ชิ้นส่วนที่ขยับ')}>
        {state.motions.map(motion => <Toggle key={motion.id} label={motion.name} checked={!!look.motions[motion.id]} onChange={on => change({ motions: { ...look.motions, [motion.id]: on } })} />)}
      </Group>}
      <Group title={t('Light', 'แสง')}>
        <Slider label={t('Sun heading', 'ทิศดวงอาทิตย์')} unit="°" min={0} max={360} value={look.sunHeading} base={firstLook.sunHeading} onChange={sunHeading => change({ sunHeading })} />
        <Slider label={t('Sun height', 'ความสูงดวงอาทิตย์')} unit="°" min={-10} max={90} value={look.sunHeight} base={firstLook.sunHeight} onChange={sunHeight => change({ sunHeight })} />
        <Segments label={t('Backdrop', 'ฉากหลัง')} value={look.backdrop} options={[{ value: 'sky', name: t('Sky', 'ฟ้า') }, { value: 'dark', name: t('Dark', 'มืด') }, { value: 'light', name: t('Light', 'สว่าง') }]} onChange={backdrop => change({ backdrop })} />
      </Group>
      <Group title={t('File', 'ไฟล์')}>
        <dl className="st-readout" aria-label={t('Facts', 'ข้อมูล')}>{([
          ['Vertices', facts?.vertices.toLocaleString('en')], ['Meshes', facts?.meshes], ['Materials', facts?.materials], ['Textures', facts && (facts.textures ? `${facts.textures}, ${(facts.texturePixels / 1e6).toFixed(1)} MP` : '0')],
        ] as const).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value ?? '–'}</dd></div>)}</dl>
        {entry.group === 'aircraft' && <p className="st-hint">{t('Counted before the flight merges the static parts. In flight there are fewer draw calls.', 'นับก่อนรวมชิ้นส่วน ตอนบินจริง draw call น้อยกว่านี้')}</p>}
        <p className="st-hint">{entry.source}</p>
        <CopyButton text={() => entry.source}>{t('Copy the source path', 'คัดลอกที่อยู่ไฟล์')}</CopyButton>
      </Group>
    </div></div></aside>
  </div>
}
