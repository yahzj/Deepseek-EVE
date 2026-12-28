import { STATION_MAX_PEOPLE } from './stationLimits'
import { cleanPirates, newPirates, PIRATE_WAVES } from './pirateDirector'
import { identity, integer, type StationSecurity } from './securityModel'
import { resultOf } from './securitySave'
import { FRONTIER_LIMIT, type StationFrontier, type FrontierItems, type FrontierRecord } from './frontierModel'

export function newFrontier(cleared: boolean[]=[false,false,false]):StationFrontier{
  return {version:1,director:newPirates(cleared),flights:[],serial:0,cutId:0,nextReport:0,reports:[],
    totals:{won:0,avoided:0,lost:0,loot:{},spent:{}}}
}
function invalid():never { throw new Error('Invalid station frontier') }
const flightId=(id:string,max:number)=>typeof id==='string' && /^v[1-9]\d*$/.test(id) && integer(Number(id.slice(1)),max)
const post=(v:unknown)=>v==='guard'||v==='mission'||v==='mission2'
function verifyBill(b:FrontierItems,loot=false) {
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length>128||
     Object.entries(b).some(([id,n])=>!identity(id)||!integer(n)||!n||
       loot&&!['part-circuit','part-lens','part-frame','part-armor-plate'].includes(id)))invalid()
}
function verifyReport(row:FrontierRecord,now:number){
  if(!row||!integer(row.id)||!row.id||!integer(row.at,now)||!integer(row.source,2)||
     !['mine','cargo','people','liner','sortie'].includes(row.route)||
     !['sighting','intercepted','escaped','evaded','victory','defeat','cleared','cancelled'].includes(row.outcome)||
     typeof row.intercepted!=='boolean'||typeof row.controlled!=='boolean'||
     !integer(row.ships,36)||!integer(row.waves,4)||
     (row.action===-1 ? !['sighting','cleared'].includes(row.outcome) : !integer(row.action,15)))invalid()
  verifyBill(row.loot,true)
  verifyBill(row.spent)
  if(row.missing!==undefined)verifyBill(row.missing)
}
export function cleanFrontier(raw:unknown,s:StationSecurity):StationFrontier{
  const cleared=s.sources.map(source=>source.cleared)
  if(raw===undefined)return newFrontier(cleared)
  const f=structuredClone(raw) as StationFrontier
  const now=s.clockMs
  if(f?.version!==1||!integer(f.serial)||!integer(f.nextReport)||!integer(f.cutId,s.sequence)||
    !Array.isArray(f.flights)||f.flights.length>STATION_MAX_PEOPLE+5||!Array.isArray(f.reports)||f.reports.length>FRONTIER_LIMIT||
    !f.totals||!integer(f.totals.won,f.nextReport)||!integer(f.totals.lost,f.nextReport)||!integer(f.totals.avoided,f.nextReport))invalid()
  f.director=cleanPirates(f.director,now,cleared)
  const d=f.director
  if(d.through>f.serial||d.seen.some(id=>!flightId(id,f.serial))||d.pendingCut>f.cutId||d.lastCut>f.cutId)invalid()
  if(f.disruption!==undefined&&(!f.disruption||!['warning','berth','industry'].includes(f.disruption.service)||
    !integer(f.disruption.until,now+300000)||f.disruption.until<=now))invalid()
  for(const t of f.flights)if(!t||!flightId(t.id,f.serial)||!integer(t.at,now+5000)||typeof t.key!=='string'||!t.key.length||t.key.length>400)invalid()
  for(const p of ['key','id'] as const)if(new Set(f.flights.map(t=>t[p])).size!==f.flights.length)invalid()
  if(f.blockade!==undefined&&(!f.blockade||!integer(f.blockade.source,2)||cleared[f.blockade.source]||
     !integer(f.blockade.after,s.sequence)))invalid()
  if(f.delays!==undefined&&(!Array.isArray(f.delays)||f.delays.length>2||
    f.delays.some(t=>!t||!flightId(t.id,f.serial)||!integer(t.until,now+300000)||t.until<=now)||
    new Set(f.delays.map(t=>t.id)).size!==f.delays.length))invalid()
  let last=now
  if(f.reports.length!==Math.min(FRONTIER_LIMIT,f.nextReport))invalid()
  for(const [i,row] of f.reports.entries()){
    verifyReport(row,last)
    if(row.id!==f.nextReport-i)invalid()
    last=row.at
  }
  verifyBill(f.totals.loot,true)
  verifyBill(f.totals.spent)
  const a=f.director.active
  if(f.firstPost!==undefined&&(!post(f.firstPost)||a?.action!==13))invalid()
  if((a?.phase==='battle')!==(f.battle!==undefined))invalid()
  if(f.battle!==undefined){
    const b=f.battle
    if(!a||!b||s.raid||!post(b.post)||b.id!==a.id||b.wave!==a.wave)invalid()
    const unit=s[b.post]
    b.result=resultOf(b.result)
    if(!unit||unit.paused||unit.legacyHold||b.result.missing||Object.keys(b.result.reward).length||
      !integer(b.result.destroyed,PIRATE_WAVES[a.action][a.wave])||typeof b.result.objective!=='boolean'||
      !integer(b.end,now+b.result.durationMs)||b.end<=now||b.end-b.result.durationMs<a.startedAt||
      b.result.crewEvents?.some(e=>unit.shipIds[unit.teamIds.indexOf(e.teamId)]!==e.shipId||!unit.shipIds.includes(e.targetShipId)))invalid()
  }
  return f
}
