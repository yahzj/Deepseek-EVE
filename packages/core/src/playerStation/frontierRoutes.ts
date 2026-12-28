import { siegeAssignment } from './siegeFleet'
import { associationSailing } from './associationModel'
import { contractSchedule } from './contractModel'
import type { PlayerStationGameRuntime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import type { PirateKind, PirateScene, PirateTrip } from './pirateDirector'
import type { StationSecurityMission } from './securityModel'
import type { Flight } from './frontierModel'

export function routeBusy(g:PlayerStationGame){
  const a=g.frontier.director.active
  return !!a && (a.phase==='battle'||a.phase==='approach') && (a.action>=4&&a.action<8||a.action===13) &&
    [a.trip,a.second].some(t=>t?.kind==='liner'||t?.route==='harbor')
}
export function routeUnsafe(g:PlayerStationGame){
  return !!g.frontier.blockade || routeBusy(g)
}

export function missionHeld(g:PlayerStationGame,m:StationSecurityMission){
  const f=g.frontier, a=f.director.active
  if(!f.battle&&!f.delays)return false
  if(f.battle && (g.security[f.battle.post]===m||m.kind==='clear'&&a?.forces.some(u=>g.security.sources[u.source].id===m.sourceId)))return true
  return flightHeld(g,'mission:'+m.id)
}
export function delayFlight(g:PlayerStationGame,id:string){
  const f=g.frontier
  f.delays=[...(f.delays??[]).filter(t=>t.id!==id),{id,until:g.security.clockMs+300000}]
}
export function flightHeld(g:PlayerStationGame,prefix:string){
  const f=g.frontier,a=f.director.active
  if(!f.delays&&!f.battle)return false
  const targeted=f.battle&&a&&(a.action<=7||a.action===11||a.action===13)
    ? (a.wave&&a.second?a.second:a.trip).id : undefined
  return f.flights.some(t=>(t.key===prefix||t.key.startsWith(prefix+':')) &&
    (t.id===targeted || f.delays?.some(delay=>delay.id===t.id)))
}
export function frontierBusy(g:PlayerStationGame,domain:string,action:Record<string,unknown>){
  const b=g.frontier.battle
  if(domain==='security'){
    if(action.kind==='start'&&action.interdict&&g.frontier.cutId)return true
    if(action.kind==='unguard'||action.target==='guard'&&action.kind==='pause')return b?.post==='guard'||associationSailing(g)==='handover'
    if(b && (action.kind==='pause'||action.kind==='stop'))return b.post===(action.target??'mission')
  }
  return false
}

export function gatherTraffic(rt:PlayerStationGameRuntime):PirateScene{
  const g=rt.g, s=g.security, f=g.frontier, now=s.clockMs
  const next:Flight[]=[], trips:PirateTrip[]=[]
  function follow(key:string,kind:PirateKind,route:string,loaded:boolean,returning:boolean,visible=true) {
    const track=f.flights.find(t=>t.key===key)??{key,id:'v'+(++f.serial),at:now+5000}
    next.push(track)
    if(visible && now>=track.at && !f.delays?.some(delay=>delay.id===track.id))
      trips.push({id:track.id,kind,route,...(loaded&&{loaded:true}),...(returning&&{returning:true})})
  }
  for(const run of g.mining.runs){
    const loaded=Object.values(run.cargo).some(n=>n>0)
    follow('mine:'+run.shipId+':'+run.tripsDone,'mine',run.beltId,
      loaded,run.phase==='returning',!run.paused&&loaded&&(run.phase==='returning'||rt.ready()))
  }
  const p=g.population.trip
  // 安置阶段已经靠港，续接时即使沿用原船也分配新的航次号。
  if(p&&p.phase!=='receiving')follow('people:'+p.shipId,'pickup','source',p.people.length>0||!!Object.keys(p.cargo).length,p.phase==='inbound',
    !p.safety&&(p.phase==='outbound'||p.phase==='inbound'))
  if(g.station.built && g.delivery && g.delivery.target!=='return')follow('delivery:'+g.delivery.shipId,'cargo','source',!!Object.keys(g.delivery.cargo).length,false)
  const hand=associationSailing(g),t=g.trade
  if(hand==='contract'){
    const c=g.contract!, plan=contractSchedule(c,g.association!.route!)
    follow('trade:contract:'+c.base+':'+c.runs,'liner','harbor',plan.returning?plan.outgoing>=0:plan.incoming,plan.returning)
  }
  if(hand==='handover'){
    const a=g.association!
    follow('trade:handover','liner','harbor',true,a.handover!.progressMs!>=a.route!.durationMs)
  }
  if(hand==='trial'){
    const a=g.association!, leg=a.trial!.leg!
    follow('trade:trial:'+a.delivered,'cargo','harbor',!leg.unloaded,leg.progressMs>=leg.durationMs)
  }
  if(t?.leg && t.status==='running' && (!t.pickup||hand==='pickup')){
    const out=t.leg.phase==='outbound', buy=t.kind==='ammo'||t.kind==='parts'
    follow('trade:'+t.runs,t.pickup?'liner':'cargo',t.kind==='transfer'?'source':'harbor',
      out ? !buy&&t.leg.units>0 : buy ? t.leg.filled>0 : t.leg.units>t.leg.filled,!out,
      !buy||!out||!f.director.sequence)
  }
  for(const m of [s.mission,s.mission2]){
    if(!m||m.drill||siegeAssignment(g,m))continue
    follow('mission:'+m.id,'mission',m.route??m.sourceId??'local',false,m.phase==='returning',
      !m.paused&&!m.stopped&&(m.stage!=='assault'||m.supplyCut!==undefined)&&(m.phase==='returning'||rt.ready()))
  }
  f.flights=next
  // 多条线同时出航时，优先关注近期缺少情报的航线，同一路只取最早可见的船。
  if(trips.length>1&&!f.director.active){
    const observed=new Map<string,number>()
    for(const base of f.director.bases)for(const r of base.sightings){
      const lane=r.trip.kind+':'+r.trip.route
      observed.set(lane,Math.max(observed.get(lane)??0,r.at))
    }
    const last=(t:PirateTrip)=>observed.get(t.kind+':'+t.route)??0
    trips.sort((a,b)=>last(a)-last(b)||Number(a.id.slice(1))-Number(b.id.slice(1)))
  }
  if(!trips.length && !f.director.active)return {trips,cutId:f.cutId}
  const berth=g.station.cells.some(c=>c.kind==='berth'&&rt.operational(c.cellIndex))
  return {trips,warning:rt.warningView().online,berth,exposed:berth&&rt.ready()&&g.population.people.some(p=>p.status==='resident'),
    production:[...g.manufacturing.runs,...g.refining.runs].some(r=>!r.paused&&r.personIndex!==undefined&&rt.operational(r.cellIndex)),
    cutId:f.cutId,paused:!!s.raid}
}
