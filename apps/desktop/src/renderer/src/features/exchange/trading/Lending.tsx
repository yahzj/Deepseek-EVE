import { useEffect, useRef, useState } from 'react'
import { tr } from '../../../i18n/locale'
import { stockName } from '../texts'
import { fmt, parseQty, useMarketResource, when, type MarketProps } from './market'
import './lending.css'

type LoanKind = 'cash' | 'shares'
type LoanStatus = 'open' | 'active' | 'repaid' | 'defaulted' | 'cancelled' | 'expired'
type Action = 'offer' | 'take' | 'cancel' | 'repay'
type Tab = 'book' | 'mine' | 'history'
type Terms = {
  code: string
  kind: LoanKind
  amount: number
  fee: number
  hours: number
  price: number
  collateral: number
}
type Loan = Terms & {
  id: string
  status: LoanStatus
  role: 'lender' | 'borrower' | 'market'
  dueAt: number
  closedAt: number
}
type LendingView = { now: number; items: Loan[] }
type Intent = { action: 'offer'; terms: Terms } | { action: Exclude<Action, 'offer'>; terms: Loan }

const credits = (n: number) => tr('ui.stockLoan.017', { p1: fmt(n) })
const shares = (n: number) => tr('ui.stockLoan.018', { p1: fmt(n) })
const principal = (r: Terms) => (r.kind === 'cash' ? credits(r.amount) : shares(r.amount))
const pledge = (r: Terms) => (r.kind === 'cash' ? shares(r.collateral) : credits(r.collateral))
const due = (r: Terms) =>
  r.kind === 'cash' ? credits(r.amount + r.fee) : tr('ui.stockLoan.020', { p1: fmt(r.amount), p2: fmt(r.fee) })

function loanLabels() {
  return {
    open: tr('ui.stockLoan.030'),
    active: tr('ui.stockLoan.031'),
    repaid: tr('ui.stockLoan.032'),
    defaulted: tr('ui.stockLoan.033'),
    cancelled: tr('ui.stockLoan.034'),
    expired: tr('ui.stockLoan.035'),
  }
}

function LoanTerms({ row }: { row: Terms }) {
  return (
    <dl className="pvl-terms">
      <div>
        <dt>{tr('ui.stockLoan.039')}</dt>
        <dd>{credits(row.fee)}</dd>
      </div>
      <div>
        <dt>{tr('ui.stockLoan.040')}</dt>
        <dd>{tr('ui.stockLoan.019', { p1: row.hours })}</dd>
      </div>
      <div>
        <dt>{tr('ui.stockLoan.095')}</dt>
        <dd>{pledge(row)}</dd>
      </div>
      <div>
        <dt>{tr('ui.stockLoan.016')}</dt>
        <dd>{due(row)}</dd>
      </div>
    </dl>
  )
}

function loanReminder(i: Intent): string {
  const t = i.terms
  switch (i.action) {
    case 'offer':
      return tr('ui.stockLoan.068', { p1: principal(t) })
    case 'take':
      return tr('ui.stockLoan.069', { p1: principal(t), p2: pledge(t) })
    case 'cancel':
      return tr('ui.stockLoan.071', { p1: principal(t) })
    case 'repay':
      return tr('ui.stockLoan.070', { p1: due(t) })
  }
}

type LoanWarning = { message: string; need?: 'cash' | 'shares' }

function LoanConfirm({
  intent,
  warning,
  busy,
  back,
  confirm,
  deposit,
  buy,
}: {
  intent: Intent
  warning: LoanWarning | null
  busy: boolean
  back: () => void
  confirm: () => void
  deposit: () => void
  buy: () => void
}) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [intent])
  const { action, terms } = intent
  const submit = {
    offer: tr('ui.stockLoan.047'),
    take: tr('ui.stockLoan.048'),
    cancel: tr('ui.stockLoan.049'),
    repay: tr('ui.stockLoan.050'),
  }[action]
  const borrow = action === 'take'
  const cashNeeded = warning?.need === 'cash'
  const stockNeeded = warning?.need === 'shares'
  return (
    <section className="pvs-panel pvl-compose">
      <h3 ref={ref} tabIndex={-1}>
        {tr('ui.stockLoan.089')}
      </h3>
      <div className="pvl-row">
        <strong>{stockName(terms.code)}</strong>
        <b>{principal(terms)}</b>
      </div>
      <LoanTerms row={terms} />
      <p>{loanReminder(intent)}</p>
      {(borrow || action === 'offer') && (
        <>
          <p>{tr('ui.stockLoan.023')}</p>
          <p className="pvl-warn">{tr('ui.stockLoan.066')}</p>
          {borrow ? (
            <p>{terms.kind === 'cash' ? tr('ui.stockLoan.064') : tr('ui.stockLoan.065')}</p>
          ) : (
            <p>{tr('ui.stockLoan.067')}</p>
          )}
        </>
      )}
      {terms.kind === 'shares' && (borrow || action === 'repay') && <p>{tr('ui.stockLoan.074')}</p>}
      {warning && (
        <div className="pvl-row pvl-warn" role="alert">
          <span>{warning.message}</span>
          {cashNeeded && (
            <button type="button" className="pvs-btn is-deposit" onClick={deposit}>
              {tr('ui.stockLoan.078')}
            </button>
          )}
          {stockNeeded && (
            <button type="button" className="pvs-btn" onClick={buy}>
              {tr('ui.stockLoan.077')}
            </button>
          )}
        </div>
      )}
      <div className="pvl-row">
        <button type="button" className="pvs-btn" onClick={back} disabled={busy}>
          {tr('ui.stockLoan.052')}
        </button>
        <button type="button" className="pvs-btn is-primary" disabled={busy || !!warning} onClick={confirm}>
          {busy ? tr('ui.stockLoan.051') : submit}
        </button>
      </div>
    </section>
  )
}

function LoanRow({
  item,
  now,
  busy,
  review,
}: {
  item: Loan
  now: number
  busy: boolean
  review: (intent: Intent) => void
}) {
  const market = item.role === 'market'
  const borrowed = item.role === 'borrower'
  const open = item.status === 'open'
  const done = item.closedAt > 0
  const expired = !done && now >= item.dueAt
  const canRepay = borrowed && item.status === 'active'
  const action = market ? 'take' : canRepay ? 'repay' : 'cancel'
  return (
    <article className="pvl-listing">
      <div className="pvl-row">
        <strong>
          {stockName(item.code)} ·{' '}
          {market ? tr('ui.stockLoan.038') : borrowed ? tr('ui.stockLoan.036') : tr('ui.stockLoan.037')}{' '}
          {principal(item)}
        </strong>
        <span className={item.status === 'defaulted' ? 'pvl-warn' : 'pvl-status'}>
          {expired ? tr('ui.stockLoan.076') : loanLabels()[item.status]}
        </span>
      </div>
      <LoanTerms row={item} />
      {item.status === 'defaulted' && <p className="pvl-warn">{tr('ui.stockLoan.085')}</p>}
      <div className="pvl-row">
        <span className="pvl-time">
          {done ? tr('ui.stockLoan.043') : open ? tr('ui.stockLoan.041') : tr('ui.stockLoan.042')}{' '}
          {when(done ? item.closedAt : item.dueAt)}
        </span>
        {!done && (open || canRepay) && (
          <button
            type="button"
            className={market ? 'pvs-btn is-primary' : 'pvs-btn'}
            disabled={busy || expired}
            onClick={() => review({ action, terms: item })}
          >
            {market ? tr('ui.stockLoan.044') : canRepay ? tr('ui.stockLoan.046') : tr('ui.stockLoan.045')}
          </button>
        )}
      </div>
    </article>
  )
}

export function Lending(p: MarketProps) {
  const { snap, client, code, guest, onRequireLogin } = p
  const book = useMarketResource<LendingView>(client, '/lending', !guest)
  const [tab, setTab] = useState<Tab>('book')
  const [intent, setIntent] = useState<Intent | null>(null)
  const [kind, setKind] = useState<LoanKind>('cash')
  const [amountText, setAmount] = useState('')
  const [interestText, setFee] = useState('0')
  const [hoursText, setHours] = useState('24')
  useEffect(() => {
    setIntent(null)
    setAmount('')
  }, [client, code])
  if (guest) {
    return (
      <section className="pvs-panel pvl-compose">
        <h3>{tr('ui.stockLoan.001')}</h3>
        <p>{tr('ui.stockLoan.002')}</p>
        <div>
          <button type="button" className="pvs-btn is-primary" onClick={onRequireLogin}>
            {tr('ui.stockLoan.003')}
          </button>
        </div>
      </section>
    )
  }
  const items = book.data?.items ?? []
  const now = book.data?.now ?? 0
  const amount = parseQty(amountText)
  const fee = parseQty(interestText)
  const hours = parseQty(hoursText)
  const price = snap.stocks.find((s) => s.code === code)?.price ?? 0
  const holding = snap.account.holdings.find((h) => h.code === code)
  const available = holding?.availableQty ?? holding?.qty ?? 0
  const borrowed = items.filter((i) => i.role === 'borrower' && i.status === 'active')
  const reserved = (k: LoanKind) =>
    borrowed.reduce((n, i) => n + (i.kind === k && (k === 'cash' || i.code === code) ? i.amount : 0), 0)
  const cash = Math.max(0, snap.account.cash - reserved('cash'))
  const stock = Math.max(0, holding?.ownedQty ?? available - reserved('shares'))
  const isCash = kind === 'cash'
  const offerError = !price
    ? tr('ui.stockLoan.063')
    : amount < 1 || amount > (isCash ? 10_000_000_000 : 10_000_000)
      ? isCash
        ? tr('ui.stockLoan.057')
        : tr('ui.stockLoan.058')
      : !/^\d+$/.test(interestText) || !Number.isSafeInteger(Number(interestText)) || fee > 10_000_000_000
        ? tr('ui.stockLoan.059')
        : hours < 1 || hours > 168
          ? tr('ui.stockLoan.060')
          : isCash && cash < amount
            ? tr('ui.stockLoan.061')
            : !isCash && stock < amount
              ? tr('ui.stockLoan.062')
              : ''
  const collateral = offerError
    ? 0
    : isCash
      ? Math.ceil(((amount + fee) * 6) / (5 * price))
      : Math.ceil(((amount * price + fee) * 6) / 5)
  const terms: Terms = { code, kind, amount, fee, hours, price, collateral }

  function warningFor(i: Intent): LoanWarning | null {
    if (i.action === 'offer') {
      if (price !== i.terms.price || code !== i.terms.code) return { message: tr('ui.stockLoan.098') }
      return offerError ? { message: offerError } : null
    }
    const r = i.terms
    const latest = items.find((x) => x.id === r.id)
    if (!latest || latest.status !== r.status || r.dueAt <= now || r.code !== code)
      return { message: tr('ui.stockLoan.084') }
    if (i.action === 'take') {
      if (
        !price ||
        (r.kind === 'cash' ? r.collateral * price < r.amount + r.fee : r.collateral < r.amount * price + r.fee)
      )
        return { message: tr('ui.stockLoan.075') }
      if (r.kind === 'cash' && r.collateral > stock) return { message: tr('ui.stockLoan.062'), need: 'shares' }
      if (r.kind === 'shares' && r.collateral > cash) return { message: tr('ui.stockLoan.061'), need: 'cash' }
    }
    if (i.action === 'repay' && r.kind === 'cash' && r.amount + r.fee > snap.account.cash)
      return { message: tr('ui.stockLoan.072'), need: 'cash' }
    if (i.action === 'repay' && r.kind === 'shares' && r.amount > available)
      return { message: tr('ui.stockLoan.073'), need: 'shares' }
    return null
  }
  function send(i: Intent) {
    if (warningFor(i)) return
    const r = i.terms
    const fields =
      i.action === 'offer'
        ? { kind: r.kind, code: r.code, amount: r.amount, hours: r.hours, fee: r.fee, expectedPrice: r.price }
        : { id: i.terms.id }
    const notices = {
      offer: tr('ui.stockLoan.053'),
      take: tr('ui.stockLoan.054'),
      cancel: tr('ui.stockLoan.055'),
      repay: tr('ui.stockLoan.056'),
    }
    void book.send(i.action, fields, () => {
      setIntent(null)
      setTab(i.action === 'take' || i.action === 'offer' ? 'mine' : 'history')
      if (i.action === 'offer') setAmount('')
      p.onRefresh()
      p.onToast(notices[i.action])
    })
  }
  const tabs = {
    book: tr('ui.stockLoan.024'),
    mine: tr('ui.stockLoan.025'),
    history: tr('ui.stockLoan.026'),
  }
  const visible = items.filter(
    (i) =>
      i.code === code &&
      (tab === 'book' ? i.role === 'market' : tab === 'mine' ? !i.closedAt && i.role !== 'market' : !!i.closedAt),
  )
  return (
    <div className="pvl-root">
      {book.failure && (
        <div className="pvl-row pvl-alert" role="alert">
          <span>{book.failure}</span>
          <button className="pvs-btn" type="button" onClick={book.refresh}>
            {tr('ui.stockLoan.005')}
          </button>
        </div>
      )}
      <div className="pvl-grid">
        {intent ? (
          <LoanConfirm
            intent={intent}
            warning={warningFor(intent)}
            busy={book.busy}
            back={() => setIntent(null)}
            confirm={() => send(intent)}
            deposit={p.onDeposit}
            buy={() => p.go('spot')}
          />
        ) : (
          <section className="pvs-panel pvl-compose">
            <div className="pvl-row">
              <h3>{tr('ui.stockLoan.006')}</h3>
              <strong>{stockName(code)}</strong>
            </div>
            <div className="pvl-switch" role="group" aria-label={tr('ui.stockLoan.006')}>
              {(['cash', 'shares'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  className="pvs-btn"
                  aria-pressed={kind === k}
                  onClick={() => {
                    if (kind !== k) {
                      setKind(k)
                      setAmount('')
                    }
                  }}
                >
                  {k === 'cash' ? tr('ui.stockLoan.007') : tr('ui.stockLoan.008')}
                </button>
              ))}
            </div>
            <div className="pvl-row">
              <span>{tr('ui.stockLoan.013')}</span>
              <b>{isCash ? credits(cash) : shares(stock)}</b>
            </div>
            <label className="pvl-field">
              {isCash ? tr('ui.stockLoan.009') : tr('ui.stockLoan.010')}
              <input
                className="pvs-input"
                value={amountText}
                inputMode="numeric"
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <div className="pvl-fields">
              <label className="pvl-field">
                {tr('ui.stockLoan.011')}
                <input
                  className="pvs-input"
                  value={interestText}
                  inputMode="numeric"
                  onChange={(e) => setFee(e.target.value)}
                />
              </label>
              <label className="pvl-field">
                {tr('ui.stockLoan.012')}
                <input
                  className="pvs-input"
                  value={hoursText}
                  inputMode="numeric"
                  onChange={(e) => setHours(e.target.value)}
                />
              </label>
            </div>
            <div className="pvl-row">
              <span>{tr('ui.stockLoan.014')}</span>
              <b>{credits(price)}</b>
            </div>
            <div className="pvl-row">
              <span>{tr('ui.stockLoan.015')}</span>
              <b>{collateral ? pledge(terms) : '—'}</b>
            </div>
            {!!offerError && !!amountText && (
              <p role="alert" className="pvl-warn">
                {offerError}
              </p>
            )}
            <button
              type="button"
              className="pvs-btn is-primary"
              disabled={!!offerError || book.busy || !book.data}
              onClick={() => setIntent({ action: 'offer', terms })}
            >
              {tr('ui.stockLoan.021')}
            </button>
            <details className="pvl-rules">
              <summary>{tr('ui.stockLoan.083')}</summary>
              <p>{tr('ui.stockLoan.022')}</p>
              <p>{tr('ui.stockLoan.023')}</p>
              <p>{tr('ui.stockLoan.066')}</p>
              <p>{tr('ui.stockLoan.067')}</p>
            </details>
          </section>
        )}
        <section className="pvs-panel pvl-ledger" aria-label={tr('ui.stockLoan.001')}>
          <div className="pvl-row">
            <div className="pvl-switch" role="group" aria-label={tr('ui.stockLoan.001')}>
              {(Object.keys(tabs) as Tab[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  className="pvs-btn"
                  aria-pressed={tab === k}
                  disabled={book.busy}
                  onClick={() => {
                    setTab(k)
                    setIntent(null)
                  }}
                >
                  {tabs[k]}
                </button>
              ))}
            </div>
            <button className="pvs-btn" type="button" onClick={book.refresh}>
              {tr('ui.stockLoan.005')}
            </button>
          </div>
          {tab === 'history' && <p>{tr('ui.stockLoan.082')}</p>}
          {visible.length
            ? visible.map((item) => (
                <LoanRow key={item.id} item={item} now={now} busy={book.busy} review={setIntent} />
              ))
            : !book.failure && (
                <p className="pvl-empty" role="status">
                  {!book.data
                    ? tr('ui.stockLoan.004')
                    : tab === 'book'
                      ? tr('ui.stockLoan.027')
                      : tab === 'mine'
                        ? tr('ui.stockLoan.028')
                        : tr('ui.stockLoan.029')}
                </p>
              )}
        </section>
      </div>
    </div>
  )
}
