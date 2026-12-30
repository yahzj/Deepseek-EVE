import { shipDisplayName } from '../instances'
import { stationOrder, stationShape } from './adjacency'
import type { CrewActivity, CrewTeam } from './crew'
import type { PlayerStationGameRuntime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import type { PlayerFacilityKind, PlayerStationBill } from './types'
import { stationTrainingJobs } from './training'

export const STATION_GOAL_RESEARCH = ['station-expansion-1', 'station-power-2', 'station-life-2', 'station-manufacturing', 'station-training', 'station-warning'] as const
export const STATION_GOAL_SOURCES = ['ano-harbor-escort', 'ano-pirate-post', 'ano-abandoned-platform'] as const
export const STATION_CHRONICLE_KINDS = [
  'power', 'resident', 'course', 'mining', 'delivery', 'stock',
  'repair', 'batch', 'moreBeds', 'guard', 'return', 'clear',
] as const
export type StationRecordKind = typeof STATION_CHRONICLE_KINDS[number]
type Goods = { itemId: string; count: number }
type Roster = { team: string; ship?: string }
type RecordFact =
  | { kind: 'power' | 'resident' }
  | { kind: 'course'; course: 'engineer' | 'researcher' }
  | ({ kind: 'mining'; ship: string } & Goods)
  | ({ kind: 'delivery'; line: 'refinery' | 'manufacturing' } & Goods)
  | ({ kind: 'stock' } & Goods)
  | { kind: 'repair'; facility: PlayerFacilityKind }
  | { kind: 'batch' | 'moreBeds'; count: number }
  | ({ kind: 'guard' | 'return' } & Roster)
  | { kind: 'clear'; sourceId: string }

export type StationChronicleEntry = RecordFact & { clockMs: number }
export interface HandoverCell {
  position: number
  kind: PlayerFacilityKind
  level: number
  status: 'offline' | 'damaged' | 'idle' | 'working'
}
export interface StationFinaleSnapshot {
  transfer?: import('./handoverRecord').Transfer
  clockMs: number
  entries: number
  residents: number
  size: number
  cells: HandoverCell[]
  research: number
  guardMs: number
  defenses: number
  escorts: number
  crew?: Roster & { activity: CrewActivity; growth: number; skill?: string }
  focus: 'research' | 'industry'
}
export interface StationChronicleHost {
  observe(): void
  snapshot(): StationFinaleSnapshot
}

function record(g: PlayerStationGame, fact: RecordFact) {
  const entries = g.campaign.chronicle ??= []
  if (!entries.some(entry => entry.kind === fact.kind)) entries.push({ ...fact, clockMs: g.station.clockMs })
}

export function recordWorkshopGoods(g: PlayerStationGame, line: 'refinery' | 'manufacturing', output: PlayerStationBill) {
  const goods = firstGoods(output)
  if (goods) record(g, { kind: 'delivery', line, ...goods })
}

function firstGoods(bill: PlayerStationBill): Goods | undefined {
  const row = Object.entries(bill).find(([, count]) => count > 0 && Number.isSafeInteger(count))
  return row && { itemId: row[0], count: row[1] }
}

function historicalName(name: string) {
  return name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 128)
}

function vessel(runtime: PlayerStationGameRuntime, id: string) {
  return historicalName(shipDisplayName(runtime.state, runtime.ctx, id))
}
function roster(runtime: PlayerStationGameRuntime, team: CrewTeam): Roster {
  const ship = team.shipId && runtime.state.fleet[team.shipId] && vessel(runtime, team.shipId)
  return { team: historicalName(team.name) || team.id, ...(ship ? { ship } : {}) }
}

function residents(g: PlayerStationGame) {
  return g.population.people.filter(person => person.status === 'resident').length
}

function snapshot(runtime: PlayerStationGameRuntime): StationFinaleSnapshot {
  const { g } = runtime
  const size = stationShape(g.development)
  const positions = stationOrder(size, g.development.layout)
  const view = runtime.view()
  const ready = runtime.ready()
  const cells = view.cells.map<HandoverCell>(cell => ({
    position: positions.indexOf(cell.cellIndex), kind: cell.kind, level: cell.level,
    status: cell.damaged ? 'damaged' : !cell.operational ? 'offline'
      : cell.working && ready ? 'working' : 'idle',
  })).sort((a, b) => a.position - b.position)
  const science = runtime.researchView()
  const research = [...science.catalog, ...science.advanced].filter(project => project.completed).length
  const crew = g.crew.teams.filter(team => !team.archived && team.growth > 0).sort((a, b) => b.growth - a.growth)[0]
  const entries = g.campaign.chronicle ?? []
  const lab = cells.some(cell => cell.kind === 'research' && cell.status === 'working')
  const industry = cells.some(cell => ['refinery', 'manufacturing'].includes(cell.kind) && cell.status === 'working')
  const focus = !entries.some(entry => entry.kind === 'delivery') || (!industry && (lab || research > STATION_GOAL_RESEARCH.length)) ? 'research' : 'industry'
  return {
    clockMs: g.station.clockMs, entries: entries.length, residents: residents(g), size, cells, research, focus,
    guardMs: g.guardServiceMs, defenses: g.history.defensesWon, escorts: g.history.escortsReturned,
    ...(crew ? { crew: { ...roster(runtime, crew), activity: crew.activity, growth: crew.growth,
      ...(crew.skills[0] ? { skill: crew.skills[0] } : {}) } } : {}),
  }
}

// 留在本次运行对象上。比较相邻结算边界，读档时已有的库存、资格和历史峰值均不触发首发记录。
function boundary(g: PlayerStationGame) {
  const trip = g.population.trip
  const pendingDelivery = !g.history.refiningPeak && !g.history.manufacturingPeak
  return {
    powered: g.station.cells.some(cell => cell.kind === 'power' && cell.enabled && !g.development.damaged.includes(cell.cellIndex)),
    training: stationTrainingJobs(g.training).map(job => ({ ...job })),
    receiving: trip?.phase === 'receiving' && trip.active !== undefined ? trip.people.slice() : undefined,
    expanded: g.station.cells.filter(cell => cell.kind === 'life-support').length > 1
      || g.station.cells.some(cell => cell.kind === 'life-support' && (g.development.levels[cell.cellIndex] ?? 1) > 1),
    repair: g.development.projects.filter(project => project.kind === 'repair'),
    mining: g.mining.runs.filter(run => run.phase === 'returning').map(run => ({ run, trips: run.tripsDone, cargo: run.cargo })),
    refining: pendingDelivery ? g.refining.runs.filter(run => run.personIndex !== undefined) : [],
    manufacturing: pendingDelivery ? g.manufacturing.runs.filter(run => run.personIndex !== undefined) : [],
    stock: [...g.manufacturing.runs, ...g.refining.runs].filter(run => run.target && run.personIndex !== undefined),
    guard: !!g.security.guard,
    escorts: g.history.escortsReturned,
    returning: [g.security.mission, g.security.mission2].flatMap(m => m?.kind === 'escort' && m.completed && !m.reason ? [m.id] : []),
    source: STATION_GOAL_SOURCES.find(id => g.security.sources.some(source => source.id === id && !source.cleared)),
    sequence: g.security.sequence,
  }
}

function receive(g: PlayerStationGame, before: ReturnType<typeof boundary>) {
  const trip = g.population.trip
  const aboard = before.receiving
  if (aboard?.length && g.population.people[aboard[0]].status === 'resident') {
    const count = residents(g)
    if (count === 1) record(g, { kind: 'resident' })
    else if (before.expanded) record(g, { kind: 'moreBeds', count })
    const batch = g.campaign.receivingBatch ?? aboard.length
    if (batch > 1 && aboard.every(i => g.population.people[i].status === 'resident')) record(g, { kind: 'batch', count: batch })
    else if (trip?.phase === 'receiving' && batch > 1) g.campaign.receivingBatch = batch
  }
  if (trip?.phase !== 'receiving') delete g.campaign.receivingBatch
}

export function createStationChronicle(runtime: PlayerStationGameRuntime): StationChronicleHost {
  const { g } = runtime
  let before = boundary(g)
  return {
    snapshot: () => snapshot(runtime),
    observe() {
      if (g.campaign.chronicle?.length === STATION_CHRONICLE_KINDS.length && !g.campaign.receivingBatch) return
      const after = boundary(g)
      if (!before.powered && after.powered) record(g, { kind: 'power' })
      receive(g, before)
      for (const course of before.training) if (course.course && !course.from
        && !after.training.some(job => job.personIndex === course.personIndex)
        && g.training.qualifications[course.personIndex] === course.course) record(g, { kind: 'course', course: course.course })
      for (const { run, trips, cargo } of before.mining) {
        if (run.tripsDone <= trips) continue
        const goods = firstGoods(cargo), ship = vessel(runtime, run.shipId)
        if (goods && ship) record(g, { kind: 'mining', ship, ...goods })
      }
      const made = before.manufacturing.find(run => run.batchesDone > 0)
      const refined = before.refining.find(run => run.batchesDone > 0)
      const goods = made ? firstGoods(made.output) : refined ? firstGoods(runtime.refiningHost.output(refined.itemId, refined.batchUnits)) : undefined
      if (goods) record(g, { kind: 'delivery', line: made ? 'manufacturing' : 'refinery', ...goods })
      for (const run of before.stock) if (run.targetReached && run.targetItemId && run.target) {
        record(g, { kind: 'stock', itemId: run.targetItemId, count: run.target })
      }
      for (const project of before.repair) {
        const facility = g.station.cells.find(cell => cell.cellIndex === project.cellIndex)
        if (facility && project.progressMs >= project.durationMs && !g.development.damaged.includes(facility.cellIndex)) {
          record(g, { kind: 'repair', facility: facility.kind })
        }
      }
      if (!before.guard && g.security.guard) {
        const team = g.crew.teams.find(t => g.security.guard?.teamIds.includes(t.id))
        if (team) record(g, { kind: 'guard', ...roster(runtime, team) })
      }
      if (after.escorts > before.escorts) {
        const report = g.security.reports.find(r => r.id > before.sequence && r.kind === 'returned' && !r.reason
          && r.missionId !== undefined && before.returning.includes(r.missionId))
        const team = g.crew.teams.find(t => report?.teamIds.includes(t.id))
        if (team) record(g, { kind: 'return', ...roster(runtime, team) })
      }
      if (before.source && !after.source && STATION_GOAL_SOURCES.every(id => g.security.sources.some(s => s.id === id && s.cleared))) {
        const last = [...g.security.reports].reverse().find(r => r.id > before.sequence && r.kind === 'clear' && r.outcome === 'victory' && !r.drill && r.stage !== 'cutoff')
        record(g, { kind: 'clear', sourceId: last?.sourceId ?? before.source })
      }
      before = after
    },
  }
}
