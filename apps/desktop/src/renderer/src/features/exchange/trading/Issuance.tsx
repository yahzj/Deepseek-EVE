import { useId, useState } from 'react'
import { tr } from '../../../i18n/locale'
import { stockName } from '../texts'
import { ReferenceHistory } from './ReferenceHistory'
import { fmt, parseQty, when, type Issue, type MarketProps, type useMarketResource } from './market'
import './issuance.css'

type Props = MarketProps & { issue: ReturnType<typeof useMarketResource<Issue>> }
type LoadedProps = Props & { offer: Issue }
type Intent = 'bid' | 'cancel'

const shares = (n: number) => tr('ui.stockOffer.013', { p1: fmt(n) })
const credits = (n: number) => tr('ui.stockOffer.063', { p1: fmt(n) })

function OfferOverview({ offer, client }: { offer: Issue; client: MarketProps['client'] }) {
  const open = offer.phase === 'open'
  const listed = offer.phase === 'listed'
  const ratio = Math.max(0, offer.subscribedQty / Math.max(1, offer.offeredQty))
  const threshold = offer.minQty / Math.max(1, offer.offeredQty)
  const missing = offer.minQty - offer.subscribedQty
  return (
    <section className="pvs-panel pvipo-info">
      <div className="pvipo-head">
        <h3>
          {stockName(offer.code)} <span>{offer.code}</span>
        </h3>
        <ReferenceHistory client={client} code={offer.code} marketId={offer.marketId}/>
        <span className={open ? 'pvipo-open' : listed ? 'pvipo-listed' : 'pvipo-end'}>
          {open ? tr('ui.stockOffer.005') : listed ? tr('ui.stockOffer.006') : tr('ui.stockOffer.007')}
        </span>
      </div>
      <div className="pvipo-row pvipo-time">
        <span>{open ? tr('ui.stockOffer.008') : tr('ui.stockOffer.009')}</span>
        <time dateTime={new Date(offer.endAt).toISOString()}>{when(offer.endAt)}</time>
      </div>
      <dl className="pvipo-metrics">
        <div>
          <dt>{tr('ui.stockOffer.010')}</dt>
          <dd>{credits(offer.floorPrice)}</dd>
        </div>
        <div>
          <dt>{tr('ui.stockOffer.011')}</dt>
          <dd>{shares(offer.offeredQty)}</dd>
        </div>
        <div>
          <dt>{tr('ui.stockOffer.012')}</dt>
          <dd>{shares(offer.maxPerAccount)}</dd>
        </div>
      </dl>
      <div className="pvipo-progress">
        <div className="pvipo-row">
          <strong>{tr('ui.stockOffer.014', { p1: fmt(offer.subscribedQty) })}</strong>
          <span>{fmt(ratio * 100)}%</span>
        </div>
        <div
          className="pvipo-track"
          role="meter"
          aria-label={tr('ui.stockOffer.072')}
          aria-valuemin={0}
          aria-valuemax={offer.offeredQty}
          aria-valuenow={Math.min(offer.offeredQty, offer.subscribedQty)}
          aria-valuetext={shares(offer.subscribedQty)}
        >
          <span style={{ width: `${Math.min(100, ratio * 100)}%` }} />
          <i style={{ left: `${threshold * 100}%` }} />
        </div>
        <div className="pvipo-row pvipo-note">
          <span>
            {tr('ui.stockOffer.017', { p1: fmt(offer.minQty) })} · {fmt(threshold * 100)}%
          </span>
          <b>{missing > 0 ? tr('ui.stockOffer.015', { p1: fmt(missing) }) : tr('ui.stockOffer.016')}</b>
        </div>
        {open && ratio >= 1 && <p className="pvipo-note">{tr('ui.stockOffer.073')}</p>}
      </div>
      <ol className="pvipo-rules">
        <li>{tr('ui.stockOffer.018')}</li>
        <li>{tr('ui.stockOffer.019')}</li>
        <li>{tr('ui.stockOffer.020')}</li>
        <li>{tr('ui.stockOffer.064')}</li>
      </ol>
    </section>
  )
}

function OfferForm({ offer, issue, onDeposit, onRefresh, onToast, snap }: LoadedProps) {
  const active = offer.myBid?.status === 'active' ? offer.myBid : undefined
  const [price, setPrice] = useState(String(active?.price ?? offer.floorPrice))
  const [qty, setQty] = useState(String(active?.qty ?? 1))
  const [intent, setIntent] = useState<Intent | null>(null)
  const priceN = parseQty(price)
  const qtyN = parseQty(qty)
  const frozen = priceN * qtyN
  const cash = snap.account.cash
  const remaining = cash + (active?.frozen ?? 0) - frozen
  const priceBad = priceN < offer.floorPrice
  const qtyBad = qtyN < 1 || qtyN > offer.maxPerAccount
  const overflow = !Number.isSafeInteger(frozen)
  const hasCost = !(priceBad || qtyBad || overflow)
  const same = active?.qty === qtyN && active?.price === priceN
  const short = hasCost && remaining < 0
  const hint = useId()
  const busy = issue.busy
  const invalid =
    snap.account.debt > 0
      ? tr('ui.stockOffer.061')
      : priceBad
        ? tr('ui.stockOffer.028', { p1: fmt(offer.floorPrice) })
        : qtyBad
          ? tr('ui.stockOffer.029', { p1: fmt(offer.maxPerAccount) })
          : overflow
            ? tr('ui.stockOffer.068')
            : short
              ? tr('ui.stockOffer.030', { p1: fmt(-remaining) })
              : ''
  const confirm = (action: Intent) => {
    if (busy || (action === 'bid' ? !!invalid || same : !active)) return
    const fields =
      action === 'bid' ? { startAt: offer.startAt, price: priceN, qty: qtyN } : { startAt: offer.startAt }
    void issue.send(action, fields, () => {
      setIntent(null)
      onRefresh()
      onToast(action === 'bid' ? tr('ui.stockOffer.042') : tr('ui.stockOffer.043'))
    })
  }
  return (
    <section className="pvs-panel pvipo-bid" aria-busy={busy}>
      <div className="pvipo-head">
        <h3>{tr('ui.stockOffer.021')}</h3>
      </div>
      {active && (
        <p className="pvipo-hint">
          {tr('ui.stockOffer.044', {
            p1: fmt(active.qty),
            p2: fmt(active.price),
            p3: fmt(active.frozen),
          })}
        </p>
      )}
      {offer.myBid?.status === 'cancelled' && <p className="pvipo-note">{tr('ui.stockOffer.045')}</p>}
      <div className="pvipo-fields">
        <label>
          {tr('ui.stockOffer.023')}
          <input
            className="pvs-input"
            inputMode="numeric"
            maxLength={10}
            autoComplete="off"
            aria-invalid={priceBad}
            aria-describedby={hint}
            value={price}
            disabled={busy || intent !== null}
            onChange={(e) => setPrice(e.currentTarget.value)}
          />
        </label>
        <label>
          {tr('ui.stockOffer.024')}
          <input
            className="pvs-input"
            inputMode="numeric"
            maxLength={10}
            autoComplete="off"
            aria-invalid={qtyBad}
            aria-describedby={hint}
            value={qty}
            disabled={busy || intent !== null}
            onChange={(e) => setQty(e.currentTarget.value)}
          />
        </label>
      </div>
      <dl className="pvipo-list">
        <div>
          <dt>{tr('ui.stockOffer.025')}</dt>
          <dd>{credits(cash)}</dd>
        </div>
        <div>
          <dt>{tr('ui.stockOffer.026')}</dt>
          <dd>{hasCost ? credits(frozen) : '—'}</dd>
        </div>
        <div>
          <dt>{tr('ui.stockOffer.027')}</dt>
          <dd>{hasCost && !short ? credits(remaining) : '—'}</dd>
        </div>
      </dl>
      <div id={hint} className="pvipo-warn" aria-live="polite">
        {intent === 'cancel' ? '' : invalid}
      </div>
      {intent ? (
        <div className="pvipo-verify">
          <p role="status">
            {intent === 'cancel'
              ? tr('ui.stockOffer.040', { p1: fmt(active?.frozen ?? 0) })
              : tr('ui.stockOffer.041', { p1: fmt(priceN), p2: fmt(qtyN), p3: fmt(frozen) })}
          </p>
          {active && intent === 'bid' && <p>{tr('ui.stockOffer.065')}</p>}
          <div className="pvipo-actions">
            <button className="pvs-btn" type="button" disabled={busy} onClick={() => setIntent(null)}>
              {tr('ui.stockOffer.039')}
            </button>
            <button
              className="pvs-btn is-primary"
              type="button"
              disabled={busy || (intent === 'bid' && !!invalid)}
              onClick={() => confirm(intent)}
            >
              {busy
                ? tr('ui.stockOffer.036')
                : intent === 'bid'
                  ? tr('ui.stockOffer.037')
                  : tr('ui.stockOffer.038')}
            </button>
          </div>
        </div>
      ) : (
        <div className="pvipo-actions">
          {active && (
            <button className="pvs-btn" type="button" disabled={busy} onClick={() => setIntent('cancel')}>
              {tr('ui.stockOffer.035')}
            </button>
          )}
          {short && (
            <button className="pvs-btn" type="button" disabled={busy} onClick={onDeposit}>
              {tr('ui.stockOffer.031')}
            </button>
          )}
          <button
            className="pvs-btn is-primary"
            type="button"
            disabled={busy || same || !!invalid}
            onClick={() => setIntent('bid')}
          >
            {same ? tr('ui.stockOffer.032') : active ? tr('ui.stockOffer.034') : tr('ui.stockOffer.033')}
          </button>
        </div>
      )}
    </section>
  )
}

function OfferResult({ offer, guest, onRequireLogin, go, onSelectCode, onArena }: LoadedProps) {
  const bid = guest ? undefined : offer.myBid
  const listed = offer.phase === 'listed'
  const paid = bid?.paid ?? 0
  const release = bid ? bid.price * bid.qty - paid : 0
  const got = bid?.allocated ?? 0
  const visit = (arena: boolean) => {
    onSelectCode(offer.code)
    if (arena) onArena()
    else go('spot')
  }
  return (
    <section className="pvs-panel pvipo-result">
      <h3>{tr('ui.stockOffer.066')}</h3>
      {listed ? (
        <dl className="pvipo-list">
          <div>
            <dt>{tr('ui.stockOffer.048')}</dt>
            <dd>{credits(offer.issuePrice)}</dd>
          </div>
          <div>
            <dt>{tr('ui.stockOffer.049')}</dt>
            <dd>{shares(offer.issuedQty)}</dd>
          </div>
        </dl>
      ) : (
        <>
          <p>{tr('ui.stockOffer.057', { p1: fmt(offer.minQty) })}</p>
          <div className="pvipo-row">
            <span>{tr('ui.stockOffer.058')}</span>
            <b>{when(offer.nextAt)}</b>
          </div>
        </>
      )}
      {!guest &&
        (bid?.status === 'cancelled' ? (
          <p>{tr('ui.stockOffer.071')}</p>
        ) : !bid ? (
          <p>{tr('ui.stockOffer.054')}</p>
        ) : !listed ? (
          <p>{tr('ui.stockOffer.059', { p1: fmt(release) })}</p>
        ) : (
          <>
            {got > 0 ? (
              <strong className="pvipo-allot">{tr('ui.stockOffer.050', { p1: fmt(got) })}</strong>
            ) : (
              <p>{tr('ui.stockOffer.053')}</p>
            )}
            <dl className="pvipo-list">
              <div>
                <dt>{tr('ui.stockOffer.051')}</dt>
                <dd>{credits(paid)}</dd>
              </div>
              <div>
                <dt>{tr('ui.stockOffer.052')}</dt>
                <dd>{credits(release)}</dd>
              </div>
            </dl>
          </>
        ))}
      <div className="pvipo-actions">
        {guest && (
          <button className="pvs-btn" type="button" onClick={onRequireLogin}>
            {tr('ui.stockOffer.047')}
          </button>
        )}
        {listed && (
          <button className="pvs-btn" type="button" onClick={() => visit(false)}>
            {guest ? tr('ui.stockOffer.069') : tr('ui.stockOffer.055')}
          </button>
        )}
        {got > 0 && (
          <button className="pvs-btn is-primary" type="button" onClick={() => visit(true)}>
            {tr('ui.stockOffer.056')}
          </button>
        )}
      </div>
    </section>
  )
}

export function Issuance(p: Props) {
  const { issue, guest, onRequireLogin } = p
  const offer = issue.data
  const bid = offer?.myBid
  const disabled = !p.client.pvpRequest || (offer && (!offer.enabled || offer.phase === 'disabled'))
  if (!offer || disabled) {
    return (
      <section className="pvs-panel pvipo-empty">
        <h3>{tr('ui.stockOffer.001')}</h3>
        <p role="status">{issue.failure || (disabled ? tr('ui.stockOffer.003') : tr('ui.stockOffer.002'))}</p>
        {p.client.pvpRequest && (
          <button type="button" className="pvs-btn" onClick={issue.refresh}>
            {tr('ui.stockOffer.004')}
          </button>
        )}
      </section>
    )
  }
  return (
    <div className="pvipo-root" aria-label={tr('ui.stockOffer.001')}>
      {issue.failure && (
        <div className="pvipo-row pvipo-hint pvipo-warn" role="alert">
          <span>{issue.failure}</span>
          <button type="button" className="pvs-btn" onClick={issue.refresh}>
            {tr('ui.stockOffer.004')}
          </button>
        </div>
      )}
      <div className="pvipo-grid">
        <OfferOverview offer={offer} client={p.client} />
        {offer.phase !== 'open' ? (
          <OfferResult {...p} offer={offer} />
        ) : guest ? (
          <section className="pvs-panel pvipo-empty">
            <p>{tr('ui.stockOffer.046')}</p>
            <button type="button" className="pvs-btn is-primary" onClick={onRequireLogin}>
              {tr('ui.stockOffer.047')}
            </button>
          </section>
        ) : (
          <OfferForm
            key={`${offer.marketId}-${offer.startAt}-${bid?.status}-${bid?.qty}-${bid?.price}`}
            {...p}
            offer={offer}
          />
        )}
      </div>
    </div>
  )
}
