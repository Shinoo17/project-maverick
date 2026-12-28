import { crimsonElevation } from '../../content/maps/crimson'
/*
Alpine Island and Crimson Canyon draw their relief from the flight terrain. Other
previews use schematic positions in percent of the screen.
*/
import { useEffect, useRef } from 'react'
import { islandGrid, islandRunway } from '../../content/maps/islandLayout'
import { islandLevel, loadIsland } from '../../content/maps/islandWorld'
import { useTranslation } from 'react-i18next'
import { useSessionSettings } from '../../app/sessionStore'
import type { MapDefinition } from '../../content/maps'
import type { PveModeId } from '../../content/pve/modes'

/** Pixels of the island's picture along each side. */
const RELIEF = 512

type Marker = { label: string; x: number; y: number }

/** Where each mode's objectives sit on the schematic preview. */
const objectiveMarkers: Record<PveModeId, Marker[]> = {
  tdm: [],
  'control-point': [{ label: 'A', x: 42, y: 40 }, { label: 'B', x: 50, y: 56 }, { label: 'C', x: 58, y: 44 }],
  ctf: [{ label: '⚑', x: 39, y: 62 }, { label: '⚑', x: 61, y: 38 }],
  'priority-target': [{ label: '♛', x: 50, y: 50 }],
  flyover: [{ label: 'A', x: 44, y: 36 }, { label: 'B', x: 50, y: 62 }, { label: 'C', x: 57, y: 50 }],
}

export function MapPreview({ map, modeId }: { map: MapDefinition; modeId: PveModeId }) {
  const { t } = useTranslation()
  const { locale } = useSessionSettings()
  const spawns = map.match?.spawns, share = map.world?.island ? 50 / islandGrid.half : 1 / 100
  if ((map.world?.island || map.world?.crimson) && spawns && modeId === 'tdm') return <div className="pve-map menu-backdrop" aria-hidden="true">
    <div className="pve-relief">
      {map.world.crimson ? <CrimsonRelief /> : <IslandRelief />}
      <span className="pve-island-title">{map.name[locale]} · {map.world.crimson ? '10 × 10' : '25 × 25'} km</span>
      {(['ally', 'enemy'] as const).map(team => {
        const p = spawns[team][0]
        return <span key={team} className={`pve-spawn is-${team}`} style={{ left: `${50 + p.z * share}%`, top: `${50 - p.x * share}%` }}>
          {t(team === 'ally' ? 'pveAllies' : 'pveEnemies')}
        </span>
      })}
    </div>
  </div>
  return <div className="pve-map menu-backdrop" aria-hidden="true">
    <svg viewBox="0 0 100 100" preserveAspectRatio="none">
      <ellipse className="pve-boundary" cx="50" cy="54" rx="23" ry="26" />
      <ellipse className="pve-inner" cx="50" cy="54" rx="17" ry="18.5" />
      <path className="pve-inner" d="M50 27 V81 M26 54 H74" />
    </svg>
    <span className="pve-spawn is-ally" style={{ left: '39%', top: '62%' }}>{t('pveAllies')}</span>
    <span className="pve-spawn is-enemy" style={{ left: '61%', top: '46%' }}>{t('pveEnemies')}</span>
    {objectiveMarkers[modeId].map((marker, index) => <span key={index} className="pve-objective"
      style={{ left: `${marker.x}%`, top: `${marker.y}%` }}>{marker.label}</span>)}
    <span className="menu-placeholder pve-map-note">{map.name[locale]} · {t('pveMapPending')}</span>
  </div>
}

// North-up relief of the whole island, from the flight's own heights: they are loaded for it, and the
// match that follows then has them.
function IslandRelief() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let open = true
    void loadIsland().then(({ heights }) => {
      const ctx = ref.current?.getContext('2d')
      if (!open || !ctx) return
      const { size, cell, half } = islandGrid, skip = size / RELIEF, image = ctx.createImageData(RELIEF, RELIEF)
      const at = (row: number, col: number) => heights[Math.min(size - 1, col * skip) * size + Math.max(0, size - 1 - row * skip)]
      for (let row = 0; row < RELIEF; row++) for (let col = 0; col < RELIEF; col++) {
        const h = at(row, col), water = h < islandLevel(half - row * skip * cell, col * skip * cell - half), k = (row * RELIEF + col) * 4
        const light = Math.min(1.5, Math.max(.45, .95 + (h - at(row, col + 1)) / 110)), high = Math.min(1, Math.max(0, (h - 700) / 1100))
        const depth = Math.min(1, -h / 90)
        const rgb = !water ? [70 + 150 * high, 106 + 118 * high, 78 + 150 * high].map(c => c * light) : [40, 161, 189]
        image.data.set([...rgb, water ? h > 0 ? 200 : 170 * (1 - depth) : 236], k)
      }
      ctx.putImageData(image, 0, 0)
      const { x, z, angle, length } = islandRunway, px = RELIEF / (2 * half)
      ctx.translate((z + half) * px, (half - x) * px); ctx.rotate(angle); ctx.fillStyle = '#f2e6c7'
      ctx.fillRect(-1.5, -length * px / 2, 3, length * px)
    }).catch(() => { /* The title and the spawns say enough; the flight itself reports a failed load. */ })
    return () => { open = false }
  }, [])
  return <canvas width={RELIEF} height={RELIEF} ref={ref} />
}

function CrimsonRelief() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const image = ctx.createImageData(250,250)
    for (let j = 0; j < 250; j++) for (let i = 0; i < 250; i++) {
      const x = 5000-40*j, z = 40*i-5000, h = crimsonElevation(x,z)
      const light = Math.max(.45,Math.min(1.32,.91+(h-crimsonElevation(x+40,z-40))/240))
      const k = 4*(250*j+i)
      image.data[k] = h ? (114+h*.06)*light : 53
      image.data[k+1] = h ? (52+h*.052)*light : 165
      image.data[k+2] = h ? (34+h*.035)*light : 169
      image.data[k+3] = 244
    }
    ctx.putImageData(image,0,0)
    ctx.fillStyle = '#fff0d0'
    ctx.fillRect(94,214,62,2)
  }, [])
  return <canvas width={250} height={250} ref={ref} />
}
