import type { ActivityView, GameState } from '@whale/core'
import { Truck } from 'lucide-react'
import type { GameEngine } from '../../game/engine'
import { fmtDuration } from '../../i18n/fmt'
import type { ToastFn } from '../../pages/common'
import { goFor } from '../../ui/activityGo'
import { stationCommandFeedback, stationText as text, type TransportCommand } from './PlayerStationGameSupport'
import './stationTransport.css'

export function constructionStage(state: GameState) {
  const delivery = state.transit.delivery
  const run = delivery?.construction
  if (!state.transit.active || !run) return
  const outbound = delivery.phase === 'to-site'
  const recalled = outbound && run.returnRequested
  const label = text(state.encounter.active ? 'ui.stationTransport.016'
    : outbound ? 'ui.stationTransport.013' : 'ui.stationTransport.014')
  const mode = text(recalled ? 'ui.stationTransport.015' : run.repeat ? 'ui.playerStationGame.supply.running' : 'ui.stationTransport.017')
  return { run, label, mode, canReturn: outbound && !recalled }
}

type Stage = NonNullable<ReturnType<typeof constructionStage>>

export function FleetControls({ stage, command }: { stage: Stage; command: TransportCommand }) {
  if (!stage.run.repeat && !stage.canReturn) return null
  return <div className="app-player-station-actions wh-transport-controls">
    {stage.run.repeat && <button type="button" className="app-btn is-small" data-station-fleet="stop"
      title={text('ui.stationTransport.011')} onClick={() => command('delivery-stop', { fleet: true })}>
      {text('ui.playerStationGame.supply.stop')}</button>}
    {stage.canReturn && <button type="button" className="app-btn is-small is-warn" data-station-fleet="return"
      title={text('ui.stationTransport.012')} onClick={() => command('delivery-return', {})}>
      {text('ui.stationTransport.010')}</button>}
  </div>
}

export function ConstructionActivity({ engine, view, onGoPage, onToast }: {
  engine: GameEngine; view: ActivityView; onGoPage?: (page: string) => void; onToast: ToastFn
}) {
  const stage = constructionStage(engine.state)
  if (!stage) return null
  const target = goFor('construction')
  const command: TransportCommand = (domain, action) => {
    const result = engine.playerStationGameCommand(domain, action)
    onToast(stationCommandFeedback(domain, action, result), !result.ok)
    return result
  }
  const progress = view.percent
  const detail = text('ui.stationTransport.018', { p1: stage.run.loads.length, p2: stage.run.trips })
  return <div className="app-activitybar-item is-transit wh-station-activity" data-station-fleet="activity">
    <button type="button" className="wh-transport-link" onClick={() => onGoPage?.(target.page)}
      title={text('ui.ActivityBar.052', { goText: text(target.labelId) })}>
      <strong><Truck size={14} aria-hidden="true" />{stage.label}</strong>
      <span className="app-dim">{engine.state.departure?.kind === 'siteDeliver' && view.sub ? view.sub : detail}</span>
      <span>{stage.mode}</span>
      {progress !== null && <span className="app-activitybar-progress-row">
        <span className="app-activitybar-track"><span className="app-activitybar-fill" style={{ width: progress + '%' }} /></span>
      </span>}
      <span className="app-dim">{progress !== null && `${Math.round(progress)}% `}
        {view.remainingMs !== null && text('ui.boost.005', { p1: fmtDuration(view.remainingMs) })}</span>
    </button>
    <FleetControls stage={stage} command={command} />
  </div>
}
