import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { workRemaining } from './adjacency'
import { atlasRotation, stopAtlasSchedule, reviewReady, reviewComplete } from './fieldAtlas'
import { stationResearchCategory, scienceTiming, type StationResearchProjectId, researchProgress, studyTarget } from './research'
import { assisting } from './scienceSupport'
import type { ScienceHost, SupplyPolicy } from './sciencePlan'
import { HOUR, MASTERY_HOURS, masteryStage } from './masteryRate'
import { addScienceBill, experiment, groupsNeeded, isMastery, isReview, type ScienceBill } from './scienceCatalog'
import { refreshResearchSupply, prepareResearchSupply, researchFreeStock, releaseResearchSupply, RESEARCH_SUPPLY_WINDOW_MS } from './researchSupply'

const DRUG='synaptic-accelerant'
export function scienceHost(rt: Runtime, now:()=>number): ScienceHost {
  const {state,ctx,g}=rt
  return {
    expanded:()=>g.development.expanded,
    assist:()=>assisting(state,ctx),
    available:(id,reserve)=>researchFreeStock(rt,id,reserve),
    take:bill=>rt.host.take(bill),
    pilotMs:()=>Math.max(0,(state.skillBoostUntilMs??0)-now()),
    pills:()=>rt.host.available(DRUG),
    dose(pilot){
      if(!rt.host.take({[DRUG]:1}))throw new Error('Invalid researcher dose stock')
      if(pilot)state.skillBoostUntilMs=now()+24*HOUR
    },
    reviewReady:id=>reviewReady(g,id),reviewComplete:id=>reviewComplete(rt,id),
    rotation:()=>atlasRotation(g),
    releaseRotation(){
      const a=g.field?.atlas
      if(a?.rotation)stopAtlasSchedule(a)
    },
  }
}

// Forecast this batch of supplies only. Time after a dose expires uses the ordinary
// rate. Unissued pills and future warehouse deliveries are never assumed available.
function capacity(rt:Runtime,id:StationResearchProjectId,cell:number|undefined,person:number|undefined,
  ms:number,chairs:number,issued:readonly string[]=[],start=0) {
  const h=rt.researchHost, program=rt.g.research.program
  const speed=cell===undefined?1:rt.factor(cell,stationResearchCategory(id)==='defense'?'defenseResearch':'research')
  const personal=Math.max(0,(person===undefined?0:issued.includes(String(person))?24*HOUR:program?.drugMs[person]??0)-start)
  const pilot=Math.max(0,(issued.includes('pilot')?24*HOUR:h.science!.pilotMs())-start)
  const support=h.science!.assist()?0.25/Math.max(1,chairs):0
  const work=ms+Math.min(ms,personal)+support*(ms+Math.min(ms,pilot))
  function timeFor(needed:number){
    let left=needed*speed, time=0
    for(const stop of [Math.min(personal,pilot),Math.max(personal,pilot),Infinity]){
      const rate=1+Number(personal>time)+support*(1+Number(pilot>time))
      const work=(stop-time)*rate
      if(left<=work)return time+left/rate
      left-=work
      time=stop
    }
    return time
  }
  return {work:Math.ceil(work/speed),timeFor}
}

export function supplyWindow(rt:Runtime, duration?:number) {
  const s=rt.g.research
  const demand:ScienceBill={}, ore:ScienceBill={}, reserve:ScienceBill={}
  const {seats,doses}=scienceTiming(s,rt.researchHost)
  const plans=seats.filter(row=>!row.block||row.block==='material')
    .sort((a,b)=>(a.bill||a.missing?0:a.until-a.job.progressMs)-(b.bill||b.missing?0:b.until-b.job.progressMs))
  const chairs=new Set(plans.filter(p=>experiment(p.id,p.job.progressMs)).map(p=>p.second)).size
  for(const row of plans) {
    const {seat}=row
    const delay=row.rotation?workRemaining(row.job,row.target,row.factor):0
    const id=row.rotation?s.projectId:row.id
    const job=row.rotation?s:row.job
    const target=row.rotation?studyTarget(s,id):row.target
    const policy=s.program?.goals[id]?.supply
    for (const k in policy?.reserve)reserve[k]=Math.max(policy.reserve[k],reserve[k]??0)
    if(duration===undefined&&(!policy||policy.kind==='stock'))continue
    if(duration!==undefined && duration<=delay)continue
    const from=job.progressMs
    const end=Math.min(target,from+capacity(rt,id,seat.cellIndex,seat.personIndex,
      duration===undefined?RESEARCH_SUPPLY_WINDOW_MS:duration-delay,chairs,doses,delay).work)
    addScienceBill(demand,id,from,end)
    if(policy?.kind==='ore')addScienceBill(ore,id,from,end)

  }
  return {demand,ore,reserve}
}

export function prepareOffline(rt:Runtime,duration:number,refine:boolean) {
  const {demand,reserve}=supplyWindow(rt,duration)
  if(!Object.keys(demand).length)return false
  prepareResearchSupply(rt,demand,refine,reserve)
  return true
}
export function reconcileScience(rt:Runtime) {
  const {g}=rt,s=g.research
  if(s.program)for(const user of Object.keys(s.program.doses)){
    if(user!=='pilot'&&g.training.qualifications[+user]!=='researcher')delete s.program.doses[user]
  }
  if(!s.program && !g.orders?.supply)return
  const active=[s.assignment&&!s.assignment.paused?s.projectId:'',s.parallel&&!s.parallel.paused?s.parallel.projectId:'']
  if(g.orders?.supply?.once && active.some(id=>id&&experiment(id,researchProgress(s,id as StationResearchProjectId).progressMs)))return
  if(s.assignment&&!s.assignment.paused)active.push(...s.queue.filter(id=>s.program?.goals[id]?.cover))
  if(!active.some(id=>s.program?.goals[id] && s.program.goals[id].supply.kind!=='stock')){
    if(g.orders?.supply)releaseResearchSupply(rt)
    return
  }
  const {demand,ore,reserve}=supplyWindow(rt)
  refreshResearchSupply(rt,demand,ore,reserve)
}

// Use the same milestones as the running queue. Repeated items in the bill
// share one stock ledger so the first missing part reflects the whole selection.
export function estimateScience(rt:Runtime,ids:StationResearchProjectId[],level:number,cell:number|undefined,
  policy:SupplyPolicy,offline:number,person?:number){
  const s=rt.g.research
  const queue=ids.map(id=>({id,from:researchProgress(s,id).progressMs}))
  const total:ScienceBill={}, stock:ScienceBill={}, free:ScienceBill={}
  const timing=scienceTiming(s,rt.researchHost)
  const chairs=timing.seats.some(row=>row.second&&!row.block&&!isReview(row.id))?2:1
  let time=0,support=0,shortage:string|undefined
  for(let i=0;i<queue.length;i++){
    const {id,from}=queue[i]
    const goal=isMastery(id)?MASTERY_HOURS[level]*HOUR:studyTarget(s,id)
    if(goal<=from)continue
    const to=isMastery(id)?Math.min(goal,MASTERY_HOURS[masteryStage(from)+1]*HOUR):goal
    if(to<goal)queue.push({id,from:to})
    const forecast=capacity(rt,id,cell,person,Math.max(0,offline-time),chairs,timing.doses,time)
    addScienceBill(total,id,from,to)
    addScienceBill(stock,id,from,Math.min(to,from+forecast.work))
    const group=experiment(id,from)
    if(!shortage&&group){
      const count=groupsNeeded(id,from,to)
      let available=count
      for(const [key,n] of Object.entries(group.bill)){
        const items=free[key]??=researchFreeStock(rt,key,policy.reserve[key]??0)
        if(Math.floor(items/n)<available){
          available=Math.floor(items/n)
          shortage=key
        }
      }
      if(shortage){
        const limit=(Math.ceil(from/group.size)+available)*group.size
        support=time+forecast.timeFor(limit-from)
      }else for(const k in group.bill)free[k]-=group.bill[k]*count
    }
    time+=forecast.timeFor(to-from)
  }
  return {total,stock,time,support:shortage?support:time,shortage}
}
