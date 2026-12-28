import { MAINTENANCE_ITEM, MAINTENANCE_UNITS, TRIAL_UNITS } from './associationModel'
import { residentView } from './residentOrders'
import { flightHeld } from './frontierRoutes'
import { validStationManufacturingRun } from './gameRecipes'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { industryCapacity, industryPreview, industrySlots } from './industryLines'
import { stationManufacturingRequests, stationManufacturingView, type StationManufacturingRun } from './manufacturing'
import { stationMiningBlock } from './mining'
import { stationRefiningRequests, stationRefiningView } from './refining'
import { playerStationPower } from './runtime'
import { missingPeople } from './siegeRescueModel'
import { tradeCargo, tradeNext } from './trade'
import type { PlayerStationBill } from './types'

const blueprint = 'bp-' + MAINTENANCE_ITEM
type Gap = { reason: 'power' | 'residents' | 'industry' | 'crew' | 'materials' | 'association'; cellIndex?: number }
type Readiness = { life: boolean; production: boolean; association: boolean } & Partial<Gap>

function incomingStock(rt: Runtime) {
  const { g, state } = rt
  const { delivery, trade } = g
  const delta: Record<string, number> = {}
  function add(bill: PlayerStationBill, batches = 1) {
    for (const [id, n] of Object.entries(bill)) delta[id] = (delta[id] ?? 0) + n * batches
  }
  if (delivery?.target === 'recovery' && state.fleet[delivery.shipId] && g.shipLocks[delivery.shipId] === 'population'
    && !flightHeld(g, 'delivery')) add(delivery.cargo)
  if (trade?.leg?.phase === 'returning' && !flightHeld(g, 'trade') && Number.isFinite(tradeNext(rt))
    && (trade.pickup || state.fleet[trade.shipId] && g.shipLocks[trade.shipId] === 'trade')) {
    add({ [trade.itemId]: tradeCargo(trade) })
  }
  for (const run of g.mining.runs) {
    if (run.phase === 'returning' && state.fleet[run.shipId] && g.shipLocks[run.shipId] === 'mining'
      && !stationMiningBlock(run, rt.miningHost)) add(run.cargo)
  }

  return { delta, add }
}

function powerAt(rt: Runtime, load: readonly number[]) {
  const { station } = rt.g
  return playerStationPower(station, station.projects, { ...rt.host, workingCells: () => load })
}

function supplyForecast(rt: Runtime, online: ReadonlySet<number>, working: readonly number[]) {
  const { g } = rt
  const { delta, add } = incomingStock(rt)
  const available = (id: string) => rt.host.available(id) + (delta[id] ?? 0)
  const factory = { ...rt.manufacturingHost, available: (id: string) => rt.manufacturingHost.available(id) + (delta[id] ?? 0) }
  const furnace = { ...rt.refiningHost, available }
  let load = [...working]
  if (Object.keys(delta).length) {
    const sites = new Set([...g.refining.runs, ...g.manufacturing.runs].map(run => run.cellIndex))
    load = load.filter(id => !sites.has(id))
    load.push(...stationRefiningRequests(g.refining, furnace), ...stationManufacturingRequests(g.manufacturing, factory))
    online = powerAt(rt, load).onlineCells
  }
  const checks = { powered: (cell: number) => online.has(cell), factor: undefined }
  const makeHost = { ...factory, ...checks }, refineHost = { ...furnace, ...checks }
  const make = stationManufacturingView(g.manufacturing, makeHost)
  const refine = stationRefiningView(g.refining, refineHost)
  const released = new Set<number>()
  for (const run of [...make.runs, ...refine.runs]) {
    if (!run.decision || 'blueprintId' in run && run.blueprintId === blueprint) continue
    const work = 'itemId' in run ? 'refine' : run.equipment ? 'equipment' : 'make'
    const { possible, needed } = industryPreview(work === 'refine' ? refineHost : makeHost, run.cellIndex,
      work, run, { ...run, batches: run.remainingBatches }, {})
    const batches = Math.min(run.manualHandover ? 1 : run.decision.batches, possible)
    add(run.input, -batches)
    add(run.output, batches)
    if (batches === needed || run.manualHandover && batches > 0) {
      if (run.personIndex !== undefined) released.add(run.personIndex)
      const i = load.indexOf(run.cellIndex)
      if (i >= 0) load.splice(i, 1)
    }
  }
  return { available, load, released, runs: make.runs }
}

function staffed(rt: Runtime, released: ReadonlySet<number>, run?: StationManufacturingRun) {
  const { g, manufacturingHost: host } = rt
  if (run?.personIndex !== undefined) {
    return host.personAvailable(run.personIndex) && !g.manufacturing.runs.some(other =>
      other.personIndex === run.personIndex && (other.cellIndex !== run.cellIndex || (other.slot ?? 0) !== (run.slot ?? 0)))
  }
  const plan = run && g.population.handovers?.find(p =>
    p.work === 'manufacturing' && p.cellIndex === run.cellIndex && p.slot === (run.slot ?? 0))
  if (plan) return rt.personFree(plan.personIndex, 'jobs') || plan.stage === 'away' && released.has(plan.personIndex)
  const original = run?.waitingFor
  return host.residents().some(person => {
    const substitute = original !== undefined && original !== person
    return (!substitute || run?.shortage === 'handoff') && rt.personFree(person, 'workshop')
      && host.automaticWorker?.(person, substitute) !== false
  })
}

function productionGap(rt: Runtime, online: ReadonlySet<number>, working: readonly number[]): Gap | undefined {
  const { g, manufacturingHost: host } = rt
  const cells = g.station.cells.filter(c => c.kind === 'manufacturing')
  if (!cells.length) return { reason: 'industry' }
  let gap: Gap = { reason: 'industry', cellIndex: cells[0].cellIndex }
  if (g.frontier.disruption?.service === 'industry' || rt.host.unlocked?.('manufacturing') === false) return gap
  const recipe = host.recipe(blueprint)
  if (!recipe) return gap
  const automatic = [...working]
  for (const lane of g.workshop?.lanes ?? []) if (lane.seat) {
    const index = automatic.lastIndexOf(lane.seat.cellIndex)
    if (index >= 0) automatic.splice(index, 1)
  }
  const { available, load, released, runs } = supplyForecast(rt, online, automatic)
  const jobs = g.orders?.list.length ? residentView(rt) : []
  const reserved: Record<string, number> = {}, committed: Record<string, number> = {}
  for (const { order, offer, spec } of jobs) {
    for (const [id, n] of Object.entries(order.reserve ?? {})) reserved[id] = Math.max(reserved[id] ?? 0, n)
    if (order.recipe === blueprint) continue
    for (const [id, n] of Object.entries(spec.input)) committed[id] = (committed[id] ?? 0) + n * offer.count
  }
  for (const { cellIndex, enabled } of cells) {
    if (!enabled || !host.facilityAvailable(cellIndex)) continue
    for (let slot = 0; slot < industrySlots(host, cellIndex); slot++) {
      if (host.damageHeld?.(cellIndex, slot)) continue
      const run = runs.find(r => r.cellIndex === cellIndex && r.slot === slot)
      const order = run && (run.personIndex !== undefined || run.waitingFor !== undefined || run.manualHandover)
        ? run : undefined
      if (order && (order.paused || order.blocked === 'committed' || order.blueprintId !== blueprint
        || !validStationManufacturingRun(rt.state, rt.ctx, order))) continue
      if (!staffed(rt, released, order)) {
        if (gap.reason === 'industry') gap = { reason: 'crew', cellIndex }
        continue
      }
      const requested = order?.personIndex !== undefined && (!order.blocked || order.blocked === 'power')
      const powered = powerAt(rt, requested ? load : [...load, cellIndex])
      if (!powered.onlineCells.has(cellIndex)) {
        if (gap.reason !== 'materials') gap = { reason: 'power', cellIndex }
        continue
      }
      if (run?.blueprintId === blueprint && run.completed && run.target !== undefined
        && rt.host.available(MAINTENANCE_ITEM) >= run.target) return
      if (!order && jobs.some(({ order: o, stock }) => !o.paused && o.recipe === blueprint && o.maintain
        && o.target !== undefined && stock >= o.target)) return
      const keep = { ...reserved }
      for (const [id, n] of Object.entries(order?.reserve ?? {})) keep[id] = Math.max(keep[id] ?? 0, n)
      if (industryCapacity(order?.input ?? recipe.input, id => available(id) - (committed[id] ?? 0), keep)) return
      gap = { reason: 'materials', cellIndex }
    }
  }
  return gap
}

export function supplyReadiness(rt: Runtime): Readiness {
  const { g, host } = rt
  const { station, population, association: a } = g
  const association = a?.partner === true && a.escorted && a.delivered === TRIAL_UNITS && a.maintenance === MAINTENANCE_UNITS
  const working = host.workingCells?.() ?? []
  const power = powerAt(rt, working)
  const failed = { life: false, production: false, association }
  if (!g.active || !power.receptionReady) {
    const kind = !power.supply ? 'power' : !power.populationCapacity ? 'life-support' : 'service'
    const cell = station.cells.find(c => c.kind === kind)
    return { ...failed, reason: 'power', ...(cell && { cellIndex: cell.cellIndex }) }
  }
  if (!population.people.some(p => p.status === 'resident') || missingPeople(g).length
    || population.people.filter(p => p.status !== 'dormant').length > power.populationCapacity) {
    return { ...failed, reason: 'residents' }
  }
  const gap = productionGap(rt, power.onlineCells, working)
  if (gap) return { life: true, production: false, association, ...gap }
  return { life: true, production: true, association, ...(!association && { reason: 'association' as const }) }
}
