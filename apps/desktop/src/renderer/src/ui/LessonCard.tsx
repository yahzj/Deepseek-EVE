import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Route, X } from 'lucide-react'
import { tr } from '../i18n/locale'
import { keepDialogFocus } from '../features/exchange/components/keepDialogFocus'
import '../features/exchange/components/exchangeOnboarding.css'
import './lessonCard.css'

export interface LessonStep {
  Icon: typeof Route
  title: string
  body: string
  extra?: ReactNode | ((move: (step: number) => void) => ReactNode)
}

interface LessonProps {
  label: string
  steps: readonly LessonStep[]
  initialStep?: number
  inline?: boolean
  onMove?: (step: number) => void
  onClose: () => void
  finishLabel?: string
  onFinish?: () => void
}

export function LessonCard({ label, steps, inline, initialStep = 0, onMove, onClose, finishLabel, onFinish }: LessonProps) {
  const [position, setPosition] = useState(initialStep)
  const step = Math.max(0, Math.min(position, steps.length - 1))
  const current = steps[step]
  const last = step === steps.length - 1
  const titleId = useId()
  const card = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (inline) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    card.current?.focus({ preventScroll: true })
    return () => {
      if (previous?.isConnected && (!document.activeElement || document.activeElement === document.body)) {
        previous.focus({ preventScroll: true })
      }
    }
  }, [inline])
  function move(next: number) {
    if (body.current) body.current.scrollTop = 0
    if (!next) card.current?.focus({ preventScroll: true })
    setPosition(next)
    onMove?.(next)
  }
  if (!current) return null
  const { Icon, title, body: copy, extra } = current
  return <div className={inline ? 'ex-ob wh-lesson-inline' : 'ex-ob wh-lesson-dialog'}
    role={inline ? undefined : 'dialog'} aria-modal={inline ? undefined : true} aria-labelledby={titleId}>
    {!inline && <div className="ex-ob-scrim" aria-hidden="true" />}
    <section className="ex-ob-card" tabIndex={-1} ref={card} onKeyDown={event => {
      if (!inline) keepDialogFocus(event)
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }}>
      <header className="ex-ob-top">
        <span className="ex-ob-kicker"><Route size={13} aria-hidden="true" />{label}</span>
        <span className="ex-ob-count" aria-label={tr('ui.stockWelcome.014', { p1: step + 1, p2: steps.length })}>
          {step + 1} / {steps.length}
        </span>
        {!inline && <button type="button" className="ex-ob-x" aria-label={tr('ui.stockRebuild.200')} onClick={onClose}>
          <X size={15} aria-hidden="true" />
        </button>}
      </header>
      <div className="ex-ob-body" aria-live="polite" ref={body}>
        <span className="ex-ob-icon" aria-hidden="true"><Icon size={22} /></span>
        <h2 id={titleId}>{title}</h2>
        <p>{copy}</p>
        {typeof extra === 'function' ? extra(move) : extra}
      </div>
      <footer className="ex-ob-actions">
        <button type="button" className="ex-ob-btn is-quiet" onClick={onClose}>{tr('ui.exchangeTexts.493')}</button>
        <span className="ex-ob-dots" aria-hidden="true">
          {steps.map((_, i) => <i key={i} className={i === step ? 'is-on' : undefined} />)}
        </span>
        <div className="ex-ob-nav">
          {step > 0 && <button type="button" className="ex-ob-btn" onClick={() => move(step - 1)}>
            <ChevronLeft size={14} aria-hidden="true" />{tr('ui.exchangeTexts.494')}
          </button>}
          <button type="button" className="ex-ob-btn is-primary" onClick={last ? onFinish ?? onClose : () => move(step + 1)}>
            {last ? finishLabel ?? tr('ui.stockRebuild.200') : tr('ui.exchangeTexts.495')}
            {!last && <ChevronRight size={14} aria-hidden="true" />}
          </button>
        </div>
      </footer>
    </section>
  </div>
}
