import { consumableStockOf } from './consumables'
import type { CommandResult } from './engine'
import { removeItem, removeWare } from './inventory'
import { addLog, type GameState } from './state'
import type { SimContext } from './types'
import { setWorkBoostEnabled } from './workBoost'
import { workBoostWait } from './workBoostActivity'
import {
  WORK_BOOSTS, WORK_BOOST_MS, validWorkBoostLimits, workBoostKey,
  type WorkBoostAction, type WorkBoostKey,
} from './workBoostModel'

export { finishWorkBoostStep } from './workBoost'
export type { WorkBoostAction, WorkBoostKey } from './workBoostModel'

type Tally = Partial<Record<WorkBoostKey, number>>
const offline = new WeakMap<GameState, Tally>()

export function beginWorkBoostTally(state: GameState): Tally {
  const counts: Tally = {}
  offline.set(state, counts)
  return counts
}

function logDoses(state: GameState, ctx: SimContext, key: WorkBoostKey, count: number, auto: boolean) {
  const itemId = WORK_BOOSTS[key].itemId
  const name = ctx.items.get(itemId)?.name ?? itemId
  addLog(state, 'industry', `${name} ×${count}`, auto ? 'ui.workBoost.020' : 'ui.workBoost.021', { p1: name, p2: count })
}

export function endWorkBoostTally(state: GameState, ctx: SimContext): void {
  const tally = offline.get(state)
  offline.delete(state)
  if (tally) for (const key of Object.keys(tally) as WorkBoostKey[]) logDoses(state, ctx, key, tally[key]!, true)
}

function consume(state: GameState, ctx: SimContext, key: WorkBoostKey, auto: boolean): CommandResult {
  const current = state.workBoost?.active
  if (current && current.key !== key) return { ok: false, errorId: 'ui.workBoost.017' }
  const remainingMs = (current?.remainingMs ?? 0) + WORK_BOOST_MS
  if (!Number.isSafeInteger(remainingMs)) return { ok: false, errorId: 'ui.workBoost.018' }
  const itemId = WORK_BOOSTS[key].itemId
  const renewal = state.workBoost?.renewal
  const reserve = renewal?.key === key ? renewal.reserve : 0
  if (consumableStockOf(state, itemId) <= reserve || !(removeItem(state, itemId, 1) || removeWare(state, itemId, 1))) {
    return { ok: false, errorId: 'ui.workBoost.019' }
  }
  const boost = (state.workBoost ??= {})
  boost.active = { key, remainingMs }
  if (auto && renewal && --renewal.left === 0) delete boost.renewal
  const tally = auto && offline.get(state)
  if (tally) tally[key] = (tally[key] ?? 0) + 1
  else logDoses(state, ctx, key, 1, auto)
  return { ok: true }
}

export function workBoostCommand(state: GameState, ctx: SimContext, action: WorkBoostAction): CommandResult {
  if (!ctx.stationPreview) return { ok: false, errorId: 'ui.workBoost.016' }
  setWorkBoostEnabled(state, true)
  if (action?.kind === 'cancel') {
    if (state.workBoost) {
      delete state.workBoost.renewal
      if (!state.workBoost.active) delete state.workBoost
    }
    return { ok: true }
  }
  if (!workBoostKey(action?.key)) return { ok: false, errorId: 'ui.workBoost.018' }
  if (action.kind === 'use') return consume(state, ctx, action.key, false)
  if (action.kind !== 'authorize' || !validWorkBoostLimits(action.limit, action.reserve)) {
    return { ok: false, errorId: 'ui.workBoost.018' }
  }
  const boost = (state.workBoost ??= {})
  boost.renewal = { key: action.key, left: action.limit, reserve: action.reserve }
  return { ok: true }
}

export function workBoostView(state: GameState, ctx: SimContext, key: WorkBoostKey) {
  const { active, renewal } = state.workBoost ?? {}
  const stock = consumableStockOf(state, WORK_BOOSTS[key].itemId)
  const reserve = renewal?.key === key ? renewal.reserve : 0
  const available = Math.max(0, stock - reserve)
  const slots = Math.ceil(Math.max(0, 24 * 3_600_000 - (active?.remainingMs ?? 0)) / WORK_BOOST_MS)
  return {
    active, renewal, stock, available,
    canUse: !!ctx.stationPreview && available > 0 && (!active || active.key === key),
    get working() { return !!ctx.stationPreview && workBoostWait(state, ctx, key) === 0 },
    dailyLimit: renewal?.key === key ? Math.min(slots, renewal.left) : 0,
  }
}

export function prepareWorkBoostStep(state: GameState, ctx: SimContext, freezeBattle = false): number {
  const boost = state.workBoost
  if (!boost) return Infinity
  setWorkBoostEnabled(state, !!ctx.stationPreview)
  if (!ctx.stationPreview) return Infinity
  if (boost.active) return boost.active.remainingMs
  const plan = boost.renewal
  if (!plan) return Infinity
  const id = WORK_BOOSTS[plan.key].itemId
  if (consumableStockOf(state, id) <= plan.reserve) {
    let delivery = Infinity
    for (const run of state.labRuns ?? []) {
      if (run.active && run.recipeId === id) delivery = Math.min(delivery, Math.max(1, run.finishAtGameMs - state.gameMs))
    }
    return delivery
  }
  const wait = workBoostWait(state, ctx, plan.key, freezeBattle, true)
  if (wait > 0) return wait
  return consume(state, ctx, plan.key, true).ok ? WORK_BOOST_MS : Infinity
}
