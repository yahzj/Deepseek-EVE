import { dockCells } from './dockModel'
import { cleanWorks, editWorks, type PlannedWork } from './plannedWorks'
import { playerStationCommand } from './runtime'
import type { PlayerStationHost, PlayerStationState } from './types'
import type { PlayerStationGame } from './gameTypes'
import { stationSlots } from './development'
import { academyJobs } from './academy'
import { researchCompleted } from './research'

const starter = ['power','life-support','service'] as const
type Starter = typeof starter[number]
interface Order { facility: Starter; cellIndex:number }
export interface BuildingPlan { queue: Order[]; priority:number[]; paused:boolean; parallel?:boolean; holdWorks?:boolean; works?:PlannedWork[] }

function validOrder(s:PlayerStationState,o:Order){
  return o && starter.includes(o.facility) && Number.isInteger(o.cellIndex) && o.cellIndex>=0 && o.cellIndex<9 &&
    ![...s.cells,...s.projects].some(c=>c.cellIndex===o.cellIndex)
}
function selectable(g:PlayerStationGame,id:number) {
  return g.station.cells.some(c=>c.cellIndex===id && c.kind!=='power' && c.kind!=='life-support' && c.kind!=='service' && c.kind!=='selection')
}
export function cleanBuildingPlan(raw:unknown,g:PlayerStationGame):BuildingPlan {
  const p=raw as BuildingPlan
  if(!p || !Array.isArray(p.queue)||p.queue.length>3 || typeof p.paused!=='boolean' ||
     p.queue.length && (!g.station.built&&!g.station.bodyApproved) ||
     Array.from(p.queue).some(o=>!validOrder(g.station,o)) ||
     new Set(p.queue.map(o=>o.cellIndex)).size!==p.queue.length || new Set(p.queue.map(o=>o.facility)).size!==p.queue.length ||
     !Array.isArray(p.priority) || p.priority.length>25 || p.priority.length&&!researchCompleted(g.research,'station-grid') ||
     new Set(p.priority).size!==p.priority.length || Array.from(p.priority).some(i=>!selectable(g,i))) throw new Error('Invalid station construction queue')
  return {paused:p.paused,priority:[...p.priority],queue:p.queue.map(({facility,cellIndex})=>({facility,cellIndex})),...cleanWorks(g,p)}
}
export function buildingPlanCommand(g:PlayerStationGame,action:Record<string,unknown>){
  const p=g.plan??{queue:[],priority:[],paused:false} as BuildingPlan
  const cellIndex=action.cellIndex as number
  const fail={ok:false,reason:'invalid-action'}
  switch(action.kind){
    case 'priority':
      if(!researchCompleted(g.research,'station-grid')||!selectable(g,cellIndex)) return fail
      p.priority=[cellIndex,...p.priority.filter(id=>id!==cellIndex)]
      break
    case 'reset-priority': p.priority=[];break
    case 'add': {
      const o={cellIndex,facility:action.facility as Starter}
      if((!g.station.built&&!g.station.bodyApproved)||!validOrder(g.station,o)||p.queue.some(i=>i.cellIndex===o.cellIndex||i.facility===o.facility)) return fail
      if (p.works?.some(w=>w.cellIndex===cellIndex)) return fail
      p.queue.push(o)
      break
    }
    case 'remove': p.queue=p.queue.filter(i=>i.cellIndex!==cellIndex);break
    case 'pause': case 'resume': p.paused=action.kind==='pause';break
    default: if(!editWorks(g,p,action)) return fail
  }
  g.plan=p
  return {ok:true}
}
export function reconcileBuildingPlan(g:PlayerStationGame,host:PlayerStationHost) {
  const p=g.plan
  if(!p) return
  p.priority=p.priority.filter(i=>selectable(g,i))
  p.queue=p.queue.filter(o=>validOrder(g.station,o))
  if(!g.station.built&&!g.station.bodyApproved) p.queue=[]
  if(p.paused||!p.queue.length||!g.station.built||!p.parallel&&g.station.projects.length) return
  for(let i=0;i<p.queue.length;){
    if(playerStationCommand(g.station,host,{kind:'build',...p.queue[i]}).ok) p.queue.splice(i,1)
    else i++
    if(!p.parallel) break
  }
}
export function replaceable(g:PlayerStationGame,cell:number){
  const d=g.development
  if(dockCells(g).includes(cell)||d.damaged.includes(cell)||g.siege?.damage.light.some(d=>d.cellIndex===cell)||d.projects.some(p=>p.cellIndex===cell)||
    g.population.handovers?.some(p=>p.cellIndex===cell)||
    g.training.active?.cellIndex===cell||academyJobs(g.academy).some(j=>j.cellIndex===cell)||
    g.crew.teams.some(t=>t.seat?.cellIndex===cell)||
    g.research.assignment?.cellIndex===cell||g.research.parallel?.cellIndex===cell||
    g.plan?.works?.some(w=>w.cellIndex===cell)||
    [...g.refining.runs,...g.manufacturing.runs].some(run=>run.cellIndex===cell&&(run.personIndex!==undefined||run.waitingFor!==undefined)))return false
  const kind=g.station.cells.find(c=>c.cellIndex===cell)?.kind
  if((kind==='power'||kind==='life-support')&&stationSlots(d,cell)>1&&
    !g.station.cells.some(c=>c.kind===kind&&c.cellIndex!==cell&&stationSlots(d,c.cellIndex)>1&&
      !g.station.projects.some(p=>p.cellIndex===c.cellIndex)))return false
  if(kind==='warning'&&(g.security.guard||g.security.mission||g.security.mission2||g.security.raid))return false
  return !!kind
}
export function installedSeats(station:PlayerStationState,development:PlayerStationGame['development'],academy:PlayerStationGame['academy']){
  const other=academyJobs(academy)
  return station.cells.filter(c=>c.kind==='training'&&!station.projects.some(p=>p.cellIndex===c.cellIndex))
    .flatMap(({cellIndex})=>Array.from({length:stationSlots(development,cellIndex)},(_,slot)=>({
      cellIndex,slot,online:false,academy:other.some(j=>j.cellIndex===cellIndex&&(j.seatIndex??0)===slot)
    }))).slice(0,4)
}
export function researchGate(g:PlayerStationGame,id:string) {
  if(id==='station-calibrate')return !!g.association?.partner
  if(id==='station-shipyard'||id==='station-truss') return g.development.expanded
  if(id==='station-dispatch')return g.history.refiningPeak>0||g.history.manufacturingPeak>0
  if(id==='station-habitat'||id==='station-routing')return g.population.people.some(p=>p.status==='resident')
  return true
}
