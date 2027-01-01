import { useState } from 'react'
import { ArrowLeftRight, ChevronRight, LayoutGrid, List, Plus, Wrench, Zap } from 'lucide-react'
import { StationDamageCell } from './StationDamage'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { researchCompleted,stationEffects,stationOrder } from '../../../../../../../packages/core/src/playerStation'
import { effectPercent } from '../../../../../../../packages/core/src/playerStation/adjacency'
import { STATION_JOB_EFFICIENCY_PCT } from '../../../../../../../packages/core/src/playerStation/facilityEfficiency'
import { facilityFitsStation,selectionMaxLevel,STATION_BEDS,STATION_LIFE_DRAW,STATION_OUTPUT } from '../../../../../../../packages/core/src/playerStation/rules'
import { stationText as text, trReason } from './PlayerStationGameSupport'
import type { PlayerStationView } from './PlayerStationPanel'
import { FacilityDetails, ProjectDetails,projectStatus,type FacilityKind } from './PlayerStationDetails'
import type { StationTab } from './PlayerStationGamePage'
import { StationModule } from './StationModule'
import { BuildingPreview, CellPower, PowerForecast, SelectionStats, StationEdges, cellName, deckText as l } from './StationBuildingPreview'
import { StationChoiceModal, type StationChoiceOption } from './StationChoiceModal'
import { StationBuildingStaffing } from './PlayerStationResidentJobs'
import './stationDeck.css'

type Command=(domain:string,action:unknown)=>{ok:boolean;reason?:string}
interface Props {runtime:PlayerStationGameRuntime;view:PlayerStationView;command:Command}
const starter:FacilityKind[]=['power','life-support','service']
const link:Record<FacilityKind,StationTab>={power:'construction','life-support':'population',service:'population',refinery:'production',manufacturing:'production',research:'research',training:'crew',selection:'crew',warning:'security',shipyard:'production',berth:'production'}
const remaining=(job:{durationMs:number;progressMs:number})=>Math.ceil((job.durationMs-job.progressMs)/60000)
export function StationQueue({runtime,view,command}:Props){
  const plan=runtime.g.plan, queue=plan?.queue??[]
  const [choice,setChoice]=useState<FacilityKind>('power')
  const empty=Array.from({length:9},(_,i)=>i).filter(i=>![...view.cells,...view.projects,...queue,...(plan?.works??[])].some(c=>c.cellIndex===i))
  const options=starter.filter(k=>![...view.cells,...view.projects,...queue].some(c=>('facility'in c?c.facility:c.kind)===k))
  const selected=options.includes(choice)?choice:options[0]
  const [location,setLocation]=useState(0)
  const cellIndex=empty.includes(location)?location:empty[0]
  const name=(kind:FacilityKind)=>text(view.facilityOptions[kind].nameId)
  if(!queue.length&&(!selected||cellIndex===undefined||!view.built&&!view.bodyApproved))return null
  return <section className="wh-prebuild">
    <h3 className="app-player-station-title">{text('ui.playerStationGame.plan.queueTitle')} · {queue.length}</h3>
    {/* ⟪文案调整 2026-12-24⟫ 开启并行施工后可同时开工。 */}
    <p>{l('planHint')}</p>
    <label className="app-player-station-toggle"><input type="checkbox" checked={!!plan?.parallel}
      onChange={e=>command('plan',{kind:'parallel',enabled:e.target.checked})}/>{text('ui.stationWorks.001')}</label>
    {queue.map((o,i)=><div className="wh-actions" key={o.cellIndex}>{i+1} · {cellName(o.cellIndex)} / {name(o.facility)}
      <span>{!view.built?l('auto'):plan?.paused?l('paused'):i===0&&!view.projects.length&&view.facilityOptions[o.facility].reason?trReason('station',view.facilityOptions[o.facility].reason):l('waiting')}</span>
      <button type="button" className="app-btn is-small" onClick={()=>command('plan',{kind:'remove',cellIndex:o.cellIndex})}>{l('remove')}</button>
    </div>)}
    {!!queue.length&&<button type="button" className="app-btn" onClick={()=>command('plan',{kind:plan?.paused?'resume':'pause'})}>{text(plan?.paused?'ui.playerStation.resume':'ui.playerStation.pause')}</button>}
    {selected&&cellIndex!==undefined&&<><div className="wh-actions">
      <select aria-label={l('select')} value={selected} onChange={e=>setChoice(e.target.value as FacilityKind)}>{options.map(k=><option key={k} value={k}>{name(k)}</option>)}</select>
      <select aria-label={text('ui.playerStation.cells')} value={cellIndex} onChange={e=>setLocation(+e.target.value)}>{empty.map(i=><option key={i} value={i}>{cellName(i)}</option>)}</select>
      <button type="button" className="app-btn" data-deck="enqueue" onClick={()=>command('plan',{kind:'add',facility:selected,cellIndex})}>{l('add')}</button>
    </div><details><summary>{text('ui.playerStation.facilityMaterials')}</summary><FacilityDetails view={view} kind={selected} text={text}/></details></>}
  </section>
}

export function StationDeck({runtime,view,command,onNavigate,active,onPick,canNavigate}:Props&{active:number;onPick:(index:number)=>void;onNavigate:(tab:StationTab,kind?:FacilityKind)=>void;canNavigate?:(tab:StationTab)=>boolean}){
  const {g}=runtime
  const [list,setList]=useState(false)
  const [pick,setPick]=useState<FacilityKind>()
  const [editMode,setEditMode]=useState<'replace'|'remove'|false>(false)
  const [moving,setMoving]=useState(false)
  const [choiceOpen,setChoiceOpen]=useState(false)
  const [to,setTo]=useState<number>()
  const [origin, setOrigin] = useState(active)
  if (origin !== active) {
    setOrigin(active)
    setEditMode(false)
    setMoving(false)
    setTo(undefined)
    setPick(undefined)
  }
  const ids=stationOrder(view.cellCount,g.development.layout)
  const index=ids.includes(active)?active:0
  const name=(kind:FacilityKind)=>text(view.facilityOptions[kind].nameId)
  const byId=(i:number)=>view.cells.find(c=>c.cellIndex===i)
  const selected=byId(index)
  const affected=new Set(g.siege.damage.light.map(d=>d.cellIndex))
  const project=view.projects.find(c=>c.cellIndex===index)
  const online=new Set(view.cells.filter(c=>c.operational).map(c=>c.cellIndex))
  const installed=researchCompleted(g.research,'station-dispatch')
  const effects=stationEffects(g,index,online)
  const layout=g.development.layout?.slice()??ids.map((_,i)=>i)
  const swapped=moving&&to!==undefined&&index!==to&&ids.includes(to)
  if(swapped){
    const a=layout.indexOf(index),b=layout.indexOf(to)
    layout[a]=to;layout[b]=index
  }
  const preview={runtime,view,index,online,installed}
  const population=runtime.populationView()
  const training=runtime.trainingView()
  const queued=g.plan?.queue??[]
  const choices=(Object.keys(view.facilityOptions) as FacilityKind[]).filter(k=>selected?.kind!==k)
  const choice=pick&&choices.includes(pick)?pick:starter.find(k=>choices.includes(k)&&![...view.cells,...view.projects].some(c=>c.kind===k))??choices[0]
  const def=view.facilityOptions[choice]
  const choiceOptions: StationChoiceOption[] = choices.map(kind => ({
    id: kind,
    title: name(kind),
    detail: trReason('station', view.facilityOptions[kind].reason),
    searchText: name(kind),
    selected: choice === kind,
    disabled: !facilityFitsStation(kind, view.cellCount) || !view.facilityOptions[kind].canBuild || editMode === 'replace' && !runtime.host.canReplace?.(index),
  }))
  const fits=facilityFitsStation(choice,view.cellCount)
  const residents=runtime.trainingHost.residents()
  const work=(c:NonNullable<typeof selected>)=>{
    const k=c.kind
    const jobs=runtime.host.workingCells?.().filter(i=>i===c.cellIndex).length??0
    const o=view.facilityOptions[k]
    return k==='power'?l('supply',c.operational?STATION_OUTPUT[c.level]:0):l('usage',!c.operational?0:k==='life-support'?STATION_LIFE_DRAW[c.level]:jobs?o.workPower*jobs:o.runPower)
  }
  const stopMove=()=>{setMoving(false);setTo(undefined)}
  const runWithSupplyWarning=(domain:string, action:Record<string, unknown>)=>{
    const result=command(domain,action)
    if(!result.ok&&result.reason==='supply-warning'&&window.confirm(l('supplyWarning')))
      return command(domain,{...action,confirm:true})
    return result
  }
  const runStation=(action:Record<string, unknown>)=>runWithSupplyWarning('station',action)
  const runDevelopment=(action:Record<string, unknown>)=>runWithSupplyWarning('development',action)
  function focus(i:number){
    const emptyCell = !byId(i) && !view.projects.some(project => project.cellIndex === i) && !(g.plan?.queue ?? []).some(item => item.cellIndex === i)
    onPick(i)
    setEditMode(false)
    setPick(undefined)
    stopMove()
    if (emptyCell) setChoiceOpen(true)
  }
  const build=(!selected||editMode)&&!project&&!moving
  const buildingPost=selected ? population.jobs?.buildingPosts.find(post => post.cellIndex === selected.cellIndex) : undefined
  const trainingRole = selected && (selected.kind === 'research' ? 'researcher' : ['refinery','manufacturing','shipyard','berth'].includes(selected.kind) ? 'engineer' : undefined)
  const trainingGap = trainingRole && buildingPost ? Math.max(0, buildingPost.targets[trainingRole] - population.jobs!.staffing.current[trainingRole]) : 0
  const retrainCandidate = trainingRole === undefined ? undefined : training.qualified.find(index => runtime.personFree(index, 'jobs') && training.qualifications[index] !== trainingRole)
  const stalledCells=new Set([...runtime.refiningView().runs,...runtime.manufacturingView().runs]
    .filter(run=>run.blocked==='materials').map(run=>run.cellIndex))
  const short = (k:FacilityKind)=>['training','selection','refinery','manufacturing','research'].includes(k)?l(k):name(k)
  return <div className="wh-deck" data-station-deck="">
    <div className="wh-deck-main">
      <div className="wh-actions wh-deck-head"><strong>{l('deck')} · {Math.sqrt(ids.length)} × {Math.sqrt(ids.length)}</strong>
        <button type="button" className="app-btn is-small" aria-pressed={list} onClick={()=>setList(!list)}>{list?<LayoutGrid size={14}/>:<List size={14}/>}{l(list?'deck':'list')}</button>
      </div>
      <div className={'wh-sector'+(list?' as-list':'')} data-side={Math.sqrt(ids.length)} role="group" aria-label={l('deck')+' · '+Math.sqrt(ids.length)+' × '+Math.sqrt(ids.length)} style={{gridTemplateColumns:list?'1fr':'repeat('+Math.sqrt(ids.length)+',minmax(0,1fr))'}}>
        {ids.map(i=>{
          const c=byId(i),p=view.projects.find(x=>x.cellIndex===i),q=queued.find(x=>x.cellIndex===i)??g.plan?.works?.find(x=>x.kind==='build'&&x.cellIndex===i)
          const k=(p?.kind==='body'?undefined:p?.kind)??c?.kind??q?.facility
          const damage=c?.damaged||affected.has(i)
          const status=p?text(projectStatus(p)):c?damage?text(c.damaged?'ui.stationDamage.003':'ui.stationDamage.002'):!c.enabled?text('ui.playerStation.disabled'):!c.operational?text('ui.playerStation.facilityPowerBlocked'):stalledCells.has(i)?text('ui.playerStationGame.status.materials'):c.working?l('work'):l('standby'):q?l('queue'):text('ui.playerStation.vacant')
          const neighbour=effects.some(e=>e.ids.includes(i)),bad=damage||p?.blocked||c?.enabled&&!c.operational||stalledCells.has(i)
          const label=cellName(i)+' · '+(k?name(k)+' · ':'')+status
          return <button type="button" className="wh-square" data-cell={i} key={i} title={label} aria-label={label} aria-pressed={i===index}
            data-state={p?'building':bad?'blocked':c?.operational?c.working?'online':'ready':k?'off':'empty'}
            data-mark={swapped&&i===to?'target':neighbour&&installed?'linked':undefined}
            onClick={()=>moving?setTo(i):focus(i)}>
            <span className="wh-num">{damage&&<Wrench size={12} aria-hidden/>}{String(i+1).padStart(2,'0')}</span>
            {k?<StationModule kind={k}/>:<Plus strokeWidth={1} size={17}/>}
            <span className="wh-name">{k?short(k):list?text('ui.playerStation.empty'):''}</span>
            <span className="wh-status">{status}</span>
            {p&&<progress value={p.progressMs} max={p.durationMs}/>}
          </button>
        })}
      </div>
      {view.projects.map(p=><button type="button" key={p.cellIndex} className="app-btn is-small" onClick={()=>focus(p.cellIndex!)}>{cellName(p.cellIndex!)} · {text(projectStatus(p))} · {text('ui.playerStation.minutes',{p1:remaining(p)})}</button>)}
    </div>
    <aside className="wh-inspector" aria-live="polite" data-installed={!!selected && !moving && !project && !editMode || undefined}>
      <div className="wh-actions wh-deck-head">
        <strong>{cellName(index)} · {selected?name(selected.kind):project&&project.kind!=='body'?name(project.kind):text('ui.playerStation.empty')}</strong>
        {selected&&!project&&!moving&&<button type="button" className="app-btn is-small" onClick={()=>{setMoving(true);setEditMode(false)}}><ArrowLeftRight size={13}/>{l('move')}</button>}
      </div>
      {moving&&<>
        <p>{l('moveHint')}</p>
        {swapped&&<><b>{l('preview',cellName(index),cellName(to))}</b>
          <BuildingPreview {...preview} layout={layout}/></>}
        <div className="wh-actions">
          <button type="button" className="app-btn is-primary" disabled={!swapped} onClick={()=>{if(runDevelopment({kind:'layout',order:layout}).ok)stopMove()}}>{l('apply')}</button>
          <button type="button" className="app-btn" onClick={stopMove}>{text('ui.playerStation.cancel')}</button>
        </div>
      </>}
      {project&&project.kind!=='body'&&<>
        {project.replace&&<p>{l('replaced',name(project.replace))}</p>}
        <ProjectDetails project={project} name={name(project.kind)} text={text} onCommand={a=>command('station',a)}/>
      </>}
      {selected&&!moving&&!project&&!editMode&&<>
        <div className="wh-actions"><span>{l('current',selected.level)}</span><span>{work(selected)}</span>
          {selected.kind==='life-support'?<span>{l('beds',selected.populationCapacity??0)}</span>:['research','training','refinery','manufacturing'].includes(selected.kind)&&<span>{l('slots',selected.level)}</span>}
          <label className="app-player-station-toggle"><input type="checkbox" role="switch" checked={selected.enabled} aria-label={text('ui.playerStation.toggle',{p1:name(selected.kind)})}
            onChange={()=>command('station',{kind:'toggle',cellIndex:index})}/>{text(selected.enabled?'ui.playerStation.enabled':'ui.playerStation.disabled')}</label>
        </div>
        <div className="wh-actions">
          {canNavigate?.(link[selected.kind]) !== false && <button type="button" className="app-btn is-primary" onClick={()=>onNavigate(link[selected.kind],selected.kind)}>{l('goto',text('ui.playerStationGame.tab.'+link[selected.kind]))}<ChevronRight size={14}/></button>}
          {selected.kind==='selection'&&selected.level<selectionMaxLevel(view.cellCount)&&<button type="button" className="app-btn" onClick={()=>onNavigate('construction',selected.kind)}>{l('upgrade')}</button>}
          {researchCompleted(g.research,'station-grid')&&!starter.includes(selected.kind)&&selected.kind!=='selection'&&<button type="button" className="app-btn" title={l('powerOrder')} onClick={()=>command('plan',{kind:'priority',cellIndex:index})}>{l('priority')}</button>}
        </div>
        {!!g.plan?.priority.length&&<div className="wh-actions"><span>{g.plan.priority.map(cellName).join(' → ')}</span><button className="app-btn is-small" type="button" onClick={()=>command('plan',{kind:'reset-priority'})}>{l('restore')}</button></div>}
        {selected.damaged||affected.has(index)?<StationDamageCell runtime={runtime} text={text} onCommand={command} cellIndex={index}/>
          :selected.enabled&&!selected.operational&&<p className="is-missing">{text('ui.playerStation.facilityPowerBlocked')}</p>}
        <CellPower runtime={runtime} cell={selected}/>
        <section className="wh-edges">
          <strong>{l('edges')}</strong>
          {!selected.operational&&<p>{l('offline')}</p>}
          {selected.kind==='selection'&&<>
            <SelectionStats level={selected.level} percent={installed?effectPercent(effects,'selection'):100} online={selected.operational}/>
            {selected.level===2&&selectionMaxLevel(view.cellCount)===2&&<small>{l('selectionOuter')}</small>}
          </>}
          {selected.kind==='life-support'&&<div>{l('housingBase',STATION_BEDS[selected.level],installed?effectPercent(effects,'capacity')-100:0,selected.populationCapacity??0)}</div>}
          <StationEdges kind={selected.kind} effects={effects} installed={installed}/>
          {installed&&view.cells.flatMap(c=>stationEffects(g,c.cellIndex,online).filter(e=>e.ids.includes(index)).map(e=><div key={c.cellIndex+e.work}>
            {e.work==='capacity'?l('housingHelp',cellName(c.cellIndex)):l('helps',cellName(c.cellIndex),l('work.'+e.work))}</div>))}
        </section>
        {buildingPost && <StationBuildingStaffing post={buildingPost} text={text} onCommand={action=>command('population',action)} />}
        {!!trainingRole && trainingGap > 0 && <section className="app-player-station-project" data-station-training-suggestion>
          <strong>{text('ui.playerStationGame.deck.staffing.training', { p1: trainingGap })}</strong>
          <div className="app-player-station-actions">
            {retrainCandidate !== undefined
              ? <button type="button" className="app-btn" onClick={() => command('training', { kind: 'retrain', personIndex: retrainCandidate, course: trainingRole })}>
                {text('ui.playerStationGame.deck.staffing.retrain', { p1: retrainCandidate + 1, p2: text(`ui.playerStationGame.residents.${trainingRole}`) })}</button>
              : <button type="button" className="app-btn" disabled={!training.ready} onClick={() => command('population', { kind: 'train-plan' })}>
                {text('ui.playerStationGame.deck.staffing.train')}</button>}
          </div>
        </section>}
        <details><summary>{l('replace')}</summary>
          <p>{l('lock')}</p>
          <div className="wh-actions">
            <button type="button" className="app-btn" disabled={!runtime.host.canReplace?.(index)} onClick={()=>setEditMode('replace')}>{l('replace')}</button>
            <button type="button" className="app-btn" disabled={!runtime.host.canRemove?.(index)} onClick={()=>setEditMode('remove')}>{l('removeFacility')}</button>
          </div>
          {!runtime.host.canRemove?.(index) && <p className="is-missing">{text(`ui.playerStationGame.deck.removeBlocked.${runtime.host.removeReason?.(index) === 'population-transfer' ? 'populationTransfer' : runtime.host.removeReason?.(index) === 'active-work' ? 'activeWork' : 'facilityBusy'}`)}</p>}
        </details>
      </>}
      {build&&<>
        {editMode==='replace'&&<p>{l('replaceNote')}</p>}
        {editMode==='remove'?<>
          <p>{l('removeNote',name(selected!.kind))}</p>
          <div className="wh-actions">
            <button type="button" className="app-btn is-primary" disabled={!runtime.host.canRemove?.(index)}
              onClick={()=>{if(runStation({kind:'remove',cellIndex:index}).ok)setEditMode(false)}}>{l('removeConfirm')}</button>
            <button type="button" className="app-btn" onClick={()=>setEditMode(false)}>{text('ui.playerStation.cancel')}</button>
          </div>
        </>:<>
          <div className="wh-actions"><button type="button" className="app-btn app-station-choice-trigger" onClick={()=>setChoiceOpen(true)}>{name(choice)}</button>
            <button type="button" className="app-btn is-primary" disabled={!def.canBuild||editMode==='replace'&&!runtime.host.canReplace?.(index)}
              data-station-build={choice} onClick={()=>{const action={kind:editMode==='replace'?'replace':'build',facility:choice,cellIndex:index}; const result=editMode==='replace'?runStation(action):command('station',action); if(result.ok)setEditMode(false)}}>
              {editMode==='replace'?l('confirm'):text('ui.playerStation.buildFacility',{p1:name(choice)})}</button>
            {editMode==='replace'&&<button type="button" className="app-btn" onClick={()=>setEditMode(false)}>{text('ui.playerStation.cancel')}</button>}
          </div>
          {!fits?<span className="is-missing">{l('selectionSize')}</span>:def.reason&&<span className="is-missing">{trReason('station',def.reason)}</span>}
          {fits&&<>
            <PowerForecast runtime={runtime} action={{kind:'build',cellIndex:index,facility:choice,level:1}}/>
            <BuildingPreview {...preview} build={choice}/>
          </>}
          <details><summary>{text('ui.playerStation.facilityMaterials')}</summary>
            <FacilityDetails view={view} kind={choice} text={text}/>
          </details>
          {choiceOpen && <StationChoiceModal text={text} title={l('select')} options={choiceOptions}
            onClose={()=>setChoiceOpen(false)} onSelect={id=>{
              const facility = id as FacilityKind
              setPick(facility)
              setChoiceOpen(false)
              const action = { kind: editMode === 'replace' ? 'replace' : 'build', facility, cellIndex: index }
              const result = editMode === 'replace' ? runStation(action) : command('station', action)
              if (result.ok) setEditMode(false)
            }} />}
        </>}
      </>}
    </aside>
    <div className="wh-actions wh-foot">
      <span>{l('free',residents.filter(i=>runtime.personFree(i,'idle')).length)}</span>
      <span><Zap size={12}/> {l('load',view.power.demand,view.power.supply)}</span>
      <span>{l('residentLoad',residents.length,view.power.populationCapacity)}</span>
      <small className="app-dim">{l('baseBonus',STATION_JOB_EFFICIENCY_PCT)}</small>
    </div>
  </div>
}
