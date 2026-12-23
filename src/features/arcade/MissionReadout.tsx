/*
Below the chart: the stage in words and three facts on the left, and on the right one graphic
that fits the challenge. All six share the frame here (Graphic: a caption over the drawing):

  Terrain Hugging   ground and walls along the route, with the points per height
  Precision Flight  an attitude dial per point
  Silent Strike     the same height profile, red where the radar sees the aircraft
  Missile Gauntlet  every launch on a time line
  Interception      the targets' way to the zone
  Survival          the aircraft of each wave and their direction
*/
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useSessionSettings } from '../../app/sessionStore'
import { clock, gauntlet, hugging, interception, kilometres, type StageChart } from '../../content/arcade/missions'
import type { ArcadeModeId, ArcadeStage } from '../../content/arcade/modes'
import { FactRows } from '../menu/parts'
import { flightSeconds, jetShape } from './MissionChart'

interface ReadoutProps { stage: ArcadeStage; chart: StageChart; modeId: ArcadeModeId; still: boolean }

export function MissionReadout({ stage, chart, modeId, still }: ReadoutProps) {
  const { t } = useTranslation()
  const { locale } = useSessionSettings()
  const length = chart.length ?? 0
  const facts: Record<ArcadeModeId, () => [string, ReactNode][]> = {
    'terrain-hugging': () => [[t('arcadeTime'), clock(hugging.seconds)], [t('arcadeRoute'), kilometres(length)], [t('arcadeScoresBelow'), `${hugging.scoring[hugging.scoring.length - 1].metres} m`]],
    'precision-flight': () => [[t('arcadePoints'), chart.points!.length], [t('arcadeRoute'), kilometres(length)], [t('arcadeLowest'), `${Math.min(...chart.points!.map(point => point.alt))} m`]],
    'silent-strike': () => [[t('arcadeRadars'), 1], [t('arcadeRoute'), kilometres(length)], [t('arcadeCover'), kilometres(length * chart.seen!.indexOf(1) / chart.seen!.length)]],
    'missile-gauntlet': () => [[t('arcadeSurvive'), clock(gauntlet.seconds)], [t('arcadeMissiles'), gauntlet.launches.length], [t('arcadeLaunchSites'), chart.sites!.length]],
    interception: () => [[t('arcadeTargets'), interception.targets], [t('arcadeDistance'), kilometres(length)], [t('arcadeTimeToZone'), clock(length / interception.metresPerSecond)]],
    survival: () => [[t('arcadeWaves'), chart.waves!.length], [t('arcadeAircraft'), chart.waves!.reduce((sum, wave) => sum + wave.count, 0)], [t('arcadeArena'), kilometres(chart.zone!.radius * 2)]],
  }
  const graphics: Record<ArcadeModeId, () => ReactNode> = {
    'terrain-hugging': () => <Profile chart={chart} still={still} caption={t('arcadeProfile')} />,
    'silent-strike': () => <Profile chart={chart} still={still} caption={t('arcadeProfileStrike')} />,
    'precision-flight': () => <Attitudes chart={chart} />,
    'missile-gauntlet': () => <Launches still={still} />,
    interception: () => <Approach chart={chart} still={still} />,
    survival: () => <Waves chart={chart} />,
  }
  return <div className="mission-readout">
    <div className="mission-text">
      <h2>{stage.name[locale]}</h2>
      <p>{stage.brief[locale]}</p>
      <FactRows rows={facts[modeId]()} />
    </div>
    {graphics[modeId]()}
  </div>
}

function Graphic({ caption, aside, children }: { caption: string; aside?: ReactNode; children: ReactNode }) {
  return <figure className="mission-graphic"><figcaption><span>{caption}</span>{aside}</figcaption>{children}</figure>
}

/** A vertical line that crosses the drawing in step with the marker on the chart. */
function Cursor({ seconds }: { seconds: number }) {
  return <line className="readout-cursor" x1="0" x2="0" y1="0" y2="100">
    <animateTransform attributeName="transform" type="translate" from="0 0" to="120 0" dur={`${seconds}s`} repeatCount="indefinite" />
  </line>
}

/** Drawn 120 × 100 and stretched to fit; heights share one scale, so walls show how deep the way is. */
function Profile({ chart, still, caption }: { chart: StageChart; still: boolean; caption: string }) {
  const { t } = useTranslation()
  const { ground, walls, flight } = chart.profile!
  // Walls may leave the top: past 900 m they only need to read as "high".
  const top = Math.min(900, Math.max(200, ...walls, ...flight)) * 1.08
  const y = (metres: number) => Math.max(0, 100 - 6 - metres / top * 94).toFixed(1)
  const area = (heights: number[]) => `M0 100${heights.map((h, i) => `L${i} ${y(h)}`).join('')}L120 100Z`
  const seen = chart.seen ?? []
  return <Graphic caption={caption} aside={<span>{Math.round(top / 1.08)} m</span>}>
    <div className="readout-profile">
      <svg viewBox="0 0 120 100" preserveAspectRatio="none" aria-hidden="true">
        <path className="readout-walls" d={area(walls)} /><path className="readout-ground" d={area(ground)} />
        <path className="readout-flight" d={`M${flight.map((h, i) => `${i} ${y(h)}`).join('L')}`} />
        <path className="readout-seen" d={flight.slice(1).map((h, i) => seen[i + 1] ? `M${i} ${y(flight[i])}L${i + 1} ${y(h)}` : '').join('')} />
        {!still && <Cursor seconds={flightSeconds} />}
      </svg>
      {chart.strike !== undefined && <span className="readout-strike" style={{ left: `${chart.strike / 120 * 100}%` }}>{t('arcadeStrikePoint')}</span>}
    </div>
    {!chart.seen && <ul className="readout-scoring">
      {hugging.scoring.map(row => <li key={row.metres}><b>{row.metres} m</b>{t('arcadePerSecond', { points: row.points })}</li>)}
    </ul>}
  </Graphic>
}

function Attitudes({ chart }: { chart: StageChart }) {
  const { t } = useTranslation()
  return <Graphic caption={t('arcadeAttitudes')}>
    <ol className="readout-dials">
      {chart.points!.map((point, i) => <li key={i}>
        {/* Seen from behind: the wings against the horizon. */}
        <svg viewBox="-50 -50 100 100" aria-hidden="true">
          <circle r="46" /><path className="readout-horizon" d="M-46 0H-34M34 0H46" />
          <path className="readout-wings" transform={`rotate(${point.bank})`} d="M-33 4L-8 -3L-14 -17L-10 -17L-3 -6H3L10 -17L14 -17L8 -3L33 4L8 6H-8Z" />
        </svg>
        <b>{point.alt} m</b><span>{Math.abs(point.bank)}°</span>
      </li>)}
    </ol>
  </Graphic>
}

function Launches({ still }: { still: boolean }) {
  const { t } = useTranslation()
  const x = (seconds: number) => (seconds / gauntlet.seconds * 120).toFixed(2)
  const marks = (radar: boolean) => gauntlet.launches.filter(item => item.radar === radar).map(item => `M${x(item.at)} 100V${radar ? 12 : 42}`).join('')
  return <Graphic caption={t('arcadeLaunches')} aside={<span className="readout-legend"><i />{t('arcadeHeat')}<i data-radar />{t('arcadeRadarGuided')}</span>}>
    <div className="readout-profile">
      <svg viewBox="0 0 120 100" preserveAspectRatio="none" aria-hidden="true">
        <path className="readout-launch" d={marks(false)} /><path className="readout-launch is-radar" d={marks(true)} />
        {!still && <Cursor seconds={flightSeconds} />}
      </svg>
    </div>
    <p className="readout-axis"><span>0:00</span><span>{clock(gauntlet.seconds / 2)}</span><span>{clock(gauntlet.seconds)}</span></p>
  </Graphic>
}

function Approach({ chart, still }: { chart: StageChart; still: boolean }) {
  const { t } = useTranslation()
  const seconds = chart.length! / interception.metresPerSecond, share = chart.zone!.radius / chart.length! * 100
  return <Graphic caption={t('arcadeIntercept')}>
    <div className="readout-approach">
      <span className="readout-track" />
      <span className="readout-zone" style={{ width: `${share}%` }} />
      <svg className="readout-targets" viewBox="-60 -34 80 68" aria-hidden="true" data-still={still || undefined} style={{ animationDuration: `${flightSeconds}s` }}>
        {[[0, 0], [-22, -18], [-22, 18], [-44, 0]].map(([a, b]) => <path key={`${a}${b}`} d={jetShape} transform={`translate(${a} ${b}) scale(.72)`} />)}
      </svg>
    </div>
    <p className="readout-axis"><span>{clock(seconds)}</span><span>{clock(seconds / 2)}</span><span>{t('arcadeZone')} 0:00</span></p>
  </Graphic>
}

function Waves({ chart }: { chart: StageChart }) {
  const { t } = useTranslation()
  return <Graphic caption={t('arcadeWaveList')}>
    <ol className="readout-waves">
      {chart.waves!.map((wave, i) => <li key={i}>
        <span>{Array.from({ length: wave.count }, (_, k) => <svg key={k} viewBox="-16 -16 32 32" aria-hidden="true"><path d={jetShape} transform="rotate(-90)" /></svg>)}</span>
        <b>{i + 1}</b><small>{String(wave.bearing).padStart(3, '0')}°</small>
      </li>)}
    </ol>
  </Graphic>
}
