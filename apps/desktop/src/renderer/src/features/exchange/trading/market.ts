import { useEffect, useRef, useState } from 'react'
import { tr } from '../../../i18n/locale'
import type { ExchangeClient, ExchangeSnapshot } from '../client'
import type { PoolQuote } from './poolModel'

export type MarketPage =
  | 'spot'
  | 'orders'
  | 'ipo'
  | 'lending'
  | 'contracts'
  | 'bot'
  | 'funds'
  | 'company'
  | 'auto'
  | 'legacy'
export type MarketProps = {
  client: ExchangeClient
  snap: ExchangeSnapshot
  guest: boolean
  code: string
  onSelectCode: (code: string) => void
  onToast: (message: string, error?: boolean) => void
  onRequireLogin: () => void
  onRefresh: () => void
  onDeposit: () => void
  onArena: () => void
  go: (page: MarketPage) => void
  pool?: PoolQuote
  poolFailure?: string
  refreshPool?: () => void
}

export type Issue = {
  enabled: boolean
  code: string
  marketId: string
  phase: 'disabled' | 'open' | 'listed' | 'failed'
  startAt: number
  endAt: number
  nextAt: number
  floorPrice: number
  offeredQty: number
  minQty: number
  maxPerAccount: number
  subscribedQty: number
  issuedQty: number
  issuePrice: number
  myBid?: { price: number; qty: number; frozen: number; allocated: number; paid: number; status: string }
}

export const fmt = (n: number) => (Number.isFinite(n) ? n.toLocaleString('zh-CN') : '—')
export const when = (ms: number) =>
  ms > 0
    ? new Date(ms).toLocaleString('zh-CN', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '—'
export const errText = (err: unknown) => (err instanceof Error ? err.message : tr('ui.stockRebuild.001'))
export const parseQty = (raw: string) => (/^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : 0)
export function useMarketResource<T>(client: ExchangeClient, path: string, enabled: boolean, refreshMs = 6000) {
  const [data, setData] = useState<T>()
  const [failure, setFailure] = useState('')
  const [seq, setSeq] = useState(0)
  const [busy, setBusy] = useState(false)
  const guard = useRef(false)
  const revision = useRef(0)
  const request = useRef<{ payload: string; nonce: string } | null>(null)
  const refresh = () => setSeq((x) => x + 1)
  useEffect(() => {
    if (!enabled || !client.pvpRequest) return
    let active = true
    let fetching = false
    const load = async () => {
      if (!active || guard.current || fetching || document.hidden) return
      fetching = true
      const stamp = revision.current
      try {
        const next = await client.pvpRequest!<T>(path)
        if (!active || stamp !== revision.current) return
        setData(next)
        setFailure('')
      } catch (e) {
        if (!active || stamp !== revision.current) return
        const message = errText(e)
        if (path === '/ipo' && /404|not_found|未知接口/.test(message)) {
          setData({ phase: 'disabled', enabled: false } as T)
          setFailure('')
        } else setFailure(message)
      } finally {
        fetching = false
      }
    }
    void load()
    const timer = window.setInterval(() => void load(), refreshMs)
    document.addEventListener('visibilitychange', load)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [client, enabled, path, refreshMs, seq])
  async function send(action: string, fields: object, onSuccess: () => void) {
    if (!enabled || guard.current || !client.pvpRequest) return
    guard.current = true
    const payload = JSON.stringify([action, fields])
    if (request.current?.payload !== payload) request.current = { payload, nonce: crypto.randomUUID() }
    revision.current++
    setBusy(true)
    try {
      const next = await client.pvpRequest<T>(path + '/' + action, { ...fields, nonce: request.current.nonce })
      setData(next)
      setFailure('')
      request.current = null
      onSuccess()
    } catch (e) {
      setFailure(errText(e))
    } finally {
      guard.current = false
      setBusy(false)
    }
  }
  return { data, failure, busy, refresh, send }
}
