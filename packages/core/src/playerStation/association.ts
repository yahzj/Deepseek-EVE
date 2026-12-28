import { DEFAULT_PILOT_NAME } from '../state'
import { freeCargoM3Of } from '../inventory'
import { gatherTraffic, routeBusy } from './frontierRoutes'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { stationShipAvailable } from './gameShips'
import { stationProsperity } from './prosperity'
import { researchCompleted } from './research'
import { identity, integer } from './securityModel'
import { cargoUnits, handoverGuard, protectedStock, trialCarrier } from './associationLogistics'
import {
  HANDOVER_PROSPERITY, MAINTENANCE_ITEM, MAINTENANCE_UNITS, TRIAL_ITEM, TRIAL_UNITS,
  associationSailing, newAssociation, type StationAssociation,
} from './associationModel'

export { associationShip, associationSailing, cleanAssociation, type StationAssociation } from './associationModel'

const ok = { ok: true } as const
const fail = (reason: string) => ({ ok: false as const, reason })
const underway = (rt: Runtime) => !!rt.g.trade && rt.g.trade.status !== 'finished'
const residents = (rt: Runtime) => rt.g.population.people.some(p => p.status === 'resident')
const ready = (rt: Runtime) => rt.ready() && residents(rt) &&
  rt.g.station.cells.some(c => c.kind === 'service' && rt.operational(c.cellIndex))

export function associationContact(rt: Runtime) {
  const { g } = rt
  if (g.association?.contacted || !residents(rt) || !researchCompleted(g.research, 'station-dispatch')) return
  g.association = { ...newAssociation(), contacted: true, callsign: rt.state.character.name || DEFAULT_PILOT_NAME }
}

function releaseExcess(rt: Runtime, a: StationAssociation) {
  const order = a.trial ?? a.handover
  if (!order?.stock) return
  const item = a.trial ? TRIAL_ITEM : MAINTENANCE_ITEM
  const floor = protectedStock(rt, item, order.reserve)
  const give = Math.min(order.stock, floor - rt.host.available(item))
  if (give <= 0) return
  rt.host.give({ [item]: give })
  order.stock -= give
  if (a.handover && !order.stock) delete a.producer
}

export function associationOutput(rt: Runtime, output: Record<string, number>): void {
  const a = rt.g.association, order = a?.trial ?? a?.handover
  if (!a || !order || order.paused === 'manual' || a.trial?.cancelling) return
  const item = a.trial ? TRIAL_ITEM : MAINTENANCE_ITEM
  if (!integer(output[item]) || !output[item]) return
  const needed = a.trial ? TRIAL_UNITS - a.delivered - (a.trial.leg?.units ?? 0) : MAINTENANCE_UNITS
  const available = rt.host.available(item) - protectedStock(rt, item, order.reserve)
  const amount = Math.min(needed - order.stock, output[item], available)
  if (amount <= 0) return
  const worker = a.handover && (rt.activeWorkshop ?? rt.g.manufacturing.runs.find(r =>
    r.output[item] && r.progressMs === r.cycleMs && r.personIndex !== undefined)?.personIndex)
  if (a.handover && worker === undefined) return
  if (!rt.host.take({ [item]: amount })) return
  order.stock += amount
  if (worker !== undefined) a.producer = worker
}

function retreat(progressMs: number, durationMs: number) {
  return Math.max(1, Math.min(progressMs, 2 * durationMs - progressMs))
}
function recall(a: StationAssociation, reason: 'failed' | 'manual') {
  const { trial, handover } = a
  const order = trial ?? handover
  if (!order || order.returnMs) return
  order.paused = reason
  if (trial?.leg) order.returnMs = retreat(trial.leg.progressMs, trial.leg.durationMs)
  if (handover?.progressMs !== undefined) order.returnMs = retreat(handover.progressMs, a.route!.durationMs)
}

export function interruptAssociation(rt: Runtime): void {
  const { g } = rt
  const sailing = associationSailing(g)
  if (!sailing) return
  if (sailing === 'contract') {
    const leg = g.contract!.leg!
    if (leg.phase === 'inbound') {
      leg.remainingMs = Math.max(1, g.association!.route!.durationMs - leg.remainingMs)
      leg.phase = 'recall'
    } else leg.phase = 'diverted'
    return
  }
  if (sailing !== 'pickup') return recall(g.association!, 'failed')
  const p = g.trade!, leg = p.leg!
  p.reason = 'risk'
  p.escortAfter = g.security.sequence
  if (leg.phase === 'outbound') {
    leg.phase = 'returning'
    leg.durationMs = Math.max(1, leg.progressMs)
    leg.progressMs = 0
  }
}

export function associationCommand(rt: Runtime, action: Record<string, unknown>) {
  const a = rt.g.association
  const order = a?.trial ?? a?.handover
  const { shipId, kind, reserve = 0 } = action
  if (!a?.contacted) return fail('invalid-action')
  if (kind === 'trial') {
    if (a.route || order) return fail('busy')
    if (!identity(shipId) || !integer(reserve)) return fail('invalid-action')
    const { reason } = trialCarrier(rt, shipId)
    if (reason) return fail(reason)
    if (!ready(rt)) return fail('power')
    a.trial = { shipId, reserve, stock: 0 }
  } else if (kind === 'handover') {
    if (!a.route || order || a.partner || !integer(reserve)) return fail('invalid-action')
    if (stationProsperity(rt).total < HANDOVER_PROSPERITY) return fail('requirements')
    if (!ready(rt)) return fail('power')
    a.handover = { reserve, stock: 0 }
  } else if (!order || a.trial?.cancelling) return fail('invalid-action')
  else if (kind === 'association-update') {
    if (!integer(action.reserve)) return fail('invalid-action')
    if (a.trial && shipId !== undefined && shipId !== a.trial.shipId) {
      if (!identity(shipId)) return fail('invalid-action')
      const { reason } = trialCarrier(rt, shipId)
      if (reason) return fail(reason)
      a.trial.shipId = shipId
    }
    order.reserve = action.reserve
    releaseExcess(rt, a)
  } else if (kind === 'trial-cancel' && a.trial) {
    if (a.trial.stock) rt.host.give({ [TRIAL_ITEM]: a.trial.stock })
    if (a.trial.leg) {
      a.trial.stock = 0
      a.trial.cancelling = true
      recall(a, 'manual')
    } else delete a.trial
  } else if (kind === 'association-pause' && !order.paused) {
    recall(a, 'manual')
  } else if (kind === 'association-resume' && order.paused && !order.returnMs) {
    delete order.paused
  } else return fail('invalid-action')
  reconcileAssociation(rt)
  return ok
}

export function reconcileAssociation(rt: Runtime) {
  const { g } = rt, a = g.association
  const order = a?.trial ?? a?.handover
  if (!a || !order || order.paused) return
  const { trial, handover } = a
  if (trial && (!trial.stock || trial.leg) || handover?.progressMs !== undefined) return
  if (order.stock) releaseExcess(rt, a)
  if (!ready(rt)) return
  if (a.escorted && handover) {
    if (handover.stock === MAINTENANCE_UNITS) {
      a.maintenance = handover.stock
      a.partner = true
      delete a.handover
    }
    return
  }
  if (g.siege.closed || underway(rt) || routeBusy(g)) return
  if (trial?.stock) {
    const { shipId } = trial
    const { reason, units: limit, capacityM3, durationMs } = trialCarrier(rt, shipId)
    if (reason) return
    const units = Math.min(trial.stock, limit)
    trial.stock -= units
    trial.leg = { shipId, units, capacityM3, durationMs, progressMs: 0 }
    g.shipLocks[shipId] = 'trade'
  } else if (handover && !handoverGuard(rt).reason) {
    handover.progressMs = 0
  } else return
  gatherTraffic(rt)
}

export function associationNext(rt: Runtime) {
  const a = rt.g.association, order = a?.trial ?? a?.handover
  if (!a || !order) return Infinity
  if (order.returnMs) return order.returnMs
  if (order.paused || routeBusy(rt.g)) return Infinity
  const leg = a.trial?.leg
  if (leg) return (leg.progressMs < leg.durationMs ? 1 : 2) * leg.durationMs - leg.progressMs
  if (a.handover?.progressMs !== undefined && ready(rt) && !rt.g.security.raid && rt.g.frontier.battle?.post !== 'guard') {
    return 2 * a.route!.durationMs - a.handover.progressMs
  }
  return Infinity
}

function finishTrialTrip(rt: Runtime, a: StationAssociation) {
  const trial = a.trial!, leg = trial.leg!
  delete rt.g.shipLocks[leg.shipId]
  delete trial.leg
  if (leg.unloaded) {
    a.delivered += leg.units
    if (a.delivered === TRIAL_UNITS) {
      a.route = { durationMs: leg.durationMs, capacityM3: leg.capacityM3 }
      delete a.trial
    }
  } else if (trial.cancelling) rt.host.give({ [TRIAL_ITEM]: leg.units })
  else trial.stock += leg.units
  if (trial.cancelling) delete a.trial
}

export function advanceAssociation(rt: Runtime, step: number) {
  const { g } = rt, a = g.association, order = a?.trial ?? a?.handover
  if (!a || !order || !step) return
  const { trial, handover } = a
  if (order.returnMs) {
    order.returnMs -= step
    if (order.returnMs > 0) return
    delete order.returnMs
    if (trial?.leg) finishTrialTrip(rt, a)
    if (handover) delete handover.progressMs
    return
  }
  const remaining = associationNext(rt)
  if (remaining === Infinity) return
  if (trial?.leg) {
    const leg = trial.leg
    if (leg.progressMs < leg.durationMs && step >= remaining && ready(rt)) leg.unloaded = true
    leg.progressMs += step
    if (leg.progressMs >= 2 * leg.durationMs) finishTrialTrip(rt, a)
  } else if (handover?.progressMs !== undefined) {
    const guard = g.security.guard
    if (!guard || guard.paused || !rt.securityHost.budget?.(guard.shipIds, 'guard').ok) return recall(a, 'failed')
    handover.progressMs += step
    if (step < remaining) return
    a.teamIds = [...guard.teamIds]
    a.teamNames = guard.teamIds.map(id => g.crew.teams.find(t => t.id === id)!.name)
    a.escorted = true
    delete handover.progressMs
  }
}

export function validateAssociation(rt: Runtime) {
  const { g, ctx, state } = rt
  const a = g.association, leg = a?.trial?.leg
  if (a?.route && !cargoUnits(rt, TRIAL_ITEM, a.route.capacityM3)) throw new Error('Invalid association route')
  if (leg && (g.shipLocks[leg.shipId] !== 'trade' || !stationShipAvailable(state, ctx, leg.shipId, true)
    || leg.capacityM3 > freeCargoM3Of(state, ctx, leg.shipId) || cargoUnits(rt, TRIAL_ITEM, leg.capacityM3) < leg.units))
    throw new Error('Invalid association carrier')
  if ((leg || a?.handover?.progressMs !== undefined) && underway(rt)
    || g.contract?.leg && g.trade?.leg) throw new Error('Conflicting station trade')
}
