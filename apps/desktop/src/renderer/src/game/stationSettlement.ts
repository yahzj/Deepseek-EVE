import type { GameState, SettleStats, SimContext, StationAction, UnboxResultRow } from '@whale/core'
import type { L10nLocale } from '@whale/data'

export interface SettlementInput {
  state: GameState
  from: number
  until: number
  locale: L10nLocale
  stationPreview?: boolean
}

export interface SettlementResult {
  state: GameState
  stats: SettleStats
  events: ({ action: StationAction } | { result: UnboxResultRow })[]
}

export function needsStationWorker({ state, from, until }: SettlementInput, ctx: SimContext) {
  const g = state.playerStation
  if (!ctx.stationPreview || !g?.active || until <= from || !g.station.built) return false
  const { siege: z, security: s } = g
  if (z.critical || z.rescue.batch?.trip) return true
  if (z.war.phase === 'warning') return z.war.nextAt - s.clockMs <= until - from
  return until - from >= 30 * 60_000 && z.orders.auto && !z.closed && !z.war.resolved
}

export interface SettlementWorker {
  terminate(): void
  postMessage(input: SettlementInput): void
  addEventListener(type: 'message', handler: (e: { data: SettlementResult | null }) => void): void
  addEventListener(type: 'error', handler: (e: { preventDefault(): void }) => void): void
  addEventListener(type: 'messageerror', handler: () => void): void
}

// 浏览器负责复制消息。失败时主线程从原始状态结算一次，绝不把半成品写回。
export function settleStationInBackground(input: SettlementInput, ctx: SimContext,
  create: () => SettlementWorker, force = false,
): Promise<SettlementResult | null> {
  if (!force && !needsStationWorker(input, ctx)) return Promise.resolve(null)
  return new Promise(resolve => {
    let worker: SettlementWorker | undefined, timeout: ReturnType<typeof setTimeout> | undefined
    let finished = false
    const finish = (result: SettlementResult | null) => {
      if (finished) return
      finished = true
      clearTimeout(timeout)
      worker?.terminate()
      resolve(result)
    }
    try {
      worker = create()
      worker.addEventListener('error', e => { e.preventDefault(); finish(null) })
      worker.addEventListener('messageerror', () => finish(null))
      worker.addEventListener('message', event => {
        const row = event.data
        finish(row?.state?.playerStation && row.stats && Array.isArray(row.events) ? row : null)
      })
      timeout = setTimeout(() => finish(null), 40_000)
      worker.postMessage(input)
    } catch { finish(null) }
  })
}
