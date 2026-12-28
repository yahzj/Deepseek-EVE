import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { CONTRACT_ITEMS, CONTRACT_MINERALS, type ContractBatch, type StationContract } from './contractModel'
import { integer } from './securityModel'
import { residentRecipe, residentRecipes } from './residentOrdersRecipe'
import { workshopReserve } from './workshopReserve'

export function contractKit(rt: Runtime, units: number) {
  const input: Record<string, number> = {}
  const recipes = residentRecipes(rt)
  let cycleMs = 0
  for (const [id, amount] of Object.entries(CONTRACT_ITEMS)) {
    const recipe = residentRecipe(rt, 'manufacturing', 'bp-' + id, recipes)
    if (!recipe) return
    const copies = amount / recipe.output[id]
    if (!integer(copies) || !copies) return
    cycleMs += copies * recipe.cycleMs
    for (const [item, n] of Object.entries(recipe.input)) {
      input[item] = (input[item] ?? 0) + n * copies * units
    }
  }
  if (!integer(cycleMs) || !cycleMs || Object.keys(input).length !== CONTRACT_MINERALS.length ||
    CONTRACT_MINERALS.some(id => !integer(input[id]) || !input[id])) return
  return { cycleMs, input }
}

export function contractKeep(rt: Runtime, id: string, reserve: number) {
  return workshopReserve(rt, id, reserve)
}

export function prepareContractBatch(rt: Runtime, c: StationContract, units: number): ContractBatch {
  const batch: ContractBatch = { inspect: 0, parts: 0, assemble: 0 }
  if (c.self) {
    const kit = contractKit(rt, units)
    if (kit && CONTRACT_MINERALS.every(id =>
      rt.host.available(id) - contractKeep(rt, id, c.reserve[id] ?? 0) >= kit.input[id])
      && rt.host.take(kit.input)) batch.kit = kit
  }
  return batch
}
