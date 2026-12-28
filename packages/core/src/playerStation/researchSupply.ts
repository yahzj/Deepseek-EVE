import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { residentSupplyLedger } from './residentOrders'
import { residentRecipe } from './residentOrdersRecipe'
import { addBill, type Amounts } from './residentOrdersStock'
import {
  RESEARCH_PARTS, researchCoverage, researchStock, setSupply, type RefiningPermit,
} from './residentOrdersSupply'

export const RESEARCH_SUPPLY_WINDOW_MS = 2 * 60 * 60_000

export function researchFreeStock(rt: Runtime, itemId: string, reserve?: number): number
export function researchFreeStock(rt: Runtime): Amounts
export function researchFreeStock(rt: Runtime, itemId?: string, reserve?: number) {
  const stock = researchStock(rt, residentSupplyLedger(rt), reserve === undefined ? rt.g.orders?.supply?.reserve : undefined)
  if (itemId !== undefined) return stock.free(itemId, reserve)
  return Object.fromEntries(RESEARCH_PARTS.map(id => [id, stock.free(id)]))
}

export function researchSupplyPlan(rt: Runtime, demand: Readonly<Amounts>, reserve: Readonly<Amounts> = {}) {
  const stock = researchStock(rt, residentSupplyLedger(rt), reserve)
  return researchCoverage(stock, demand)
}

export function researchSupplyInputs(rt: Runtime, demand: Readonly<Amounts>, reserve: Readonly<Amounts>) {
  const stock = researchStock(rt, residentSupplyLedger(rt), reserve)
  const plan = researchCoverage(stock, demand)
  const totals: Amounts = {}
  const recipes = plan.filter(row => row.short > 0).map(row => {
    const recipe = residentRecipe(rt, 'manufacturing', 'bp-' + row.id)
    const batch = recipe?.output[row.id]
    if (recipe && batch) addBill(totals, recipe.input, Math.ceil(row.short / batch))
    return { ...row, inputs: recipe && batch ? Object.keys(recipe.input) : [] }
  })
  const materials = Object.entries(totals).map(([id, target]) => {
    const { free, onWay, planned } = stock.forecast(id)
    const parts = recipes.filter(row => row.inputs.includes(id)).map(row => row.id)
    return { id, parts, free, target, onWay, planned, short: Math.max(0, target - free - onWay - planned) }
  })
  return { plan, recipes, materials }
}

export function refreshResearchSupply(rt: Runtime, demand: Readonly<Amounts>, allowRefine: RefiningPermit = false,
  reserve: Readonly<Amounts> = {}): void {
  setSupply(rt.g, { demand, refine: allowRefine, reserve })
}

export function prepareResearchSupply(rt: Runtime, demand: Readonly<Amounts>, allowRefine: RefiningPermit = false,
  reserve: Readonly<Amounts> = {}): void {
  const once: Amounts = {}
  for (const { id, target, free } of researchSupplyPlan(rt, demand, reserve)) {
    if (target > free) once[id] = target - free
  }
  setSupply(rt.g, { demand, refine: allowRefine, reserve, once })
}

export function releaseResearchSupply(rt: Runtime): void {
  setSupply(rt.g, undefined)
}
