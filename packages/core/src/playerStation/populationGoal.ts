import type { PlayerStationPopulation, PopulationHost, ReceptionOptions } from './populationTypes'
import { industryStockFloor, type IndustryStockHold } from './industryLines'
import { STATION_INDEPENDENCE_PROSPERITY } from './prosperity'
import type { PlayerStationBill } from './types'

export const POPULATION_REVIVAL_BILL: PlayerStationBill = { 'repairkit-civ': 4, 'part-coolant': 20, 'part-circuit': 10 }

export function validReceptionOptions(goal: unknown, reserve: unknown, size: number) {
  if (goal !== undefined && goal !== 'prosperity'
    && !(typeof goal === 'number' && Number.isSafeInteger(goal) && goal > 0 && goal <= size)) return false
  return reserve === undefined || !!reserve && typeof reserve === 'object' && !Array.isArray(reserve)
    && Object.entries(reserve).every(([key, n]) => Object.hasOwn(POPULATION_REVIVAL_BILL, key) && Number.isSafeInteger(n) && n >= 0)
}

export function prosperityGoal(host: PopulationHost) {
  const score = host.prosperity?.()
  if (!score) return
  const base = score.buildings + score.stationLevel
  const threshold = STATION_INDEPENDENCE_PROSPERITY
  return { threshold, base, total: score.total, target: Math.max(0, threshold - base) }
}

export function receptionQuantity(plan: ReceptionOptions, host: PopulationHost, residents: number, fallback: number) {
  if (plan.goal === undefined) return fallback
  const target = plan.goal === 'prosperity' ? prosperityGoal(host)?.target : plan.goal
  return target === undefined ? 0 : Math.max(0, target - residents)
}

function protectedReception(plan?: ReceptionOptions) {
  return plan?.goal !== undefined || Object.values(plan?.reserve ?? {}).some(n => n > 0)
}

function receptionHolds(host: PopulationHost, plan: PlayerStationPopulation['plan'], preview = false) {
  return (plan ? !plan.stopped && protectedReception(plan) : preview) ? host.stockHolds?.() : undefined
}

export function receptionFloor(host: PopulationHost, plan: PlayerStationPopulation['plan'], id: string, reserve: number) {
  const holds = receptionHolds(host, plan)
  return industryStockFloor(holds?.(id), Math.max(reserve, plan?.stopped ? 0 : plan?.reserve?.[id] ?? 0))
}

export function sourceTransit(host: PopulationHost, id: string) {
  const game = host.game?.()
  const delivery = game?.delivery, trade = game?.trade
  return (delivery?.target === 'source' ? delivery.cargo[id] ?? 0 : 0)
    + (trade?.kind === 'transfer' && trade.itemId === id && trade.leg?.phase === 'outbound' ? trade.leg.units : 0)
}

export function receptionMaterials(state: PlayerStationPopulation, host: PopulationHost, preview = false) {
  const holds = receptionHolds(host, state.plan, preview)
  const rows = Object.entries(POPULATION_REVIVAL_BILL).map(([itemId, need]) => ({
    itemId, need, available: host.available(itemId), sourceAvailable: state.sourceMaterials[itemId] ?? 0,
    floor: 0, inTransit: sourceTransit(host, itemId) + (state.trip?.cargo[itemId] ?? 0), hold: holds?.(itemId),
  }))
  return state.plan && !state.plan.stopped ? receptionPreview(rows, state.plan) : rows
}

export function receptionPreview<T extends { itemId: string; floor: number; hold?: IndustryStockHold }>(rows: T[], draft: ReceptionOptions) {
  if (!protectedReception(draft)) return rows
  return rows.map(row => ({ ...row, floor: industryStockFloor(row.hold, draft.reserve?.[row.itemId]) }))
}

export function receptionSupply(rows: ReturnType<typeof receptionMaterials>, dormant: number) {
  let local = dormant, total = dormant
  for (const row of rows) {
    const stock = Math.max(0, row.available - row.floor)
    const available = Math.min(stock, Math.max(0, row.need * dormant - row.sourceAvailable - row.inTransit))
    local = Math.min(local, Math.floor(row.sourceAvailable / row.need))
    total = Math.min(total, Math.floor((row.sourceAvailable + available) / row.need))
  }
  return { local, total }
}

export function sourceDeliveryRows(state: PlayerStationPopulation, host: PopulationHost) {
  const dormant = state.people.filter(person => person.status === 'dormant').length
  return receptionMaterials(state, host).map(({ itemId, need, sourceAvailable, inTransit, available, floor }) => {
    const missing = dormant * need - sourceAvailable - inTransit
    return { itemId, remaining: Math.max(0, Math.min(missing, available - floor)) }
  })
}
