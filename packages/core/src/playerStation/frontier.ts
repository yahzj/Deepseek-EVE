import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import { trackIncursion, waveConsequences, afterTraffic } from './siegePort'
import { warActive } from './siegeWar'
import { associationSailing } from './associationModel'
import { clearPirateSource, nextPirateAt, PIRATE_WAVES, settlePirateWave, updatePirates, type PirateEvent } from './pirateDirector'
import { report, SECURITY_SLOTS, type StationSecurityReport, type StationSecurityResult } from './security'
import { resultOf } from './securitySave'
import { addItems, FRONTIER_LIMIT, routeOf, type FrontierItems, type FrontierRecord, type FrontierView, type FleetPost } from './frontierModel'
import { delayFlight, gatherTraffic, routeUnsafe } from './frontierRoutes'

export { routeUnsafe, routeBusy } from './frontierRoutes'
export type { FrontierView } from './frontierModel'

export function frontierView(rt:Runtime):FrontierView {
  const g=rt.g, f=g.frontier, a=f.director.active, now=g.security.clockMs
  const sources=f.director.bases.map((b,index)=>({index,cleared:b.cleared,located:!!b.position,
    defence:b.defenses.length,stock:{...b.stock},ready:b.ships}))
  const current: FrontierView['current']=!a||a.phase==='warning'?undefined:{
    action:a.action,source:a.source,route:routeOf[a.trip.kind],wave:a.wave+1,waves:PIRATE_WAVES[a.action].length,
    ships:PIRATE_WAVES[a.action].reduce<number>((n,m)=>n+m,0),remainingMs:Math.max(0,(f.battle?.end??a.dueAt)-now),
    phase:a.phase==='battle'?'fighting':a.phase==='approach'?'outbound':'returning'}
  return {sources,current,warning:rt.warningView().online,unsafe:routeUnsafe(g),secured:sources.every(b=>b.cleared),
    delayMs:Math.max(0,Math.max(...(f.delays??[]).map(t=>t.until),f.disruption?.until??0)-now),reports:structuredClone(f.reports),totals:structuredClone(f.totals)}
}
export function frontierNext(g:PlayerStationGame){
  const f=g.frontier,now=g.security.clockMs
  return Math.max(0,Math.min(nextPirateAt(f.director,now),...(f.delays??[]).map(t=>t.until),f.disruption?.until??Infinity,f.battle?.end??Infinity,
    ...f.flights.map(t=>t.at>now?t.at:Infinity))-now)
}
function record(rt:Runtime,entry:Omit<FrontierRecord,'id'|'at'>){
  const g=rt.g, f=g.frontier,t=f.totals
  if(entry.outcome==='victory'||entry.outcome==='intercepted')t.won++
  if(entry.outcome==='evaded')t.avoided++
  if(entry.outcome==='defeat')t.lost++
  addItems(t.spent,entry.spent)
  addItems(t.loot,entry.loot)
  if(Object.keys(entry.loot).length)rt.host.give(entry.loot)
  f.reports.unshift({...entry,id:++f.nextReport,at:g.security.clockMs})
  if(f.reports.length>FRONTIER_LIMIT)f.reports.pop()
}

export function frontierReport(rt:Runtime,r:StationSecurityReport){
  const g=rt.g, f=g.frontier
  if(r.outcome!=='victory'||r.drill)return
  if(r.kind==='escort'&&r.route==='harbor'&&f.blockade&&r.id>f.blockade.after) delete f.blockade
  if(r.interdict){ f.cutId=r.id; return }
  if(r.kind!=='clear')return
  if(r.stage==='cutoff'){ f.cutId=r.id; return }
  const source=g.security.sources.findIndex(s=>s.id===r.sourceId)
  if(source<0||!g.security.sources[source].cleared||f.director.bases[source].cleared)return
  const loot=clearPirateSource(f.director,source)
  if(f.blockade?.source===source)delete f.blockade
  if(Object.keys(r.reward).length)return
  record(rt,{source,action:-1,route:'sortie',outcome:'cleared',ships:0,waves:0,intercepted:false,controlled:true,loot,spent:{...r.ammoUsed}})
}

function defenders(rt:Runtime,e:PirateEvent){
  const g=rt.g, s=g.security, f=g.frontier
  const posts:FleetPost[]=[]
  if(!rt.ready()||s.raid)return posts
  const t=e.wave&&e.second?e.second:e.trip
  for(const slot of SECURITY_SLOTS){
    const m=s[slot]
    if(!m||m.paused||m.legacyHold||m.phase==='returning'||m.result||m.kind==='clear')continue
    if(m.kind==='patrol' && !m.interdict && e.action<4 && m.sourceId===s.sources[e.source].id)posts.push(slot)
    if(m.kind==='escort' && (t.kind!=='mission'||!s.guard) && (e.action<8||e.action===13) && (m.route==='harbor')===(t.route==='harbor'))posts.push(slot)
  }
  if(s.guard&&!s.guard.paused&&!s.guard.legacyHold)posts.push('guard')
  if(associationSailing(g)==='handover' && e.action>=8 && e.action!==13)return posts.filter(p=>p==='guard')
  return posts.filter(p=>!(e.action===13&&e.wave===1&&f.firstPost===p))
}

type Divert=(rt:Runtime)=>void
function protect(rt:Runtime,e:PirateEvent,divert:Divert){
  const g=rt.g,f=g.frontier,trip=e.wave&&e.second?e.second:e.trip
  if(e.action<4)return
  // 短时避让只冻结受袭岗位的计时，原料和已完成工时留在原订单。
  if([8,9,10,12,14,15].includes(e.action)) {
    const service=e.action===8?'warning':e.action===10||e.action===15?'industry':'berth'
    f.disruption={service,until:g.security.clockMs+300000}
  }
  const flight=f.flights.find(t=>t.id===trip.id)
  const alongRoute=e.action<8||e.action===11||e.action===13
  if(flight && alongRoute){
    delayFlight(g,trip.id)
    if(flight.key.startsWith('trade:'))divert(rt)
    if(trip.kind==='mine'){
      const run=g.mining.runs.find(r=>flight.key==='mine:'+r.shipId+':'+r.tripsDone)
      if(run&&run.phase==='mining'){
        run.phase='returning'
        run.durationMs=rt.miningHost.returnMs(run)
        run.progressMs=0
      }
    }
  }
  if(alongRoute&&trip.kind==='liner'||e.action===7||e.action===13&&e.wave===1||e.action>=12&&e.action!==13){
    f.blockade={source:e.source,after:g.security.sequence}
    if(associationSailing(g)&&(!alongRoute||!flight?.key.startsWith('trade:')))divert(rt)
  }
}

function conclude(rt:Runtime,e:PirateEvent,divert:Divert,result?:StationSecurityResult,missing?:FrontierItems){
  const g=rt.g, f=g.frontier, s=g.security
  const won=result?.outcome==='victory', intercepted=!!result?.objective
  const {id,wave,action,source}=e
  const trip=wave&&e.second?e.second:e.trip
  waveConsequences(rt,e,result)
  if(!won&&e.action!==9&&e.action!==10&&e.action!==14&&e.action!==15)protect(rt,e,divert)
  const loot=settlePirateWave(f.director,s.clockMs,{id,wave,intercepted,won,
    destroyed:result?.destroyed??0,reported:!intercepted,leaderDefeated:intercepted&&action===15&&wave>=2})
  record(rt,{source,action,route:routeOf[trip.kind],ships:PIRATE_WAVES[action][wave],waves:wave+1,
    outcome:won?(action<4&&intercepted?'intercepted':'victory'):result?'defeat':action<4?'escaped':'evaded',
    intercepted,controlled:won,loot,spent:{...result?.ammoUsed},...(missing&&{missing})})
}
function engage(rt:Runtime,e:PirateEvent,divert:Divert) {
  const g=rt.g, f=g.frontier, s=g.security, h=rt.securityHost
  let missing:FrontierItems|undefined
  for(const post of defenders(rt,e)){
    const unit=s[post]!
    if(h.budget&&!h.budget(unit.shipIds,post).ok)continue
    const result=resultOf(h.resolve(unit.teamIds,s.sources[e.source].id,{owned:post,reinforced:false,supplyCut:false,
      pirate:{action:e.action,wave:e.wave}}))
    if(result.missing||!h.take(result.ammoUsed!)){
      missing=result.missing??Object.fromEntries(Object.entries(result.ammoUsed!).filter(([item,n])=>n>h.available(item)).map(([item,n])=>[item,n-h.available(item)]))
      unit.paused=true
      continue
    }
    result.reward={}
    result.destroyed??=result.outcome==='victory'?PIRATE_WAVES[e.action][e.wave]:0
    result.objective??=result.outcome==='victory'
    if(e.action===13&&!e.wave)f.firstPost=post
    f.battle={id:e.id,wave:e.wave,post,result,end:s.clockMs+result.durationMs}
    return
  }
  conclude(rt,e,divert,undefined,missing)
}
function settleBattle(rt:Runtime,divert:Divert){
  const g=rt.g, f=g.frontier, s=g.security
  const {post,result}=f.battle!,unit=s[post]!,e=f.director.active!
  report(s,{kind:'raid',sourceId:s.sources[e.source].id,teamIds:[...unit.teamIds],shipIds:[...unit.shipIds],
    outcome:result.outcome,durationMs:result.durationMs,battleMs:result.durationMs,ammoUsed:{...result.ammoUsed},
    ...(result.crewEvents&&{crewEvents:result.crewEvents}),reward:{},experience:result.outcome==='victory'?10:3,materialRisk:false})
  delete f.battle
  if(result.outcome==='defeat')unit.paused=true
  conclude(rt,e,divert,result)
}
export function reconcileFrontier(rt:Runtime,divert:Divert){
  const g=rt.g,s=g.security,f=g.frontier,d=f.director,now=s.clockMs
  if(f.delays){
    f.delays=f.delays.filter(t=>t.until>now)
    if(!f.delays.length)delete f.delays
  }
  if(f.disruption&&f.disruption.until<=now)delete f.disruption
  if(f.battle&&now>=f.battle.end)settleBattle(rt,divert)
  if(f.battle){
    updatePirates(d,now,{trips:[],paused:true})
    return
  }
  for(const [i,b] of d.bases.entries())if(!b.cleared&&s.sources[i].cleared)clearPirateSource(d,i)
  const scene=gatherTraffic(rt)
  const prior=d.active, phase=prior?.phase
  const jointReturn=!!prior&&prior.action>=12&&prior.phase==='return'&&prior.dueAt<=now&&!!prior.report
    &&!d.bases[prior.source].cleared&&prior.forces.some(f=>f.wave===prior.reportWave&&f.ships>0)
  const wave=updatePirates(d,now,g.siege.closed||warActive(g)?{trips:[],paused:true}:scene)
  if(d.active?.phase==='approach'||wave)trackIncursion(rt,d.active!)
  if(d.active?.action!==13||d.active.phase==='return')delete f.firstPost
  if(wave)engage(rt,wave,divert)
  else if(!prior&&d.active?.phase==='warning'){
    record(rt,{source:d.active.source,route:routeOf[d.active.trip.kind],action:-1,outcome:'sighting',ships:1,waves:0,
      loot:{},spent:{},intercepted:false,controlled:false})
  }else if(prior&&phase==='approach'&&prior.phase==='return'){
    record(rt,{source:prior.source,route:routeOf[prior.trip.kind],action:prior.action,outcome:'cancelled',ships:0,waves:prior.wave,
      loot:{},spent:{},intercepted:false,controlled:false})
  }
  afterTraffic(rt,jointReturn)
  if(s.guard?.paused&&associationSailing(g)==='handover')divert(rt)
}
