import { useState } from 'react'
import { ArrowUpToLine, CalendarPlus, Pause, Play, X } from 'lucide-react'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { PLAYER_FACILITIES, facilityFitsStation } from '../../../../../../../packages/core/src/playerStation/rules'
import { workAt, workSummary, type PlannedWork } from '../../../../../../../packages/core/src/playerStation/plannedWorks'
import { playerStationBill } from '../../../../../../../packages/core/src/playerStation/runtime'
import type { PlayerFacilityKind } from '../../../../../../../packages/core/src/playerStation/types'
import type { DevelopmentKind } from '../../../../../../../packages/core/src/playerStation/development'
import { stationGameLabel, stationText as t, type StationGameCommand } from './PlayerStationGameSupport'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import { StationProjectOrder } from './StationProjectOrder'
import { StationChoiceModal, type StationChoiceOption } from './StationChoiceModal'

type Props = { runtime:PlayerStationGameRuntime; onCommand: StationGameCommand }
const action=(w:PlannedWork,kind:string)=>({ ...w,kind,work:w.kind })
export function ScheduleWork({runtime,onCommand,w}:Props & {w?:PlannedWork}) {
  if(!w) return null
  const present=runtime.g.plan?.works?.some(o=>o.cellIndex===w.cellIndex)
  return <button type="button" className="app-btn is-small" data-schedule={w.kind} disabled={present}
    onClick={()=>onCommand('plan',action(w,'schedule'))}>
    <CalendarPlus size={14} aria-hidden="true"/>{t(present?'ui.stationWorks.003':'ui.stationWorks.002')}
  </button>
}

export function StationWorkQueue({runtime,onCommand,title}:Props & {title:(kind:DevelopmentKind,cell?:number)=>string}) {
  const {g,host}=runtime
  const [kind,setKind]=useState<PlayerFacilityKind>('power')
  const [selected,setSelected]=useState(0)
  const [choiceModal,setChoiceModal]=useState<'facility'|'cell'>()
  if(!g.station.built) return null
  const plan=g.plan, queue=workSummary(g,host,runtime.developmentHost)
  const count=host.cellCount!()
  const cells=Array.from({length:count},(_,i)=>i).filter(i=>
    ![...g.station.cells,...g.station.projects,...(plan?.queue??[]),...(plan?.works??[])].some(w=>w.cellIndex===i))
  const cellIndex=cells.includes(selected)?selected:cells[0]
  const options=(Object.keys(PLAYER_FACILITIES) as PlayerFacilityKind[]).filter(k=>facilityFitsStation(k,count))
  const facility=options.includes(kind)?kind:options[0]
  const order=workAt(g,'build',cellIndex,facility)
  const bill=playerStationBill(host,PLAYER_FACILITIES[facility].bill)
  const facilityChoices: StationChoiceOption[] = options.map(k => ({ id:k, title:t(PLAYER_FACILITIES[k].nameId), selected:k===facility }))
  const cellChoices: StationChoiceOption[] = cells.map(n => ({ id:String(n), title:t('ui.playerStation.377',{p1:n+1}), selected:n===cellIndex }))
  const name=(w:PlannedWork)=>w.kind==='build'
    ? t(PLAYER_FACILITIES[w.facility].nameId)+' · '+t('ui.playerStation.377',{p1:w.cellIndex+1})
    : title(w.kind,w.cellIndex)
  const label=(id:string,n:number)=>host.itemName(id)+' × '+number.format(n)
  return <section className="app-player-station-project" data-station-works="">
    <div className="app-player-station-project-head">
      <strong>{t('ui.stationWorks.004',{p1:queue.length})}</strong>
      <button className="app-btn is-small" type="button" onClick={()=>onCommand('plan',{kind:'hold-works',enabled:!plan?.holdWorks})}>
        {plan?.holdWorks?<Play size={14}/>:<Pause size={14}/>}{t(plan?.holdWorks?'ui.stationWorks.006':'ui.stationWorks.005')}
      </button>
    </div>
    <label><input type="checkbox" checked={!!plan?.parallel} onChange={e=>onCommand('plan',{kind:'parallel',enabled:e.target.checked})}/>
      {t('ui.stationWorks.001')}</label>
    <span className="app-dim">{t(plan?.holdWorks?'ui.stationWorks.007':'ui.stationWorks.008')}</span>
    <StationProjectOrder runtime={runtime} onCommand={onCommand}/>
    {queue.map(({w,reason,missing},i)=><div key={w.cellIndex??'expand'} className="app-player-station-project">
      <div className="app-player-station-project-head">
        <strong>{i+1}. {name(w)}</strong>
        {reason&&<span>{reason==='busy'?t('ui.stationWorks.009'):stationGameLabel(t,reason)}</span>}
      </div>
      {!!missing.length&&<span className="is-missing">{t('ui.stationWorks.010',{p1:missing.map(m=>label(m.id,m.n)).join(' / ')})}</span>}
      <div className="app-player-station-actions">
        {i>0&&<button className="app-btn is-small" type="button" onClick={()=>onCommand('plan',action(w,'promote-work'))}><ArrowUpToLine size={14}/>{t('ui.stationWorks.011')}</button>}
        <button className="app-btn is-small" type="button" onClick={()=>onCommand('plan',action(w,'unschedule'))}><X size={14}/>{t('ui.stationWorks.012')}</button>
      </div>
    </div>)}
    {order&&<details>
      <summary>{t('ui.stationWorks.013')}</summary>
      <div className="app-player-station-actions">
        <button type="button" className="app-btn app-station-choice-trigger" aria-label={t('ui.stationWorks.014')}
          onClick={()=>setChoiceModal('facility')}>{t(PLAYER_FACILITIES[facility].nameId)}</button>
        <button type="button" className="app-btn app-station-choice-trigger" aria-label={t('ui.playerStation.377',{p1:cellIndex+1})}
          onClick={()=>setChoiceModal('cell')}>{t('ui.playerStation.377',{p1:cellIndex+1})}</button>
        <ScheduleWork runtime={runtime} onCommand={onCommand} w={order}/>
      </div>
      <span className="app-dim">{Object.entries(bill).map(([id,n])=>label(id,n)).join(' / ')}</span>
    </details>}
    {choiceModal==='facility'&&<StationChoiceModal text={t} title={t('ui.stationWorks.014')} options={facilityChoices}
      onClose={()=>setChoiceModal(undefined)} onSelect={id=>{setKind(id as PlayerFacilityKind);setChoiceModal(undefined)}}/>}
    {choiceModal==='cell'&&<StationChoiceModal text={t} title={t('ui.stationWorks.013')} options={cellChoices}
      onClose={()=>setChoiceModal(undefined)} onSelect={id=>{setSelected(Number(id));setChoiceModal(undefined)}}/>}
  </section>
}
