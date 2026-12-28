import type { PlayerStationGame } from './gameTypes'
import { COMBAT_MAX_SHIPS } from '../combat/command/rules'
import { identity, integer, SECURITY_SLOTS } from './securityModel'
import { cleanSiegeEvidence } from './securitySave'
import { validDefenseOrders } from './defenseModel'
import { cleanRescue, newRescue } from './siegeRescue'
import { cleanDamage, newDamage } from './siegeDamage'
import { cleanWar, newWar } from './siegeWar'
import { cleanSpoils, newSpoils } from './siegeSpoils'
import { defaultOrders, extraRoles, type DefenceRole, type SiegeOrders, type StationSiege } from './siegeModel'

export function newSiege():StationSiege {
  const orders=defaultOrders()
  return { version:1,orders,closed:false,incidents:0,critical:false,war:newWar(),rescue:newRescue(),damage:newDamage(),spoils:newSpoils(),
    spent:{},disabled:{},previous:{},assigned:{},missingStock:{},engaged:0,destroyed:0,wins:0,remaining:orders.budget,kits:0,drones:0 }
}

function invalid():never { throw new Error('Invalid siege snapshot') }
function known(v:unknown,keys:string) {
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.split(' ').includes(k))
}
function bill(v:unknown,max=Number.MAX_SAFE_INTEGER){
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.entries(v).every(([id,n])=>identity(id)&&integer(n,max))
}

export function validOrders(value:unknown):value is SiegeOrders {
  if(!known(value,'trade supply rescue reserve budget auto expensive'))return false
  const o=value as SiegeOrders
  if(!integer(o.budget)||typeof o.auto!=='boolean'||typeof o.expensive!=='boolean')return false
  const seen=new Set<string>()
  for(const k of extraRoles){
    if(!Array.isArray(o[k])||o[k].length>COMBAT_MAX_SHIPS)return false
    for(const id of o[k]){
      if(!identity(id)||seen.has(id))return false
      seen.add(id)
    }
  }
  return true
}

export function cleanSiege(value:unknown,g:PlayerStationGame){
  if(value===undefined)return newSiege()
  const z=structuredClone(value) as StationSiege, now=g.security.clockMs
  if(!known(z,'version closed incident incidents lastReopen critical orders assigned previous reserveFor disabled risk daily spent missingStock remaining kits drones engaged wins destroyed suspendedTrade suspendedAssociation war damage rescue spoils fallback wavePlan battleWaves drillWaves')
    ||z.version!==1||!validOrders(z.orders)||!integer(z.incidents)||!integer(z.engaged)||!integer(z.wins,z.engaged)||!integer(z.destroyed)
    ||typeof z.closed!=='boolean'||typeof z.critical!=='boolean'||!bill(z.disabled,now+300000)||!bill(z.spent)||!bill(z.missingStock)
    ||!integer(z.remaining,z.orders.budget)||!integer(z.kits,z.orders.expensive?60:0)||!integer(z.drones,z.orders.expensive?40:0)
    ||z.lastReopen!==undefined&&!integer(z.lastReopen,now)||z.suspendedTrade!==undefined&&z.suspendedTrade!==true
    ||z.suspendedAssociation!==undefined&&z.suspendedAssociation!==true)invalid()
  if(!validDefenseOrders(z,g)||!z.war||!z.rescue||!z.damage||!z.spoils||z.closed&&z.lastReopen!==undefined&&z.lastReopen>=(z.incident?.at??0))invalid()
  const event=z.incident
  if(!!event!==!!z.incidents||z.closed&&!event||event!==undefined&&(!known(event,'kind source at captives damage')
    ||!integer(event.source,2)||!integer(event.at,now)||!integer(event.captives,4)||!integer(event.damage,2)||!['raid','siege'].includes(event.kind)))invalid()
  const {risk,daily}=z
  if(!!risk!==z.critical||risk!==undefined&&!known(risk,'residents warning')||
    daily!==undefined&&(!known(daily,'residents warning source id landed strikes')||daily.id!==g.frontier.director.active?.id||
    !integer(daily.source,2)||!integer(daily.landed,2)||!Array.isArray(daily.strikes)||daily.strikes.length>2||
    new Set(daily.strikes).size!==daily.strikes.length||daily.strikes.some(w=>!integer(w,3))))invalid()
  for(const p of [risk,daily])if(p&&(!integer(p.residents,g.population.people.length)||typeof p.warning!=='boolean'))invalid()
  if(!known(z.assigned,'trade supply reserve rescue')||!known(z.previous,'near trade supply reserve rescue'))invalid()
  const used=new Set()
  for(const role of extraRoles){
    const slot=z.assigned[role]
    if(slot===undefined)continue
    if(!SECURITY_SLOTS.includes(slot)||used.has(slot)||role!=='rescue'&&!z.critical)invalid()
    used.add(slot)
    const m=g.security[slot]
    if(!m||m.kind!=='escort'||m.phase!=='outbound'||m.progressMs||m.route!=='local'||m.legacyHold||m.oldOrder)invalid()
  }
  if(!!z.assigned.reserve!==(z.reserveFor!==undefined)||z.reserveFor!==undefined&&!['near','supply','trade'].includes(z.reserveFor))invalid()
  for(const role of Object.keys(z.previous) as DefenceRole[]){
    const proof=cleanSiegeEvidence(z.previous[role])
    const assigned=role===z.reserveFor?'reserve':role
    const post=assigned==='near'?'guard':z.assigned[assigned]
    const ids=post&&g.security[post]?.shipIds
    if(!ids||proof.fleet.length!==ids.length||proof.fleet.some(ship=>!ids.includes(ship.shipId)))invalid()
    z.previous[role]=proof
  }
  g.siege=z
  z.damage=cleanDamage(z.damage,g)
  z.rescue=cleanRescue(z.rescue,g)
  z.spoils=cleanSpoils(z.spoils,g)
  z.war=cleanWar(z.war,g)
  if(z.critical!==['strike','front','final'].includes(z.war.phase)||z.critical&&z.closed
    ||!!z.assigned.rescue!==!!z.rescue.batch?.trip||z.previous.near&&!z.critical)invalid()
  return z
}
