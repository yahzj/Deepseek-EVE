import { ArrowRight } from 'lucide-react'
import {
  stationProsperity, STATION_BUILDING_PROSPERITY_CAP, STATION_EXPANSION_PROSPERITY,
  STATION_INDEPENDENCE_PROSPERITY, STATION_ROUTE_PROSPERITY,
} from '../../../../../../../packages/core/src/playerStation/prosperity'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { PlayerStationText } from './PlayerStationPanel'
import type { StationGoalLocation } from './stationFinaleFacts'

export function prosperityLabel(text: PlayerStationText, total: number, { campaign, association }: PlayerStationGameRuntime['g']) {
  if (campaign.independent || total >= STATION_INDEPENDENCE_PROSPERITY) return text('ui.stationProsperity.001', { p1: total })
  const needsRouteScore = !association?.partner && !association?.handover && total < STATION_ROUTE_PROSPERITY
  return text('ui.stationProsperity.002', {
    p1: total, p2: needsRouteScore ? STATION_ROUTE_PROSPERITY : STATION_INDEPENDENCE_PROSPERITY,
  })
}

export function StationProsperity({ runtime, text, visit, canDeclare }: {
  runtime: PlayerStationGameRuntime
  text: PlayerStationText
  visit: (target: StationGoalLocation) => void
  canDeclare: boolean
}) {
  const score = stationProsperity(runtime)
  const routeGap = STATION_ROUTE_PROSPERITY - score.total
  const declarationGap = STATION_INDEPENDENCE_PROSPERITY - score.total
  const { independent } = runtime.g.campaign
  const { association } = runtime.g
  return <section className="sf-summary" data-station-prosperity={score.total}>
    <h3>{text('ui.stationProsperity.001', { p1: score.total })}</h3>
    <strong>{text('ui.stationProsperity.003', {
      p1: score.residents, p2: score.buildings, p3: STATION_BUILDING_PROSPERITY_CAP, p4: score.stationLevel,
    })}</strong>
    {independent ? <p>{text('ui.stationProsperity.014')}</p> : <>
      <p>{association?.partner ? text('ui.stationAssociation.007')
        : association?.handover ? text('ui.stationAssociation.006')
        : routeGap > 0 ? text('ui.stationProsperity.009', { p1: STATION_ROUTE_PROSPERITY, p2: routeGap })
        : text('ui.stationProsperity.010', { p1: STATION_ROUTE_PROSPERITY })}</p>
      <p>{declarationGap > 0 ? text('ui.stationProsperity.011', { p1: STATION_INDEPENDENCE_PROSPERITY, p2: declarationGap })
        : text(canDeclare ? 'ui.stationProsperity.013' : 'ui.stationProsperity.012', { p1: STATION_INDEPENDENCE_PROSPERITY })}</p>
    </>}
    <details>
      <summary>{text('ui.stationProsperity.004')}</summary>
      <p>{text('ui.stationProsperity.005')}</p>
      <p>{text('ui.stationProsperity.006', { p1: score.facilities, p2: score.kinds, p3: score.upgrades })}</p>
      <p>{text('ui.stationProsperity.007')}</p>
      <p>{text('ui.stationProsperity.008', { p1: score.side, p2: STATION_EXPANSION_PROSPERITY })}</p>
    </details>
    {!independent && declarationGap > 0 && <div><div className="app-player-station-actions">
      <button type="button" className="app-btn is-small" onClick={() => visit({ tab: 'population' })}>
        {text('ui.stationProsperity.015')}<ArrowRight size={14} aria-hidden /></button>
      <button type="button" className="app-btn is-small" onClick={() => visit({ tab: 'construction' })}>
        {text('ui.stationProsperity.016')}<ArrowRight size={14} aria-hidden /></button>
    </div></div>}
  </section>
}
