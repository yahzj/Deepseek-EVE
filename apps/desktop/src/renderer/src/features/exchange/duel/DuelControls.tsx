import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, ChevronLeft, ChevronRight, Minus, Plus, X } from 'lucide-react'
import { amount, MAX_SHARE_UNITS, shareUnits } from '../format'
import { stockName } from '../texts'
import { when } from '../trading/market'
import { maxShares, natural, shareQuantity, sharesOf } from './duelModel'
import { D } from './duelText'
import type { DuelProps } from './duelTypes'
import type { DuelSession } from './useDuel'

export function DuelModal({
  title,
  children,
  onClose,
  footer,
  wide,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  footer?: ReactNode
  wide?: boolean
}) {
  const heading = useId()
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const previous = document.activeElement
    node.showModal()
    return () => {
      node.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])
  return createPortal(
    <dialog
      ref={ref}
      className={'xd xd-modal' + (wide ? ' xd-wide' : '')}
      aria-labelledby={heading}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="xd-dialog">
        <header className="xd-line">
          <h2 id={heading}>{title}</h2>
          <button type="button" className="xd-icon" aria-label={D.close} onClick={onClose}>
            <X size={17} aria-hidden />
          </button>
        </header>
        <div className="xd-modal-body">{children}</div>
        {footer && <footer className="xd-actions">{footer}</footer>}
      </div>
    </dialog>,
    document.body,
  )
}

export function DuelNotice({ session }: { session: DuelSession }) {
  if (!session.problem && !session.unconfirmed) return null
  return (
    <div role="alert" className="xd-alert">
      <AlertCircle size={17} aria-hidden />
      <span>{session.unconfirmed ? D.unknown : session.problem}</span>
      <button
        type="button"
        className="xd-button"
        disabled={session.busy}
        onClick={session.unconfirmed ? session.retry : session.refresh}
      >
        {session.unconfirmed ? D.retrySame : D.refresh}
      </button>
    </div>
  )
}

export function chooseAction(props: DuelProps): { text: string; hint: string; run?: () => void } | null {
  const { guest, onRequireLogin, snap, code, onBuy, ipoPhase } = props
  const h = sharesOf(snap, code)
  const run = () => onBuy(code)
  if (guest) return { text: D.login, hint: D.guest, run: onRequireLogin }
  if (ipoPhase === 'loading') return { text: D.refreshing, hint: '' }
  if (!code) return { text: D.noCode, hint: D.noCode }
  if (ipoPhase === 'failed') return { text: D.checkMarket, hint: D.failedIpo, run }
  if (ipoPhase === 'open') {
    const { myBid: bid, offer } = props
    const deadline = offer && offer.endAt > 0 ? when(offer.endAt) : ''
    if (bid?.status === 'active') {
      const qty = amount(bid.qty)
      const frozen = amount(bid.frozen)
      return { text: D.viewIpo, hint: deadline ? D.bidUntil(qty, frozen, deadline) : D.bidOpen(qty, frozen), run }
    }
    const full = offer && offer.offeredQty > 0 && offer.subscribedQty >= offer.offeredQty
    return { text: D.toIpo, hint: full && deadline ? D.fullOffer(deadline) : D.ipo, run }
  }
  if (snap.stocks.find((item) => item.code === code)?.halted) return { text: D.checkMarket, hint: D.halted, run }
  if (h.available >= 1) return null
  if (h.available > 0) return { text: D.buy, hint: D.needWhole, run }
  if (h.pending) return { text: D.checkBuy, hint: D.waitBuy, run: props.onOrders ?? run }
  if (h.total) return { text: D.checkHold, hint: D.noFree, run: props.onOrders ?? run }
  return { text: D.buy, hint: snap.account.cash <= 0 ? D.noCash : D.emptyHint, run }
}

export function stakeIssue(qty: number, available: number): string {
  const units = shareUnits(qty)
  const availableUnits = shareUnits(Math.min(available, maxShares))
  if (!(Number.isSafeInteger(qty) && qty > 0 && units > 0 && units <= MAX_SHARE_UNITS)) return D.qtyError(amount(maxShares))
  if (!Number.isFinite(availableUnits)) return D.notEnough(amount(qty), amount(available))
  return units > availableUnits ? D.notEnough(amount(qty), amount(available)) : ''
}

export function WholeShareInput({
  label, text, setText, limit, disabled, statusId,
}: {
  label: string
  text: string
  setText: (value: string) => void
  limit: number
  disabled: boolean
  statusId?: string
}) {
  const qty = natural(text)
  return (
    <div className="xd-stepper" role="group" aria-label={label}>
      <button type="button" aria-label={D.minusQty} disabled={disabled || !(qty > 1)}
        onClick={() => setText(String(qty - 1))}>
        <Minus size={15} aria-hidden />
      </button>
      <input
        aria-label={label}
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        maxLength={8}
        value={text}
        disabled={disabled}
        aria-describedby={statusId}
        aria-invalid={!(qty > 0 && qty <= limit)}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="button" aria-label={D.moreQty} disabled={disabled || limit < 1 || qty >= limit}
        onClick={() => setText(String(qty > 0 ? qty + 1 : 1))}>
        <Plus size={15} aria-hidden />
      </button>
    </div>
  )
}

export function StockAndStake({
  props,
  text,
  setText,
  locked,
  canEdit = true,
  extra,
}: {
  props: DuelProps
  text: string
  setText: (value: string) => void
  locked?: boolean
  canEdit?: boolean
  extra?: ReactNode
}) {
  const { snap, code, onSelectCode } = props
  const shares = sharesOf(snap, code)
  const qty = locked ? shareQuantity(text) : natural(text)
  const limit = Math.min(Math.floor(shares.available), maxShares)
  const issue = !locked && canEdit ? stakeIssue(qty, limit) : ''
  const statusId = useId()
  return (
    <div className="xd-stake">
      {locked ? (
        <div className="xd-line">
          <strong>{stockName(code)}</strong>
          <span className="xd-small">{code}</span>
        </div>
      ) : (
        <label className="xd-control">
          <span>{D.stock}</span>
          <select value={code} disabled={locked} onChange={(e) => onSelectCode(e.target.value)}>
            {!snap.stocks.some((s) => s.code === code) && (
              <option value={code}>{code ? stockName(code) : D.noCode}</option>
            )}
            {snap.stocks.map((s) => (
              <option key={s.code} value={s.code}>
                {stockName(s.code, s.nameKey)} · {s.code}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="xd-figures">
        <span>
          {D.owned}
          <strong>{amount(shares.total)}</strong>
        </span>
        <span>
          {D.available}
          <strong>{amount(shares.available)}</strong>
        </span>
        <span>
          {D.locked}
          <strong>{amount(Math.max(0, shares.total - shares.available))}</strong>
        </span>
      </div>
      {locked ? (
        <div className="xd-line">
          <span>{Number.isInteger(qty) ? D.stake : D.sharesLabel}</span>
          <strong>{D.shares(amount(qty))}</strong>
        </div>
      ) : (
        <div className="xd-control">
          <span>{D.stake}</span>
          <WholeShareInput label={D.stake} text={text} setText={setText} limit={limit}
            disabled={!canEdit || limit < 1} statusId={statusId} />
          {canEdit && limit >= 1 && (
            <div className="xd-presets">
              {[1, 5, 10, 50, 100].map((n) => (
                <button
                  type="button"
                  key={n}
                  className="xd-chip"
                  aria-label={D.switchQty(n)}
                  aria-pressed={qty === n}
                  disabled={n > limit}
                  onClick={() => setText(String(n))}
                >
                  {D.shares(n)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div id={statusId} className="xd-preview">
        {issue ? (
          <span className="xd-warn" role="alert">
            {issue}
          </span>
        ) : (
          (canEdit || locked) && (
            <>
              <div className="xd-line">
                <span>{D.earn}</span>
                <strong className="xd-good">{D.shares(amount(shares.total + qty))}</strong>
              </div>
              <div className="xd-line">
                <span>{D.risk}</span>
                <strong className={qty === shares.total ? 'xd-warn' : 'xd-danger'}>
                  {D.shares(amount(Math.max(0, shares.total - qty)))}
                </strong>
              </div>
            </>
          )
        )}
      </div>
      {extra}
    </div>
  )
}

export function GuideContent({ step }: { step: number }) {
  const content = [
    [D.teach1, D.tip1],
    [D.teach2, D.tip2],
    [D.teach3, D.tip3],
    [D.teach4, D.tip4],
    [D.teach5, D.tip5],
    [D.teach6, D.tip6],
  ][step]
  return (
    <div className="xd-guide" aria-live="polite">
      <h3>{content[0]}</h3>
      <p>{content[1]}</p>
      {step === 2 && (
        <div className="xd-example">
          {[D.seatDock, D.seatLab, D.seatTrade].map((label, i) => (
            <div key={label}>
              <span>{label}</span>
              <b>
                {[2, 1, 2][i]} ∶ {[3, 1, 1][i]}
              </b>
              <strong className={i === 0 ? 'xd-danger' : 'xd-good'}>{i === 0 ? D.theirs : D.mine}</strong>
              {i === 1 && <span className="xd-warn">{D.insider}</span>}
            </div>
          ))}
        </div>
      )}
      {step === 5 && <p>{D.botRivals}</p>}
    </div>
  )
}

export function GuideSteps({
  step,
  select,
  close,
}: {
  step: number
  select: (v: number) => void
  close: () => void
}) {
  return (
    <>
      <span className="xd-guide-count">{D.stepCounter(step + 1, 6)}</span>
      <button type="button" className="xd-button" disabled={step === 0} onClick={() => select(step - 1)}>
        <ChevronLeft size={14} aria-hidden />
        {D.prev}
      </button>
      <button
        type="button"
        className="xd-button xd-primary"
        onClick={() => (step === 5 ? close() : select(step + 1))}
      >
        {step === 5 ? D.ok : D.forward}
        <ChevronRight size={14} aria-hidden />
      </button>
    </>
  )
}
