import { HOME_GALAXY_ID } from '../state'
import { shortestTravelMinutes, travelLegMs } from '../travel'
import type { PlayerStationGameRuntime } from './gameRuntime'
import { PLAYER_STATION_GALAXY_ID } from './rules'
import { commitBodyLoad, planBodyLoad } from './bodyCargo'
import { stationMapComplete } from './discovery'
import { receivePlayerStationMaterials } from './runtime'
import { afterSupplyArrival, bodyLegRemainingMs, setSupplyPlans, supplyPlans, type BodyFlight, type SupplyPlan } from './supply'

function launch(rt: PlayerStationGameRuntime, ids: string[]) {
  const { g, ctx, state } = rt
  if (ids.some(id => !rt.shipFree(id) || g.population.trip?.shipId === id)) return { ok: false as const, reason: 'ship' }
  const plan = planBodyLoad(rt, ids, false)
  if (!plan.ok) return plan
  const minutes = shortestTravelMinutes(ctx, HOME_GALAXY_ID, PLAYER_STATION_GALAXY_ID)
  if (!Number.isFinite(minutes)) return { ok: false as const, reason: 'ship' }
  const flights: BodyFlight[] = plan.loads.map(({ shipId, cargo }) => ({
    shipId, phase: 'outbound', cargo, progressMs: 0, durationMs: Math.max(1, travelLegMs(state, ctx, minutes, shipId)),
  }))
  if (!commitBodyLoad(rt, plan.loads, false)) return { ok: false as const, reason: 'materials' }
  for (const leg of flights) g.shipLocks[leg.shipId] = 'population'
  g.bodyFlights = [...(g.bodyFlights ?? []), ...flights]
  return { ok: true as const, flights }
}

export function dispatchBodyShips(rt: PlayerStationGameRuntime, action: Record<string, unknown>) {
  const ids = action.shipIds ?? [action.shipId]
  if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string')
    || action.shipIds !== undefined && action.shipId !== undefined) return { ok: false, reason: 'ship' }
  const result = launch(rt, ids)
  if (!result.ok) return result
  const plans = supplyPlans(rt.state.stationSupply).filter(plan => plan.status === 'running' || plan.status === 'stopping')
  if (action.repeat === true) {
    for (const leg of result.flights) plans.push({ shipId: leg.shipId, trips: 0, status: 'running' })
  }
  setSupplyPlans(rt.state, plans)
  return { ok: true }
}

export function bodyArrivalMs(flights?: BodyFlight[]): number {
  return flights?.reduce((next, leg) => Math.min(next, bodyLegRemainingMs(leg)), Infinity) ?? Infinity
}

export function advanceBodyShips(rt: PlayerStationGameRuntime, step: number) {
  const { g, state, ctx, host } = rt
  if (!g.bodyFlights) return
  const finished = new Set<string>()
  for (const leg of g.bodyFlights) {
    leg.progressMs += step
    if (leg.progressMs < leg.durationMs) continue
    if (leg.phase !== 'return' && !leg.cancelled) {
      leg.cargo = receivePlayerStationMaterials(g.station, host, leg.cargo).rejected
    }
    if (leg.phase === 'outbound') {
      leg.phase = 'return'
      leg.progressMs = 0
      delete leg.cancelled
      continue
    }
    host.give(leg.cargo)
    delete g.shipLocks[leg.shipId]
    finished.add(leg.shipId)
  }
  if (!finished.size) return
  // 同刻到货与退库先全部结清，再逐舰按更新后的净缺口续趟。
  g.bodyFlights = g.bodyFlights.filter(leg => !finished.has(leg.shipId))
  if (!g.bodyFlights.length) delete g.bodyFlights
  const enabled = ctx.stationPreview !== false && stationMapComplete(state, ctx)
  const plans = supplyPlans(state.stationSupply).map((plan): SupplyPlan => {
    if (plan.status === 'waiting' && (g.station.project || g.station.built)) return { ...plan, status: 'complete' }
    if (!finished.has(plan.shipId) || plan.status !== 'running' && plan.status !== 'stopping') return plan
    return afterSupplyArrival(plan, g, enabled, () => launch(rt, [plan.shipId]))
  })
  setSupplyPlans(state, plans)
}
