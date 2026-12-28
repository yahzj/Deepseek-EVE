import { Check, Route } from 'lucide-react'
import { tr } from '../../../i18n/locale'
import { fmt, type Issue } from '../trading/market'
import { duelJourney, offerJourney, type JourneyState } from '../journey'
import { sharesOf } from '../duel/duelModel'
import type { DuelProps } from '../duel/duelTypes'
import './exchangeJourney.css'

type Tone = 'primary' | 'gold'

interface Step {
  id: string
  label: string
  state: JourneyState
  hint?: string
}

interface Action {
  label: string
  onClick: () => void
  tone?: Tone
  disabled?: boolean
}

function JourneyRail({
  title,
  steps,
  detail,
  action,
}: {
  title: string
  steps: Step[]
  detail: string
  action?: Action
}) {
  const done = steps.filter((step) => step.state === 'done').length
  return (
    <section className="ex-journey" aria-label={title}>
      <div className="ex-journey-top">
        <strong className="ex-journey-title">
          <Route size={14} aria-hidden />
          {title}
        </strong>
        <span className="ex-journey-count ex-num" aria-label={`${done}/${steps.length}`}>
          {done} / {steps.length}
        </span>
      </div>
      <ol className="ex-journey-track">
        {steps.map((step, index) => (
          <li
            key={step.id}
            className={`ex-journey-step is-${step.state}`}
            aria-current={step.state === 'active' ? 'step' : undefined}
            title={step.hint}
          >
            <span className="ex-journey-mark" aria-hidden>
              {step.state === 'done' ? <Check size={13} /> : index + 1}
            </span>
            <span className="ex-journey-label">
              {step.label}
              {step.state === 'done' && <span className="ex-sr-only"> · {tr('ui.stockJourney.003')}</span>}
            </span>
          </li>
        ))}
      </ol>
      <div className="ex-journey-now">
        <p role="status">{detail}</p>
        {action && (
          <button
            type="button"
            className={`ex-journey-action${action.tone === 'gold' ? ' is-gold' : ''}`}
            disabled={action.disabled}
            onClick={action.onClick}
          >
            {action.label}
          </button>
        )}
      </div>
    </section>
  )
}

export function DuelJourney({
  props,
  reviewed,
  reviewable,
  queued,
  joinConfirmed,
  matchDisabled,
  entryAction,
  needsDeposit,
  busy,
  onReview,
  onMatch,
}: {
  props: DuelProps
  reviewed: boolean
  reviewable: boolean
  queued: boolean
  joinConfirmed: boolean
  matchDisabled: boolean
  entryAction: { text: string; hint: string; run: () => void } | null
  needsDeposit: boolean
  busy: boolean
  onReview: () => void
  onMatch: () => void
}) {
  if (props.guest) return null
  const { snap, code } = props
  const held = sharesOf(snap, code)
  const quote = snap.stocks.find((item) => item.code === code)
  const bid = props.myBid?.status === 'active' ? props.myBid : undefined
  const model = duelJourney({
    needsDeposit,
    cash: snap.account.cash,
    frozen: snap.account.frozen,
    hasAnyHolding: snap.account.holdings.some((item) => Math.max(item.qty ?? 0, item.units ?? 0) > 0),
    available: queued ? held.available : Math.floor(held.available),
    pendingBuy: held.pending,
    activeBid: !!bid,
    phase: props.ipoPhase ?? 'loading',
    halted: !!quote?.halted,
    reviewed,
    queued,
  })
  const steps: Step[] = [
    {
      id: 'fund',
      label: tr('ui.stockJourney.004'),
      state: model.fund,
      hint: model.fund === 'done' ? tr('ui.stockJourney.009', { p1: fmt(snap.account.cash) }) : undefined,
    },
    {
      id: 'stock',
      label: tr('ui.stockJourney.005'),
      state: model.stock,
      hint: model.stock === 'done' ? tr('ui.stockJourney.014', { p1: fmt(held.available) }) : undefined,
    },
    {
      id: 'board',
      label: tr('ui.stockJourney.006'),
      state: model.board,
      hint: model.board === 'done' ? tr('ui.stockJourney.017') : undefined,
    },
    { id: 'match', label: tr('ui.stockJourney.007'), state: model.match },
  ]
  const current = steps.find((step) => step.state === 'active') ?? steps.find((step) => step.state === 'todo') ?? steps[3]!
  let detail = ''
  let action: Action | undefined
  if (entryAction && !queued && (current.id === 'fund' || current.id === 'stock')) {
    detail = entryAction.hint
    action = { label: entryAction.text, onClick: entryAction.run, tone: needsDeposit ? 'gold' : 'primary', disabled: busy }
  } else if (current.id === 'fund') {
    detail = tr('ui.stockJourney.008')
    action = { label: tr('ui.stockJourney.021'), onClick: props.onDeposit, tone: 'gold' }
  } else if (current.id === 'stock') {
    const cases = {
      'open-new': [tr('ui.stockJourney.010'), tr('ui.stockJourney.022'), () => props.onBuy(code)],
      'open-bid': [
        tr('ui.stockJourney.011', { p1: fmt(bid?.frozen ?? 0) }),
        tr('ui.stockJourney.023'),
        () => props.onBuy(code),
      ],
      'listed-buy': [tr('ui.stockJourney.013'), tr('ui.stockJourney.024'), () => props.onBuy(code)],
      'listed-pending': [
        tr('ui.stockJourney.012'),
        tr('ui.stockJourney.025'),
        props.onOrders ?? (() => props.onBuy(code)),
      ],
      failed: [tr('ui.stockJourney.015'), tr('ui.stockJourney.023'), () => props.onBuy(code)],
      waiting: [tr('ui.stockJourney.042'), '', undefined],
      owned: ['', '', undefined],
    } as const
    const item = cases[model.stockCase]
    detail = item[0]
    if (item[1]) action = { label: item[1], onClick: item[2] as () => void }
  } else if (current.id === 'board') {
    detail = reviewable ? tr('ui.stockJourney.016') : tr('ui.stockJourney.044')
    if (model.board === 'active' && reviewable) {
      action = { label: tr('ui.stockJourney.026'), onClick: onReview }
    }
  } else {
    if (queued) detail = tr('ui.stockJourney.018')
    else if (model.match === 'active') {
      detail = tr('ui.stockJourney.019')
      action = {
        label: joinConfirmed ? tr('ui.stockJourney.045') : tr('ui.stockJourney.027'),
        onClick: onMatch,
        disabled: matchDisabled,
      }
    } else detail = tr('ui.stockJourney.020')
  }
  return <JourneyRail title={tr('ui.stockJourney.001')} steps={steps} detail={detail} action={action} />
}

export function OfferJourney({
  offer,
  cash,
  onDeposit,
  onArena,
  onSpot,
}: {
  offer: Issue
  cash: number
  onDeposit: () => void
  onArena: () => void
  onSpot: () => void
}) {
  if (offer.phase !== 'open' && offer.phase !== 'listed') return null
  const activeBid = offer.myBid?.status === 'active' ? offer.myBid : undefined
  const allocated = offer.myBid?.allocated ?? 0
  const model = offerJourney({
    cash,
    floorPrice: offer.floorPrice,
    phase: offer.phase,
    activeBid: !!activeBid,
    allocated,
  })
  const steps: Step[] = [
    {
      id: 'fund',
      label: tr('ui.stockJourney.028'),
      state: model.fund,
      hint: model.fund === 'done' ? tr('ui.stockJourney.009', { p1: fmt(cash) }) : undefined,
    },
    {
      id: 'apply',
      label: tr('ui.stockJourney.029'),
      state: model.apply,
      hint: activeBid
        ? tr('ui.stockJourney.034', { p1: fmt(activeBid.qty), p2: fmt(activeBid.frozen) })
        : offer.phase === 'listed'
          ? tr('ui.stockJourney.035')
          : undefined,
    },
    {
      id: 'allot',
      label: tr('ui.stockJourney.030'),
      state: model.allot,
      hint: model.allot === 'done' ? tr('ui.stockJourney.037', { p1: fmt(allocated) }) : undefined,
    },
    { id: 'duel', label: tr('ui.stockJourney.031'), state: model.duel },
  ]
  const current = steps.find((step) => step.state === 'active') ?? steps.find((step) => step.state === 'todo') ?? steps[3]!
  let detail = ''
  let action: Action | undefined
  if (current.id === 'fund') {
    detail = tr('ui.stockJourney.032', { p1: fmt(offer.floorPrice) })
    action = { label: tr('ui.stockJourney.021'), onClick: onDeposit, tone: 'gold' }
  } else if (current.id === 'apply') detail = tr('ui.stockJourney.033')
  else if (current.id === 'allot') detail = tr('ui.stockJourney.036')
  else if (model.allocated) {
    detail = tr('ui.stockJourney.038')
    action = { label: tr('ui.stockJourney.040'), onClick: onArena }
  } else {
    detail = tr('ui.stockJourney.039')
    action = { label: tr('ui.stockJourney.041'), onClick: onSpot }
  }
  return <JourneyRail title={tr('ui.stockJourney.002')} steps={steps} detail={detail} action={action} />
}
