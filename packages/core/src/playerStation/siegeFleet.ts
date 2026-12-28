import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import { applyCrewReport, crewTeamBonuses, markCrewDuty } from './crew'
import { stationSecurityResolve } from './gameShips'
import { hashSeed } from '../rng'
import { stationSecurityPreview } from './security'
import { SECURITY_SLOTS, STATION_SECURITY_TRAVEL_MS, type StationSecurityMission, type StationSecurityResult } from './securityModel'
import type { DefenceRole, ExtraRole } from './siegeModel'
import type { SiegeEncounter } from './siegeBattle'
import { addItems } from './frontierModel'
import { rescueResidents } from './siegeRescueModel'
import { plannedRelief, reserveCheck } from './defenseOrders'
import { copyFireControl } from '../combat/fireControl'

export function siegeAssignment(g:PlayerStationGame, mission:StationSecurityMission) {
  return Object.values(g.siege.assigned).some(slot=>g.security[slot]===mission)
}

export function deploySiege(rt:Runtime,role:ExtraRole,teamIds:string[],replacing?:'trade'|'supply'):boolean {
  const { security:s,siege:z }=rt.g
  if(z.assigned[role]||!teamIds?.length)return false
  const post=(replacing && z.assigned[replacing]) ?? SECURITY_SLOTS.find(slot=>!s[slot]&&(slot==='mission'||rt.securityHost.jointReady?.()))
  if(!post)return false
  const check=stationSecurityPreview(s,rt.securityHost,teamIds)
  if(!check.ok||check.entry.shipIds.some(id=>Object.hasOwn(z.disabled,id)))return false
  if(!rt.securityHost.claimTeams(teamIds))return false
  for(const id of teamIds)if(!markCrewDuty(rt.g.crew,id,'mission'))throw new Error('Invalid siege team')
  if(replacing)releaseSiege(rt,replacing)
  // 复用外派船锁和指挥点。行程及交火由区域战役或救援时钟持有。
  s[post]={...check.entry,id:++s.sequence,kind:'escort',route:'local',phase:'outbound',
    progressMs:0,durationMs:STATION_SECURITY_TRAVEL_MS,stopped:false,completed:false}
  z.assigned[role]=post
  return true
}

export function releaseSiege(rt:Runtime,role:ExtraRole) {
  const { security:s,siege:z }=rt.g, post=z.assigned[role]
  if(!post)return
  const unit=s[post]
  if(!unit)throw new Error('Missing siege deployment')
  rt.securityHost.releaseTeams(unit.teamIds)
  delete s[post]
  delete z.previous[role]
  delete z.assigned[role]
  if(role==='reserve'){
    if(z.reserveFor)delete z.previous[z.reserveFor]
    delete z.reserveFor
  }
}

export function siegeUnit(rt:Runtime,role:DefenceRole) {
  const {security:s,siege:z}=rt.g
  const actual=role===z.reserveFor?'reserve':role
  const post=actual==='near'?'guard' as const:z.assigned[actual]
  if(!post)return
  const unit=s[post]
  if(!unit||unit.paused||unit.legacyHold||unit.shipIds.some(id=>Object.hasOwn(z.disabled,id)))return
  return {post,teamIds:unit.teamIds,shipIds:unit.shipIds}
}

function replace(rt:Runtime,role:DefenceRole){
  const z=rt.g.siege
  if(role==='reserve'||role==='rescue'||z.reserveFor||!z.orders.reserve.length)return false
  const check=reserveCheck(rt)
  if(!check.ok || z.wavePlan && (z.wavePlan.ships.length!==check.entry.shipIds.length ||
    z.wavePlan.ships.some((id,i)=>check.entry.shipIds[i]!==id)))return false
  if(!deploySiege(rt,'reserve',z.orders.reserve,role==='near'?undefined:role))return false
  delete z.previous[role]
  z.reserveFor=role
  return true
}

function material(rt:Runtime,id:string){
  const kind=rt.ctx.items.get(id)?.kind
  if(kind==='ammo')return 'remaining'
  if(kind==='drone')return 'drones'
  if(id==='repairkit-mil'||id==='repairkit-civ')return 'kits'
}

export function fightSiege(rt:Runtime,role:DefenceRole,order:SiegeEncounter):StationSecurityResult|undefined {
  const {state,ctx,g}=rt,z=g.siege
  if(role!=='rescue'&&!z.orders.auto)return
  if(plannedRelief(rt,role,order))replace(rt,role)
  const unit=siegeUnit(rt,role)
  if(!unit){
    if(!z.wavePlan&&replace(rt,role))return fightSiege(rt,role,order)
    return
  }
  const {post,teamIds,shipIds}=unit
  if(!rt.securityHost.budget?.(shipIds,post).ok)return
  const items:Record<string,number>={}
  for(const [id,n] of Object.entries(state.warehouse.items)){
    const key=material(rt,id)
    if(key&&(key==='remaining'||z.orders.expensive))items[id]=Math.min(z[key],n)
  }
  // 世界市场、采矿等系统也会推进全局随机数。区域战斗只接续本次出动的种子，
  // 波次再由战斗层拆分，保证离线、逐步推进与中途读档不会因其他系统的调用顺序改变结果。
  const anchor=role==='rescue'?z.rescue.batch?.takenAt:z.war.startedAt
  const seed=hashSeed([anchor,z.war.sequence,role,...shipIds].join(':'))
  const sim={...state,rng:{seed,count:0},warehouse:{...state.warehouse,items}}
  copyFireControl(state,sim)
  const bonuses=Object.fromEntries(teamIds.map((id,i)=>[shipIds[i],crewTeamBonuses(g.crew.teams.find(t=>t.id===id)!)]))
  const result=stationSecurityResolve(sim,ctx,shipIds,'ano-abandoned-platform',bonuses,{
    owned:post,ammoLimit:z.remaining,reinforced:false,supplyCut:false,siege:{...order,previous:z.previous[role]},
  })
  if(result.missing){
    z.missingStock={...result.missing}
    if(!z.wavePlan&&replace(rt,role))return fightSiege(rt,role,order)
    return
  }
  const bill=result.ammoUsed??{}
  const need={remaining:0,kits:0,drones:0}
  for(const [item,n] of Object.entries(bill)){
    const key=material(rt,item)
    if(!key||n>(items[item]??0)||(need[key]+=n)>z[key]){
      z.missingStock={[item]:Math.max(1,n-(key?z[key]:0))}
      return
    }
  }
  if(!rt.securityHost.take(bill))return
  z.remaining-=need.remaining
  z.kits-=need.kits
  z.drones-=need.drones
  addItems(z.spent,bill)
  z.engaged++
  return result
}

export function finishSiegeFight(rt:Runtime,role:DefenceRole,result:StationSecurityResult) {
  const {g}=rt,z=g.siege,unit=siegeUnit(rt,role)
  if(!unit)throw new Error('Missing station combat unit')
  const {post,teamIds,shipIds}=unit
  if(result.outcome==='victory')z.wins++
  z.destroyed+=result.destroyed??0
  // 逐波记真实出勤，不把波次写成独立骚扰或复领任务奖励。
  applyCrewReport(g.crew,{id:g.security.sequence,clockMs:g.security.clockMs,kind:'raid',
    sourceId:'ano-abandoned-platform',teamIds,shipIds,outcome:result.outcome,durationMs:result.durationMs,
    battleMs:result.durationMs,ammoUsed:result.ammoUsed??{},reward:{},experience:result.outcome==='victory'?10:3,
    materialRisk:false,...(result.crewEvents&&{crewEvents:result.crewEvents})},rt.crewHost,post==='guard'?undefined:'mission')
  if(result.siege){
    z.previous[role]=result.siege
    for(const id of result.siege.disabled)if(shipIds.includes(id))z.disabled[id]=0
    if(result.siege.disabled.length||result.outcome==='defeat')g.security[post]!.paused=true
  }
}

export function beginSiege(rt:Runtime){
  const z=rt.g.siege
  if(z.critical)return
  delete z.battleWaves
  z.critical=true
  z.risk={residents:rescueResidents(rt.g),warning:rt.warningView().online}
  if(!z.orders.auto)return
  for(const role of ['trade','supply'] as const)deploySiege(rt,role,z.orders[role])
}
