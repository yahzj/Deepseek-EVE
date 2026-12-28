import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { residentCommitments, residentRecipe } from './residentOrders'
import { addBill, residentStock, type Amounts } from './residentOrdersStock'
import { supplyTask } from './residentOrdersSupply'
import { protectedStock } from './associationLogistics'
import { industryStockFloor, type IndustryStockHold } from './industryLines'

export function workshopReserve(rt: Runtime, id: string, reserve = 0) {
  return industryStockFloor(workshopHolds(rt)(id), reserve)
}

export function workshopHolds(rt: Runtime, purpose: 'production' | 'reception' = 'production') {
  const balance = residentStock(rt, purpose)
  const { floor, committed } = residentCommitments(rt, balance)
  const supply = rt.g.orders?.supply
  const working: Amounts = {}
  if (supply) for (const lane of rt.g.workshop?.lanes ?? []) {
    const job = supplyTask(supply, lane.key)
    const spec = job && residentRecipe(rt, job.refine ? 'refining' : 'manufacturing', job.recipe)
    if (spec) addBill(working, spec.input)
  }
  return (id: string): IndustryStockHold => ({
    minimum: Math.max(protectedStock(rt, id, 0), balance.keep[id] ?? 0, floor[id] ?? 0, supply?.reserve[id] ?? 0),
    committed: (balance.pledged[id] ?? 0) + (committed[id] ?? 0) + (working[id] ?? 0),
  })
}
