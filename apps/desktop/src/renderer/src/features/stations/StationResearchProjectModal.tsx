import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { PlayerStationText } from './PlayerStationPanel'

type Props = {
  text: PlayerStationText
  title: string
  category?: string
  status?: string
  duration?: string
  description: string
  requirements?: string
  onClose(): void
  onQueue?: () => void
  queueLabel?: string
  queueDisabled?: boolean
  onLongTerm?: () => void
  longTermLabel?: string
  onNavigate?: () => void
  navigateLabel?: string
  children?: ReactNode
}

export function StationResearchProjectModal({
  text,
  title,
  category,
  status,
  duration,
  description,
  requirements,
  onClose,
  onQueue,
  queueLabel,
  queueDisabled = false,
  onLongTerm,
  longTermLabel,
  onNavigate,
  navigateLabel,
  children,
}: Props) {
  if (typeof document === 'undefined') return null
  return createPortal((
    <div className="app-modal-mask" onClick={onClose}>
      <div className="app-modal app-station-research-modal" role="dialog" aria-modal="true" aria-label={title}
        onClick={event => event.stopPropagation()}>
        <div className="app-modal-head">
          <span className="app-report-title">{title}</span>
          <button type="button" className="app-btn is-small" onClick={onClose}>{text('ui.App.086')}</button>
        </div>
        <div className="app-modal-body">
          <div className="app-skilltree-row">
            {category && <strong>{category}</strong>}
            {status && <span className="app-dim">{status}</span>}
            {duration && <span className="app-dim">{duration}</span>}
          </div>
          <div className="app-skilltree-desc app-station-research-description">{description}</div>
          {requirements && <div className="app-player-station-notice">{requirements}</div>}
          {children}
          <div className="app-station-research-modal-actions">
            {onQueue && <button type="button" className="app-btn is-primary" disabled={queueDisabled} onClick={onQueue}>
              {queueLabel ?? text('ui.playerStation.science.enqueue')}
            </button>}
            {onLongTerm && <button type="button" className="app-btn is-primary" onClick={onLongTerm}>
              {longTermLabel ?? text('ui.stationScience.065')}
            </button>}
            {onNavigate && <button type="button" className="app-btn" onClick={onNavigate}>
              {navigateLabel ?? text('ui.playerStationGame.science.visit', { p1: text('ui.playerStationGame.tab.research') })}
            </button>}
            <button type="button" className="app-btn" onClick={onClose}>{text('ui.playerStation.cancel')}</button>
          </div>
        </div>
      </div>
    </div>
  ), document.body)
}
