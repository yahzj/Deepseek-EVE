import { useEffect, useMemo, useRef, useState } from 'react'
import { ShoppingCart } from 'lucide-react'
import type { ExchangeClient, ExchangeSnapshot } from '../client'
import { ExchangeError } from '../errors'
import { formatShareUnits, money, SHARE_UNITS } from '../format'
import { notifyUiAction } from '../../../game/audio/uiFeedback'
import { tr } from '../../../i18n/locale'
import { errText, fmt } from '../trading/market'
import { quotePoolBuy, type PoolQuote, type PoolTradeResult } from '../trading/poolModel'
import { P } from '../trading/poolText'
import './quickBuy.css'

interface PendingTrade {
  key: string
  nonce: string
}

const QUICK_SHARES = [1, 10, 100, 1_000, 10_000, 100_000] as const
const pendingTrades = new WeakMap<ExchangeClient, PendingTrade>()

function uncertainTrade(error: unknown): boolean {
  return (
    !(error instanceof ExchangeError) ||
    /^(?:http_5\d\d|http_408|internal|exchange_offline|network_error|timeout|internal_error|malformed_response|bad_response)$/.test(
      error.code,
    )
  )
}

function qtyLabel(shares: number): string {
  if (shares >= 1e8) return tr('ui.stockPool.052', { p1: shares / 1e8 })
  if (shares >= 1e4) return tr('ui.stockPool.051', { p1: shares / 1e4 })
  return String(shares)
}

export function budgetForShares(pool: PoolQuote, shares = 1): number {
  const target = Math.max(1, Math.round(shares * SHARE_UNITS))
  const fits = (budget: number) => (quotePoolBuy(pool, budget)?.units ?? 0) >= target
  let low = 1
  let high = Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, Math.ceil((pool.price ?? 1) * shares * 2 + 1000)))
  while (!fits(high) && high < Number.MAX_SAFE_INTEGER) high = Math.min(Number.MAX_SAFE_INTEGER, high * 2)
  if (!fits(high)) return high
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (fits(mid)) high = mid
    else low = mid + 1
  }
  return low
}

export function QuickBuyStock({
  client,
  snap,
  code,
  pool,
  onToast,
  onRefresh,
  refreshPool,
  onDeposit,
}: {
  client: ExchangeClient
  snap: ExchangeSnapshot
  code: string
  pool: PoolQuote
  onToast: (message: string, error?: boolean) => void
  onRefresh: () => void
  refreshPool?: () => void
  onDeposit: () => void
}) {
  const budgets = useMemo(() => QUICK_SHARES.map((shares) => budgetForShares(pool, shares)), [pool])
  const [selected, setSelected] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(true)

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])

  useEffect(() => {
    setError('')
  }, [pool.updatedAt, code, selected])

  const index = Math.max(0, QUICK_SHARES.indexOf(selected as (typeof QUICK_SHARES)[number]))
  const shares = QUICK_SHARES[index]!
  const budget = budgets[index]!
  const quote = useMemo(() => quotePoolBuy(pool, budget), [pool, budget])
  const cash = Math.max(0, Math.floor(snap.account.cash))
  const short = budget > cash
  const buyPrice = quote?.averagePrice ?? pool.price ?? 0
  const ready = !!quote && !short && !busy && !!client.pvpRequest

  const submit = async () => {
    const request = client.pvpRequest?.bind(client)
    if (!ready || !request) return
    const key = JSON.stringify(['buy', code, budget])
    if (pendingTrades.get(client)?.key !== key) pendingTrades.set(client, { key, nonce: crypto.randomUUID() })
    const pending = pendingTrades.get(client)!
    setBusy(true)
    setError('')
    try {
      const result = await request<PoolTradeResult>('/pool/buy', {
        code,
        budget,
        nonce: pending.nonce,
      })
      pendingTrades.delete(client)
      if (!active.current) return
      notifyUiAction('exchange-buy')
      onToast(P.bought(formatShareUnits(result.units), money(result.cash)))
      setSelected(1)
      refreshPool?.()
      onRefresh()
    } catch (err) {
      if (!uncertainTrade(err)) pendingTrades.delete(client)
      if (active.current) setError(errText(err))
    } finally {
      if (active.current) setBusy(false)
    }
  }

  return (
    <section className="xd-quick-buy" aria-label={tr('ui.stockQuickBuy.001')} title={tr('ui.stockQuickBuy.002')}>
      <div className="xd-quick-head">
        <strong className="xd-quick-title">
          <ShoppingCart size={14} aria-hidden />
          {tr('ui.stockQuickBuy.001')}
        </strong>
        <span className="xd-quick-price">
          {tr('ui.stockQuickBuy.003')}
          <b className="ex-num">{fmt(buyPrice)}</b>
        </span>
      </div>
      <div className="xd-quick-qty" role="group" aria-label={tr('ui.stockQuickBuy.003')}>
        {QUICK_SHARES.map((qty, i) => (
          <button
            type="button"
            key={qty}
            className="xd-chip"
            aria-pressed={selected === qty}
            disabled={busy || budgets[i]! > cash}
            onClick={() => setSelected(qty)}
          >
            {qtyLabel(qty)}
          </button>
        ))}
      </div>
      <div className="xd-quick-foot">
        <span className="xd-quick-cost">
          {tr('ui.stockQuickBuy.004', { p1: fmt(budget) })}
          <small>{P.availableCash(fmt(cash))}</small>
        </span>
        {short ? (
          <button type="button" className="xd-button xd-quick-deposit" disabled={busy} onClick={onDeposit}>
            {tr('ui.stockJourney.021')}
          </button>
        ) : (
          <button
            type="button"
            className="xd-button xd-primary"
            disabled={!ready}
            data-sfx="exchange-buy"
            data-sfx-on="success"
            onClick={() => void submit()}
          >
            {busy ? P.submitting : tr('ui.stockQuickBuy.005', { p1: qtyLabel(shares) })}
          </button>
        )}
      </div>
      {error ? (
        <div className="xd-quick-meta" role="alert">
          <span className="xd-warn">{error}</span>
        </div>
      ) : null}
    </section>
  )
}
