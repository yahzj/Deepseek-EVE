import { createInitialState, type GameState } from '../state'
import type { SimContext, ShipBlueprintDef } from '../types'
import { canStartBlueprint, recipeCapability } from '../industry/manufacturing/blueprints'
import { startManufacturing } from '../industry/manufacturing/start'
import { calcBuildDurationMs } from '../industry/manufacturing/duration'
import { matNeedCount, materialGroupIdsOf } from '../industry/manufacturing/materials'
import { cargoCapacityM3Of, cargoHoldForbidden, cargoUnitM3, countWare, freeCargoM3Of, itemReleased } from '../inventory'
import { repairCostIsk } from '../shipyard'
import type { ShipOrder } from './dockModel'
import type { PlayerStationGameRuntime } from './gameRuntime'

export const HULL_MS = 10 * 60_000
export const RESTOCK_MS = 5 * 60_000

export function dockBlueprint(ctx: SimContext, id: string) {
  const bp = ctx.shipBlueprints.get(id)
  return bp && !bp.unreleased && ctx.ships.has(bp.shipId) && !ctx.blueprints.has(id) ? bp : undefined
}

export function dockBill(state: GameState, bp: ShipBlueprintDef) {
  return bp.materials.map(m => {
    const need = matNeedCount(state, m.count, bp.id)
    const have = materialGroupIdsOf(m.itemId).reduce((total, id) => total + countWare(state, id), 0)
    return { itemId: m.itemId, need, have, missing: Math.max(0, need - have) }
  })
}

export function shipOffer(runtime: PlayerStationGameRuntime, bp: ShipBlueprintDef) {
  const { state, ctx } = runtime
  const def = ctx.ships.get(bp.shipId)!
  const permit = canStartBlueprint(state, ctx, bp.id)
  const materials = dockBill(state, bp)
  return { id: bp.id, name: def.name, defId: def.id, tier: def.tier, heavy: def.tier >= 4,
    permit, book: recipeCapability(state, bp.id, !!bp.singleUse).consumeBook, materials,
    blocked: !permit ? 'license' : materials.some(row => row.missing) ? 'materials' : undefined }
}

// 原工业在基础建造时间后应用自动化折扣。仅报价和验档使用，实际扣料与工时以开线记录为准。
export function shipDuration(state: GameState, ctx: SimContext, bp: ShipBlueprintDef) {
  const duration = calcBuildDurationMs(state.debugQuick ? { ...state, debugQuick: false } : state, ctx, bp)
  const level = Math.min(5, state.skills.trained['industrial-automation'] ?? 0)
  return Math.max(1, Math.round(duration * (1 - .05 * level)))
}

// 只借原工业开线结算。主控活动、库存与已学许可均不在预演中改写。
export function stageShip(state: GameState, ctx: SimContext, bp: ShipBlueprintDef) {
  const sim = createInitialState({ nowWallMs: 0, seed: 1 })
  sim.skills = state.skills
  sim.research = state.research
  sim.learnedRecipes = [...state.learnedRecipes]
  sim.blueprintStock = { ...state.blueprintStock }
  sim.spentOneTimeRecipes = [...state.spentOneTimeRecipes ?? []]
  sim.warehouse.items = { ...state.warehouse.items }
  sim.debugQuick = false
  if (!startManufacturing(sim, bp.id, 'pilot', ctx).ok) return
  const run = sim.manufacturingRuns[0]
  if (!run?.spentMaterials?.length) return
  return { sim, durationMs: run.durationMs, materials: run.spentMaterials, bookSpent: !!run.bookSpent }
}

export function validShipOrder(runtime: PlayerStationGameRuntime, run: ShipOrder) {
  const { state, ctx } = runtime
  const bp = dockBlueprint(ctx, run.blueprintId)
  if (!bp || bp.shipId !== run.defId || run.heavy !== (ctx.ships.get(bp.shipId)!.tier >= 4)
    || run.durationMs < shipDuration(state, ctx, bp) || run.durationMs > bp.buildSeconds * 1000
    || (run.bookSpent ? !bp.singleUse : !state.learnedRecipes.includes(bp.id))) return false
  const counts = new Map<string, number>()
  for (const { itemId, count } of run.materials) {
    if (!ctx.items.has(itemId)) return false
    const group = materialGroupIdsOf(itemId)[0]
    counts.set(group, (counts.get(group) ?? 0) + count)
  }
  for (const { itemId, count } of bp.materials) {
    const group = materialGroupIdsOf(itemId)[0], spent = counts.get(group)
    if (!spent || spent > Math.ceil(count) || spent < matNeedCount(state, count, bp.id)) return false
    counts.delete(group)
  }
  return counts.size === 0
}

export function dockSupply(ctx: SimContext, id: string) {
  const item = ctx.items.get(id)
  return item && itemReleased(item) && !cargoHoldForbidden(ctx, id)
    && (item.kind === 'ammo' || item.kind === 'kit' || item.kind === 'drone') ? item : undefined
}

// 空余体积来自两个大数相减。仅容忍舱容量级的浮点尾差，预留、验档和交付共用整件上限。
export function dockRoom(state: GameState, ctx: SimContext, shipId: string, itemId: string) {
  const unit = cargoUnitM3(state, ctx.items.get(itemId))
  if (!(unit > 0)) return 0
  const tolerance = 8 * Number.EPSILON * Math.max(1, cargoCapacityM3Of(state, ctx, shipId))
  return Math.max(0, Math.floor((freeCargoM3Of(state, ctx, shipId) + tolerance) / unit))
}

export function dockLoad(runtime: PlayerStationGameRuntime, shipId: string, itemId: string, target: number, limit: number) {
  const { state, ctx } = runtime
  const item = dockSupply(ctx, itemId), ship = state.fleet[shipId]
  if (!item || !ship || !Number.isSafeInteger(target) || target < 1 || !Number.isSafeInteger(limit) || limit < 1) return
  const unit = cargoUnitM3(state, item)
  if (unit <= 0) return
  const aboard = ship.cargo[itemId] ?? 0, stock = countWare(state, itemId)
  const room = dockRoom(state, ctx, shipId, itemId)
  const count = Math.max(0, Math.min(stock, room, target - aboard, limit))
  const blocked = aboard >= target ? 'completed' : !room ? 'capacity' : !stock ? 'materials' : undefined
  return { aboard, stock, room, count, blocked }
}

export function hullOffer(runtime: PlayerStationGameRuntime, id: string) {
  const { state, ctx } = runtime, ship = state.fleet[id]
  const cost = repairCostIsk(state, id, ctx)
  return { cost, armor: ship.armorPct ?? 1, hull: ship.durability,
    blocked: cost <= 0 || ship.durability >= 1 && (ship.armorPct ?? 1) >= 1 ? 'completed' : state.wallet.isk < cost ? 'funds' : undefined }
}
