import { shipCommandCostOf } from '../combat/command/rules'
import { fleetDefOf } from '../instances'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { stationSecurityPreview } from './security'
import { extraRoles } from './siegeModel'
import { validOrders } from './siegeSave'
import { defenseCommand } from './defenseOrders'
import { warActive, warCommand, warNext, reconcileWar } from './siegeWar'
import { damageCommand, damageNext, reconcileDamage } from './siegeDamage'
import { rescueCommand, rescueNext, reconcileRescue, missingPeople } from './siegeRescue'
import { spoilsCommand, reconcileSpoils } from './siegeSpoils'
import { maintainPort, reopeningBlock } from './siegePort'
export { beginSiege, deploySiege, releaseSiege, fightSiege, finishSiegeFight, siegeUnit } from './siegeFleet'
export { endSiege } from './siegePort'

export function siegeNext(rt:Runtime){
  const z=rt.g.siege,now=rt.g.security.clockMs
  return Math.min(warNext(rt),rescueNext(rt),damageNext(rt),...Object.values(z.disabled).filter(n=>n>0).map(n=>Math.max(0,n-now)))
}

export function reconcileSiege(rt:Runtime) {
  const {g}=rt,z=g.siege
  for(const [id,until] of Object.entries(z.disabled)){
    if(!rt.state.fleet[id]||until&&until<=g.security.clockMs)delete z.disabled[id]
  }
  reconcileWar(rt)
  reconcileDamage(rt)
  reconcileRescue(rt)
  reconcileSpoils(rt)
  maintainPort(rt)
}

export function siegeView(rt:Runtime){
  const {g}=rt,z=g.siege,blocking=reopeningBlock(rt)
  const available=g.crew.teams.flatMap(t=>{
    if(!t.shipId||!rt.securityHost.team(t.id)?.available||Object.hasOwn(z.disabled,t.shipId))return []
    return [{id:t.id,name:t.name,shipId:t.shipId,cost:shipCommandCostOf(fleetDefOf(rt.state,rt.ctx,t.shipId))}]
  })
  const participating:{role:string;teamIds:string[]}[]=extraRoles.flatMap(role=>{
    const post=z.assigned[role]
    return post?[{role,teamIds:[...g.security[post]!.teamIds]}]:[]
  })
  if(z.critical&&z.reserveFor!=='near'&&g.security.guard&&!g.security.guard.paused&&z.orders.auto)participating.push({role:'near',teamIds:[...g.security.guard.teamIds]})
  return { closed:z.closed, reason:z.incident?.kind,closedAt:z.incident?.at,missing:missingPeople(g),incidents:z.incidents,
    canReopen:z.closed&&!blocking&&!g.frontier.director.active,blocking,active:warActive(g),critical:z.critical,available,
    disabled:Object.keys(z.disabled),repairing:{...z.disabled},orders:structuredClone(z.orders),participating,
    spent:{...z.spent},engaged:z.engaged,wins:z.wins,destroyed:z.destroyed,remaining:z.remaining,missingStock:{...z.missingStock} }
}

export function siegeCommand(rt:Runtime,action:Record<string,unknown>){
  const {g}=rt,z=g.siege,kind=action.kind
  const fail=(reason:string)=>({ok:false,reason})
  if(typeof kind!=='string'||!g.station.built)return fail('invalid-action')
  if(kind.startsWith('defense-'))return defenseCommand(rt,action)
  if(kind.startsWith('war-'))return warCommand(rt,action)
  if(kind.startsWith('rescue-'))return rescueCommand(rt,action)
  if(kind.startsWith('damage-'))return damageCommand(rt,action)
  if(kind.startsWith('spoils-'))return spoilsCommand(rt,action)
  if(kind==='reopen'){
    if(!z.closed||reopeningBlock(rt)||g.frontier.director.active)return fail('requirements')
    maintainPort(rt,true)
  }else if(kind==='orders'){
    const o=action.orders
    if(!validOrders(o))return fail('invalid-action')
    if(z.critical||z.assigned.rescue)return fail('busy')
    for(const k of extraRoles){
      if(!o[k].length)continue
      const result=stationSecurityPreview(g.security,rt.securityHost,o[k])
      if(!result.ok)return result
      if(result.entry.shipIds.some(id=>Object.hasOwn(z.disabled,id)))return fail('ship')
    }
    if(z.wavePlan && (!o.auto || o.reserve.length!==z.orders.reserve.length ||
      o.reserve.some((id,i)=>id!==z.orders.reserve[i])))delete z.wavePlan
    z.orders=structuredClone(o)
    z.remaining=o.budget
    z.kits=o.expensive?60:0
    z.drones=o.expensive?40:0
    z.missingStock={}
  }else if(kind==='recover-ship'){
    const id=action.shipId
    if(typeof id!=='string'||!Object.hasOwn(z.disabled,id)||z.disabled[id]!==0)return fail('invalid-action')
    if(z.critical||z.assigned.rescue)return fail('busy')
    z.disabled[id]=g.security.clockMs+300000
  }else return fail('invalid-action')
  return {ok:true}
}
