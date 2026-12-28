import type { PlayerStationGame } from './gameTypes'
import type { PlayerFacilityKind } from './types'

export const STATION_GRID = [
  [0, 1, 2, 9, 16], [3, 4, 5, 10, 17], [6, 7, 8, 11, 18], [12, 13, 14, 15, 19], [20, 21, 22, 23, 24],
] as const
export const EDGE_REDUCTION = 10
export const STATION_EFFECTS = {
  power: [['research','upgrade'],['berth','repair']],
  'life-support': [['power','upgrade'],['service','repair'],['life-support','capacity'],['service','capacity']],
  service: [['life-support','course'],['training','retrain']],
  refinery: [['power','refine'],['manufacturing','install']],
  manufacturing: [['refinery','make'],['shipyard','equipment']],
  research: [['service','research'],['warning','defenseResearch']],
  training: [['research','qualification'],['life-support','academy']],
  warning: [['berth','escort'],['training','patrol']],
  shipyard: [['manufacturing','ship'],['refinery','heavyShip']],
  berth: [['shipyard','hull'],['warning','restock']],
  selection: [['training','selection'],['research','selection']],
} as const satisfies Record<PlayerFacilityKind, readonly (readonly [PlayerFacilityKind,string])[]>
export type StationWork = typeof STATION_EFFECTS[PlayerFacilityKind][number][1]
const also: Partial<Record<StationWork, StationWork>> = { equipment: 'make', defenseResearch: 'research', heavyShip: 'ship' }
const positions = STATION_GRID.flatMap((row,y)=>row.map((id,x)=>({id,x,y}))).sort((a,b)=>a.id-b.id)
const links = positions.map(p=>positions.filter(q=>Math.abs(p.x-q.x)+Math.abs(p.y-q.y)===1).map(q=>q.id))
export function stationShape(d: {expanded:boolean; outer?:boolean}): 9|16|25 { return d.outer ? 25 : d.expanded ? 16 : 9 }
export function stationOrder(size: number, layout?: readonly number[]): number[] {
  return STATION_GRID.flat().filter(i => i < size).map(i => layout?.[i] ?? i)
}
export function stationNeighbours(cell: number, size: number, layout?: readonly number[]): number[] {
  const pos = layout ? layout.indexOf(cell) : cell
  return (links[pos] ?? []).filter(n => n < size).map(n => layout?.[n] ?? n)
}
export function facilityEffects(byId: ReadonlyMap<number, PlayerFacilityKind>, cell: number, size: number,
  online: ReadonlySet<number>, layout?: readonly number[]) {
  const building = byId.get(cell)
  if (!building) return []
  const neighbours = stationNeighbours(cell, size, layout)
  return STATION_EFFECTS[building].map(([source,work])=>{
    const active = work !== 'capacity' && work !== 'selection' || online.has(cell)
    const ids = active ? neighbours.filter(n=>byId.get(n)===source && online.has(n)) : []
    return { source, work, ids, reduction: ids.length*EDGE_REDUCTION }
  })
}
export function stationEffects(g: PlayerStationGame, cell: number, online: ReadonlySet<number>, layout = g.development.layout) {
  return facilityEffects(new Map(g.station.cells.map(c=>[c.cellIndex,c.kind])), cell, stationShape(g.development), online, layout)
}
export function effectPercent(effects: ReturnType<typeof facilityEffects>, work: StationWork) {
  const amount = effects.reduce((sum,e)=>sum+(e.work===work || e.work===also[work]?e.reduction:0),0)
  return work === 'capacity' ? 100 + amount : 100 - amount
}
export function workFactor(g: PlayerStationGame, cell: number, work: StationWork, online: ReadonlySet<number>, layout = g.development.layout) {
  const dispatch=g.research.projectId==='station-dispatch'?g.research:g.research.archives['station-dispatch']
  if (!dispatch?.completed) return 1
  return effectPercent(stationEffects(g,cell,online,layout),work)/100
}

export interface TimedStationWork { progressMs:number; remainder?:number }
const UNIT = 2520
const rate = (factor:number) => Math.round(UNIT/factor)
export function workRemaining(job:TimedStationWork, durationMs:number, factor=1) {
  return Math.max(0,Math.ceil(((durationMs-job.progressMs)*UNIT-(job.remainder??0))/rate(factor)))
}
export function advanceWork(job:TimedStationWork, elapsed:number, factor=1) {
  const ticks = elapsed*rate(factor)+(job.remainder??0)
  job.progressMs+=Math.floor(ticks/UNIT)
  if(ticks%UNIT) job.remainder=ticks%UNIT
  else delete job.remainder
}
export function validRemainder(value:unknown) {
  return value===undefined || typeof value==='number' && Number.isInteger(value) && value>0 && value<UNIT
}
