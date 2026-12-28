import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { residentProjectPlan } from '../../../../../../../packages/core/src/playerStation/residentOrders'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import { stationText as text, type StationGameCommand } from './PlayerStationGameSupport'

export function StationProjectOrder({ runtime, onCommand }: { runtime: PlayerStationGameRuntime; onCommand: StationGameCommand }) {
  const { orders, plan } = runtime.g
  if (orders?.projects) {
    const lines = orders.list.filter(o => o.projectLimit)
    return <div className="app-player-station-project" data-project-order="active">
      <div className="app-player-station-project-head">
        <strong>{text('ui.stationOrders.036', { p1: orders.projects.length, p2: lines.length })}</strong>
        <button type="button" className="app-btn is-small is-warn" title={text('ui.playerStationGame.industry.stopHint')}
          onClick={() => onCommand('residentOrders', { kind: 'stop-projects', sequence: orders.sequence })}>
          {text('ui.stationOrders.035')}
        </button>
      </div>
      <details>
        <summary>{text('ui.stationOrders.037')}</summary>
        {lines.map(o => <div key={o.id}>
          {text('ui.stationOrders.016', { p1: o.id, p2: runtime.host.itemName(o.targetItemId!) })} · {text('ui.playerStationGame.manufacturing.progress', {
            p1: number.format(o.batchesDone), p2: number.format(o.projectLimit!),
          })}{o.paused && <> · {text('ui.playerStationGame.status.paused')}</>}
        </div>)}
      </details>
    </div>
  }
  if (!plan?.works?.length && !plan?.queue.length) return null
  const { rows, action, reason } = residentProjectPlan(runtime)
  return <div className="app-player-station-project" data-project-order="preview">
    <div className="app-player-station-project-head">
      <strong>{text('ui.stationOrders.029', { p1: action.keys.length, p2: Object.keys(action.limits).length })}</strong>
      <button type="button" className="app-btn is-small is-primary" disabled={!!reason}
        onClick={() => onCommand('residentOrders', action)}>{text('ui.stationOrders.030')}</button>
    </div>
    <span className="app-dim">{text('ui.stationOrders.031')}</span>
    {rows.map(row => <span key={row.item} className={row.batches ? undefined : 'app-dim'}>
      {row.batches ? text('ui.stationOrders.032', { p1: runtime.host.itemName(row.item), p2: number.format(row.short), p3: number.format(row.batches) })
        : text('ui.stationOrders.033', { p1: runtime.host.itemName(row.item), p2: number.format(row.short) })}
    </span>)}
    {!rows.length && <span>{text('ui.stationOrders.034')}</span>}
    {reason === 'facility' && <span className="is-missing">{text('ui.playerStationGame.manufacturing.noFacility')}</span>}
    {reason === 'capacity' && <span className="is-missing">{text('ui.stationOrders.023')}</span>}
  </div>
}
