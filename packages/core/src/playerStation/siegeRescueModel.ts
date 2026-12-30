import type { PlayerStationGame } from './gameTypes'
import type { StationSecurityResult } from './securityModel'

export interface RescueWorker {
  id: number
  cell: number
  slot: number
  work: 'manufacturing' | 'refining' | 'dock'
  keep?: true
  after?: true
}
export interface RescueTrip {
  kind: 'chase' | 'rescue'
  phase: 'outbound' | 'fighting' | 'returning'
  endAt: number
  legMs: number
  seats: number
  aboard: number[]
  result?: StationSecurityResult
}
export interface RescueBatch {
  source: number
  takenAt: number
  guards: number
  chased: boolean
  workers: RescueWorker[]
  sheltered: number[]
  trip?: RescueTrip
  guild?: { endAt: number; people: number[] }
  clear?: { missionId: number; people: number[] }
}
export interface StationRescue {
  batch?: RescueBatch
  last?: { at: number; kind: RescueTrip['kind'] | 'guild' | 'clear'; count: number }
}

export interface RescuePopulationUnits {
  missing: number
  sheltered: number
  aboard: number
  guild: number
  clear: number
  atSource: number
}

export function newRescue(): StationRescue { return {} }

export function missingPeople(g: PlayerStationGame): number[] {
  return g.siege?.rescue?.batch?.workers.map(w => w.id) ?? []
}

/** 按人口单位汇总营救状态，旧记录仍以索引保存，界面与统计不再逐人展开。 */
export function rescuePopulationUnits(g: PlayerStationGame): RescuePopulationUnits {
  const batch = g.siege?.rescue?.batch
  if (!batch) return { missing: 0, sheltered: 0, aboard: 0, guild: 0, clear: 0, atSource: 0 }
  return {
    missing: batch.workers.length,
    sheltered: batch.sheltered.length,
    aboard: batch.trip?.aboard.length ?? 0,
    guild: batch.guild?.people.length ?? 0,
    clear: batch.clear?.people.length ?? 0,
    atSource: atSource(batch).length,
  }
}

export function rescueResidents(g: PlayerStationGame): number {
  const away = new Set([...g.mining.runs.map(run => run.personIndex),
    ...g.crew.teams.filter(team => team.activity === 'mission').flatMap(team => team.members),
    ...missingPeople(g)])
  return g.population.people.filter((p, i) => p.status === 'resident' && !away.has(i)).length
}

export function rescueDockBlocked(g: PlayerStationGame, cell: number): boolean {
  const run = g.dock?.runs.find(r => r.cellIndex === cell)
  return !!run && !!g.siege?.rescue?.batch?.workers.some(w => w.work === 'dock' && w.cell === cell && run.people.includes(w.id))
}

export function rescueWindowMs() { return 20 * 60_000 }
export function rescueGuildMs() { return 60 * 60_000 }
export function rescueKits(units: number) { return 4 * units }

export function atSource(batch: RescueBatch) {
  return batch.workers.map(w => w.id).filter(i => !batch.sheltered.includes(i) && !batch.clear?.people.includes(i)
    && !batch.trip?.aboard.includes(i) && !batch.guild?.people.includes(i))
}
