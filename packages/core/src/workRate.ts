import type { GameState, ManufacturingRunState, RefineRunState } from './state'
import { masteryRate } from './playerStation/masteryRate'
import { workBoostRate } from './workBoost'

type WorkKind = 'mining' | 'salvage' | 'make' | 'refine'

export function workRate(state: GameState, key: WorkKind | 'cargo'): number {
  const mastery = masteryRate(state, key)
  if (key === 'cargo') return mastery
  return mastery * workBoostRate(state, key === 'make' || key === 'refine' ? 'industry' : key)
}

// 存档用整数毫秒。两端取整后相减，同一倍率的连续分段不会逐帧丢失小数。
function workBetween(start: number, elapsed: number, rate: number): number {
  return rate === 1 ? elapsed : Math.floor((start + elapsed) * rate) - Math.floor(start * rate)
}

function timeForWork(start: number, work: number, rate: number): number {
  if (work <= 0) return 0
  if (rate === 1) return work
  const duration = Math.ceil((Math.floor(start * rate) + work) / rate) - start
  if (workBetween(start, duration, rate) < work) return duration + 1
  return workBetween(start, duration - 1, rate) >= work ? duration - 1 : duration
}

export function workStep(now: number, remaining: number, need: number, rate: number) {
  const start = now - remaining
  const take = Math.min(remaining, timeForWork(start, need, rate))
  return { take, work: workBetween(start, take, rate) }
}

export function workDurationMs(state: GameState, key: WorkKind, work: number): number {
  const rate = workRate(state, key)
  const eta = timeForWork(state.gameMs, work, rate)
  const left = state.workBoost?.active?.remainingMs
  if (!left || eta <= left) return eta
  const permanent = masteryRate(state, key)
  if (permanent === rate) return eta
  return left + timeForWork(state.gameMs + left, work - workBetween(state.gameMs, left, rate), permanent)
}

export function manufacturingRemainingMs(state: GameState, run: ManufacturingRunState): number {
  return workDurationMs(state, 'make', run.finishAtGameMs - state.gameMs)
}

export function furnaceWorkKind(recipe: RefineRunState['recipe']) {
  return recipe === 'unbox' ? null : recipe === 'recycle' ? 'salvage' : 'refine'
}

// 在每段游戏时钟递增前只抵扣额外工时。原循环仍用整批基础工时扣料、交付和续单。
export function advanceIndustryWork(state: GameState, deltaMs: number): void {
  if (deltaMs <= 0) return
  const extra = (key: WorkKind) => workBetween(state.gameMs, deltaMs, workRate(state, key)) - deltaMs
  if (state.manufacturingRuns.length) {
    const bonus = extra('make')
    for (const run of state.manufacturingRuns) if (run.active) run.finishAtGameMs -= bonus
  }
  for (const run of state.refineRuns) {
    const key = furnaceWorkKind(run.recipe)
    if (run.active && key) run.finishAtGameMs -= extra(key)
  }
}
