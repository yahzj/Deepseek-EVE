import { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { playerStationPower } from '../../../../../../../packages/core/src/playerStation/runtime'
import { EDGE_REDUCTION, effectPercent, facilityEffects, workRemaining, type StationWork } from '../../../../../../../packages/core/src/playerStation/adjacency'
import { stationJobFactor } from '../../../../../../../packages/core/src/playerStation/facilityEfficiency'
import { CREW_SELECTION_CHANCES, CREW_SELECTION_MS } from '../../../../../../../packages/core/src/playerStation/crewSelection'
import { PLAYER_FACILITIES, STATION_BEDS } from '../../../../../../../packages/core/src/playerStation/rules'
import { projectPower, jobLoad } from './stationPowerPreview'
import { stationText as text, trReason } from './PlayerStationGameSupport'
import type { PlayerStationView } from './PlayerStationPanel'
import type { FacilityKind } from './PlayerStationDetails'

export const deckText=(key:string,p1:string|number='',p2:string|number='',p3:string|number='')=>text('ui.playerStationGame.deck.'+key,{p1,p2,p3})
export const cellName=(i:number)=>text('ui.playerStation.cell',{p1:i+1})
export const selectionChance=(level:number)=>Math.round(CREW_SELECTION_CHANCES[level-1]*100)
const l=deckText
const minutes=(percent:number)=>Math.ceil(workRemaining({progressMs:0},CREW_SELECTION_MS,percent/100)/60000)
const jobMinutes=(kind:FacilityKind,work:StationWork,percent:number)=>{
  const factor=stationJobFactor(kind,work,percent/100)
  return Math.round(workRemaining({progressMs:0},3600000,factor)/6000)/10
}
const name=(kind:FacilityKind)=>text(PLAYER_FACILITIES[kind].nameId)
type Effects=ReturnType<typeof facilityEffects>

export function SelectionStats({level,percent,online}:{level:number;percent:number;online:boolean}){
  return <>
    <div className="wh-actions">
      <span>{text('ui.playerStation.selectionEffect',{p1:PLAYER_FACILITIES.selection.capacity})}</span>
      <b>{l('selectionChance',selectionChance(level))}</b>
      {online&&<span>{l('selectionRound',minutes(percent))}</span>}
    </div>
    <small>{l('selectionLevels',selectionChance(1),selectionChance(2),selectionChance(3))}</small>
    <small>{l('selectionPower')}</small>
  </>
}

export function StationEdges({kind,effects,installed}:{kind:FacilityKind;effects:Effects;installed:boolean}){
  return <>
    {!installed&&<p>{l('missing')}</p>}
    {effects.map(e=><div key={e.source+e.work}>
      <span>{l('edge',l('work.'+e.work),name(e.source),e.ids.length)} {e.ids.map(i=>'#'+(i+1)).join(' ')}</span>
      <b>{installed&&e.reduction?(e.work==='capacity'?'+':'−')+e.reduction:'0'}%</b>
    </div>)}
    {kind==='selection'?<small>{l('selectionEdges',EDGE_REDUCTION)}</small>:<small>{l('rate')}</small>}
    {effects.filter(e=>stationJobFactor(kind,e.work)<1).map(e=>
      <small key={e.work}>{l('jobMinutes',l('work.'+e.work),jobMinutes(kind,e.work,installed?effectPercent(effects,e.work):100))}</small>)}
    {(kind==='life-support'||kind==='service')&&<small>{l('housingEdges',EDGE_REDUCTION)}</small>}
  </>
}

interface PreviewProps {
  runtime: PlayerStationGameRuntime
  view: PlayerStationView
  online: Set<number>
  installed: boolean
  index: number
  build?: FacilityKind
  layout?: number[]
}

export function BuildingPreview({runtime,view,online,installed,index,build,layout}:PreviewProps){
  const g=runtime.g
  const development={...g.development,layout:layout??g.development.layout,levels:{...g.development.levels}}
  const station={...g.station}
  const next={...g,station,development}
  if(build){
    station.cells=[...station.cells.filter(c=>c.cellIndex!==index),{cellIndex:index,kind:build,enabled:true}]
    delete development.levels[index]
    if(g.plan)next.plan={...g.plan,priority:g.plan.priority.filter(id=>id!==index)}
  }
  const projected=new PlayerStationGameRuntime({...runtime.state,playerStation:next},runtime.ctx)
  const power=playerStationPower(station,station.projects,projected.host)
  const before=new Map(g.station.cells.map(c=>[c.cellIndex,c.kind]))
  const after=new Map(station.cells.map(c=>[c.cellIndex,c.kind]))
  const effectsAt=(i:number)=>facilityEffects(after,i,view.cellCount,power.onlineCells,development.layout)
  const effects=effectsAt(index)
  const changes:string[]=[]
  for(const cell of view.cells){
    const i=cell.cellIndex
    if(build&&i===index)continue
    if(cell.operational!==power.onlineCells.has(i)){
      changes.push(l(cell.operational?'powerLost':'powerRestored',cellName(i)))
    }
    if(!installed)continue
    const old=facilityEffects(before,i,view.cellCount,online,g.development.layout), updated=effectsAt(i)
    for(const work of new Set(old.map(e=>e.work))){
      const a=effectPercent(old,work), b=effectPercent(updated,work)
      if(a===b)continue
      if(work==='capacity')changes.push(l('housingChange',cellName(i),cell.populationCapacity??0,power.capacityByCell[i]??0))
      else if(work==='selection')changes.push(l('roundChange',cellName(i),minutes(a),minutes(b)))
      else changes.push(l('workChange',cellName(i)+' · '+l('work.'+work),jobMinutes(cell.kind,work,a),jobMinutes(cell.kind,work,b)))
    }
  }
  const load=(p:PlayerStationView['power'])=>p.demand+' / '+p.supply
  const ready=power.onlineCells.has(index)
  return <section className="wh-edges wh-preview" data-preview={build??'layout'}>
    {build&&<strong>{l('finished')}</strong>}
    <div>{l('powerChange',load(view.power),load(power))}</div>
    <div>{l('populationChange',view.power.populationCapacity,power.populationCapacity)}</div>
    {build&&!ready&&<p className="is-missing">{l('offlinePreview')}</p>}
    {build==='selection'&&<SelectionStats level={1} percent={installed?effectPercent(effects,'selection'):100} online={ready}/>}
    {build==='life-support'&&<b>{l('housingBase',STATION_BEDS[1],installed?effectPercent(effects,'capacity')-100:0,power.capacityByCell[index]??0)}</b>}
    {build&&<StationEdges kind={build} effects={effects} installed={installed}/>}
    {changes.map(change=><div key={change}>{change}</div>)}
    {!build&&!changes.length&&<small>{l('noEffectChange')}</small>}
  </section>
}

type ForecastProps = { runtime: PlayerStationGameRuntime; action: Parameters<typeof projectPower>[1] }

export function PowerForecast({ runtime, action }: ForecastProps) {
  const result = projectPower(runtime, action)
  const current = runtime.g.station.cells.find(c => c.cellIndex === action.cellIndex)
  const caption = action.kind === 'toggle' ? current?.enabled ? 'ui.stationPlanner.026' : 'ui.stationPlanner.025'
    : action.kind === 'work' ? 'ui.stationPlanner.027' : 'ui.stationPlanner.028'
  const label = (cell: { cellIndex: number; kind: FacilityKind }) => cellName(cell.cellIndex) + ' · ' + name(cell.kind)
  const stopped = [
    ...result.builds.map(p => cellName(p.cellIndex!)),
    ...result.upgrades.map(p => p.cellIndex === undefined
      ? text('ui.stationPlanner.043', { p1: runtime.g.development.expanded ? 5 : 4 }) : cellName(p.cellIndex)),
  ]
  return <section className="wh-edges wh-preview" data-load={action.kind}>
    <strong>{text(caption)}</strong>
    {result.failure ? <span className="is-missing">{trReason(action.kind === 'build' ? 'station' : 'development', result.failure)}</span> : <>
      <div>{text('ui.stationPlanner.029', { p1: result.draw, p2: result.supply, p3: (result.delta > 0 ? '+' : '') + result.delta })}</div>
      <small>{text('ui.stationPlanner.030', { p1: result.demand, p2: result.free, p3: result.capacity })}</small>
      {result.offline && <span className="is-missing">{text('ui.stationPlanner.035')}</span>}
      {result.lost.length > 0 && <span className="is-missing">{text('ui.stationPlanner.031', { p1: result.lost.map(label).join(' / ') })}</span>}
      {result.restored.length > 0 && <span>{text('ui.stationPlanner.032', { p1: result.restored.map(label).join(' / ') })}</span>}
      {stopped.length > 0 && <span className="is-missing">{text('ui.stationPlanner.033', { p1: stopped.join(' / ') })}</span>}
      {result.stoppedReception && <span className="is-missing">{text('ui.stationPlanner.034')}</span>}
    </>}
  </section>
}

export function CellPower({ runtime, cell }: { runtime: PlayerStationGameRuntime; cell: PlayerStationView['cells'][number] }) {
  const { cellIndex, kind } = cell
  const load = jobLoad(runtime, cellIndex, kind)
  return <>
    {load && <small>{text('ui.stationPlanner.036', { p1: load.standby, p2: load.extra })}</small>}
    <PowerForecast runtime={runtime} action={{ kind: 'toggle', cellIndex }} />
    {load?.more && cell.enabled && !cell.damaged && <PowerForecast runtime={runtime} action={{ kind: 'work', cellIndex }} />}
  </>
}
