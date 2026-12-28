import type { GameState } from './state'
import { ironmanOfflineCapBonusMs } from './ironman'

export const DEFAULT_OFFLINE_CAP_MS = 8 * 60 * 60 * 1000

export function offlineCapMsOf(state: GameState, baseMs: number = DEFAULT_OFFLINE_CAP_MS): number {
  const opsLv = Math.min(5, state.skills.trained['offline-ops'] ?? 0)
  const dispatchLv = Math.min(5, state.skills.trained['unattended-dispatch'] ?? 0)
  return Math.round((baseMs + ironmanOfflineCapBonusMs(state)) * (1 + 0.2 * opsLv + 0.4 * dispatchLv))
}
