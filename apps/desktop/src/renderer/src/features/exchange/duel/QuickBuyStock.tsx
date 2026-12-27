import { useEffect, useMemo, useRef, useState } from 'react'
import { ShoppingCart } from 'lucide-react'
import type { ExchangeClient } from '../client'
import { ExchangeError } from '../errors'
import { amount, formatShareUnits, money, shareUnits, SHARE_UNITS } from '../format'
import { notifyUiAction } from '../../../game/audio/uiFeedback'
import { tr } from '../../../i18n/locale'
import { errText, fmt } from '../trading/market'
import { budgetForUnits, type PoolQuote, type PoolTradeResult } from '../trading/poolModel'
import { P } from '../trading/poolText'
import { stockName } from '../texts'
import { DuelModal, WholeShareInput } from './DuelControls'
import { layoutText } from './DuelBoard'
import { confirmedJoinCue } from './duelFeedback'
import { layoutValid, maxShares, natural, sharesOf, votesLeft } from './duelModel'
import { D } from './duelText'
import type { DuelEntry, DuelProps, Layout } from './duelTypes'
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
  if (!Number.isSafeInteger(shares) || shares < 1 || shares > maxShares) return NaN
  return budgetForUnits(pool, shares * SHARE_UNITS)
}

type BuyProps = Pick<DuelProps, 'client' | 'snap' | 'code' | 'onRefresh' | 'onToast' | 'onDeposit' | 'onTopUp' | 'refreshPool'> & {
  pool: PoolQuote
}

function useQuickPurchase({ client, code, onToast, onRefresh, refreshPool }: BuyProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(true)
  const writing = useRef(false)

  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  const buy = async (order: { budget: number; wholeQty: number } | { budget: number; minUnits: number }) => {
    const request = client.pvpRequest?.bind(client)
    if (writing.current || !request) return
    const key = JSON.stringify([code, order])
    if (pendingTrades.get(client)?.key !== key) pendingTrades.set(client, { key, nonce: crypto.randomUUID() })
    const pending = pendingTrades.get(client)!
    writing.current = true
    setBusy(true)
    setError('')
    try {
      const result = await request<PoolTradeResult>('/pool/buy', { code, ...order, nonce: pending.nonce })
      pendingTrades.delete(client)
      if (!active.current) return
      notifyUiAction('exchange-buy')
      onToast(P.bought(formatShareUnits(result.units), money(result.cash)))
      refreshPool?.()
      onRefresh()
      return result
    } catch (err) {
      if (!uncertainTrade(err)) pendingTrades.delete(client)
      if (active.current) {
        setError(errText(err))
        if (err instanceof ExchangeError && err.code === 'pool_price_changed') refreshPool?.()
      }
    } finally {
      writing.current = false
      if (active.current) setBusy(false)
    }
  }
  return { buy, busy, error }
}

export function QuickBuyStock(props: BuyProps & { onPurchased: (qty: string) => void }) {
  const { pool, snap, client, onDeposit, onPurchased } = props
  const { busy, error, buy } = useQuickPurchase(props)
  const [text, setText] = useState('1')
  const qty = natural(text)
  const budget = useMemo(() => budgetForShares(pool, qty), [pool, qty])
  const choices = useMemo(() => QUICK_SHARES.map((n) => ({ qty: n, cost: budgetForShares(pool, n) })), [pool])
  const cash = Math.max(0, Math.floor(snap.account.cash))
  const valid = Number.isSafeInteger(budget) && budget > 0
  const short = valid && budget > cash
  const ready = valid && !short && !busy && !!client.pvpRequest
  const submit = async () => {
    if (!ready) return
    const result = await buy({ budget, wholeQty: qty })
    if (result?.units === qty * SHARE_UNITS) onPurchased(String(qty))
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
          <b className="ex-num">{fmt(valid ? Math.ceil(budget / qty) : pool.price ?? 0)}</b>
        </span>
      </div>
      <WholeShareInput label={tr('ui.stockQuickBuy.006')} text={text} setText={setText}
        limit={maxShares} disabled={busy} />
      <div className="xd-quick-qty" role="group" aria-label={P.quickTier}>
        {choices.map((item) => (
          <button
            type="button"
            key={item.qty}
            className="xd-chip"
            aria-label={D.switchQty(item.qty)}
            aria-pressed={item.qty === qty}
            disabled={busy || !Number.isFinite(item.cost) || item.cost > cash}
            onClick={() => setText(String(item.qty))}
          >
            {qtyLabel(item.qty)}
          </button>
        ))}
      </div>
      <div className="xd-quick-foot">
        <span className="xd-quick-cost">
          {valid ? tr('ui.stockQuickBuy.004', { p1: fmt(budget) }) : qty > 0 ? tr('ui.stockQuickBuy.011') : D.qtyError(fmt(maxShares))}
          <small>{short ? tr('ui.stockEntry.003', { p1: fmt(budget - cash) }) : P.availableCash(fmt(cash))}</small>
        </span>
        {short ? (
          <button type="button" className="xd-button xd-quick-deposit" disabled={busy}
            onClick={() => props.onTopUp ? props.onTopUp(budget - cash) : onDeposit()}>
            {tr('ui.stockJourney.021')}
          </button>
        ) : (
          <button type="button" className="xd-button xd-primary" disabled={!ready}
            data-sfx="exchange-buy" data-sfx-on="success" onClick={() => void submit()}>
            {busy ? P.submitting : valid ? tr('ui.stockQuickBuy.005', { p1: fmt(qty) }) : P.buy}
          </button>
        )}
      </div>
      {error && <div className="xd-quick-meta xd-warn" role="alert">{error}</div>}
    </section>
  )
}

export function SmallDuel(props: BuyProps & {
  layout: Layout
  warning?: string
  ready: boolean
  onClose: () => void
  onJoin: (entry: DuelEntry) => void
  onFunded: () => void
}) {
  const { pool, snap, code, layout, onClose, onJoin, ready } = props
  const { busy, error, buy } = useQuickPurchase(props)
  const tier = pool.tiers?.find((item) => item.credits === 10)
  const available = sharesOf(snap, code).available
  const enough = tier && available >= tier.units / SHARE_UNITS
  const [purchased, setPurchased] = useState(false)
  const purchase = async () => {
    if (tier && await buy({ budget: 10, minUnits: tier.units })) setPurchased(true)
  }
  return (
    <DuelModal title={D.smallEntry} onClose={() => { if (!busy) onClose() }} footer={
      <>
        <button type="button" className="xd-button" onClick={onClose} disabled={busy}>{D.back}</button>
        {tier && (enough ? (
          <button type="button" className="xd-button xd-primary" disabled={busy || !ready || !layoutValid(layout)}
            data-sfx={confirmedJoinCue(tier.units, shareUnits(available))} data-sfx-on="success"
            onClick={() => onJoin({ ...layout, code, qty: 0, units: tier.units, tierCredits: 10 })}>
            {D.join}
          </button>
        ) : purchased ? (
          <button type="button" className="xd-button" onClick={() => { props.refreshPool?.(); props.onRefresh() }}>
            {P.refresh}
          </button>
        ) : snap.account.cash < 10 ? (
          <button type="button" className="xd-button xd-primary" onClick={() => {
            onClose()
            if (props.onTopUp) props.onTopUp(10 - Math.floor(snap.account.cash), props.onFunded)
            else props.onDeposit()
          }}>
            {tr('ui.stockJourney.021')}
          </button>
        ) : (
          <button type="button" className="xd-button xd-primary" disabled={busy || !ready}
            data-sfx="exchange-buy" data-sfx-on="success" onClick={() => void purchase()}>
            {busy ? P.submitting : tr('ui.stockQuickBuy.010')}
          </button>
        ))}
      </>
    }>
      <div className="xd-guide">
        {tier ? <h3>{D.confirmStake(stockName(code), formatShareUnits(tier.units))}</h3> : <p>{P.tooSmall}</p>}
        <p>{enough ? tr('ui.stockEntry.004') : purchased ? tr('ui.stockEntry.005') : tr('ui.stockQuickBuy.009')}</p>
        <p>{D.available} · {D.shares(amount(available))}　{P.availableCash(fmt(snap.account.cash))}</p>
        <strong className="xd-warn">{layoutValid(layout) ? layoutText(layout) : D.needVotes(votesLeft(layout))}</strong>
        {props.warning && <div className="xd-form-note">{props.warning}</div>}
        {error && <p role="alert" className="xd-warn">{error}</p>}
      </div>
    </DuelModal>
  )
}
