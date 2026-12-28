import { findBuildable } from '../industry/manufacturing/blueprints'
import { industryAvailable } from '../industry/refining/params'
import { developmentBill } from './development'
import { flightHeld } from './frontierRoutes'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import type { industryView } from './industryLines'
import { stationManufacturingView } from './manufacturing'
import { stationMiningBlock } from './mining'
import { stationRefiningView } from './refining'
import { PLAYER_FACILITIES } from './rules'
import { playerStationBill } from './runtime'
import { tradeCargo, tradeNext } from './trade'
import type { PlayerStationBill } from './types'

export type Amounts = Record<string, number>

export function addUnits(bag: Amounts, id: string, amount: number) {
  bag[id] = Math.min(Number.MAX_SAFE_INTEGER, (bag[id] ?? 0) + amount)
}

export function addBill(bag: Amounts, bill: PlayerStationBill, count = 1) {
  for (const id in bill) addUnits(bag, id, bill[id] * count)
}

export function keepStock(bag: Amounts, bill?: PlayerStationBill) {
  if (bill) for (const id in bill) bag[id] = Math.max(bag[id] ?? 0, bill[id])
}

function incomingStock(rt: Runtime) {
  const { g, state } = rt
  const { delivery, trade } = g
  const incoming: Amounts = {}
  if (delivery?.target === 'recovery' && state.fleet[delivery.shipId] && g.shipLocks[delivery.shipId] === 'population'
    && !flightHeld(g, 'delivery')) addBill(incoming, delivery.cargo)
  if (trade?.leg?.phase === 'returning' && !flightHeld(g, 'trade') && Number.isFinite(tradeNext(rt))
    && (trade.pickup || state.fleet[trade.shipId] && g.shipLocks[trade.shipId] === 'trade')) {
    addUnits(incoming, trade.itemId, tradeCargo(trade))
  }
  for (const run of g.mining.runs) {
    if (run.phase === 'returning' && state.fleet[run.shipId] && g.shipLocks[run.shipId] === 'mining'
      && !stationMiningBlock(run, rt.miningHost)) addBill(incoming, run.cargo)
  }
  return incoming
}

export function scheduledProjects(g: PlayerStationGame) {
  const entries = []
  for (const w of g.plan?.queue ?? []) entries.push({ key: 'queue:' + w.cellIndex + ':' + w.facility, kind: 'build' as const, ...w })
  for (const w of g.plan?.works ?? []) entries.push({ key: [w.kind, w.cellIndex, w.facility, w.level].join(':'), ...w })
  return entries
}

export function projectBill(rt: Runtime, keys?: string[], nominal = false) {
  const demand: Amounts = {}
  const host = nominal ? { ...rt.developmentHost, engineeringLevel: () => 0 } : rt.developmentHost
  for (const w of scheduledProjects(rt.g)) {
    if (keys && !keys.includes(w.key)) continue
    const bill = w.kind === 'build' ? playerStationBill(host, PLAYER_FACILITIES[w.facility].bill)
      : developmentBill(w.kind, w.cellIndex, host)
    if (bill) addBill(demand, bill)
  }
  return demand
}

export function residentStock(rt: Runtime, purpose: 'production' | 'reception' = 'production') {
  const { state, g } = rt
  const demand = projectBill(rt), keep = { ...demand }, incoming = incomingStock(rt)
  const minimum: Amounts = {}, goals: Amounts = {}
  if (g.trade && g.trade.status !== 'finished') minimum[g.trade.itemId] = g.trade.reserve
  const promised: Amounts = {}, pledged: Amounts = {}
  function manual(view: ReturnType<typeof industryView>) {
    addBill(promised, view.promised)
    for (const run of view.runs) {
      if (run.completed || run.personIndex === undefined && run.waitingFor === undefined) continue
      keepStock(minimum, run.reserve)
      if (!run.paused && run.targetItemId && run.target) goals[run.targetItemId] = Math.max(goals[run.targetItemId] ?? 0, run.target)
      const next = !run.blocked || run.progressMs || run.remainder
      const count = run.batches !== undefined ? run.batches - run.batchesDone : next ? 1 : 0
      addBill(pledged, run.input, count)
    }
  }
  // 只取手动工位的排产承诺。这里不能反查供电，否则会再次进入派工。
  const checks = { powered: () => true, factor: undefined }
  if (g.manufacturing.runs.length) manual(stationManufacturingView(g.manufacturing, { ...rt.manufacturingHost, ...checks }))
  if (g.refining.runs.length) manual(stationRefiningView(g.refining, { ...rt.refiningHost, ...checks }))
  for (const run of state.manufacturingRuns) {
    if (!run.active || !run.blueprintId || !run.spentMaterials?.length) continue
    const product = findBuildable(rt.ctx, run.blueprintId)
    const id = product?.itemId ?? product?.moduleId
    if (id) addUnits(promised, id, product?.outputUnits ?? 1)
  }
  const ore: Amounts = {}
  for (const run of state.refineRuns) {
    if (!run.active || run.recipe !== 'refine' || !run.itemId) continue
    const id = run.itemId
    const stock = ore[id] ??= industryAvailable(state, rt.ctx, id)
    const units = Math.min(run.batchUnits, run.lockUnits ?? Infinity, run.claimedUnits ?? stock)
    if (units < run.batchUnits) continue
    if (run.claimedUnits === undefined) {
      const warehouse = rt.host.available(id)
      addUnits(pledged, id, Math.max(0, units - Math.max(0, stock - warehouse)))
      ore[id] -= units
    }
    addBill(promised, rt.refiningHost.output(id, units))
  }
  keepStock(keep, minimum)
  if (purpose === 'production' && !g.population.plan?.stopped) keepStock(keep, g.population.plan?.reserve)
  return { demand, keep, pledged, promised, incoming, minimum, goals }
}
