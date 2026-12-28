import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { bodyLegRemainingMs } from '../../../../../../../packages/core/src/playerStation/supply'
import { stationText as text } from './PlayerStationGameSupport'
import { crewForDisplay } from './stationCrewNames'
import { STATION_NUMBER } from './PlayerStationDetails'
import type { selectionChanges } from '../../../../../../../packages/core/src/playerStation/crewRetraining'
import { talentName } from './PlayerStationGameCrewTraining'

import type { workshopChanges } from '../../../../../../../packages/core/src/playerStation/workshopReport'
import type { scienceChanges } from '../../../../../../../packages/core/src/playerStation/scienceReport'
import { scienceText } from './StationResearchGuide'
import { fmtDuration } from '../../i18n/fmt'
import { SupplyTrace } from './StationSupplyTrace'

export function ScienceProgress({changes,itemName,overflowMs=0}:{
  changes?:ReturnType<typeof scienceChanges>;itemName:(id:string)=>string;overflowMs?:number
}) {
  if(!changes)return null
  const {unlocked,stages,spent,waits,idle,alternate,gap,doses}=changes
  const times = (rows: typeof waits) => rows.map(({ id, amount }) =>
    scienceText(text, id) + ' ' + fmtDuration(amount)).join(' / ') || fmtDuration(0)
  const lines=[
    unlocked.length>0&&text('ui.stationScience.107',{p1:unlocked.length})+' · '+unlocked.map(id=>scienceText(text,id)).join(' / '),
    ...stages.map(([id,stage])=>text('ui.stationScience.111',{p1:scienceText(text,id),p2:stage})),
    doses>0&&text('ui.stationScience.109',{p1:doses}),
    changes.batches>0&&text('ui.stationScience.147',{p1:STATION_NUMBER.format(changes.batches)}),
  ]
  return <div className="app-report-line">
    {overflowMs > 0 && <div>{text('ui.stationSupplyTrace.013', { p1: fmtDuration(overflowMs) })}</div>}
    {!!waits.length && <div>{text('ui.stationSupplyTrace.006')} · {times(waits)}</div>}
    {!!waits.length && idle && <div>{text('ui.stationSupplyTrace.007')} · {times(idle)}</div>}
    {alternate && (!!waits.length || !!alternate.length) && <div>{text('ui.stationSupplyTrace.008')} · {times(alternate)}</div>}
    {gap && <div><strong>{text('ui.stationSupplyTrace.009')}</strong>
      <SupplyTrace view={gap} text={text} itemName={itemName}/></div>}
    {lines.filter(Boolean).join(' · ')}
    {!!spent.length&&<details><summary>{text('ui.stationScience.108')}</summary>
      {spent.map(({id,amount})=>itemName(id)+' × '+STATION_NUMBER.format(amount)).join(' · ')}
    </details>}
  </div>
}


export function WorkshopProgress({ changes }: { changes?: ReturnType<typeof workshopChanges> }) {
  if (!changes) return null
  const { completed, batches, replenished, delivered, income, finished } = changes
  const lines = [
    completed && text('ui.stationWorkshop.001', { p1: STATION_NUMBER.format(completed) }),
    batches && text('ui.stationWorkshop.002', { p1: STATION_NUMBER.format(batches) }),
    replenished && text('ui.stationWorkshop.003', { p1: STATION_NUMBER.format(replenished) }),
    changes.received && text('ui.stationWorkshop.006', { p1: STATION_NUMBER.format(changes.received) }),
    changes.operations && text('ui.stationWorkshop.007', { p1: STATION_NUMBER.format(changes.operations) }),
    changes.pending && text('ui.stationWorkshop.008', { p1: STATION_NUMBER.format(changes.pending) }),
    delivered && text('ui.stationWorkshop.004', { p1: STATION_NUMBER.format(delivered), p2: income.toLocaleString('zh-CN') }),
    changes.fees && text('ui.fieldService.040', { p1: STATION_NUMBER.format(changes.fees) }),
    finished && text('ui.stationWorkshop.005'),
    changes.reviews && text('ui.fieldService.041', { p1: changes.reviews, p2: STATION_NUMBER.format(changes.reviewIncome) }),
    changes.savedMs && text('ui.fieldService.042', { p1: STATION_NUMBER.format(changes.savedMs / 60000) }),
  ]
  return <div className="app-report-line">{lines.filter(Boolean).join(' · ')}</div>
}

type Summary = ReturnType<PlayerStationGameRuntime['supplyView']>
type Flights = PlayerStationGameRuntime['g']['bodyFlights']

export function TransportCargo({ cargo, itemName }: {
  cargo: Record<string, number>; itemName: (id: string) => string
}) {
  const items = Object.entries(cargo).filter(([, count]) => count > 0)
  if (!items.length) return null
  return <details className="wh-transport-cargo">
    <summary>{text('ui.stationTransport.020', { p1: items.length })}</summary>
    <dl className="app-player-station-recovery-list">{items.map(([id, n]) => <div key={id}>
      <dt>{itemName(id)}</dt><dd>{STATION_NUMBER.format(n)}</dd>
    </div>)}</dl>
  </details>
}

export function SelectionProgress({ changes }: { changes?: ReturnType<typeof selectionChanges> }) {
  if (!changes?.length) return null
  return <details open={changes.length <= 3} className="app-report-line">
    <summary>{text('ui.playerStationGame.crew.selection.title')} · {changes.length}</summary>
    {changes.map(crewForDisplay(text)).map(row => <div key={row.id}>
      <strong>{row.name}</strong> · {row.talent
        ? <>{text('ui.playerStationGame.crew.selection.finish', { p1: row.rounds, p2: talentName(text, row.talent) })}
          {' · '}{text(row.qualifying ? 'ui.playerStationGame.status.qualifying' : 'ui.playerStationGame.status.idle')}</>
        : text('ui.playerStationGame.crew.selection.rounds', { p1: row.rounds, p2: row.best })}
    </div>)}
  </details>
}

// ⟪文案调整 2026-12-23⟫ 离线简报显示结算快照，建设页跟随当前货单。
export function StationProgress({ summary, flights = [], fleetRepeat, shipName, itemName, onStop, onReceive }: {
  summary: Summary; flights?: Flights; fleetRepeat?: boolean
  shipName?: (id: string) => string | undefined; itemName?: (id: string) => string
  onStop?: (shipId?: string) => void; onReceive?: () => void
}) {
  const { plan, ship, missing, next, waiting } = summary
  const plans = summary.plans ?? (plan ? [plan] : [])
  const repeats = fleetRepeat || plans.some(entry => entry.status === 'running')
  const byShip = new Map(plans.map(entry => [entry.shipId, entry]))
  const flying = new Map(flights.map(flight => [flight.shipId, flight]))
  const rows = [...new Set([...flying.keys(), ...byShip.keys()])]
  if (!rows.length && !repeats && !waiting && !next && !missing.length) return null
  return <div className="app-player-station" data-station-progress>
    {(waiting || (repeats && onStop)) && <div className="app-player-station-actions">
      {waiting && <span role="status">{text('ui.stationTransport.004')}</span>}
      {repeats && onStop && <button type="button" className="app-btn is-small" data-station-bulk="stop"
        title={text('ui.stationTransport.011')} onClick={() => onStop()}>{text('ui.stationTransport.021')}</button>}
    </div>}
    {!waiting && missing.length > 0 && <div className="app-player-station-notice is-missing">
      {missing.map(row => <span key={row.name}>{text('ui.playerStationGame.supply.missing', {
        p1: row.name, p2: STATION_NUMBER.format(row.count),
      })}</span>)}
    </div>}
    {rows.map(id => {
      const entry = byShip.get(id), flight = flying.get(id)
      const name = shipName?.(id) ?? (plan?.shipId === id ? ship : undefined) ?? text('ui.playerStationGame.security.lost')
      const phase = flight && text(flight.cancelled ? 'ui.stationTransport.022' : flight.phase === 'legacy'
        ? 'ui.stationTransport.023' : flight.phase === 'return' ? 'ui.stationTransport.024' : 'ui.stationTransport.025')
      const status = entry?.status
      return <div key={id} className="app-player-station-project" data-station-flight={flight?.phase}>
        <div className="app-player-station-actions">
          <strong>{entry ? text('ui.stationTransport.026', { p1: name, p2: entry.trips }) : name}</strong>
          {status && <span className={['materials', 'capacity', 'ship'].includes(status) ? 'is-missing' : 'app-dim'}>
            {text(status === 'waiting' ? 'ui.stationTransport.027' : status === 'stopping' ? 'ui.stationTransport.017'
              : `ui.playerStationGame.supply.${status}`)}</span>}
          {status === 'running' && onStop && <button type="button" className="app-btn is-small" data-station-ship-stop={id}
            aria-label={text('ui.stationTransport.028', { p1: name })} title={text('ui.stationTransport.011')}
            onClick={() => onStop(id)}>{text('ui.playerStationGame.supply.stop')}</button>}
        </div>
        {flight && <>
          <div className="app-player-station-actions">
            <span>{phase}</span>
            <span className="app-dim">{text('ui.boost.005', { p1: fmtDuration(bodyLegRemainingMs(flight)) })}</span>
            {itemName && <TransportCargo cargo={flight.cargo} itemName={itemName} />}
          </div>
          <progress value={flight.progressMs} max={flight.durationMs} aria-label={`${name} · ${phase}`} />
        </>}
      </div>
    })}
    {next && <div className="app-player-station-actions">
      {text(`ui.playerStationGame.supply.${next}`)}
      {next === 'ready' && onReceive && <button type="button" className="app-btn is-small"
        onClick={onReceive}>{text('ui.playerStationGame.tab.population')}</button>}
    </div>}
  </div>
}
