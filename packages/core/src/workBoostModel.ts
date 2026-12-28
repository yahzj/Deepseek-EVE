export const WORK_BOOST_MS = 8 * 3_600_000
export const WORK_BOOSTS = {
  fire: { itemId: 'work-boost-fire', rate: 1.12, effectId: 'ui.workBoost.011' },
  guard: { itemId: 'work-boost-guard', rate: 0.90, effectId: 'ui.workBoost.012' },
  mining: { itemId: 'work-boost-mining', rate: 1.25, effectId: 'ui.workBoost.013' },
  salvage: { itemId: 'work-boost-salvage', rate: 1.30, effectId: 'ui.workBoost.014' },
  industry: { itemId: 'work-boost-industry', rate: 1.25, effectId: 'ui.workBoost.015' },
} as const
export type WorkBoostKey = keyof typeof WORK_BOOSTS
export const WORK_BOOST_KEYS = Object.keys(WORK_BOOSTS) as WorkBoostKey[]
const itemIds = new Set<string>(Object.values(WORK_BOOSTS).map(row => row.itemId))

export function workBoostItem(id: string): boolean { return itemIds.has(id) }
export function workBoostKey(key: unknown): key is WorkBoostKey {
  return typeof key === 'string' && Object.hasOwn(WORK_BOOSTS, key)
}

export interface WorkBoostState {
  active?: { key: WorkBoostKey; remainingMs: number }
  renewal?: { key: WorkBoostKey; left: number; reserve: number }
}

export type WorkBoostAction =
  | { kind: 'use'; key: WorkBoostKey }
  | { kind: 'authorize'; key: WorkBoostKey; limit: number; reserve: number }
  | { kind: 'cancel' }

export function validWorkBoostLimits(limit: number, reserve: number): boolean {
  return Number.isSafeInteger(limit) && limit > 0 && Number.isSafeInteger(reserve) && reserve >= 0
}

export function cleanWorkBoost(value: unknown): WorkBoostState | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const { active, renewal } = value as WorkBoostState
  const clean: WorkBoostState = {}
  if (active && workBoostKey(active.key) && Number.isSafeInteger(active.remainingMs) && active.remainingMs > 0) {
    clean.active = { key: active.key, remainingMs: active.remainingMs }
  }
  if (renewal && workBoostKey(renewal.key) && validWorkBoostLimits(renewal.left, renewal.reserve)) {
    clean.renewal = { key: renewal.key, left: renewal.left, reserve: renewal.reserve }
  }
  return clean.active || clean.renewal ? clean : undefined
}
