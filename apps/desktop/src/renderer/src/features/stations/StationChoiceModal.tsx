import { createPortal } from 'react-dom'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PlayerStationText } from './PlayerStationPanel'

export interface StationChoiceOption {
  id: string
  title: ReactNode
  detail?: ReactNode
  searchText?: string
  disabled?: boolean
  selected?: boolean
}

export function StationChoiceModal({
  text,
  title,
  options,
  onSelect,
  onClose,
  emptyText,
  searchable = true,
}: {
  text: PlayerStationText
  title: ReactNode
  options: readonly StationChoiceOption[]
  onSelect(id: string): void
  onClose(): void
  emptyText?: ReactNode
  searchable?: boolean
}) {
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])
  const needle = query.trim().toLocaleLowerCase()
  const visible = needle
    ? options.filter(option => `${option.searchText ?? ''} ${String(option.title)}`.toLocaleLowerCase().includes(needle))
    : options
  if (typeof document === 'undefined') return null
  return createPortal(
    <div className="app-modal-mask" onClick={onClose}>
      <div className="app-modal app-modal-wide app-station-choice-modal" role="dialog" aria-modal="true" aria-label={String(title)} onClick={event => event.stopPropagation()}>
        <div className="app-modal-head">
          <strong>{title}</strong>
          <button type="button" className="app-btn is-small" onClick={onClose}>{text('ui.FitPage.055')}</button>
        </div>
        <div className="app-modal-body app-station-choice-body">
          {searchable && <input ref={input} className="app-head-search" type="search" value={query}
            placeholder={text('ui.SkillsPage.004')} onChange={event => setQuery(event.target.value)} />}
          <div className="app-station-choice-grid">
            {visible.map(option => <button key={option.id} type="button"
              className={`app-station-choice${option.selected ? ' is-selected' : ''}`}
              data-station-choice={option.id} disabled={option.disabled} aria-pressed={option.selected}
              onClick={() => onSelect(option.id)}>
              <strong>{option.title}</strong>
              {option.detail && <span className="app-dim">{option.detail}</span>}
            </button>)}
          </div>
          {!visible.length && <span className="app-dim">{emptyText ?? text('ui.playerStationGame.noShip')}</span>}
        </div>
      </div>
    </div>,
    document.body,
  )
}
