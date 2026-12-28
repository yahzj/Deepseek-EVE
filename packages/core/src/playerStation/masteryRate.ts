import type { GameState } from '../state'

export const HOUR = 3_600_000
export const MASTERY_KEYS = ['fire','mining','cargo','salvage','refine','make'] as const
export type MasteryKey = typeof MASTERY_KEYS[number]
export const MASTERY_HOURS = [0,12,72,300,1200,3000] as const
export const MASTERY_GAINS = [0,5,9,12,14,15.5] as const
export const MASTERY_GROUPS = [1,2,4,6,8] as const

export function masteryStage(progressMs: number) {
  let stage = 0
  while (stage < 5 && progressMs >= MASTERY_HOURS[stage + 1] * HOUR) stage++
  return stage
}

export function masteryGain(progressMs: number) {
  const i = masteryStage(progressMs)
  if (i === 5) return MASTERY_GAINS[i]
  const ratio = (progressMs / HOUR - MASTERY_HOURS[i]) / (MASTERY_HOURS[i + 1] - MASTERY_HOURS[i])
  return MASTERY_GAINS[i] + ratio * (MASTERY_GAINS[i + 1] - MASTERY_GAINS[i])
}

export function masteryId<K extends MasteryKey>(key: K): `mastery-${K}` { return `mastery-${key}` }

// 同一段的工时和收益均取段首。下一段才使用新成果。
const frozen = new WeakMap<GameState, number[]>()
function read(state: GameState, key: MasteryKey) {
  const station = state.playerStation, id = masteryId(key)
  if (!station?.active) return 1
  const r = station.research
  return 1 + masteryGain((r.projectId === id ? r : r.archives[id])?.progressMs ?? 0) / 100
}
export function masteryRate(state: GameState, key: MasteryKey) {
  const snapshot = frozen.get(state)
  return snapshot ? snapshot[MASTERY_KEYS.indexOf(key)] : read(state, key)
}
export function freezeMastery(state: GameState) {
  if (state.playerStation?.active && state.playerStation.research.program) frozen.set(state, MASTERY_KEYS.map(key => read(state, key)))
}
export function thawMastery(state: GameState) { frozen.delete(state) }
