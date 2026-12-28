import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { bodyIncoming } from '../../../../../../../packages/core/src/playerStation/bodyCargo'
import type { PlayerFacilityKind, PlayerStationBill } from '../../../../../../../packages/core/src/playerStation/types'
import { PLAYER_FACILITIES, facilityFitsStation, PLAYER_STATION_BODY_MS } from '../../../../../../../packages/core/src/playerStation/rules'
import { workRemaining } from '../../../../../../../packages/core/src/playerStation/adjacency'
import { stationJobFactor } from '../../../../../../../packages/core/src/playerStation/facilityEfficiency'
import { tradeCargo } from '../../../../../../../packages/core/src/playerStation/trade'
import { bmGateLocked, goodLockedReason, marketGoodOf, playerTradingGood } from '../../../../../../../packages/core/src/market/access'
import { relayAvailableQty } from '../../../../../../../packages/core/src/market/relayLedger'
import { limitedSupplyAvailable } from '../../../../../../../packages/core/src/marketLimitedSupply'
import { workAt, type PlannedWork } from '../../../../../../../packages/core/src/playerStation/plannedWorks'

type Runtime = PlayerStationGameRuntime
type View = ReturnType<Runtime['view']>
export type PurchaseFocus = { key: string; quantity: number }
export type MaterialProject = PlannedWork | { kind: 'body'; cellIndex?: never; facility?: never; level?: never }
export function projectKey(p: MaterialProject) {
  return [p.kind, p.cellIndex, p.facility, p.level].join(':')
}
export function newBuilding(cellIndex: number, facility: PlayerFacilityKind): MaterialProject {
  return { kind: 'build', cellIndex, facility, level: 1 }
}
export function toggleProject(list: MaterialProject[], item: MaterialProject) {
  const other = list.filter(p => item.cellIndex === undefined ? p.kind !== item.kind : p.cellIndex !== item.cellIndex)
  return list.some(p => projectKey(item) === projectKey(p)) ? other : [...other, item]
}
export function projectOptions(runtime: Runtime, view: View) {
  const g = runtime.g
  const occupied = new Set([...view.cells, ...view.projects].map(c => c.cellIndex))
  const empty = Array.from({ length: view.cellCount }, (_, i) => i).filter(i => !occupied.has(i))
  const choices: MaterialProject[] = []
  if (!view.built && !view.project) choices.push({ kind: 'body' })
  for (const q of g.plan?.queue ?? []) if (empty.includes(q.cellIndex)) choices.push(newBuilding(q.cellIndex, q.facility))
  for (const w of g.plan?.works ?? []) if (w.kind === 'build' && empty.includes(w.cellIndex)) choices.push(w)
  const options = view.built ? runtime.developmentView().options : []
  for (const { kind, cellIndex } of options) {
    const w = workAt(g, kind, cellIndex, undefined)
    if (w) choices.push(w)
  }
  const keys = new Set(choices.map(projectKey))
  const valid = (p: MaterialProject) => p.kind === 'build'
    ? empty.includes(p.cellIndex) && facilityFitsStation(p.facility, view.cellCount)
    : keys.has(projectKey(p))
  return { choices, valid, empty, options }
}

function add(bag: Record<string, number>, bill: PlayerStationBill, times = 1) {
  for (const [id, n] of Object.entries(bill)) bag[id] = (bag[id] ?? 0) + n * times
}

// 只读卖盘，按市价买入顺序逐档估价。买得起与否另看钱包，不把无货部分当作已成交。
export function purchaseQuote(runtime: Runtime, id: string, need: number) {
  const { state, ctx } = runtime
  const good = marketGoodOf(ctx, 'item', id)
  if (!good || !playerTradingGood(ctx, good)) return undefined
  const key = good.key
  const locked = !!goodLockedReason(state, good)
  let remaining = need, cost = 0, limit = limitedSupplyAvailable(state.market.pools[key], good)
  const bm = bmGateLocked(state, good)
  const book = [...(state.market.npcSell[key] ?? [])].sort((a, b) => a.price - b.price)
  for (const order of book) {
    if (!remaining || locked) break
    if ((!order.relay && good.playerBuyable === false) || (bm && (order.relay || !order.bm))) continue
    const n = Math.min(remaining, relayAvailableQty(state, order), order.relay ? Infinity : limit)
    if (n <= 0) continue
    cost += n * order.price
    remaining -= n
    if (!order.relay) limit -= n
  }
  return { key, locked, fill: need - remaining, cost, estimate: cost + remaining * good.basePrice, remaining }
}

function supplies(rt: Runtime, body: boolean) {
  const incoming: Record<string, number> = {}, pledged: Record<string, number> = {}
  const committed: Record<string, number> = {}
  const { delivery, trade } = rt.g
  if (body) add(incoming, bodyIncoming(rt))
  if (delivery?.target === 'recovery') add(incoming, delivery.cargo)
  if (trade?.leg?.phase === 'returning') add(incoming, { [trade.itemId]: tradeCargo(trade) })
  const make = rt.manufacturingView(), refine = rt.refiningView()
  add(committed, make.promised)
  add(committed, refine.promised)
  // 普通组装机已扣当批原料，只抵本批成品，不预支后续自动循环。
  for (const run of rt.state.manufacturingRuns) {
    const bp = run.active && run.blueprintId ? rt.ctx.blueprints.get(run.blueprintId) : undefined
    if (bp?.itemId && run.spentMaterials?.length) add(committed, { [bp.itemId]: bp.outputUnits ?? 1 })
  }
  // 站内制造在完工时才扣料。按引擎的逐线承诺口径留出投入，避免与工程直耗重复。
  for (const run of make.runs) {
    if (run.personIndex === undefined && run.waitingFor === undefined || run.completed) continue
    const next = !run.blocked || run.blocked === 'power' || run.target === undefined && (run.progressMs || run.remainder)
    const batches = run.batches !== undefined ? run.batches - run.batchesDone : next ? 1 : 0
    add(pledged, run.input, batches)
  }
  return { incoming, committed, pledged, stalled: [...make.runs, ...refine.runs].some(r =>
    (r.personIndex !== undefined || r.waitingFor !== undefined) && r.blocked && !['committed', 'completed'].includes(r.blocked)) }
}

export function projectMaterials(rt: Runtime, view: View, list: MaterialProject[]) {
  const { choices, valid, empty, options } = projectOptions(rt, view)
  const projects = [...new Map(list.filter(valid).map(p => [p.cellIndex ?? p.kind, p])).values()]
  const bill: Record<string, number> = {}
  let durationMs = 0
  for (const p of projects) {
    if (p.kind === 'body') {
      for (const row of view.bill) add(bill, { [row.itemId]: row.remaining })
      durationMs += PLAYER_STATION_BODY_MS
    } else if (p.kind === 'build') {
      for (const row of view.facilityBills[p.facility]) add(bill, { [row.itemId]: row.need })
      durationMs += PLAYER_FACILITIES[p.facility].durationMs
    } else {
      const option = options.find(o => o.kind === p.kind && o.cellIndex === p.cellIndex)
      if (!option?.bill || !option.spec) continue
      add(bill, option.bill)
      const speed = p.kind === 'expand' ? 1 : rt.factor(p.cellIndex, p.kind === 'install' ? 'install' : 'upgrade')
      durationMs += workRemaining({ progressMs: 0 }, option.spec.durationMs, speed)
    }
  }
  const { incoming, committed, pledged, stalled } = supplies(rt, projects.some(p => p.kind === 'body'))
  const factories = view.cells.filter(c => c.kind === 'manufacturing' && c.operational)
  const factors = factories.map(c => rt.factor(c.cellIndex, 'make'))
  const factor = factors.length ? Math.min(...factors) : stationJobFactor('manufacturing', 'make')
  const raw: Record<string, number> = {}
  const products = rt.manufacturingItems()
  let quoted = 0, estimate = 0, makeMs = 0, partial = false, unpriced = false
  const rows = Object.entries(bill).map(([id, demand]) => {
    const stock = rt.host.available(id), used = pledged[id] ?? 0
    const onWay = incoming[id] ?? 0, promised = committed[id] ?? 0
    const available = Math.max(0, stock + onWay + promised - used)
    const short = Math.max(0, demand - available)
    const quote = short ? purchaseQuote(rt, id, short) : undefined
    if (quote) {
      quoted += quote.cost
      estimate += quote.estimate
      partial ||= quote.remaining > 0
    } else if (short) unpriced = true
    const bp = short && products.find(product => product.itemId === id)
    const recipe = bp ? rt.manufacturingHost.recipe(bp.blueprintId) : undefined
    let make
    if (recipe?.output[id]) {
      const batches = Math.ceil(short / recipe.output[id])
      const ms = workRemaining({ progressMs: 0 }, recipe.cycleMs * batches, factor)
      make = { batches, ms }
      makeMs += ms
      add(raw, recipe.input, batches)
    }
    return { id, demand, stock, onWay, promised, used, short, quote, make }
  })
  const ingredients = Object.entries(raw).map(([id, need]) => {
    const stock = rt.host.available(id)
    const available = Math.max(0, stock - (bill[id] ?? 0) - (pledged[id] ?? 0))
    return { id, need, available, short: Math.max(0, need - available) }
  })
  return { choices, empty, projects, rows, durationMs, quoted, estimate, partial, unpriced, ingredients, makeMs, stalled,
    hasFactory: !!factories.length, affordable: rt.state.wallet.isk >= quoted }
}
