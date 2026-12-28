import { developmentBill, maxLevel, stationDevelopmentCommand, stationSlots, type StationDevelopmentHost } from './development'
import { stationShape } from './adjacency'
import { PLAYER_FACILITIES, facilityFitsStation } from './rules'
import { playerStationBill, playerStationCommand } from './runtime'
import type { PlayerStationHost, PlayerFacilityKind } from './types'
import type { PlayerStationGame } from './gameTypes'
import type { BuildingPlan } from './buildingPlan'

export type PlannedWork =
  | { kind:'expand'; level:2|3; cellIndex?:never; facility?:never }
  | { kind:'build'|'power-upgrade'|'life-upgrade'|'install'; facility:PlayerFacilityKind; cellIndex:number; level:number }

export function workAt(g:PlayerStationGame, kind:unknown, cell:unknown, facility:unknown, queued=false): PlannedWork | undefined {
  const d=g.development
  if (!g.station.built) return
  if (kind==='expand') {
    if (cell!==undefined || d.outer || d.projects.some(p=>p.kind==='expand')) return
    return {kind,level:d.expanded?3:2}
  }
  if (typeof cell!=='number' || !Number.isInteger(cell) || cell<0 || cell>=stationShape(d) ||
      g.station.projects.some(p=>p.cellIndex===cell) || d.projects.some(p=>p.cellIndex===cell && !(queued && p.kind==='repair'))) return
  const current=g.station.cells.find(c=>c.cellIndex===cell)?.kind
  if (kind==='build') {
    if (current || typeof facility!=='string' || !Object.hasOwn(PLAYER_FACILITIES,facility) ||
        !facilityFitsStation(facility as PlayerFacilityKind,stationShape(d))) return
    return {kind,cellIndex:cell,facility:facility as PlayerFacilityKind,level:1}
  }
  if (!current || !queued && d.damaged.includes(cell)) return
  const next=stationSlots(d,cell)+1
  const action=current==='power'?'power-upgrade':current==='life-support'?'life-upgrade':'install'
  if (kind!==action || next>maxLevel(current,d)) return
  return {kind:action,cellIndex:cell,facility:current,level:next}
}

function valid(g:PlayerStationGame, w:PlannedWork) {
  if (!w || typeof w!=='object' || Array.isArray(w) ||
      Object.keys(w).some(k=>!['kind','cellIndex','facility','level'].includes(k))) return false
  const actual=workAt(g,w.kind,w.cellIndex,w.facility,true)
  return actual && actual.level===w.level && actual.facility===w.facility
}

export function cleanWorks(g:PlayerStationGame, p:BuildingPlan) {
  if (p.parallel!==undefined && typeof p.parallel!=='boolean' || p.holdWorks!==undefined && typeof p.holdWorks!=='boolean')
    throw new Error('Invalid construction settings')
  if (p.works!==undefined) {
    if (!Array.isArray(p.works) || p.works.length>26 ||
        Array.from(p.works).some(w=>!valid(g,w) || p.queue.some(o=>o.cellIndex===w.cellIndex)) ||
        new Set(p.works.map(w=>w.cellIndex)).size!==p.works.length) throw new Error('Invalid planned work')
  }
  return { ...(p.parallel!==undefined?{parallel:p.parallel}:{}), ...(p.holdWorks!==undefined?{holdWorks:p.holdWorks}:{}),
    ...(p.works?{works:p.works.map(w=>({...w}))}:{}) }
}

export function editWorks(g:PlayerStationGame, p:BuildingPlan, a:Record<string,unknown>) {
  if (a.kind==='parallel' || a.kind==='hold-works') {
    if (typeof a.enabled!=='boolean') return false
    if (a.kind==='parallel') p.parallel=a.enabled
    else p.holdWorks=a.enabled
    return true
  }
  const orders=p.works??[]
  if (a.kind==='schedule') {
    const w=workAt(g,a.work,a.cellIndex,a.facility)
    if (!w || w.level!==a.level || w.facility!==a.facility ||
        p.queue.some(o=>o.cellIndex===w.cellIndex) || orders.some(o=>o.cellIndex===w.cellIndex)) return false
    p.works=[...orders,w]
    return true
  }
  const i=orders.findIndex(w=>w.cellIndex===a.cellIndex && w.kind===a.work && w.facility===a.facility && w.level===a.level)
  if (i<0) return false
  if (a.kind==='unschedule') orders.splice(i,1)
  else if (a.kind==='promote-work' && i>0) orders.unshift(...orders.splice(i,1))
  else return false
  return true
}

function start(g:PlayerStationGame, h:PlayerStationHost, d:StationDevelopmentHost, w:PlannedWork, preview=false) {
  const available=(bill:Readonly<Record<string,number>>)=>Object.entries(bill).every(([id,n])=>h.available(id)>=n)
  if (w.kind==='build') return playerStationCommand(preview?{...g.station,projects:[...g.station.projects]}:g.station,
    preview?{...h,take:available}:h,{kind:'build',cellIndex:w.cellIndex,facility:w.facility})
  return stationDevelopmentCommand(preview?{...g.development,projects:[...g.development.projects]}:g.development,
    preview?{...d,take:available}:d,w.kind==='expand'?{kind:'expand'}:{kind:w.kind,cellIndex:w.cellIndex})
}

function serialWait(g:PlayerStationGame) {
  return !g.plan?.parallel && (g.station.projects.length>0 || g.development.projects.length>0 || !!g.plan?.queue.length)
}

export function workSummary(g:PlayerStationGame,h:PlayerStationHost,d:StationDevelopmentHost) {
  return (g.plan?.works??[]).map((w,index)=>{
    const bill=w.kind==='build'?playerStationBill(h,PLAYER_FACILITIES[w.facility].bill):developmentBill(w.kind,w.cellIndex,d)!
    const missing=Object.entries(bill).flatMap(([id,n])=>n>h.available(id)?[{id,n:n-h.available(id)}]:[])
    const result=start(g,h,d,w,true)
    const reason=g.plan?.holdWorks?'paused':serialWait(g)||index>0&&!g.plan?.parallel?'busy':result.ok?undefined:result.reason
    return {w,missing,reason}
  })
}

export function resumeWorks(g:PlayerStationGame,host:PlayerStationHost,d:StationDevelopmentHost) {
  const p=g.plan
  if (!p?.works?.length) return
  p.works=p.works.filter(w=>valid(g,w))
  if (p.holdWorks || serialWait(g)) return
  for(let i=0;i<p.works.length;){
    const result=start(g,host,d,p.works[i])
    if (result.ok) p.works.splice(i,1)
    else i++
    if (!p.parallel) break
  }
}
