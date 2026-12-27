import { useEffect, useMemo, useRef, useState } from 'react'
import { ShoppingCart } from 'lucide-react'
import type { ExchangeClient, ExchangeSnapshot } from '../client'
import { ExchangeError } from '../errors'
import { formatShareUnits, money, SHARE_UNITS } from '../format'
import { notifyUiAction } from '../../../game/audio/uiFeedback'
import { tr } from '../../../i18n/locale'
import { errText, fmt } from '../trading/market'
import { budgetForUnits, poolTierLabel, quotePoolBuy, type PoolQuote, type PoolTradeResult } from '../trading/poolModel'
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
  return budgetForUnits(pool, Math.round(shares * SHARE_UNITS))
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
  onPurchased,
}: {
  client: ExchangeClient
  snap: ExchangeSnapshot
  code: string
  pool: PoolQuote
  onToast: (message: string, error?: boolean) => void
  onRefresh: () => void
  refreshPool?: () => void
  onDeposit: () => void
  onPurchased: (qty: string, credits: number) => void
}) {
  const choices = useMemo(() => pool.tierMatching && pool.tiers?.length
    ? pool.tiers.map(({ credits, units }) => ({ credits, units, label: poolTierLabel(credits), budget: budgetForUnits(pool, units) }))
    : QUICK_SHARES.map((shares) => ({ credits: 0, units: shares * SHARE_UNITS, label: qtyLabel(shares), budget: budgetForShares(pool, shares) })),
  [pool])
  const [selected, setSelected] = useState(0)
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

  const choice = choices[selected] ?? choices[0]!
  const { budget, units: target } = choice
  const quote = useMemo(() => quotePoolBuy(pool, budget), [pool, budget])
  const cash = Math.max(0, Math.floor(snap.account.cash))
  const short = budget > cash
  const buyPrice = quote?.averagePrice ?? pool.price ?? 0
  const ready = !!quote && !short && !busy && !!client.pvpRequest

  const submit = async () => {
    const request = client.pvpRequest?.bind(client)
    if (!ready || !request) return
    const minUnits = pool.tierMatching ? target : undefined
    const key = JSON.stringify(['buy', code, budget, minUnits])
    if (pendingTrades.get(client)?.key !== key) pendingTrades.set(client, { key, nonce: crypto.randomUUID() })
    const pending = pendingTrades.get(client)!
    setBusy(true)
    setError('')
    try {
      const result = await request<PoolTradeResult>('/pool/buy', {
        code,
        budget,
        minUnits,
        nonce: pending.nonce,
      })
      pendingTrades.delete(client)
      if (!active.current) return
      notifyUiAction('exchange-buy')
      onToast(P.bought(formatShareUnits(result.units), money(result.cash)))
      const tier = result.pool?.tiers?.find((t) => t.credits === choice.credits)
      if (tier && tier.units <= result.units) onPurchased(tier.qtyText, tier.credits)
      refreshPool?.()
      onRefresh()
    } catch (err) {
      if (!uncertainTrade(err)) pendingTrades.delete(client)
      if (active.current) {
        setError(errText(err))
        if (err instanceof ExchangeError && err.code === 'pool_price_changed') refreshPool?.()
      }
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
      <div className="xd-quick-qty" role="group" aria-label={pool.tierMatching ? P.quickTier : tr('ui.stockQuickBuy.003')}>
        {choices.map((item, i) => (
          <button
            type="button"
            key={item.label}
            className="xd-chip"
            aria-pressed={choice === item}
            disabled={busy || !Number.isFinite(item.budget) || item.budget > cash}
            onClick={() => setSelected(i)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="xd-quick-foot">
        <span className="xd-quick-cost">
          {quote ? tr('ui.stockQuickBuy.004', { p1: fmt(budget) }) : P.tooSmall}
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
            {busy ? P.submitting : tr('ui.stockQuickBuy.005', { p1: formatShareUnits(quote?.units ?? target) })}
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
