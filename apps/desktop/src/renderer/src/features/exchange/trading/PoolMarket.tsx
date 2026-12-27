import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, RefreshCw } from 'lucide-react'
import { notifyUiAction } from '../../../game/audio/uiFeedback'
import type { ExchangeClient, ExchangeSnapshot } from '../client'
import { ExchangeError } from '../errors'
import { T } from '../texts'
import { amount, formatShareUnits, money, parseShareUnits, price as fmtPrice, shareUnitsText, SHARE_UNITS } from '../format'
import { errText, fmt, parseQty } from './market'
import {
  type PoolQuote,
  type PoolTradeResult,
  poolTierLabel,
  quotePoolBuy,
  quotePoolSell,
} from './poolModel'
import { P } from './poolText'

type PoolSide = 'buy' | 'sell'

interface PendingPoolTrade {
  key: string
  nonce: string
}

const pendingTrades = new WeakMap<ExchangeClient, PendingPoolTrade>()

function uncertainTrade(error: unknown): boolean {
  return (
    !(error instanceof ExchangeError) ||
    /^(?:http_5\d\d|http_408|internal|exchange_offline|network_error|timeout|internal_error|malformed_response|bad_response)$/.test(
      error.code,
    )
  )
}

function sellableUnits(snap: ExchangeSnapshot, code: string): number {
  const holding = snap.account.holdings.find((item) => item.code === code)
  if (!holding) return 0
  if (Number.isSafeInteger(holding.availableUnits)) return Math.max(0, holding.availableUnits!)
  const qty = Math.floor(holding.availableQty ?? holding.qty ?? 0)
  return Math.max(0, qty) * SHARE_UNITS
}

function feeText(feeBp: number): string {
  const value = feeBp / 100
  return `${Number.isInteger(value) ? value : Number(value.toFixed(2))}%`
}

export function PoolMarket({
  client,
  snap,
  code,
  guest,
  pool,
  onToast,
  onRefresh,
  onPoolRefresh,
  onRequireLogin,
}: {
  client: ExchangeClient
  snap: ExchangeSnapshot
  code: string
  guest: boolean
  pool: PoolQuote
  onToast: (message: string, error?: boolean) => void
  onRefresh: () => void
  onPoolRefresh: () => void
  onRequireLogin: () => void
}) {
  const [side, setSide] = useState<PoolSide>('buy')
  const [budgetText, setBudgetText] = useState('')
  const [shareText, setShareText] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(true)
  const errorId = useId()

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])

  useEffect(() => {
    setConfirm(false)
    setError('')
  }, [pool.updatedAt, side, code, budgetText, shareText])

  const cash = Math.max(0, Math.floor(snap.account.cash))
  const availableUnits = sellableUnits(snap, code)
  const budget = parseQty(budgetText)
  const units = parseShareUnits(shareText)
  const buyQuote = useMemo(() => quotePoolBuy(pool, budget), [pool, budget])
  const sellQuote = useMemo(() => quotePoolSell(pool, units), [pool, units])
  const quote = side === 'buy' ? buyQuote : sellQuote
  const entered = (side === 'buy' ? budgetText : shareText).trim() !== ''
  const invalid = (() => {
    if (!entered) return ''
    if (side === 'buy') {
      if (!Number.isSafeInteger(budget) || budget <= 0) return P.invalidBudget
      if (budget > cash) return P.noCash
      if (!buyQuote) return P.tooSmall
      return ''
    }
    if (!Number.isSafeInteger(units) || units <= 0) return P.invalidShares
    if (units > availableUnits) return P.noShares
    if (!sellQuote) return P.tooSmall
    return ''
  })()
  const ready = entered && !invalid && !!quote && !busy

  const chooseSide = (next: PoolSide) => {
    if (busy) return
    setSide(next)
    setConfirm(false)
    setError('')
  }

  const submit = async () => {
    if (!ready || guest || !client.pvpRequest) return
    if (!confirm) {
      setConfirm(true)
      return
    }
    const payload = side === 'buy' ? { code, budget, minUnits: pool.tierMatching ? buyQuote?.units : undefined } : { code, units }
    const key = JSON.stringify([side, payload])
    if (pendingTrades.get(client)?.key !== key) pendingTrades.set(client, { key, nonce: crypto.randomUUID() })
    const pending = pendingTrades.get(client)!
    setBusy(true)
    setError('')
    try {
      const result = await client.pvpRequest<PoolTradeResult>(side === 'buy' ? '/pool/buy' : '/pool/sell', {
        ...payload,
        nonce: pending.nonce,
      })
      pendingTrades.delete(client)
      if (!active.current) return
      notifyUiAction(side === 'buy' ? 'exchange-buy' : 'exchange-sell')
      if (side === 'buy') onToast(P.bought(formatShareUnits(result.units), money(result.cash)))
      else onToast(P.sold(formatShareUnits(result.units), money(result.cashDelta)))
      setConfirm(false)
      setBudgetText('')
      setShareText('')
      onPoolRefresh()
      onRefresh()
    } catch (err) {
      if (!active.current) return
      if (!uncertainTrade(err)) pendingTrades.delete(client)
      setError(errText(err))
      if (err instanceof ExchangeError && err.code === 'pool_price_changed') onPoolRefresh()
    } finally {
      if (active.current) setBusy(false)
    }
  }

  const setShareRatio = (ratio: number) => {
    const value = Math.floor(availableUnits * ratio)
    setShareText(value > 0 ? shareUnitsText(value) : '')
  }

  if (guest)
    return (
      <div className="pvs-pool-market">
        <button type="button" className="pvs-btn is-primary" onClick={onRequireLogin}>
          {P.login}
        </button>
      </div>
    )

  return (
    <div className="pvs-pool-market">
      <div className="pvs-row pvs-pool-head">
        <div>
          <h3>{P.instant}</h3>
          <span className="ex-dim ex-num">{feeText(pool.feeBp ?? 0)}</span>
        </div>
        <button
          type="button"
          className="pvs-btn pvs-pool-refresh"
          aria-label={P.refresh}
          title={P.refresh}
          disabled={busy}
          onClick={onPoolRefresh}
        >
          <RefreshCw size={13} aria-hidden />
          {P.price} {fmtPrice(pool.price ?? 0)}
        </button>
      </div>
      <div className="pvs-pool-reserves" aria-label={P.title}>
        <div>
          <span>{P.reserveShares}</span>
          <b className="ex-num">{formatShareUnits(pool.shareReserveUnits ?? 0)}</b>
        </div>
        <div>
          <span>{P.reserveCash}</span>
          <b className="ex-num">{fmt(pool.cashReserve ?? 0)}</b>
        </div>
      </div>
      <div className="pvs-switch pvs-side">
        <button type="button" className="is-buy" aria-pressed={side === 'buy'} disabled={busy} onClick={() => chooseSide('buy')}>
          <ArrowDownToLine size={14} aria-hidden />
          {P.buy}
        </button>
        <button type="button" className="is-sell" aria-pressed={side === 'sell'} disabled={busy} onClick={() => chooseSide('sell')}>
          <ArrowUpFromLine size={14} aria-hidden />
          {P.sell}
        </button>
      </div>
      <form
        className="pvs-form pvs-pool-form"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        {side === 'buy' ? (
          <>
            <label>
              {P.budget}
              <input
                className="pvs-input ex-num"
                inputMode="numeric"
                disabled={busy}
                value={budgetText}
                aria-invalid={!!error || !!invalid}
                aria-describedby={error || invalid ? errorId : undefined}
                onChange={(event) => {
                  const next = event.target.value.replace(/[^0-9]/g, '')
                  setBudgetText(next.slice(0, 12))
                  setConfirm(false)
                }}
              />
            </label>
            <div className="pvs-row ex-dim">
              <span>{P.availableCash(fmt(cash))}</span>
              {budget <= cash && buyQuote ? <span>{P.estimateGet} {formatShareUnits(buyQuote.units)}</span> : null}
            </div>
            <div className="pvs-pool-quick">
              <span className="ex-dim">{P.quickBudget}</span>
              {(pool.tiers ?? []).map((tier) => (
                <button
                  type="button"
                  key={tier.credits}
                  className="pvs-btn"
                  disabled={busy || tier.credits > cash}
                  aria-pressed={budget === tier.credits}
                  onClick={() => {
                    setBudgetText(String(tier.credits))
                    setConfirm(false)
                  }}
                >
                  {poolTierLabel(tier.credits)}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <label>
              {P.shares}
              <input
                className="pvs-input ex-num"
                inputMode="decimal"
                disabled={busy}
                value={shareText}
                placeholder="0"
                aria-invalid={!!error || !!invalid}
                aria-describedby={error || invalid ? errorId : undefined}
                onChange={(event) => {
                  const next = event.target.value.replace(/[^0-9.]/g, '')
                  if (/^\d{0,8}(?:\.\d{0,6})?$/.test(next)) setShareText(next)
                  setConfirm(false)
                }}
              />
            </label>
            <div className="pvs-row ex-dim">
              <span>{P.availableShares(formatShareUnits(availableUnits))}</span>
              {sellQuote ? <span>{P.estimatePayout} {money(sellQuote.payout)}</span> : null}
            </div>
            <div className="pvs-pool-quick">
              <span className="ex-dim">{P.quickShares}</span>
              {([
                [0.25, P.quarter],
                [0.5, P.half],
                [0.75, P.threeQuarter],
                [1, P.all],
              ] as const).map(([ratio, label]) => (
                <button
                  type="button"
                  key={ratio}
                  className="pvs-btn"
                  disabled={busy || availableUnits <= 0}
                  onClick={() => setShareRatio(ratio)}
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
        {quote && !invalid ? (
          <div className="pvs-pool-preview" aria-live="polite">
            <div className="pvs-row">
              <span>{side === 'buy' ? P.estimateGet : P.estimatePayout}</span>
              <b className="ex-num">
                {side === 'buy'
                  ? `${formatShareUnits(buyQuote!.units)} ${T.sharesSuffix}`
                  : `${money(sellQuote!.payout)} 信用点`}
              </b>
            </div>
            <div className="pvs-row ex-dim">
              <span>{P.estimateFee}</span>
              <span className="ex-num">{money(quote.fee)}</span>
            </div>
            <div className="pvs-row ex-dim">
              <span>{P.averagePrice}</span>
              <span className="ex-num">{fmtPrice(quote.averagePrice)}</span>
            </div>
            <div className="pvs-row ex-dim">
              <span>{P.afterPrice}</span>
              <span className="ex-num">{fmtPrice(quote.price)}</span>
            </div>
            <p>{P.estimateNote}</p>
          </div>
        ) : null}
        {(invalid || error) && (
          <div id={errorId} className="pvs-warn" role="alert">
            {error || invalid}
          </div>
        )}
        {confirm && ready ? (
          <div className="pvs-call">
            {side === 'buy'
              ? P.confirmBuy(money(budget))
              : P.confirmSell(formatShareUnits(units))}
          </div>
        ) : null}
        <button
          type="submit"
          className="pvs-btn is-primary"
          disabled={!ready}
          data-sfx={confirm ? (side === 'buy' ? 'exchange-buy' : 'exchange-sell') : undefined}
          data-sfx-on={confirm ? 'success' : undefined}
        >
          {busy
            ? P.submitting
            : confirm
              ? side === 'buy'
                ? P.confirmBuyButton
                : P.confirmSellButton
              : side === 'buy'
                ? P.reviewBuy
                : P.reviewSell}
        </button>
        {confirm ? (
          <button
            type="button"
            className="pvs-btn"
            disabled={busy}
            onClick={() => {
              setConfirm(false)
              setError('')
            }}
          >
            {P.edit}
          </button>
        ) : null}
      </form>
      <p className="pvs-pool-rule">{P.rule}</p>
      {(pool.trades ?? []).length > 0 && (
        <div className="pvs-pool-trades">
          <h4>{P.recent}</h4>
          {(pool.trades ?? []).slice(0, 4).map((trade) => (
            <div className="pvs-pool-trade" key={trade.id}>
              <span className={trade.side === 'buy' ? 'is-up' : 'is-down'}>
                {trade.side === 'buy' ? P.buy : P.sell}
              </span>
              <span>
                {trade.side === 'buy'
                  ? P.recentBuy(formatShareUnits(trade.units), amount(trade.cash))
                  : P.recentSell(formatShareUnits(trade.units), amount(trade.cash))}
              </span>
              <span className="ex-dim">{fmtPrice(trade.price)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
