import { newSettleStats, simulateOffline } from '@whale/core'
import { buildSimContext } from '@whale/data'
import type { SettlementInput, SettlementResult } from './stationSettlement'

const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<SettlementInput>) => void
  postMessage(value: SettlementResult | null): void
}
scope.onmessage = ({ data }) => {
  try {
    const { state, from, until, locale } = data
    const ctx = { ...buildSimContext(locale), stationPreview: data.stationPreview ?? true }
    const stats = newSettleStats()
    const events: SettlementResult['events'] = []
    simulateOffline(state, from, until, ctx, undefined, {
      stats,
      onUnboxResult: result => { events.push({ result }) },
      onStationActivityStarted: action => { if (action.kind === 'unbox') events.push({ action }) },
    })
    scope.postMessage({ state, stats, events })
  } catch {
    scope.postMessage(null)
  }
}
