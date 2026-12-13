import { crimsonElevation } from '../../content/maps/crimson'
/*
Sea & Islands draws its central archipelago from the flight terrain. Other
previews use schematic positions in percent of the screen.
*/
import { useEffect, useRef } from 'react'
import { rockHeight } from '../../content/maps/karsts'
import { airfield, gridStep, islandVertex } from '../../content/maps/archipelago'
import { useTranslation } from 'react-i18next'
import { useSessionSettings } from '../../app/sessionStore'
import type { MapDefinition } from '../../content/maps'
import type { PveModeId } from '../../content/pve/modes'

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
  const spawns = map.match?.spawns
  if ((map.world?.islands || map.world?.crimson) && spawns && modeId === 'tdm') return <div className="pve-map menu-backdrop" aria-hidden="true">
    <div className="pve-islands">
      {map.world.crimson ? <CrimsonRelief /> : <IslandRelief />}
      <span className="pve-island-title">{map.name[locale]} · {map.world.crimson ? '10 × 10' : '20 × 20'} km</span>
      {(['ally', 'enemy'] as const).map(team => {
        const p = spawns[team][0]
        return <span key={team} className={`pve-spawn is-${team}`} style={{ left: `${50+p.z/100}%`, top: `${50-p.x/100}%` }}>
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

// North-up relief of the central 10 km. The shaded coast uses the flight
// lattice at half resolution so opening the menu never builds a Three scene.
function IslandRelief() {
  const ref = useRef<HTMLCanvasElement>(null)
  const step = 2 * gridStep, size = 10000 / step
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const image = ctx.createImageData(size, size)
    for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
      const x = 5000 - row*step, z = col*step - 5000
      const { height: ground, shore, depth } = islandVertex(x,z)
      const height = Math.max(ground, rockHeight(x,z))
      const light = Math.min(1.6, Math.max(.4, .82 + (height-islandVertex(x+step,z-step).height)/72))
      const k = (row*size + col)*4
      if (shore > 0 || height > 0) {
        const ridge = height/1080
        image.data[k] = (64 + 100*ridge)*light
        image.data[k+1] = (115 + 77*ridge)*light
        image.data[k+2] = (94 + 62*ridge)*light
        image.data[k+3] = 232
      } else {
        image.data[k] = 40; image.data[k+1] = 161; image.data[k+2] = 189
        image.data[k+3] = 170 * (1-depth)
      }
    }
    ctx.putImageData(image,0,0)
    ctx.fillStyle = '#f2e6c7'
    ctx.fillRect((airfield.z+5000-airfield.length/2)/step, (5000-airfield.x)/step, airfield.length/step, airfield.width/step)
  }, [size,step])
  return <canvas width={size} height={size} ref={ref} />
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
