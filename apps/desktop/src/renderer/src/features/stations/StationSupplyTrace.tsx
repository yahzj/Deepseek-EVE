import type { PlayerStationGameRuntime as Runtime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { HOUR } from '../../../../../../../packages/core/src/playerStation/masteryRate'
import type { researchSupplyView } from '../../../../../../../packages/core/src/playerStation/researchSupplyView'
import { fmtDurationShort } from '../../i18n/fmt'
import { STATION_NUMBER } from './PlayerStationDetails'
import type { PlayerStationText } from './PlayerStationPanel'
import { scienceText } from './StationResearchGuide'
import { purchaseQuote, type PurchaseFocus } from './stationMaterials'

type View = ReturnType<typeof researchSupplyView>
type Amount = View['plan'][number]
export type SupplyLinks = {
  onProduction?: (section: 'mining' | 'manufacturing') => void
  onMarket?: (focus: PurchaseFocus, button: HTMLButtonElement) => void
}

function MaterialLink({ runtime, row, text, onMarket }: {
  runtime: Runtime; row: Amount; text: PlayerStationText; onMarket: SupplyLinks['onMarket']
}) {
  if (!onMarket || !row.short) return null
  const quote = purchaseQuote(runtime, row.id, row.short)
  if (!quote || quote.locked) return <small>{text(quote ? 'ui.stationPlanner.048' : 'ui.stationPlanner.011')}</small>
  return <button type="button" className="app-btn is-small" data-station-shop={quote.key}
    aria-label={text('ui.stationSupplyTrace.011', { p1: runtime.host.itemName(row.id) })}
    onClick={event => onMarket({ key: quote.key, quantity: row.short }, event.currentTarget)}>
    {text('ui.stationPlanner.010')}
  </button>
}

function amounts(text: PlayerStationText, row: Amount) {
  const n = STATION_NUMBER.format
  const available = text('ui.stationSupplyTrace.002', { p1: n(row.free), p2: n(row.short) })
  return row.onWay || row.planned ? available + ' · ' + text('ui.stationSupplyTrace.003', {
    p1: n(row.onWay), p2: n(row.planned),
  }) : available
}

export function SupplyTrace({ view, text, itemName, runtime, onProduction, onMarket }: SupplyLinks & {
  view: View; text: PlayerStationText; itemName: (id: string) => string; runtime?: Runtime
}) {
  const { paths, materials, studies } = view
  const blocked = studies.filter(row => row.missing)
  const visible = runtime ? paths : paths.filter(part => blocked.some(row => part.projects.includes(row.id)))
  return <>
    {(runtime ? studies : blocked).map(row => <div key={row.id}>
      <strong>{scienceText(text, row.id)}</strong>
      {row.missing && <span className="is-missing"> · {text('ui.stationSupplyTrace.012', { p1: itemName(row.missing) })}</span>}
      {row.support !== undefined && <> · {text('ui.stationSupplyTrace.001', { p1: fmtDurationShort(row.support) })}</>}
      {runtime && <> · {text('ui.stationScience.082', { p1: STATION_NUMBER.format(Math.ceil(row.remaining / HOUR * 10) / 10) })}
        {' · '}{text(({ stock: 'ui.stationScience.060', parts: 'ui.stationScience.061', ore: 'ui.stationScience.062' })[
          runtime.g.research.program?.goals[row.id]?.supply.kind ?? 'stock'])}</>}
    </div>)}
    {!!visible.length && <div className="app-dim">{text('ui.stationSupplyTrace.010')}</div>}
    {visible.map(part => <div key={part.id}>
      <div className="app-player-station-actions">
        <strong>{part.projects.map(id => scienceText(text, id)).join(' / ')} → {itemName(part.id)}</strong>
        <span>{amounts(text, part)}</span>
        {runtime && <MaterialLink runtime={runtime} row={part} text={text} onMarket={onMarket}/>}
      </div>
      {!part.inputs.length && <span>{text('ui.stationSupplyTrace.015')}</span>}
      {!!part.inputs.length && part.inputs.every(id => materials.some(m => m.id === id && m.free >= m.target)) &&
        <span className="app-dim">{text('ui.stationSupplyTrace.014')}</span>}
      {materials.filter(m => m.free < m.target && visible.find(p => m.parts.includes(p.id)) === part).map(m =>
        <div className="app-player-station-actions" key={m.id}>
          {m.parts.length > 1 && <span>{m.parts.map(itemName).join(' / ')}</span>}
          <span className={m.short ? 'is-missing' : 'app-dim'}>→ {itemName(m.id)} · {amounts(text, m)}</span>
          {runtime && <MaterialLink runtime={runtime} row={m} text={text} onMarket={onMarket}/>}
        </div>)}
    </div>)}
    {onProduction && <div className="app-player-station-actions">
      <button type="button" className="app-btn is-small" onClick={() => onProduction('manufacturing')}>
        {text('ui.stationSupplyTrace.004')}</button>
      <button type="button" className="app-btn is-small" onClick={() => onProduction('mining')}>
        {text('ui.stationSupplyTrace.005')}</button>
    </div>}
  </>
}
