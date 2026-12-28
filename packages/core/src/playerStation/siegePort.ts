import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import type { PirateEvent } from './pirateDirector'
import type { StationSecurityResult } from './securityModel'
import { associationSailing } from './associationModel'
import { interruptAssociation } from './association'
import { tradeCommand } from './trade'
import { stationSecurityCommand } from './security'
import { releaseSiege, siegeAssignment } from './siegeFleet'
import { unopposedSiege } from './siegeBattle'
import { missingPeople, takeCaptives, rescueResidents } from './siegeRescue'
import { damageBlocking, hitStation } from './siegeDamage'
import { noteJointReturn, warActive } from './siegeWarModel'
import type { PersonnelRisk, SiegeOutcome } from './siegeModel'

function divert(rt:Runtime){
  const {siege:z,trade:t}=rt.g
  const sailing=associationSailing(rt.g)
  if(sailing&&sailing!=='pickup'){
    z.suspendedAssociation=true
    interruptAssociation(rt)
  }
  if(t?.status!=='running'||!t.leg)return
  z.suspendedTrade=true
  if(t.leg.phase==='outbound'){
    t.leg.phase='returning'
    t.leg.durationMs=Math.max(1,t.leg.progressMs)
    t.leg.progressMs=0
    t.reason='risk'
  }
}

function closePort(rt:Runtime){
  const {g}=rt, s=g.security,z=g.siege
  z.closed=true
  z.incidents++
  divert(rt)
  delete g.frontier.delays
  delete g.frontier.disruption
  for(const run of g.mining.runs){
    if(run.paused||run.phase==='returning'||run.phase==='departure'&&!run.progressMs)continue
    run.durationMs=rt.miningHost.returnMs(run)
    run.phase='returning'
    run.progressMs=0
  }
  for (const target of ['mission','mission2'] as const){
    const m=s[target]
    if(!m||m.kind==='clear'||m.phase==='returning'||m.result||siegeAssignment(g,m))continue
    stationSecurityCommand(s,rt.securityHost,{kind:'stop',target})
  }
}

function losses(rt:Runtime,kind:'raid'|'siege',source:number,risk:PersonnelRisk,
  landed:number,light:boolean,heavy:boolean,defeat:boolean,limit:number){
  const z=rt.g.siege
  if(z.closed||(!landed&&!light&&!heavy&&!defeat))return
  // 先锁定真实岗位，再停用设施。被带离的人口仍占原床位。
  if(landed)takeCaptives(rt,{...risk,source,landed:Math.min(landed,limit)})
  const captives=missingPeople(rt.g).length
  if(light||heavy)hitStation(rt,{light,heavy},limit)
  const last=z.damage.last
  const damage=last?.at===rt.g.security.clockMs?last.light+Number(last.heavy):0
  if(!captives&&!damage&&!defeat)return
  z.incident={at:rt.g.security.clockMs,kind,source,captives,damage}
  closePort(rt)
}

export function endSiege(rt:Runtime,outcome:SiegeOutcome){
  const g=rt.g,z=g.siege
  const risk={residents:Math.min(z.risk?.residents??0,rescueResidents(g)),warning:z.risk?.warning??true}
  for(const role of ['reserve','trade','supply'] as const)releaseSiege(rt,role)
  delete z.previous.near
  delete z.risk
  z.critical=false
  if(outcome.tradeBlocked&&!g.security.sources[2].cleared&&!z.war.resolved){
    g.frontier.blockade={source:2,after:g.security.sequence}
    divert(rt)
  }
  losses(rt,'siege',2,risk,outcome.landed,outcome.light,outcome.heavy,outcome.defeat,2)
}

export function trackIncursion(rt:Runtime,e:PirateEvent){
  const g=rt.g,z=g.siege
  if(z.closed||![9,10,12,14,15].includes(e.action)||z.daily)return
  z.daily={id:e.id,source:e.source,residents:rescueResidents(g),
    warning:rt.warningView().online,landed:0,strikes:[]}
}

export function waveConsequences(rt:Runtime,e:PirateEvent,result?:StationSecurityResult){
  const daily=rt.g.siege.daily
  if(!daily||daily.id!==e.id)return
  const proof=result?result.siege:unopposedSiege({action:e.action,wave:e.wave})
  if(!proof)return
  daily.landed=Math.min(e.action<12?1:2,daily.landed+proof.landed)
  if(proof.light&&!daily.strikes.includes(e.wave))daily.strikes.push(e.wave)
}

export function afterTraffic(rt:Runtime,returned:boolean){
  const g=rt.g,z=g.siege,a=g.frontier.director.active
  if(z.daily&&(a?.id!==z.daily.id||a.phase==='return')){
    const risk=z.daily
    delete z.daily
    const limit=(a?.action??0)>=12?2:1
    losses(rt,'raid',risk.source,risk,risk.landed,!!risk.strikes.length,false,false,
      Math.min(limit,Math.max(1,risk.strikes.length,risk.landed)))
  }
  if(returned)noteJointReturn(g)
}

export function reopeningBlock(rt:Runtime):'war'|'rescue'|'damage'|'power'|'guard'|undefined{
  const {g}=rt
  if(g.siege.critical||warActive(g))return 'war'
  if(missingPeople(g).length)return 'rescue'
  if(damageBlocking(rt))return 'damage'
  if(!rt.ready())return 'power'
  if(!g.security.sources.every(s=>s.cleared)&&!g.siege.war.resolved){
    const guard=g.security.guard
    if(!guard||guard.paused||guard.legacyHold||guard.shipIds.some(id=>id in g.siege.disabled)
      ||Object.keys(rt.securityHost.guardSupplies?.(guard.shipIds).missing??{}).length)return 'guard'
  }
}

export function maintainPort(rt:Runtime,manual=false){
  const {g}=rt,z=g.siege
  if(z.closed){
    if(!manual&&!g.security.sources.every(s=>s.cleared))return
    if(reopeningBlock(rt)||g.frontier.director.active)return
    z.closed=false
    z.lastReopen=g.security.clockMs
    // 恢复后只认新的航次，不在开港瞬间把旧航迹再报一次。
    g.frontier.flights=[]
    const director=g.frontier.director
    if(director.sequence)director.scoutAt=Math.max(director.scoutAt,g.security.clockMs+45*60000)
    if(director.sequence)director.riskAt=Math.max(director.riskAt,g.security.clockMs+2*3600000)
  }
  if(z.suspendedTrade&&!g.trade?.leg){
    if(g.trade?.status==='waiting'&&g.trade.reason==='risk'&&!g.frontier.blockade)tradeCommand(rt,{kind:'resume'})
    delete z.suspendedTrade
  }
  const order=g.association?.trial??g.association?.handover
  if(z.suspendedAssociation&&!order?.returnMs){
    if(order?.paused==='failed'&&!g.frontier.blockade)tradeCommand(rt,{kind:'association-resume'})
    delete z.suspendedAssociation
  }
}

export function outsideBlocked(g:PlayerStationGame,domain:string,action:Record<string,unknown>){
  const z=g.siege
  if(domain==='security'){
    const slot=action.target??'mission'
    if((action.kind==='pause'||action.kind==='resume'||action.kind==='stop')&&Object.values(z.assigned).some(id=>id===slot))return true
    if(z.critical&&(action.kind==='unguard'||action.kind==='guard'||slot==='guard'))return true
    if(action.kind==='resume'&&slot==='guard'&&g.security.guard?.shipIds.some(id=>id in z.disabled))return true
  }
  if(!z.closed)return false

  if(domain==='security')return action.kind==='start'&&action.missionKind!=='clear'
  if(domain==='population')return action.kind==='start'
  if(domain==='trade')return !['stop','association-pause','trial-cancel'].includes(String(action.kind))
  if(domain==='mining')return action.kind==='assign'||action.kind==='resume'
  return domain==='delivery'&&action.target==='source'
}
