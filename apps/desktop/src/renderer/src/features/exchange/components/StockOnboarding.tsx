import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clock,
  LayoutGrid,
  Route,
  ShoppingCart,
  Swords,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { tr } from '../../../i18n/locale'
import { money } from '../format'
import { tourPlacement, type TourPlacement } from '../onboarding'
import { keepDialogFocus } from './keepDialogFocus'
import './exchangeOnboarding.css'

interface WelcomeStep {
  Icon: typeof Route
  title: string
  body: string
}

function welcomeSteps(): WelcomeStep[] {
  return [
    { Icon: Users, title: tr('ui.stockWelcome.002'), body: tr('ui.stockWelcome.003') },
    { Icon: Wallet, title: tr('ui.stockWelcome.004'), body: tr('ui.stockWelcome.005') },
    { Icon: ShoppingCart, title: tr('ui.stockWelcome.006'), body: tr('ui.stockWelcome.007') },
    { Icon: Swords, title: tr('ui.stockWelcome.008'), body: tr('ui.stockWelcome.009') },
    { Icon: Clock, title: tr('ui.stockWelcome.010'), body: tr('ui.stockWelcome.011') },
  ]
}

export function StockWelcome({
  hasStock,
  listed = true,
  cash = 0,
  smallAvailable = false,
  onClose,
  onDeposit,
  onBuyStock,
  onArena,
}: {
  hasStock: boolean
  listed?: boolean
  cash?: number
  smallAvailable?: boolean
  onClose: () => void
  onDeposit: () => void
  onBuyStock: () => void
  onArena: () => void
}) {
  const [step, setStep] = useState(0)
  const titleId = useId()
  const cardRef = useRef<HTMLElement>(null)
  const steps = welcomeSteps()
  const current = steps[step]!
  const last = step === steps.length - 1
  const Icon = current.Icon
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    cardRef.current?.focus()
    return () => previous?.focus?.()
  }, [])
  const finish = listed ? onArena : onBuyStock
  return (
    <div className="ex-ob" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="ex-ob-scrim" aria-hidden="true" />
      <section
        ref={cardRef}
        className="ex-ob-card"
        tabIndex={-1}
        onKeyDown={(event) => {
          keepDialogFocus(event)
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <header className="ex-ob-top">
          <span className="ex-ob-kicker">
            <Route size={13} aria-hidden="true" />
            {tr('ui.stockWelcome.001')}
          </span>
          <span
            className="ex-ob-count"
            aria-label={tr('ui.stockWelcome.014', { p1: step + 1, p2: steps.length })}
          >
            {step + 1} / {steps.length}
          </span>
          <button type="button" className="ex-ob-x" aria-label={tr('ui.stockRebuild.200')} onClick={onClose}>
            <X size={15} aria-hidden="true" />
          </button>
        </header>
        <div className="ex-ob-body" aria-live="polite">
          <span className="ex-ob-icon" aria-hidden="true">
            <Icon size={22} />
          </span>
          <h2 id={titleId}>{current.title}</h2>
          <p>{current.body}</p>
          {step === 0 && (
            <div className="ex-ob-paths">
              {listed && (
                <button type="button" className="ex-ob-path is-arena" onClick={onArena}>
                  <Swords size={18} aria-hidden />
                  <strong>{tr('ui.stockRebuild.022')}</strong>
                  <small>{hasStock ? tr('ui.stockEntry.010') : smallAvailable ? tr('ui.stockEntry.011') : tr('ui.stockEntry.012')}</small>
                  <ChevronRight size={15} aria-hidden />
                </button>
              )}
              <button type="button" className="ex-ob-path" onClick={onBuyStock}>
                <LayoutGrid size={18} aria-hidden />
                <strong>{listed ? tr('ui.stockWelcome.012') : tr('ui.stockRebuild.004')}</strong>
                <small>{listed ? tr('ui.stockEntry.013') : tr('ui.stockEntry.014')}</small>
                <ChevronRight size={15} aria-hidden />
              </button>
            </div>
          )}
          {step === 1 && <strong className="ex-ob-wallet ex-num">{tr('ui.stockJourney.009', { p1: money(cash) })}</strong>}
          {step === 1 && (
            <button type="button" className="ex-ob-link" onClick={onDeposit}>
              {tr('ui.stockRebuild.077')}
            </button>
          )}
        </div>
        <footer className="ex-ob-actions">
          <button type="button" className="ex-ob-btn is-quiet" onClick={onClose}>
            {tr('ui.exchangeTexts.493')}
          </button>
          <span className="ex-ob-dots" aria-hidden="true">
            {steps.map((item, index) => (
              <i key={item.title} className={index === step ? 'is-on' : undefined} />
            ))}
          </span>
          <div className="ex-ob-nav">
            {step > 0 && (
              <button
                type="button"
                className="ex-ob-btn"
                onClick={() => setStep((value) => Math.max(0, value - 1))}
              >
                <ChevronLeft size={14} aria-hidden="true" />
                {tr('ui.exchangeTexts.494')}
              </button>
            )}
            {last ? (
              <button type="button" className="ex-ob-btn is-primary" onClick={finish}>
                {listed ? tr('ui.stockWelcome.013') : tr('ui.stockJourney.022')}
              </button>
            ) : (
              <button
                type="button"
                className="ex-ob-btn is-primary"
                onClick={() => setStep((value) => Math.min(steps.length - 1, value + 1))}
              >
                {tr('ui.exchangeTexts.495')}
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </footer>
      </section>
    </div>
  )
}

interface TourStep {
  target: string
  Icon: typeof Route
  title: string
  body: string
}

function proTourSteps(): TourStep[] {
  return [
    { target: '[data-tour="mode"]', Icon: LayoutGrid, title: tr('ui.stockWelcome.016'), body: tr('ui.stockWelcome.017') },
    { target: '[data-tour="tabs"]', Icon: Route, title: tr('ui.stockWelcome.018'), body: tr('ui.stockWelcome.019') },
    { target: '[data-tour="account"]', Icon: Wallet, title: tr('ui.stockWelcome.020'), body: tr('ui.stockWelcome.021') },
    { target: '[data-tour="help"]', Icon: BookOpen, title: tr('ui.stockWelcome.022'), body: tr('ui.stockWelcome.023') },
    { target: '[data-tour="arena"]', Icon: Swords, title: tr('ui.stockWelcome.024'), body: tr('ui.stockWelcome.025') },
  ]
}

export function StockProTour({ onDone, onGoSpot }: { onDone: () => void; onGoSpot: () => void }) {
  const [step, setStep] = useState(0)
  const [layout, setLayout] = useState<TourPlacement | null>(null)
  const titleId = useId()
  const bubbleRef = useRef<HTMLDivElement>(null)
  const steps = proTourSteps()
  const current = steps[step]!
  const last = step === steps.length - 1
  const target = current.target
  const measure = useCallback(() => {
    const bubble = bubbleRef.current
    if (!bubble) return
    const element = document.querySelector<HTMLElement>(target)
    const rect = element && element.getClientRects().length > 0 ? element.getBoundingClientRect() : null
    const box = bubble.getBoundingClientRect()
    setLayout(
      tourPlacement(
        rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height } : null,
        { width: box.width, height: box.height },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    )
  }, [target])
  useLayoutEffect(() => {
    measure()
  }, [measure, step])
  useEffect(() => {
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [measure])
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    bubbleRef.current?.focus()
    return () => previous?.focus?.()
  }, [])
  const Icon = current.Icon
  return (
    <div className="ex-ob ex-ob-tour" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      {layout?.spot ? (
        <div
          className="ex-ob-spot"
          aria-hidden="true"
          style={{
            left: layout.spot.left,
            top: layout.spot.top,
            width: layout.spot.width,
            height: layout.spot.height,
          }}
        />
      ) : (
        <div className="ex-ob-scrim" aria-hidden="true" />
      )}
      <div
        ref={bubbleRef}
        className="ex-ob-bubble"
        tabIndex={-1}
        style={layout ? { left: layout.bubble.left, top: layout.bubble.top } : { left: 12, top: 12, visibility: 'hidden' }}
        onKeyDown={(event) => {
          keepDialogFocus(event)
          if (event.key === 'Escape') {
            event.preventDefault()
            onDone()
          }
        }}
      >
        <header className="ex-ob-top">
          <span className="ex-ob-kicker">
            <BookOpen size={13} aria-hidden="true" />
            {tr('ui.stockWelcome.015')}
          </span>
          <span
            className="ex-ob-count"
            aria-label={tr('ui.stockWelcome.014', { p1: step + 1, p2: steps.length })}
          >
            {step + 1} / {steps.length}
          </span>
          <button type="button" className="ex-ob-x" aria-label={tr('ui.stockRebuild.200')} onClick={onDone}>
            <X size={15} aria-hidden="true" />
          </button>
        </header>
        <div className="ex-ob-body" aria-live="polite">
          <span className="ex-ob-icon" aria-hidden="true">
            <Icon size={22} />
          </span>
          <h2 id={titleId}>{current.title}</h2>
          <p>{current.body}</p>
        </div>
        <footer className="ex-ob-actions">
          <button type="button" className="ex-ob-btn is-quiet" onClick={onDone}>
            {tr('ui.exchangeTexts.493')}
          </button>
          <span className="ex-ob-dots" aria-hidden="true">
            {steps.map((item, index) => (
              <i key={item.target} className={index === step ? 'is-on' : undefined} />
            ))}
          </span>
          <div className="ex-ob-nav">
            {step > 0 && (
              <button
                type="button"
                className="ex-ob-btn"
                onClick={() => setStep((value) => Math.max(0, value - 1))}
              >
                <ChevronLeft size={14} aria-hidden="true" />
                {tr('ui.exchangeTexts.494')}
              </button>
            )}
            {last ? (
              <button type="button" className="ex-ob-btn is-primary" onClick={onGoSpot}>
                {tr('ui.stockWelcome.026')}
              </button>
            ) : (
              <button
                type="button"
                className="ex-ob-btn is-primary"
                onClick={() => setStep((value) => Math.min(steps.length - 1, value + 1))}
              >
                {tr('ui.exchangeTexts.495')}
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  )
}
