import { ArrowRight, TriangleAlert } from 'lucide-react'
import type { PlayerStationGameRuntime as Runtime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { reopeningBlock } from '../../../../../../../packages/core/src/playerStation/siegePort'
import { handoverGuard, trialCarrier } from '../../../../../../../packages/core/src/playerStation/associationLogistics'
import { MAINTENANCE_ITEM, MAINTENANCE_UNITS, TRIAL_ITEM } from '../../../../../../../packages/core/src/playerStation/associationModel'
import { routeBusy } from '../../../../../../../packages/core/src/playerStation/frontierRoutes'
import { resumeTradeBlock, TRADE_TRIPS_MAX, type TradeReason } from '../../../../../../../packages/core/src/playerStation/trade'
import type { PlayerStationText } from './PlayerStationPanel'
import { siegeBlock, siegeBill, siegeClock } from './StationSiegeSummary'
import './stationReturn.css'

export const returnTargets = {
  defense: ['security', 'ui.stationSiege.097'], fleet: ['security', 'ui.stationSections.028'],
  recovery: ['security', 'ui.stationSections.023'], routes: ['security', 'ui.stationSections.026'],
  intel: ['security', 'ui.stationSections.027'], spoils: ['security', 'ui.stationSections.024'],
  deck: ['construction', 'ui.stationSections.001'], logistics: ['construction', 'ui.stationSections.002'],
  manufacturing: ['production', 'ui.stationSections.011'], lab: ['research', 'ui.stationSections.013'],
  reception: ['population', 'ui.stationSections.005'], staffing: ['population', 'ui.playerStationGame.residents.plan'],
} as const
export type ReturnTarget = keyof typeof returnTargets
export type ReturnJump = (key: ReturnTarget) => void
export type ReturnIssue = { message: string; target: ReturnTarget; extra?: ReturnTarget }

export function disruptionIssue(rt: Runtime, text: PlayerStationText, section?: string): ReturnIssue | undefined {
  const disruption = rt.g.frontier.disruption
  if (!disruption) return
  const { service, until } = disruption
  const left = until - rt.g.security.clockMs
  const affected = service === 'industry' ? ['refinery', 'manufacturing'] : service === 'berth' ? ['dock'] : ['intel']
  if (left <= 0 || section && !affected.includes(section)) return
  const key = service === 'industry' ? 'ui.stationReturn.044' : service === 'berth' ? 'ui.stationReturn.045' : 'ui.stationReturn.046'
  return { message: text(key, { p1: siegeClock(text, left) }), target: 'intel' }
}

export function StationReturnHint({ issue, text, jump, here }: {
  issue?: ReturnIssue; text: PlayerStationText; jump?: ReturnJump; here?: ReturnTarget
}) {
  if (!issue) return null
  const link = (key?: ReturnTarget) => key && jump && here !== key && <button type="button" className="app-btn is-small"
    data-station-jump={key} onClick={() => jump(key)}>{text(returnTargets[key][1])}<ArrowRight size={14} aria-hidden /></button>
  return <div className="app-player-station-actions wh-station-return">
    <TriangleAlert size={15} aria-hidden /><strong role="status">{issue.message}</strong>
    {link(issue.target)}{link(issue.extra)}
  </div>
}

export function portIssue(rt: Runtime, text: PlayerStationText): ReturnIssue | undefined {
  const { g } = rt
  if (!g.siege.closed) return
  const blocking = reopeningBlock(rt)
  let reason = blocking ? siegeBlock(text, blocking) : text(g.frontier.director.active ? 'ui.stationSiege.121' : 'ui.stationReturn.001')
  let extra: ReturnTarget | undefined
  if (blocking === 'guard') {
    const guard = g.security.guard
    if (!guard) {
      reason = text('ui.stationReturn.002')
      extra = 'fleet'
    } else if (guard.shipIds.some(id => Object.hasOwn(g.siege.disabled, id))) reason = text('ui.stationReturn.003')
    else if (guard.legacyHold) reason = text('ui.stationReturn.004')
    else {
      const missing = rt.securityHost.guardSupplies?.(guard.shipIds).missing
      if (missing && Object.keys(missing).length) reason = text('ui.stationSiege.125', { p1: siegeBill(rt, missing) })
      else if (guard.paused) reason = text('ui.stationReturn.005')
    }
  } else if (blocking === 'damage' || blocking === 'rescue' || blocking === 'power') {
    const offline = !rt.ready()
    if (offline) reason = text('ui.stationSiege.084')
    const damaged = g.development.damaged.length || g.siege.damage.light.length
    extra = blocking === 'power' || offline && !damaged ? 'deck' : 'recovery'
  }
  return { message: text('ui.stationSiege.079') + ' · ' + reason, target: 'defense', extra }
}

export function receptionIssue(view: ReturnType<Runtime['populationView']>, text: PlayerStationText, port?: ReturnIssue): ReturnIssue | undefined {
  if (view.departureBlocked) return port ?? { message: text('ui.stationSiege.079'), target: 'defense' }
  if (view.trip || !view.plan || view.plan.stopped || !view.wait) return
  const message = view.wait === 'materials' ? text('ui.playerStationGame.residents.waitSupply')
    : text('ui.playerStation.transferWait.' + view.wait)
  const target = view.wait === 'facilities' || view.wait === 'capacity' ? 'deck' : view.wait === 'materials' ? 'logistics' : 'reception'
  return { message, target }
}

export function tradeIssue(text: PlayerStationText, reason: TradeReason, pickup?: boolean): ReturnIssue {
  const message = pickup && reason === 'risk' ? text('ui.stationAssociation.028')
    : text('ui.playerStationGame.trade.reason.' + reason, { p1: TRADE_TRIPS_MAX })
  const target = reason === 'service' || reason === 'power' ? 'deck' : reason === 'research' ? 'lab'
    : reason === 'escort' || reason === 'risk' ? 'fleet' : 'routes'
  return { message, target }
}

export function waitingTradeIssue(rt: Runtime, text: PlayerStationText): ReturnIssue | undefined {
  const plan = rt.g.trade
  if (plan?.status !== 'waiting') return
  const reason = resumeTradeBlock(rt)
  return reason ? tradeIssue(text, reason, plan.pickup) : { message: text('ui.stationReturn.006'), target: 'routes' }
}

export function associationIssue(rt: Runtime, text: PlayerStationText): ReturnIssue | undefined {
  const { g } = rt, a = g.association
  const order = a?.trial ?? a?.handover
  if (!a || !order || a.trial?.cancelling || order.returnMs || order.paused === 'manual') return
  if (order.paused) return { message: text(a.handover ? 'ui.stationAssociation.047' : 'ui.stationReturn.038'), target: 'routes' }
  if (routeBusy(g) && !a.escorted) return { message: text('ui.stationAssociation.030'), target: 'intel' }
  if (a.trial?.leg) return
  if (!rt.ready()) return tradeIssue(text, 'power')
  if (!g.population.people.some(p => p.status === 'resident')) return { message: text('ui.stationReturn.007'), target: 'reception' }
  if (a.handover?.progressMs !== undefined) return
  if (!a.escorted && g.trade && g.trade.status !== 'finished') return { message: text('ui.stationAssociation.053'), target: 'routes' }
  if (a.handover && !a.escorted) {
    const { reason, supplies } = handoverGuard(rt)
    if (reason === 'unassigned') return { message: text('ui.stationReturn.002'), target: 'fleet' }
    if (reason === 'supplies') return { message: text('ui.stationSiege.125', { p1: siegeBill(rt, supplies!.missing) }), target: 'defense' }
    if (reason) return { message: text(reason === 'busy' ? 'ui.stationAssociation.040' : reason === 'command'
      ? 'ui.stationAssociation.059' : reason === 'paused' ? 'ui.stationReturn.005' : 'ui.stationSiege.084'), target: 'defense' }
  }
  if (a.trial) {
    const { reason } = trialCarrier(rt, a.trial.shipId)
    if (reason) return tradeIssue(text, reason)
  }
  if (a.trial && !order.stock || a.escorted && order.stock < MAINTENANCE_UNITS) {
    const id = a.trial ? TRIAL_ITEM : MAINTENANCE_ITEM
    return { message: text('ui.stationReturn.008', { p1: rt.host.itemName(id) }), target: 'manufacturing' }
  }
}
