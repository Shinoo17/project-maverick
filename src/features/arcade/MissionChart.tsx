/*
The chart on the map page: a relief picture of the real terrain, with the mission drawn over it.
Cyan is the player, red the threat, white the ground to hold. The marks come from charts.json,
so a challenge shows only what its chart has: a route, points, radar, launch sites, a zone, waves.
*/
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { arcadeChartPicture, type ArcadeModeId, type ArcadeStage } from '../../content/arcade/modes'
import { chartSize, type StageChart } from '../../content/arcade/missions'

/** Seconds for the marker to fly the route. The readout's cursor uses the same time. */
export const flightSeconds = 16
/** A jet seen from above, nose along +x. */
export const jetShape = 'M15 0L4 3L-5 13L-9 13L-5 3L-10 3L-13 7L-15 7L-13 0L-15 -7L-13 -7L-10 -3L-5 -3L-9 -13L-5 -13L4 -3Z'

export function MissionChart({ stage, chart, modeId, still }: { stage: ArcadeStage; chart: StageChart; modeId: ArcadeModeId; still: boolean }) {
  const { t } = useTranslation()
  const { width, height } = chartSize
  const kilometre = 1000 / chart.metresPerPixel, zone = chart.zone
  const hostileRoute = modeId === 'interception'

  return <div className="mission-chart">
    <img src={arcadeChartPicture(stage)} alt="" />
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {zone && <circle className={modeId === 'interception' ? 'chart-zone is-held' : 'chart-zone'} cx={zone.x} cy={zone.y} r={zone.r} />}
      {chart.dots?.map(dot => <path key={dot.x} className="chart-dot" d={`M${dot.x} ${dot.y - 9}V${dot.y + 9}M${dot.x - 9} ${dot.y}H${dot.x + 9}`} />)}

      {/* Missile Gauntlet: a missile's curved way from each site into the arena. */}
      {zone && chart.sites?.map((site, i) => {
        const dx = zone.x - site.x, dy = zone.y - site.y, d = Math.hypot(dx, dy), reach = 1 - zone.r * .45 / d, bend = (i % 2 ? .16 : -.16)
        const path = `M${site.x} ${site.y}Q${site.x + dx * .55 - dy * bend} ${site.y + dy * .55 + dx * bend} ${site.x + dx * reach} ${site.y + dy * reach}`
        return <g key={site.x} className="chart-hostile">
          <path className="chart-missile" d={path} pathLength={100}>
            {!still && <animate attributeName="stroke-dashoffset" values="24;-100" dur="3.6s" begin={`${i * .9}s`} repeatCount="indefinite" />}
          </path>
          <path className="chart-site" d={`M${site.x} ${site.y - 15}l14 25h-28z`} />
        </g>
      })}

      {/* Survival: numbered arrows for the waves. The numbers stand inside the arena, where the crop never cuts them. */}
      {zone && chart.waves?.map((wave, i) => <g key={wave.angle} className="chart-hostile" transform={`translate(${zone.x} ${zone.y}) rotate(${wave.angle})`}>
        <path className="chart-wave" d={`M0 ${-zone.r - 40}V${-zone.r + 22}M-12 ${-zone.r + 8}L0 ${-zone.r + 24}L12 ${-zone.r + 8}`} />
        <text transform={`translate(0 ${-zone.r + 50}) rotate(${-wave.angle})`} dy="9">{i + 1}</text>
      </g>)}

      {chart.radar && <g className="chart-hostile" transform={`translate(${chart.radar.x} ${chart.radar.y})`}>
        <circle className="chart-radar" r="13" /><path className="chart-radar" d="M-24 0H24M0 -24V24" />
        <text x={chart.radar.label === 'left' ? -22 : 22} y="-26" textAnchor={chart.radar.label === 'left' ? 'end' : 'start'}>{t('arcadeRadar')}</text>
      </g>}

      {chart.route && <g className={hostileRoute ? 'chart-hostile' : 'chart-own'}>
        <path className="chart-route-shade" d={chart.route} /><path className="chart-route" d={chart.route} />
        {still ? null : <path className="chart-jet" d={jetShape}><animateMotion path={chart.route} dur={`${flightSeconds}s`} rotate="auto" repeatCount="indefinite" /></path>}
      </g>}
      {chart.points?.map((point, i) => <g key={i} className="chart-point" transform={`translate(${point.x} ${point.y})`}><circle r="19" /><text dy="9">{i + 1}</text></g>)}

      {(chart.start ?? zone) && <g className="chart-own" transform={chart.start ? `translate(${chart.start.x} ${chart.start.y})` : `translate(${zone!.x} ${zone!.y})`}>
        <path className="chart-jet" d={jetShape} transform={chart.up === 'north' || !chart.start ? 'rotate(0)' : 'rotate(-20)'} />
      </g>}
    </svg>
    <span className="chart-north" data-up={chart.up} aria-hidden="true"><i />N</span>
    <span className="chart-scale" aria-hidden="true" style={{ '--km': kilometre / width } as CSSProperties}>1 km</span>
  </div>
}
