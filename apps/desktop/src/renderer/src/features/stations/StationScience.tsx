import { useState } from 'react'
import { FlaskConical, Play } from 'lucide-react'
import { offlineCapMsOf } from '../../../../../../../packages/core/src/offlineCap'
import type { PlayerStationGameRuntime as Runtime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { HOUR, MASTERY_GAINS, MASTERY_HOURS, masteryGain, masteryStage } from '../../../../../../../packages/core/src/playerStation/masteryRate'
import { researchParallelLines, researchProgress, researchSequence, scienceTiming, type StationResearchAction, type StationResearchProjectId as Id } from '../../../../../../../packages/core/src/playerStation/research'
import { MASTERY_RESEARCH, experiment, isMastery } from '../../../../../../../packages/core/src/playerStation/scienceCatalog'
import type { SupplyPolicy } from '../../../../../../../packages/core/src/playerStation/sciencePlan'
import { remainingSkills } from '../../../../../../../packages/core/src/playerStation/scienceSupport'
import { estimateScience } from '../../../../../../../packages/core/src/playerStation/scienceRuntime'
import { researchFreeStock } from '../../../../../../../packages/core/src/playerStation/researchSupply'
import { researchSupplyView } from '../../../../../../../packages/core/src/playerStation/researchSupplyView'
import { SupplyTrace, type SupplyLinks } from './StationSupplyTrace'
import { scienceText } from './StationResearchGuide'
import type { PlayerStationText } from './PlayerStationPanel'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import './stationScience.css'
import { StationResearchProjectModal } from './StationResearchProjectModal'

type Basic = { runtime: Runtime; text: PlayerStationText }
type Props = Basic & { onCommand(action:StationResearchAction):void }
const roman = ['','Ⅰ','Ⅱ','Ⅲ','Ⅳ','Ⅴ']
const hours = (ms:number) => number.format(Math.ceil(Math.max(0,ms)/36000)/100)
const valid = (n:string) => /^\d+$/.test(n)&&Number.isSafeInteger(+n)

function studyStatus(text: PlayerStationText, r: Runtime, task: ReturnType<typeof scienceTiming>['seats'][number]) {
  if (task.missing) return text('ui.stationScience.080', { p1: r.host.itemName(task.missing) })
  if (!task.block) return text('ui.stationScience.100', { p1: Number((1 / task.factor).toFixed(3)) })
  if (task.block === 'project') return text('ui.playerStationGame.science.locked')
  return text('ui.playerStation.science.status.' + task.block)
}

function Header({title}:{title:string}){
  return <h3 className="app-player-station-title"><FlaskConical size={17} aria-hidden="true"/>{title}</h3>
}

export function StudyControls({ runtime:r, text:t, onCommand, ids, cellIndex, personIndex }:Props&{
  ids:Id[];cellIndex?:number;personIndex?:number
}) {
  const {research:s,development}=r.g, h=r.researchHost
  const mastery=ids.some(isMastery)
  const min=mastery?1+Math.max(...ids.map(id=>masteryStage(researchProgress(s,id).progressMs))):1
  const cap=mastery&&development.expanded?5:1
  const [selected,setSelected]=useState(1)
  const [mode,setMode]=useState<SupplyPolicy['kind']>('stock')
  const [keep,setKeep]=useState<Record<string,string>>({})
  const [cover,setCover]=useState(false)
  const level=Math.max(min,Math.min(selected,cap))
  const reserve=Object.fromEntries(Object.entries(keep).filter(([,n])=>valid(n)&&+n>0).map(([key,n])=>[key,+n]))
  const supply={kind:mode,reserve}
  const offline=offlineCapMsOf(r.state)
  if(!ids.length)return <span className="app-dim">{t('ui.stationScience.133')}</span>
  if(level>cap||!mastery&&!development.expanded)return <span className="app-dim">{t(min>5?'ui.stationScience.135':'ui.stationScience.069')}</span>
  const host=s.assignment
  const requests=[...new Set(ids.flatMap(id=>researchSequence(s,id)))]

  const first=ids[0], now=researchProgress(s,first).progressMs, group=experiment(first,now)
  const parallelLines=researchParallelLines(s)
  const duplicate=ids.some(id=>parallelLines.some(line=>line.projectId===id))
  const free = h.researchers().find(i=>(h.personAvailable(i)||r.personFree(i,'field'))&&i!==host?.personIndex&&!parallelLines.some(line=>line.personIndex===i))
  const vacant=personIndex??free
  const site=cellIndex??r.g.station.cells.find(c=>c.kind==='research'&&r.operational(c.cellIndex))?.cellIndex
  const chosen=host?.cellIndex??site
  const {total,stock,time,support,shortage}=estimateScience(r,requests,level,chosen,supply,offline,host?.personIndex??vacant)
  const items=Object.keys(total)
  const invalid=Object.values(keep).some(n=>!valid(n))
  const can=!!host||site!==undefined&&vacant!==undefined
  const blocked=invalid||!can||duplicate||!requests.length
  const usedSlots = site===undefined ? 0 : Number(host?.cellIndex===site) + parallelLines.filter(line=>line.cellIndex===site).length
  const second=!!host&&vacant!==undefined&&requests.length===1&&requests[0]===first&&first!==s.projectId&&!s.queue.includes(first)
    &&site!==undefined&&usedSlots < (h.slots?.(site)??1)
  function submit(insert:boolean,parallel=false) {
    onCommand({kind:'plan',projects:ids,level,supply,cover,insert,second:parallel,
      ...(!host||parallel?{cellIndex:site,personIndex:vacant}:{})})
  }
  return <div className="app-player-station-project wh-science" data-study-controls="">
    <div className="app-player-station-actions">
      {mastery&&<label className="app-player-station-field">{t('ui.stationScience.057')}
        <select value={level} onChange={e=>setSelected(+e.target.value)}>
          {roman.map((label,i)=>i>=min&&i<=cap&&<option key={label} value={i}>{label} · +{MASTERY_GAINS[i]}% · {number.format(MASTERY_HOURS[i])} h</option>)}
        </select>
      </label>}
      <label className="app-player-station-field">{t('ui.stationScience.064')}
        <select data-study-policy="" value={mode} onChange={e=>setMode(e.target.value as SupplyPolicy['kind'])}>
          <option value="stock">{t('ui.stationScience.060')}</option>
          <option value="parts">{t('ui.stationScience.061')}</option>
          <option value="ore">{t('ui.stationScience.062')}</option>
        </select>
      </label>
      <span className="app-dim">{t('ui.stationScience.157',{p1:hours(time)})}</span>
    </div>
    {requests.length>ids.length&&<span>{t('ui.stationScience.119')} · {requests.map(id=>scienceText(t,id)).join(' → ')}</span>}
    <span className="app-dim">{t(mode==='stock'?'ui.stationScience.163':'ui.stationScience.063')}</span>
    {group&&<span>{t('ui.stationScience.073')} · {Object.entries(group.bill).map(([k,n])=>r.host.itemName(k)+' × '+n).join(' / ')}
      {' · '}{t('ui.stationScience.155',{p1:group.size/60000})}
      {!!requests.length&&<> · {t('ui.stationScience.072',{p1:hours(support)})}</>}
      {shortage&&<span className="is-missing"> · {t('ui.stationScience.140',{p1:r.host.itemName(shortage)})}</span>}</span>}
    <details>
      <summary>{t('ui.stationScience.074')} · {t('ui.stationScience.161',{p1:items.length})}</summary>
      <div className="wh-science-bill">
        {[75,76,77,78,79].map(i=><strong key={i}>{t('ui.stationScience.0'+i)}</strong>)}
        {items.map(item=><div key={item}>
          <span>{r.host.itemName(item)}</span><span>{number.format(researchFreeStock(r,item,reserve[item]))}</span>
          <span>{number.format(total[item])}</span><span>{number.format(stock[item]??0)}</span>
          <input type="number" inputMode="numeric" min={0} step={1} aria-label={r.host.itemName(item)+' · '+t('ui.stationScience.079')}
            value={keep[item]??'0'} onChange={e=>setKeep({...keep,[item]:e.target.value})}/>
        </div>)}
      </div>
      <span className="app-dim">{t('ui.stationScience.118',{p1:hours(offline)})}</span>
    </details>
    {mastery&&<label className="app-player-station-toggle"><input type="checkbox" checked={cover} onChange={e=>setCover(e.target.checked)}/>{t('ui.stationScience.146')}</label>}
    <div className="app-player-station-actions">
      <button type="button" className="app-btn is-primary" data-study-plan="" disabled={blocked} onClick={()=>submit(false)}>
        <Play size={14} aria-hidden="true"/>{t('ui.stationScience.065')}</button>
      {host&&!ids.includes(s.projectId)&&<button type="button" className="app-btn" disabled={blocked} onClick={()=>submit(true)}>{t('ui.stationScience.066')}</button>}
      {second&&<button type="button" className="app-btn" disabled={blocked} onClick={()=>submit(false,true)}>{t('ui.stationScience.067')}</button>}
      {blocked&&<span className="is-missing">{t(invalid?'ui.stationScience.144':duplicate?'ui.stationScience.145':site===undefined?
        'ui.stationScience.113':!can?'ui.stationScience.070':'ui.stationScience.154')}</span>}
    </div>
  </div>
}

export function ResearchPlans(props:Props) {
  const {runtime:r,text:t}=props, s=r.g.research
  const [selected,choose]=useState<Id[]>([])
  const [modalId,setModalId]=useState<Id>()
  const chosen=selected.filter(id=>!researchProgress(s,id).completed)
  const active=scienceTiming(s,r.researchHost).seats
  return <section className="app-player-station wh-science" data-science-mastery="">
    <div className="app-player-station-project-head"><Header title={t('ui.stationScience.053')}/><span>{t('ui.stationScience.059')}</span></div>
    {s.program&&!!Object.keys(s.program.goals).length&&<span className="app-dim">{t('ui.stationScience.160',{p1:Object.keys(s.program.goals).length})}</span>}
    <div className="wh-science-directions">{MASTERY_RESEARCH.map(({id,requirements})=>{
      const job=researchProgress(s,id), stage=masteryStage(job.progressMs)
      const task=active.find(row=>row.id===id), next=s.program?.goals[id]?.level
      const offered=chosen.includes(id), full=job.completed||!r.g.development.expanded&&stage>=1
      return <button key={id} type="button" className="app-player-station-project" data-study-key={id} aria-pressed={offered} disabled={full}
        onClick={()=>{
          choose(offered?chosen.filter(key=>key!==id):[...chosen,id])
          setModalId(id)
        }}>
        <strong>{scienceText(t,id)} {roman[stage]} · {t('ui.stationScience.105',{p1:Number(masteryGain(job.progressMs).toFixed(3))})}</strong>
        <progress max={MASTERY_HOURS[Math.min(5,stage+1)]} value={job.progressMs/HOUR} aria-label={scienceText(t,id)}/>
        <span className="app-dim">{scienceText(t,id,'result')}</span>
        {task?<span>{studyStatus(t,r,task)} · {roman[next??Math.min(5,stage+1)]}</span>:
          <span>{full?t(job.completed?'ui.stationScience.135':'ui.stationScience.069'):next?t('ui.stationScience.071')+' '+roman[next]:researchProgress(s,requirements[0] as Id).completed?t('ui.stationScience.121')+' · '+t('ui.stationScience.125',{p1:roman[stage+1],p2:MASTERY_GAINS[stage+1]}):t('ui.stationScience.084',{p1:scienceText(t,requirements[0])})}</span>}
      </button>
    })}</div>
    <StudyControls {...props} ids={chosen} cellIndex={r.g.station.cells.find(c=>c.kind==='research'&&(r.researchHost.slots?.(c.cellIndex)??1)>1)?.cellIndex}/>
    {modalId && (() => {
      const requirement = MASTERY_RESEARCH.find(row => row.id === modalId)?.requirements[0]
      const job = researchProgress(s, modalId)
      const task = active.find(row => row.id === modalId)
      const stage = masteryStage(job.progressMs)
      return <StationResearchProjectModal text={t} title={scienceText(t, modalId)}
        category={t('ui.stationScience.053')} status={task ? studyStatus(t, r, task) : roman[stage]}
        description={scienceText(t, modalId, 'result')}
        requirements={requirement ? t('ui.stationScience.084', { p1: scienceText(t, requirement) }) : undefined}
        onClose={() => setModalId(undefined)}>
        <StudyControls {...props} ids={[modalId]} cellIndex={r.g.station.cells.find(c=>c.kind==='research'&&(r.researchHost.slots?.(c.cellIndex)??1)>1)?.cellIndex}/>
      </StationResearchProjectModal>
    })()}
  </section>
}

export function ResearchSupplies({ runtime:r,text:t,onCommand,onProduction,onMarket }:Basic&SupplyLinks&{onCommand:(a:Record<string,unknown>)=>void}){
  const view=researchSupplyView(r)
  const {duration,plan}=view
  const [refine,permit]=useState(false)
  const once=r.g.orders?.supply?.once, shortage=plan.filter(row=>row.short)
  return <section className="app-player-station wh-science" data-science-supply="">
    <Header title={t('ui.stationScience.101')}/>
    <span>{t('ui.stationScience.118',{p1:hours(duration)})}</span>
    <SupplyTrace view={view} text={t} itemName={r.host.itemName} runtime={r} onProduction={onProduction} onMarket={onMarket}/>
    <div className="app-player-station-project">
      <strong>{t('ui.stationScience.142')}</strong>
      {plan.map(row=><span key={row.id}>{r.host.itemName(row.id)} · {t('ui.stationScience.076')} {number.format(row.free)} / {number.format(row.target)}
        {' · '}<span className={row.short?'is-missing':'app-dim'}>{t('ui.stationScience.122',{p1:number.format(row.short)})}</span></span>)}
      {!shortage.length&&<span>{t('ui.stationScience.141')}</span>}
      {once?<div className="app-player-station-actions">{t('ui.stationScience.104')}
        <button type="button" className="app-btn" onClick={()=>onCommand({kind:'stop'})}>{t('ui.stationScience.103')}</button></div>:
        <div className="app-player-station-actions">
          <label className="app-player-station-toggle"><input type="checkbox" checked={refine} onChange={e=>permit(e.target.checked)}/>{t('ui.stationScience.143')}</label>
          <button type="button" className="app-btn is-primary" disabled={!shortage.length} onClick={()=>onCommand({kind:'once',refine})}>{t('ui.stationScience.102')}</button>
        </div>}
    </div>
    <span className="app-dim">{t('ui.stationScience.081')}</span>
  </section>
}

export function ResearchSupport({runtime:r,text:t,onCommand}:Props){
  const {state,ctx,g}=r, s=g.research, host=r.researchHost.science!
  const missing=remainingSkills(state,ctx)
  const people=r.researchHost.researchers()
  const [target,choose]=useState(''), [amount,limit]=useState('1'), [reserve,keep]=useState('0')
  const worker=target||String(s.assignment?.personIndex??people[0]??'pilot')
  const policy=s.program?.doses[worker]
  const ok=valid(amount)&&+amount>=1&&+amount<=1000&&valid(reserve)
  const user=(key:string)=>key==='pilot'?t('ui.stationScience.092'):t('ui.stationScience.093',{p1:+key+1})
  const left=(key:string)=>key==='pilot'?host.pilotMs():s.program?.drugMs[key]??0
  const authorized=[...new Set([...Object.keys(s.program?.doses??{}),...Object.keys(s.program?.drugMs??{}),worker])]
  return <section className="app-player-station wh-science" data-science-support="">
    <Header title={t('ui.stationScience.055')}/>
    <span>{missing.length?t('ui.stationScience.087',{p1:missing.length}):!host.assist()?t('ui.stationScience.086'):
      t('ui.stationScience.088',{p1:host.pilotMs()?0.5:0.25})}</span>
    {scienceTiming(s,r.researchHost).seats.map(row=><div key={row.id} className="app-player-station-actions">
      <strong>{t('ui.stationScience.112',{p1:row.seat.personIndex+1,p2:scienceText(t,row.id)})}</strong>
      {!row.block&&<span>{t('ui.stationScience.100',{p1:Number((1/row.factor).toFixed(3))})}</span>}
    </div>)}
    <div className="app-player-station-project">
      <strong>{t('ui.stationScience.089')}</strong><span>{t('ui.stationScience.090',{p1:number.format(host.pills())})}</span>
      {authorized.map(id=><div className="app-player-station-actions" key={id}>{user(id)} · {t('ui.stationScience.099',{p1:hours(left(id)),p2:s.program?.doses[id]?.left??0})}
        {s.program?.doses[id]&&<button type="button" className="app-btn" onClick={()=>onCommand({kind:'dose',user:id,left:0,keep:0})}>{t('ui.stationScience.097')}</button>}</div>)}
      <div className="app-player-station-actions">
        <label className="app-player-station-field">{t('ui.stationScience.091')}
          <select value={worker} onChange={e=>choose(e.target.value)}>
            {['pilot',...people.map(String)].map(id=><option key={id} value={id}>{user(id)}</option>)}
          </select>
        </label>
        <label className="app-player-station-field">{t('ui.stationScience.094')}<input type="number" inputMode="numeric" min={1} max={1000} value={amount} onChange={e=>limit(e.target.value)}/></label>
        <label className="app-player-station-field">{t('ui.stationScience.095')}<input type="number" inputMode="numeric" min={0} value={reserve} onChange={e=>keep(e.target.value)}/></label>
        <button type="button" className="app-btn is-primary" disabled={!ok||!!policy||worker==='pilot'&&!!missing.length}
          onClick={()=>onCommand({kind:'dose',user:worker,left:+amount,keep:+reserve})}>{t('ui.stationScience.096')}</button>
      </div>
      <span className="app-dim">{t('ui.stationScience.098')}</span>
    </div>
  </section>
}
