/*
The words and figures of the Arcade map page.

MissionDetail, on the right: the stage, three facts and the personal best; Terrain Hugging adds
its score table, where the row nearest the example flight's height is lit.
MissionStrip, along the bottom: one graphic that fits the challenge. All share the frame Graphic:

  Terrain Hugging   the flight's height over ground and rock along the route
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
import { getMap } from '../../content/maps'
import { FactRows } from '../menu/parts'
import { flightAt, jetShape, useFlightFrame } from './missionFlight'

interface ReadoutProps { chart: StageChart; modeId: ArcadeModeId; still: boolean }

export function MissionDetail({ stage, chart, modeId, still }: ReadoutProps & { stage: ArcadeStage }) {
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
  return <section className="mission-detail" aria-label={stage.name[locale]}>
    <p className="mission-place">{getMap(stage.mapId).name[locale]}</p>
    <h2>{stage.name[locale]}</h2>
    <p className="mission-level">{t(`arcadeLevel_${stage.level}`)}</p>
    <p className="mission-brief">{stage.brief[locale]}</p>
    <FactRows rows={facts[modeId]()} />
    {modeId === 'terrain-hugging' && <Scoring chart={chart} still={still} />}
    <dl className="mission-best"><dt>{t('arcadeBest')}</dt><dd>— {t('arcadePointsUnit')}</dd><dd>{t('arcadeBestNone')}</dd></dl>
  </section>
}

function Scoring({ chart, still }: { chart: StageChart; still: boolean }) {
  const { t } = useTranslation()
  const body = useFlightFrame<HTMLTableSectionElement>(still, (element, progress) => {
    const { above } = flightAt(chart.profile!, undefined, progress)
    // Heights are judged by ratio: 9 m is nearer to 5 m than to 20 m.
    const distance = hugging.scoring.map(row => Math.abs(Math.log(Math.max(1, above) / row.metres))), nearest = distance.indexOf(Math.min(...distance))
    Array.from(element.rows).forEach((row, i) => row.toggleAttribute('data-now', i === nearest))
  })
  return <table className="mission-scoring">
    <caption>{t('arcadeScoring')}</caption>
    <tbody ref={body}>{hugging.scoring.map(row => <tr key={row.metres}><th scope="row">{row.metres} m</th><td>{t('arcadePerSecond', { points: row.points })}</td></tr>)}</tbody>
  </table>
}

export function MissionStrip({ chart, modeId, still }: ReadoutProps) {
  const { t } = useTranslation()
  const graphics: Record<ArcadeModeId, () => ReactNode> = {
    'terrain-hugging': () => <Profile chart={chart} still={still} caption={t('arcadeProfile')} />,
    'silent-strike': () => <Profile chart={chart} still={still} caption={t('arcadeProfileStrike')} />,
    'precision-flight': () => <Attitudes chart={chart} />,
    'missile-gauntlet': () => <Launches still={still} />,
    interception: () => <Approach chart={chart} still={still} />,
    survival: () => <Waves chart={chart} />,
  }
  return graphics[modeId]()
}

function Graphic({ caption, aside, children }: { caption: string; aside?: ReactNode; children: ReactNode }) {
  return <figure className="mission-strip"><figcaption><span>{caption}</span>{aside}</figcaption>{children}</figure>
}

function Profile({ chart, still, caption }: { chart: StageChart; still: boolean; caption: string }) {
  const { t } = useTranslation()
  const { ground, far, walls, flight } = chart.profile!, last = flight.length - 1, length = chart.length!
  // Rock may leave the top, the flight never does: past 500 m a wall only needs to read as "high".
  const top = Math.max(Math.min(500, Math.max(200, ...walls)), Math.ceil(Math.max(...flight) * 1.1 / 100) * 100), step = top > 400 ? 200 : 100
  const share = (metres: number) => Math.min(108, metres / top * 100)
  const area = (heights: number[]) => `M0 100${heights.map((h, i) => `L${i} ${(100 - share(h)).toFixed(1)}`).join('')}L${last} 100Z`
  const seen = chart.seen ?? [], spacing = length > 12_000 ? 4000 : 2000
  const cursor = useFlightFrame<HTMLDivElement>(still, (element, progress) => {
    element.style.left = `${progress * 100}%`
    element.style.setProperty('--height', `${share(flightAt(chart.profile!, undefined, progress).height)}%`)
  })
  return <Graphic caption={caption}>
    <div className="strip-plot">
      <svg viewBox={`0 0 ${last} 100`} preserveAspectRatio="none" aria-hidden="true">
        <path className="strip-far" d={area(far)} /><path className="strip-walls" d={area(walls)} /><path className="strip-ground" d={area(ground)} />
        <path className="strip-flight" d={`M${flight.map((h, i) => `${i} ${(100 - share(h)).toFixed(1)}`).join('L')}`} />
        <path className="strip-seen" d={flight.slice(1).map((h, i) => seen[i + 1] ? `M${i} ${100 - share(flight[i])}L${i + 1} ${100 - share(h)}` : '').join('')} />
      </svg>
      {chart.strike !== undefined && <span className="strip-strike" style={{ left: `${chart.strike / last * 100}%` }}>{t('arcadeStrikePoint')}</span>}
      <div className="strip-cursor" ref={cursor} aria-hidden="true"><i /></div>
      {Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => <span key={i} className="strip-height" style={{ bottom: `${i * step / top * 100}%` }}>{i * step} m</span>)}
    </div>
    <Axis marks={[[0, t('arcadeStart')], ...Array.from({ length: Math.floor(length * 0.94 / spacing) }, (_, i): [number, string] => [(i + 1) * spacing / length, `${(i + 1) * spacing / 1000} km`]), [1, kilometres(length)]]} />
  </Graphic>
}

function Axis({ marks }: { marks: [share: number, label: string][] }) {
  return <p className="strip-axis">{marks.map(([share, label]) => <span key={share} style={{ left: `${share * 100}%` }}>{label}</span>)}</p>
}

function Attitudes({ chart }: { chart: StageChart }) {
  const { t } = useTranslation()
  return <Graphic caption={t('arcadeAttitudes')}>
    <ol className="strip-dials">
      {chart.points!.map((point, i) => <li key={i}>
        {/* Seen from behind: the wings against the horizon. */}
        <svg viewBox="-50 -50 100 100" aria-hidden="true">
          <circle r="46" /><path className="strip-horizon" d="M-46 0H-34M34 0H46" />
          <path className="strip-wings" transform={`rotate(${point.bank})`} d="M-33 4L-8 -3L-14 -17L-10 -17L-3 -6H3L10 -17L14 -17L8 -3L33 4L8 6H-8Z" />
        </svg>
        <p><small>{i + 1}</small><b>{point.alt} m</b><span>{Math.abs(point.bank)}°</span></p>
      </li>)}
    </ol>
  </Graphic>
}

function Launches({ still }: { still: boolean }) {
  const { t } = useTranslation()
  const x = (seconds: number) => (seconds / gauntlet.seconds * 120).toFixed(2)
  const marks = (radar: boolean) => gauntlet.launches.filter(item => item.radar === radar).map(item => `M${x(item.at)} 100V${radar ? 12 : 42}`).join('')
  const cursor = useFlightFrame<HTMLDivElement>(still, (element, progress) => { element.style.left = `${progress * 100}%` })
  return <Graphic caption={t('arcadeLaunches')} aside={<span className="strip-legend"><i />{t('arcadeHeat')}<i data-radar />{t('arcadeRadarGuided')}</span>}>
    <div className="strip-plot">
      <svg viewBox="0 0 120 100" preserveAspectRatio="none" aria-hidden="true">
        <path className="strip-launch" d={marks(false)} /><path className="strip-launch is-radar" d={marks(true)} />
      </svg>
      <div className="strip-cursor" ref={cursor} aria-hidden="true" />
    </div>
    <Axis marks={[0, 1, 2, 3].map(minute => [minute * 60 / gauntlet.seconds, clock(minute * 60)])} />
  </Graphic>
}

function Approach({ chart, still }: { chart: StageChart; still: boolean }) {
  const { t } = useTranslation()
  const seconds = chart.length! / interception.metresPerSecond, share = chart.zone!.radius / chart.length! * 100
  const targets = useFlightFrame<HTMLDivElement>(still, (element, progress) => { element.style.left = `${progress * 100}%` })
  return <Graphic caption={t('arcadeIntercept')}>
    <div className="strip-approach">
      <span className="strip-track" />
      <span className="strip-zone" style={{ width: `${share}%` }} />
      <div className="strip-targets" ref={targets} aria-hidden="true"><svg viewBox="-60 -34 80 68">
        {[[0, 0], [-22, -18], [-22, 18], [-44, 0]].map(([a, b]) => <path key={`${a}${b}`} d={jetShape} transform={`translate(${a} ${b}) scale(.72)`} />)}
      </svg></div>
    </div>
    <Axis marks={[[0, clock(seconds)], [0.5, clock(seconds / 2)], [1, '0:00']]} />
  </Graphic>
}

function Waves({ chart }: { chart: StageChart }) {
  const { t } = useTranslation()
  return <Graphic caption={t('arcadeWaveList')}>
    <ol className="strip-waves">
      {chart.waves!.map((wave, i) => <li key={i}>
        <span>{Array.from({ length: wave.count }, (_, k) => <svg key={k} viewBox="-16 -16 32 32" aria-hidden="true"><path d={jetShape} transform="rotate(-90)" /></svg>)}</span>
        <p><b>{i + 1}</b><small>{String(wave.bearing).padStart(3, '0')}°</small></p>
      </li>)}
    </ol>
  </Graphic>
}
