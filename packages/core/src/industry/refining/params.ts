import { ceilFinalQuantity } from '../../quantity'
import { matterTechVoidRefineCut, matterTechVoidYield } from '../../matterTech'
import { WORMHOLE_ORE_ITEM_ID } from '../../wormhole'
import { aiEfficiency } from '../../ai/cores'
import { workRate } from '../../workRate'
import type { GameState } from '../../state'
import type { AiCoreType, ItemDef, SimContext } from '../../types'
import { countItem, countWare } from '../../inventory'
import { stationActivityStartState } from '../../location'
import { shipActuallyDocked } from '../../shipActionPolicy'
import { RECYCLE_BATCH_M3, RECYCLE_CYCLE_MS, isRareWreck, RARE_WRECK_VOLUME_M3 } from '../../salvage'

export function refineRate(state: GameState, ctx: SimContext): number {
  const bal = ctx.balance.refining
  const level1 = state.skills.trained[bal.rateSkillId] ?? 0
  const level2 = state.skills.trained[bal.secondRateSkillId] ?? 0
  const smeltUpLv = Math.min(5, state.skills.trained['smelting-mastery'] ?? 0)
  const rate = bal.baseRate + bal.ratePerLevel * level1 + bal.secondRatePerLevel * level2 + 0.01 * smeltUpLv
  return Math.max(0, rate)
}

export const REFINE_SKILL_MAX_LEVEL = 5

export function refineRateMax(ctx: SimContext): number {
  const bal = ctx.balance.refining
  const perLevel = bal.ratePerLevel + bal.secondRatePerLevel + 0.01
  return Math.max(0, bal.baseRate + perLevel * REFINE_SKILL_MAX_LEVEL)
}

export interface RefineOutputRow {
  mineralId: string
  units: number
}

export function refineBatchOutputOf(
  state: GameState,
  ctx: SimContext,
  def: ItemDef,
  perBatchUnits: number,
): RefineOutputRow[] {
  const rate = refineRate(state, ctx)
  const out: RefineOutputRow[] = []
  for (const row of def.refine ?? []) {
    const mineral = ctx.items.get(row.mineralId)
    if (!mineral || mineral.kind !== 'mineral') continue
    const rowMul = row.mineralId === 'min-voidcrystal' ? 1 + matterTechVoidYield(state, ctx) : 1
    const units = ceilFinalQuantity(perBatchUnits * row.perOre * rate * rowMul)
    if (units > 0) out.push({ mineralId: row.mineralId, units })
  }
  return out
}

export function oreAvailable(state: GameState, oreId: string): number {
  return countItem(state, oreId) + countWare(state, oreId)
}

export function industryAvailable(state: GameState, ctx: SimContext, itemId: string, worker?: 'pilot'): number {
  const readable = worker === 'pilot' ? stationActivityStartState(state, 'refine', ctx) : state
  return countWare(state, itemId) + (shipActuallyDocked(readable, ctx) ? countItem(state, itemId) : 0)
}

const FALLBACK_BATCH_UNITS = 10

const FALLBACK_CYCLE_MS = 6_000

type Worker = 'pilot' | AiCoreType

export function refineBaseParamsOf(def: ItemDef, preview?: { state: GameState; ctx: SimContext; worker: Worker }): { batchUnits: number; cycleMs: number } {
  if (preview) {
    const { state, ctx, worker } = preview
    if (def.kind === 'wreck') return {
      batchUnits: recycleBatchM3Of(def.id),
      cycleMs: recycleWorkMs(state, ctx, worker) / workRate(state, 'salvage'),
    }
    if (def.kind === 'container') return { batchUnits: 1, cycleMs: UNBOX_CYCLE_MS }
    const base = refineWorkOf(state, ctx, def, worker)
    return { batchUnits: base.batchUnits, cycleMs: base.cycleMs / workRate(state, 'refine') }
  }
  return rawRefineParams(def)
}

function rawRefineParams(def: ItemDef) {
  const batchUnits =
    def.refineBatchUnits !== undefined && def.refineBatchUnits > 0 ? ceilFinalQuantity(def.refineBatchUnits) : FALLBACK_BATCH_UNITS
  const cycleMs =
    def.refineCycleMs !== undefined && def.refineCycleMs > 0 ? Math.floor(def.refineCycleMs) : FALLBACK_CYCLE_MS
  return { batchUnits, cycleMs }
}

export function recycleBatchM3Of(wreckItemId: string): number {
  return isRareWreck(wreckItemId) ? RARE_UNIT_M3 : RECYCLE_BATCH_M3
}

export const RARE_UNIT_M3 = RARE_WRECK_VOLUME_M3

export const UNBOX_CYCLE_MS = 90_000

export function recycleWorkMs(state: GameState, ctx: SimContext, worker: Worker): number {
  const eff = worker === 'pilot' ? 1 : aiEfficiency(state, ctx, worker)
  let cycleEff = Math.max(1, Math.round(RECYCLE_CYCLE_MS / eff))
  const recLv = Math.min(5, state.skills.trained['salvage-recycling'] ?? 0)
  if (recLv > 0) cycleEff = Math.max(1, Math.round(cycleEff * Math.max(0, 1 - 0.04 * recLv)))
  const recUpLv = Math.min(5, state.skills.trained['salvage-recycling-integration'] ?? 0)
  if (recUpLv > 0) cycleEff = Math.max(1, Math.round(cycleEff * Math.max(0, 1 - 0.015 * recUpLv)))
  if (state.debugQuick) cycleEff = 1000
  return cycleEff
}

export function refineWorkOf(state: GameState, ctx: SimContext, def: ItemDef, worker: Worker) {
  const { batchUnits, cycleMs } = rawRefineParams(def)
  const eff = worker === 'pilot' ? 1 : aiEfficiency(state, ctx, worker)
  let cycleEff = Math.max(1, Math.round(cycleMs / eff))
  let batchEff = batchUnits
  const smeltLv = Math.min(5, state.skills.trained['core-smelting'] ?? 0)
  if (smeltLv > 0) cycleEff = Math.max(1, Math.round(cycleEff * (1 - 0.04 * smeltLv)))
  const pressLv = Math.min(5, state.skills.trained['furnace-pressure'] ?? 0)
  if (pressLv > 0) cycleEff = Math.max(1, Math.round(cycleEff * (1 - 0.04 * pressLv)))
  const fineLv = Math.min(5, state.skills.trained['furnace-precision'] ?? 0)
  if (fineLv > 0) cycleEff = Math.max(1, Math.round(cycleEff * Math.max(0, 1 - 0.03 * fineLv)))
  const fineUpLv = Math.min(5, state.skills.trained['furnace-thermal-control'] ?? 0)
  if (fineUpLv > 0) cycleEff = Math.max(1, Math.round(cycleEff * Math.max(0, 1 - 0.015 * fineUpLv)))
  const expLv = Math.min(5, state.skills.trained['furnace-expansion'] ?? 0)
  const expMul = 1 + 0.06 * expLv
  const expUpLv = Math.min(5, state.skills.trained['furnace-amplification'] ?? 0)
  const expUpMul = 1 + 0.04 * expUpLv
  const expReLv = Math.min(5, state.skills.trained['furnace-reconfiguration'] ?? 0)
  const expReMul = 1 + 0.02 * expReLv
  if (expLv > 0 || expUpLv > 0 || expReLv > 0) {
    batchEff = Math.max(1, ceilFinalQuantity(batchUnits * expMul * expUpMul * expReMul))
  }
  const autoLv = Math.min(5, state.skills.trained['industrial-automation'] ?? 0)
  if (autoLv > 0) cycleEff = Math.max(1, Math.round(cycleEff * Math.max(0, 1 - 0.05 * autoLv)))
  if (def.id === WORMHOLE_ORE_ITEM_ID) {
    const voidCut = matterTechVoidRefineCut(state, ctx)
    if (voidCut > 0) cycleEff = Math.max(1, Math.round(cycleEff * Math.max(0, 1 - voidCut)))
  }
  if (state.debugQuick) cycleEff = 1000
  return { batchUnits: batchEff, cycleMs: cycleEff }
}
