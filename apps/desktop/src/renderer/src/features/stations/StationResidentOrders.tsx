import { useState } from 'react'
import { Pause, Play, X } from 'lucide-react'
import { workRemaining } from '../../../../../../../packages/core/src/playerStation/adjacency'
import { stationSlots } from '../../../../../../../packages/core/src/playerStation/development'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { residentView, type ResidentPlan } from '../../../../../../../packages/core/src/playerStation/residentOrders'
import { blockedResident, residentStatus } from './stationWorkshopNotice'
import { STATION_NUMBER as NUMBER } from './PlayerStationDetails'
import type { PlayerStationText } from './PlayerStationPanel'
import type { StationGameCommand } from './PlayerStationGameSupport'

type Row = ReturnType<typeof residentView>[number]
type Priority = ResidentPlan['priority']
interface Display {
  runtime: PlayerStationGameRuntime
  text: PlayerStationText
  itemName(id: string): string
}

export function OrderPriority({ text, value, change }: { text: PlayerStationText; value: Priority; change(value: Priority): void }) {
  return <label className="app-player-station-field">{text('ui.stationOrders.007')}
    <select value={value} onChange={e => change(Number(e.target.value) as Priority)}>
      <option value={2}>{text('ui.stationOrders.008')}</option>
      <option value={1}>{text('ui.stationOrders.009')}</option>
      <option value={0}>{text('ui.stationOrders.010')}</option>
    </select>
  </label>
}

function StockGoal({ row, text, itemName }: Pick<Display, 'text' | 'itemName'> & { row: Row }) {
  const { order, stock, onWay, planned, needed } = row
  if (!order.targetItemId) return null
  return <span>{text('ui.stationOrders.013', { p1: itemName(order.targetItemId), p2: NUMBER.format(stock),
    p3: NUMBER.format(order.target!), p4: NUMBER.format(onWay), p5: NUMBER.format(planned), p6: NUMBER.format(needed) })}</span>
}

export function ResidentForecast({ runtime, row, text, itemName, facilities }: Display & { row: Row; facilities: readonly number[] }) {
  const { spec, offer, needed } = row
  const level = (cell: number) => stationSlots(runtime.g.development, cell)
  const cell = facilities.reduce((best, index) => level(index) > level(best) ? index : best, facilities[0])
  const slots = level(cell) ** 2
  const ms = workRemaining({ progressMs: 0 }, offer.cycleMs, runtime.factor(cell, spec.work))
  return <>
    <StockGoal row={row} itemName={itemName} text={text} />
    {offer.count > 0 && <span className="app-dim">{text('ui.stationOrders.014', { p1: cell + 1, p2: slots,
      p3: NUMBER.format(ms / 1000), p4: NUMBER.format(offer.count),
      p5: NUMBER.format(Math.ceil(offer.count / slots) * ms / 1000) })}</span>}
    {offer.count < needed && <span className="app-dim">{text('ui.stationOrders.012')}</span>}
  </>
}

function ResidentJob({ runtime, text, onOrder, itemName, row }: Display & { onOrder: StationGameCommand; row: Row }) {
  const { order, spec, offer, needed } = row
  const { id, paused, priority, batches, batchesDone } = order
  const { workers, working, progressMs, status, product } = residentStatus(runtime, row, text, itemName)
  return <div className="app-player-station-project" data-resident-order={id}>
    <div className="app-player-station-project-head">
      <strong>{text('ui.stationOrders.016', { p1: id, p2: itemName(product) })}</strong>
      <span className={!paused && needed && !workers ? 'is-missing' : 'app-dim'}>{status}</span>
    </div>
    <div className="app-player-station-project-head">
      {batches ? <span>{text('ui.playerStationGame.manufacturing.progress', { p1: NUMBER.format(batchesDone), p2: NUMBER.format(batches) })}</span>
        : <span>{text(order.maintain ? 'ui.stationOrders.004' : 'ui.stationOrders.003')} · {text('ui.playerStation.refining.batches', {
          p1: NUMBER.format(batchesDone),
        })}</span>}
      <StockGoal row={row} itemName={itemName} text={text} />
    </div>
    {working > 0 && <progress value={progressMs} max={offer.cycleMs} aria-label={text('ui.stationOrders.026')} />}
    <div className="app-player-station-actions">
      <OrderPriority text={text} value={priority} change={value => onOrder('residentOrders', { kind: 'priority', id, priority: value })} />
      <button type="button" className="app-btn" onClick={() => onOrder('residentOrders', { kind: paused ? 'resume' : 'pause', id })}>
        {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
        {text(paused ? 'ui.playerStation.resume' : 'ui.playerStation.pause')}
      </button>
      <button type="button" className="app-btn is-warn" title={text('ui.playerStationGame.industry.stopHint')}
        onClick={() => onOrder('residentOrders', { kind: 'stop', id })}>
        <X size={14} aria-hidden="true" />{text('ui.stationOrders.022')}
      </button>
    </div>
    <details>
      <summary>{text('ui.stationOrders.021', { p1: NUMBER.format(offer.count) })}</summary>
      {Object.entries(spec.input).map(([key, n]) => <div key={key}>{text('ui.playerStationGame.industry.input', {
        p1: itemName(key), p2: NUMBER.format(n), p3: NUMBER.format(runtime.host.available(key)), p4: NUMBER.format(order.reserve?.[key] ?? 0),
      })}</div>)}
      {Object.entries(spec.output).map(([key, n]) => <div key={key}>{text('ui.playerStationGame.industry.output', {
        p1: itemName(key), p2: NUMBER.format(n),
      })}</div>)}
    </details>
  </div>
}

export function StationResidentOrders(props: Display & { onOrder: StationGameCommand; refining: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const kind = props.refining ? 'refining' : 'manufacturing'
  if (!props.runtime.g.orders?.list.some(o => o.industry === kind)) return null
  const rows = residentView(props.runtime).filter(row => row.offer.kind === kind)
  const first = blockedResident(props.runtime, rows) ?? rows.find(row => row.offer.count) ?? rows[0]
  return <>
    {(expanded ? rows : [first]).map(row => <ResidentJob key={row.order.id} {...props} row={row} />)}
    {rows.length > 1 && <button type="button" className="app-btn" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? props.text('ui.stationOrders.027') : props.text('ui.stationOrders.020', { p1: rows.length - 1 })}
    </button>}
  </>
}
