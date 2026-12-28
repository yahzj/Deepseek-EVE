import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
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
export function StationProgress({ summary, onStop, onReceive }: {
  summary: Summary; onStop?: () => void; onReceive?: () => void
}) {
  const { plan, ship, missing, next } = summary
  if (!plan && !next && !missing.length) return null
  return <div className="app-player-station" data-station-progress>
    {plan && <div className="app-player-station-actions">
      <strong>{text('ui.playerStationGame.supply.trips', { p1: ship ?? text('ui.playerStationGame.deliveryShip'), p2: plan.trips })}</strong>
      <span className={['materials', 'capacity', 'ship'].includes(plan.status) ? 'is-missing' : 'app-dim'}>
        {text(`ui.playerStationGame.supply.${plan.status}`)}</span>
      {plan.status === 'running' && onStop && <button type="button" className="app-btn" data-station-bulk="stop"
        onClick={onStop}>{text('ui.playerStationGame.supply.stop')}</button>}
    </div>}
    {missing.length > 0 && <div className="app-player-station-notice is-missing">
      {missing.map(row => <span key={row.name}>{text('ui.playerStationGame.supply.missing', {
        p1: row.name, p2: STATION_NUMBER.format(row.count),
      })}</span>)}
    </div>}
    {next && <div className="app-player-station-actions">
      {text(`ui.playerStationGame.supply.${next}`)}
      {next === 'ready' && onReceive && <button type="button" className="app-btn is-small"
        onClick={onReceive}>{text('ui.playerStationGame.tab.population')}</button>}
    </div>}
  </div>
}
