import type { GameState } from './state'
import { WORK_BOOSTS, type WorkBoostKey } from './workBoostModel'

const disabled = new WeakSet<GameState>()

export function workBoostRate(state: GameState, key: WorkBoostKey): number {
  const active = state.workBoost?.active
  return active?.key === key && active.remainingMs > 0 && !disabled.has(state) ? WORK_BOOSTS[key].rate : 1
}

export function setWorkBoostEnabled(state: GameState, enabled: boolean): void {
  if (enabled) disabled.delete(state)
  else disabled.add(state)
}

// 站内按段首推进，舰船和工业在 gameMs 递增后推进。整段结算完再移除该段药效。
export function finishWorkBoostStep(state: GameState, elapsedMs: number): void {
  const boost = state.workBoost
  if (!boost?.active || disabled.has(state) || !Number.isSafeInteger(elapsedMs) || elapsedMs <= 0) return
  boost.active.remainingMs -= elapsedMs
  if (boost.active.remainingMs <= 0) {
    delete boost.active
    if (!boost.renewal) delete state.workBoost
  }
}
