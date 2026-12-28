import { freeCargoM3Of, cargoUnitM3 } from '../inventory'
import { shortestTravelMinutes, travelLegMs } from '../travel'
import { canStartBlueprint } from '../industry/manufacturing/blueprints'
import { matNeedCount } from '../industry/manufacturing/materials'
import { developmentBill } from './development'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { PLAYER_FACILITIES, PLAYER_STATION_GALAXY_ID } from './rules'
import { playerStationBill } from './runtime'
import { researchCompleted } from './research'
import { MAINTENANCE_ITEM, MAINTENANCE_UNITS, TRIAL_ITEM, TRIAL_UNITS, trialDelivered } from './associationModel'

export function stationRoute(rt: Runtime, shipId: string) {
  const { ctx, state } = rt
  const minutes = shortestTravelMinutes(ctx, 'galaxy-hub', PLAYER_STATION_GALAXY_ID)
  return { durationMs: travelLegMs(state, ctx, minutes, shipId), capacityM3: freeCargoM3Of(state, ctx, shipId) }
}
export function cargoUnits(rt: Runtime, itemId: string, capacityM3: number) {
  const item = rt.ctx.items.get(itemId)
  return item ? Math.max(0, Math.floor(capacityM3 / Math.max(.001, cargoUnitM3(rt.state, item)))) : 0
}

export function protectedStock(rt: Runtime, itemId: string, reserve: number) {
  const { g, host } = rt
  let construction = 0
  for (const order of g.plan?.queue ?? []) {
    construction += playerStationBill(host, PLAYER_FACILITIES[order.facility].bill)[itemId] ?? 0
  }
  for (const w of g.plan?.works ?? []) {
    const bill = w.kind === 'build' ? playerStationBill(host, PLAYER_FACILITIES[w.facility].bill)
      : developmentBill(w.kind, w.cellIndex, rt.developmentHost)
    construction += bill?.[itemId] ?? 0
  }
  const trade = g.trade?.itemId === itemId && g.trade.status !== 'finished' ? g.trade.reserve : 0
  return Math.max(reserve, trade, construction, ...g.manufacturing.runs.map(r => r.reserve?.[itemId] ?? 0))
}

export function associationMaterials(rt: Runtime, handover: boolean, reserve: number) {
  const a = rt.g.association
  const id = handover ? MAINTENANCE_ITEM : TRIAL_ITEM, blueprint = 'bp-' + id
  const bp = rt.ctx.blueprints.get(blueprint)!
  const order = handover ? a?.handover : a?.trial
  const aboard = handover || a?.trial?.leg?.unloaded ? 0 : a?.trial?.leg?.units ?? 0
  const delivered = handover ? a?.maintenance ?? 0 : trialDelivered(a)
  const waiting = order?.stock ?? 0
  const target = handover ? MAINTENANCE_UNITS : TRIAL_UNITS
  const needed = target - delivered - waiting - aboard
  const keep = protectedStock(rt, id, reserve)
  const short = Math.max(0, keep - rt.host.available(id))
  const runs = rt.manufacturingView().runs.filter(r => r.blueprintId === blueprint && r.blocked !== 'completed')
  const batches = Math.ceil((needed + short) / bp.outputUnits!)
  const materials = bp.materials.map(({ itemId, count }) => {
    const perBatch = runs[0]?.input[itemId] ?? matNeedCount(rt.state, count, blueprint)
    const amount = perBatch * batches
    const minimum = protectedStock(rt, itemId, 0)
    return { itemId, amount, missing: Math.max(0, amount - Math.max(0, rt.host.available(itemId) - minimum)) }
  })
  return { id, target, needed, waiting, aboard, delivered, batches, materials, runs, keep, short,
    supplies: researchCompleted(rt.g.research, 'station-supplies'), licensed: canStartBlueprint(rt.state, rt.ctx, blueprint) }
}

export function trialCarrier(rt: Runtime, shipId: string) {
  if (!rt.shipFree(shipId)) return { reason: 'ship' as const, units: 0, durationMs: 0, capacityM3: 0 }
  const route = stationRoute(rt, shipId)
  const units = cargoUnits(rt, TRIAL_ITEM, route.capacityM3)
  const reason = !route.durationMs ? 'ship' as const : !units ? 'capacity' as const : undefined
  return { ...route, units, reason }
}

export function handoverGuard(rt: Runtime) {
  const { g, securityHost } = rt
  const guard = g.security.guard
  const teams = g.crew.teams.filter(t => guard?.teamIds.includes(t.id))
  const people = teams.reduce((n, team) => n + team.members.length, 0)
  const budget = guard && securityHost.budget?.(guard.shipIds, 'guard')
  const supplies = guard && !g.security.raid ? securityHost.guardSupplies?.(guard.shipIds) : undefined
  const threat = g.frontier.director.active
  const reason = g.security.raid || g.frontier.battle?.post === 'guard'
    || threat?.phase === 'approach' && threat.action >= 8 ? 'busy'
    : !guard || !people ? 'unassigned' : guard.paused ? 'paused' : !budget?.ok ? 'command'
    : supplies && Object.keys(supplies.missing).length ? 'supplies' : !rt.ready() ? 'power' : undefined
  return { teams, people, supplies, reason, budget } as const
}
