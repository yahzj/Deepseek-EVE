import type { ExchangeClient, Kline } from '../client'

export const historyPeriods = ['m1', 'm5', 'h1', 'd1', 'd7', 'd30'] as const
export type HistoryPeriod = typeof historyPeriods[number]
export interface ReferenceData {
  simulated: true
  code: string
  marketId: string
  anchor: number
  cutoff: number
  series: Record<HistoryPeriod, Kline[]>
}

const cache = new WeakMap<ExchangeClient, Map<string, Promise<ReferenceData | null>>>()
const timestamp = (v: number) => Number.isSafeInteger(v) && v > 0 && v <= 8_640_000_000_000_000
const validPrice = (v: number) => Number.isSafeInteger(v) && v > 0

function validBars(rows: Kline[], cutoff: number) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 10000) return false
  let previous = 0
  for (const bar of rows) {
    if (!bar || !timestamp(bar.t) || bar.t >= cutoff || bar.t <= previous) return false
    if (![bar.o, bar.h, bar.l, bar.c].every(validPrice) || !Number.isSafeInteger(bar.v) || bar.v < 0) return false
    if (bar.l > Math.min(bar.o, bar.c) || bar.h < Math.max(bar.o, bar.c)) return false
    previous = bar.t
  }
  return true
}

export function isReferenceHistory(input: unknown, code: string, marketId?: string): input is ReferenceData {
  if (!input || typeof input !== 'object') return false
  const value = input as ReferenceData
  return value.simulated === true && value.code === code && !!code &&
    typeof value.marketId === 'string' && !!value.marketId && (!marketId || marketId === value.marketId) &&
    validPrice(value.anchor) && timestamp(value.cutoff) && !!value.series &&
    historyPeriods.every(period => validBars(value.series[period], value.cutoff)) &&
    value.series.d1.length === 90
}

export function requestReferenceHistory(client: ExchangeClient, code: string, marketId?: string): Promise<ReferenceData | null> {
  if (!client.pvpRequest || !code) return Promise.resolve(null)
  const key = JSON.stringify([marketId, code])
  const requests = cache.get(client) ?? new Map<string, Promise<ReferenceData | null>>()
  const current = requests.get(key)
  if (current) return current
  const pending = client.pvpRequest<unknown>('/reference-history?code=' + encodeURIComponent(code)).then(value => {
    if (!isReferenceHistory(value, code, marketId)) throw new Error('invalid_reference_history')
    return value
  }).catch((error: unknown) => {
    requests.delete(key)
    const err = error as { code?: string; message?: string }
    if (/^(?:not_found|http_404|reference_disabled|reference_unavailable|unknown_stock)$/.test(err?.code ?? '') ||
      /404|未知接口/.test(err?.message ?? '')) return null
    throw error
  })
  if (marketId) {
    requests.set(key, pending)
    cache.set(client, requests)
  }
  return pending
}

export function historyWindow(rows: readonly Kline[], cursor: number, size: number) {
  const count = Math.min(rows.length, Math.max(1, Math.floor(size)))
  const end = Math.min(rows.length, Math.max(count, Math.floor(cursor)))
  const start = end - count
  return { rows: rows.slice(start, end), start, end }
}

export function historyDate(ts: number, time = false): string {
  return new Date(ts).toISOString().slice(0, time ? 16 : 10).replace('T', ' ')
}
