import { useEffect, useRef, useState } from 'react'
import { ChartCandlestick } from '@carbon/icons-react'
import { tr } from '../../../i18n/locale'
import { notifyUiAction } from '../../../game/audio/uiFeedback'
import type { BookLevel, ExchangeOrder, Side, Tif } from '../client'
import { Chart } from '../components/Chart'
import { NewsTicker } from '../components/NewsTicker'
import { stockName, T } from '../texts'
import { formatShareUnits, pct } from '../format'
import { errText, fmt, type MarketProps, parseQty, when } from './market'
import { PoolMarket } from './PoolMarket'
import { P } from './poolText'

function Depth({ rows, side, pick }: { rows: BookLevel[]; side: Side; pick: (price: number) => void }) {
  const max = Math.max(1, ...rows.map((x) => x.qty))
  return (
    <div className={'pvs-depth ' + (side === 'buy' ? 'is-bid' : 'is-ask')}>
      {rows.length === 0 ? (
        <div className="pvs-quiet">{side === 'buy' ? tr('ui.stockRebuild.030') : tr('ui.stockRebuild.031')}</div>
      ) : (
        rows.slice(0, 5).map((row, i) => (
          <button type="button" key={row.price} onClick={() => pick(row.price)} title={tr('ui.stockRebuild.032')}>
            <i style={{ width: Math.round((row.qty / max) * 100) + '%' }} />
            <span>
              {side === 'buy' ? tr('ui.stockRebuild.033') : tr('ui.stockRebuild.034')} {i + 1}
            </span>
            <b>{fmt(row.price)}</b>
            <span>{fmt(row.qty)}</span>
          </button>
        ))
      )}
    </div>
  )
}

export function Spot(p: MarketProps & { firstBuy: boolean; legacy: boolean }) {
  const { client, snap, code, guest, legacy } = p
  const quote = snap.stocks.find((it) => it.code === code)
  const hasChart = !!quote && (legacy || snap.klines.length > 0 || snap.trades.length > 0 || quote.volume24h > 0)
  const own = snap.account.holdings.find((h) => h.code === code)
  const held = own?.qty ?? 0
  const canSell = own?.availableQty ?? held
  const heldText = own?.qtyText ?? fmt(held)
  const book = snap.book.code === code ? snap.book : { bids: [], asks: [] }
  const hasPool = !!p.pool?.enabled && p.pool.code === code
  const [side, setSide] = useState<Side>('buy')
  const [marketView, setMarketView] = useState<'chart' | 'book'>('chart')
  const [channel, setChannel] = useState<'pool' | 'book'>(hasPool ? 'pool' : 'book')
  const [raw, setRaw] = useState('')
  const [shares, setShares] = useState('1')
  const [tif, setTif] = useState<Tif>(legacy ? 'IOC' : '3d')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const pending = useRef<{ key: string; id: string } | null>(null)
  const best = (side === 'buy' ? book.asks : book.bids)[0]?.price ?? quote?.price ?? 0
  const pendingBuy = snap.orders.some((o) => o.code === code && o.side === 'buy')
  useEffect(() => {
    if (best > 0 && raw === '') setRaw(String(best))
  }, [best])
  useEffect(() => {
    setChannel(hasPool ? 'pool' : 'book')
    setConfirm(false)
    setError('')
  }, [code, hasPool])
  const price = parseQty(raw),
    qty = parseQty(shares)
  const cost = price * qty
  const maxQty = client.maxOrderQty ?? 10000000
  const reserved = cost + Math.ceil(cost * snap.feeRate)
  const more = side === 'buy' && reserved > snap.account.cash
  const invalid =
    !quote || quote.halted
      ? tr('ui.stockRebuild.035')
      : price < 1 || price > 1000000000
        ? tr('ui.stockRebuild.036')
        : qty < 1 || qty > maxQty || !Number.isSafeInteger(cost)
          ? tr('ui.stockRebuild.037')
          : more
            ? tr('ui.stockRebuild.038')
            : side === 'sell' && qty > canSell
              ? tr('ui.stockRebuild.039')
              : ''
  const reset = () => {
    setConfirm(false)
    setError('')
  }
  function pickPrice(value: number) {
    if (busy || guest) return
    setChannel('book')
    setRaw(String(value))
    reset()
  }
  const choose = (v: Side) => {
    setSide(v)
    setRaw(String((v === 'buy' ? book.asks : book.bids)[0]?.price ?? quote?.price ?? ''))
    reset()
  }
  const submit = async () => {
    if (lock.current || invalid) return
    if (!confirm) {
      setConfirm(true)
      return
    }
    lock.current = true
    setBusy(true)
    const key = [code, side, tif, price, qty].join('-')
    if (pending.current?.key !== key) pending.current = { key, id: 'spot-' + crypto.randomUUID() }
    try {
      const order = await client.placeOrder({
        clientOrderId: pending.current.id,
        code,
        side,
        type: 'limit',
        price,
        qty,
        tif,
        leverage: 1,
      })
      pending.current = null
      notifyUiAction(side === 'buy' ? 'exchange-buy' : 'exchange-sell')
      p.onToast(order.status === 'filled' ? tr('ui.stockRebuild.040') : tr('ui.stockRebuild.041'))
      reset()
      p.onRefresh()
    } catch (e) {
      setError(errText(e))
      p.onRefresh()
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  return (
    <div className="pvs-spot" data-market-view={marketView}>
      <div className="app-subtabs pvs-work-tabs" role="group" aria-label={T.chartTitle}>
        <button type="button" className={'app-subtab' + (marketView === 'chart' ? ' is-active' : '')} aria-pressed={marketView === 'chart'} onClick={() => setMarketView('chart')}>
          {T.chartTitle}
        </button>
        <button type="button" className={'app-subtab' + (marketView === 'book' ? ' is-active' : '')} aria-pressed={marketView === 'book'} onClick={() => setMarketView('book')}>
          {tr('ui.stockRebuild.050')}
        </button>
      </div>
      <section className="pvs-graph pvs-panel">
        <div className="pvs-row pvs-quote">
          <div className="pvs-quote-title">
            {snap.stocks.length > 1 ? (
              <select
                value={code}
                className="pvs-input"
                aria-label={tr('ui.stockRebuild.042')}
                onChange={(e) => p.onSelectCode(e.target.value)}
              >
                {snap.stocks.map((s) => (
                  <option key={s.code} value={s.code}>
                    {stockName(s.code, s.nameKey)}
                  </option>
                ))}
              </select>
            ) : (
              <strong>{quote ? stockName(code, quote.nameKey) : code}</strong>
            )}
            <span className="ex-dim ex-num">{code}</span>
          </div>
          {quote && (
            <div className="pvs-last">
              <b className="ex-num">{fmt(quote.price)}</b>
              <span className={'ex-num ' + (quote.changePct >= 0 ? 'is-up' : 'is-down')}>{pct(quote.changePct)}</span>
            </div>
          )}
        </div>
        <div className="pvs-chart ex-pro-chart-wrap">
          {hasChart ? (
            <Chart code={code} quote={quote} client={client} tick={snap.tick} />
          ) : (
            <div className="pvs-empty">
              <ChartCandlestick size={36} aria-hidden />
              <b>{quote ? tr('ui.stockRebuild.043') : tr('ui.stockRebuild.044')}</b>
              {quote && <span>{tr('ui.stockRebuild.045')}</span>}
            </div>
          )}
        </div>
        <div className="pvs-quote-foot">
          <span>
            {tr('ui.stockRebuild.046')} <b>{fmt(quote?.high ?? 0)}</b>
          </span>
          <span>
            {tr('ui.stockRebuild.047')} <b>{fmt(quote?.low ?? 0)}</b>
          </span>
          <span>
            {tr('ui.stockRebuild.048')} <b>{fmt(quote?.volume24h ?? 0)}</b>
          </span>
          <span>
            {tr('ui.stockRebuild.049')} <b>{fmt(quote?.floatShares ?? 0)}</b>
          </span>
        </div>
      </section>
      <div className="pvs-panel pvs-book">
        <h3>{tr('ui.stockRebuild.050')}</h3>
        <div className="pvs-row ex-dim">
          <span>{tr('ui.stockRebuild.051')}</span>
          <span>{tr('ui.stockRebuild.052')}</span>
          <span>{tr('ui.stockRebuild.053')}</span>
        </div>
        <Depth rows={book.asks} side="sell" pick={pickPrice} />
        <div className="pvs-split">{tr('ui.stockRebuild.054')}</div>
        <Depth rows={book.bids} side="buy" pick={pickPrice} />
      </div>
      <section className="pvs-panel pvs-ticket">
        <div className="pvs-row">
          <h3>{tr('ui.stockRebuild.055')}</h3>
          <span className="ex-dim">{tr('ui.stockRebuild.056', { p1: heldText })}</span>
        </div>
        {hasPool && !guest && p.pool && (
          <div className="pvs-switch pvs-pool-channel">
            <button type="button" aria-pressed={channel === 'pool'} onClick={() => setChannel('pool')}>
              {P.title}
            </button>
            <button type="button" aria-pressed={channel === 'book'} onClick={() => setChannel('book')}>
              {P.book}
            </button>
          </div>
        )}
        {p.firstBuy && (
          <div className="pvs-call">
            {(own?.ownedQty ?? canSell) > 0
              ? tr('ui.stockRebuild.057')
              : pendingBuy
                ? tr('ui.stockRebuild.058')
                : tr('ui.stockRebuild.059')}
          </div>
        )}
        {guest ? (
          <button type="button" className="pvs-btn is-primary" onClick={p.onRequireLogin}>
            {tr('ui.stockRebuild.060')}
          </button>
        ) : hasPool && p.pool && channel === 'pool' && client.pvpRequest ? (
          <PoolMarket
            client={client}
            snap={snap}
            code={code}
            guest={guest}
            pool={p.pool}
            onToast={p.onToast}
            onRefresh={p.onRefresh}
            onPoolRefresh={p.refreshPool ?? (() => undefined)}
            onRequireLogin={p.onRequireLogin}
          />
        ) : (
          <form
            className="pvs-form"
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            <div className="pvs-switch pvs-side" role="group" aria-label={tr('ui.stockRebuild.055')}>
              <button type="button" className="is-buy" disabled={busy} aria-pressed={side === 'buy'} onClick={() => choose('buy')}>
                {tr('ui.stockRebuild.061')}
              </button>
              <button type="button" className="is-sell" disabled={busy} aria-pressed={side === 'sell'} onClick={() => choose('sell')}>
                {tr('ui.stockRebuild.062')}
              </button>
            </div>
            <label>
              {side === 'buy' ? tr('ui.stockRebuild.063') : tr('ui.stockRebuild.064')}
              <input
                className="pvs-input ex-num"
                disabled={busy}
                inputMode="numeric"
                value={raw}
                onChange={(e) => {
                  setRaw(e.target.value)
                  reset()
                }}
              />
            </label>
            <label>
              {tr('ui.stockRebuild.053')}
              <input
                className="pvs-input ex-num"
                inputMode="numeric"
                disabled={busy}
                value={shares}
                onChange={(e) => {
                  setShares(e.target.value)
                  reset()
                }}
              />
            </label>
            <label>
              {tr('ui.stockRebuild.065')}
              <select
                className="pvs-input"
                value={tif}
                disabled={busy}
                onChange={(e) => {
                  setTif(e.target.value as Tif)
                  reset()
                }}
              >
                <option value="IOC">{tr('ui.stockRebuild.066')}</option>
                {!legacy && (
                  <>
                    <option value="1d">{tr('ui.stockRebuild.067')}</option>
                    <option value="3d">{tr('ui.stockRebuild.068')}</option>
                    <option value="7d">{tr('ui.stockRebuild.069')}</option>
                    <option value="GTC">{tr('ui.stockRebuild.070')}</option>
                  </>
                )}
              </select>
            </label>
            <div className="pvs-estimate">
              <div className="pvs-row">
                <span>{tr('ui.stockRebuild.071')}</span>
                <b className="ex-num">{fmt(cost)}</b>
              </div>
              <div className="ex-dim">
                {side === 'buy'
                  ? tr('ui.stockRebuild.072', { p1: fmt(reserved) })
                  : tr('ui.stockRebuild.073', { p1: fmt(canSell) })}
              </div>
            </div>
            {(error || invalid) && (
              <div role="alert" className="pvs-warn">
                {error || invalid}
              </div>
            )}
            {confirm && !invalid && (
              <div className="pvs-call">
                {tr('ui.stockRebuild.074', {
                  p1: side === 'buy' ? tr('ui.stockRebuild.075') : tr('ui.stockRebuild.076'),
                  p2: fmt(qty),
                  p3: stockName(code, quote?.nameKey ?? ''),
                  p4: fmt(price),
                })}
              </div>
            )}
            {more ? (
              <button type="button" className="pvs-btn is-deposit" onClick={p.onDeposit}>
                {tr('ui.stockRebuild.077')}
              </button>
            ) : (
              <button
                className="pvs-btn is-primary"
                disabled={busy || !!invalid}
                type="submit"
                data-sfx={confirm ? (side === 'buy' ? 'exchange-buy' : 'exchange-sell') : undefined}
                data-sfx-on={confirm ? 'success' : undefined}
              >
                {busy
                  ? tr('ui.stockRebuild.078')
                  : confirm
                    ? tr('ui.stockRebuild.079')
                    : side === 'buy'
                      ? tr('ui.stockRebuild.080')
                      : tr('ui.stockRebuild.081')}
              </button>
            )}
            {confirm && (
              <button type="button" className="pvs-btn" disabled={busy} onClick={reset}>
                {tr('ui.stockRebuild.082')}
              </button>
            )}
          </form>
        )}
        <div className="pvs-actions">
          <button type="button" className="pvs-btn" onClick={() => p.go('orders')}>
            {tr('ui.stockRebuild.083')}
          </button>
          {!legacy && (
            <button type="button" className="pvs-btn" onClick={p.onArena}>
              {tr('ui.stockRebuild.084')}
            </button>
          )}
        </div>
      </section>
      <div className="pvs-news">
        <NewsTicker news={snap.news} agents={snap.agents} onSelectCode={p.onSelectCode} />
      </div>
    </div>
  )
}

export function Journal(p: MarketProps) {
  const { snap, client } = p
  const [busy, setBusy] = useState('')
  const [err, setError] = useState('')
  const cancel = async (o: ExchangeOrder) => {
    if (busy) return
    setBusy(o.id)
    try {
      await client.cancelOrder(o.id)
      p.onRefresh()
      p.onToast(tr('ui.stockRebuild.085'))
      setError('')
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy('')
    }
  }
  return (
    <div className="pvs-scroll pvs-journal">
      <section className="pvs-panel">
        <div className="pvs-row">
          <h3>{tr('ui.stockRebuild.086')}</h3>
          <button type="button" className="pvs-btn" onClick={p.onArena}>
            {tr('ui.stockRebuild.084')}
          </button>
        </div>
        {snap.account.holdings.length === 0 && <div className="pvs-quiet">{tr('ui.stockRebuild.087')}</div>}
        {snap.account.holdings.map((h) => (
          <div className="pvs-record" key={h.code}>
            <b>{stockName(h.code, '')}</b>
            <span>{tr('ui.stockRebuild.056', { p1: h.qtyText ?? fmt(h.qty) })}</span>
            <span>
              {tr('ui.stockRebuild.088', {
                p1:
                  Number.isSafeInteger(h.availableUnits)
                    ? formatShareUnits(h.availableUnits!)
                    : fmt(h.ownedQty ?? h.availableQty ?? h.qty),
              })}
            </span>
            <span>{tr('ui.stockRebuild.089', { p1: fmt(h.value) })}</span>
            <span>{tr('ui.stockRebuild.090', { p1: fmt(h.avgCost) })}</span>
            <button
              type="button"
              className="pvs-btn"
              onClick={() => {
                p.onSelectCode(h.code)
                p.go('spot')
              }}
            >
              {tr('ui.stockRebuild.091')}
            </button>
          </div>
        ))}
      </section>
      <section className="pvs-panel">
        <h3>{tr('ui.stockRebuild.092')}</h3>
        {err && <p role="alert">{err}</p>}
        {snap.orders.length === 0 ? (
          <div className="pvs-quiet">{tr('ui.stockRebuild.093')}</div>
        ) : (
          snap.orders.map((o) => (
            <div className="pvs-record" key={o.id}>
              <b>
                {o.code} · {o.side === 'buy' ? tr('ui.stockRebuild.075') : tr('ui.stockRebuild.076')}
              </b>
              <span>{o.price ? fmt(o.price) : tr('ui.stockRebuild.094')}</span>
              <span>{tr('ui.stockRebuild.095', { p1: o.qty - o.qtyRemaining, p2: o.qty })}</span>
              <span>
                {o.expiresAt
                  ? tr('ui.stockRebuild.096', { p1: when(o.expiresAt) })
                  : o.tif === 'GTC'
                    ? tr('ui.stockRebuild.070')
                    : tr('ui.stockRebuild.066')}
              </span>
              <button type="button" className="pvs-btn" disabled={!!busy} onClick={() => void cancel(o)}>
                {busy === o.id ? tr('ui.stockRebuild.097') : tr('ui.stockRebuild.098')}
              </button>
            </div>
          ))
        )}
      </section>
      <section className="pvs-panel">
        <h3>{tr('ui.stockRebuild.099')}</h3>
        {snap.myTrades.length === 0 ? (
          <div className="pvs-quiet">{tr('ui.stockRebuild.100')}</div>
        ) : (
          snap.myTrades.map((t) => (
            <div className="pvs-record" key={t.id}>
              <b>{t.code}</b>
              <span>{t.side === 'buy' ? tr('ui.stockRebuild.075') : tr('ui.stockRebuild.076')}</span>
              <span>
                {fmt(t.qty)} × {fmt(t.price)}
              </span>
              <span>{when(t.ts)}</span>
            </div>
          ))
        )}
      </section>
    </div>
  )
}
