import type { PlayerStationGame } from './gameTypes'
import type { PlayerStationPopulation, PopulationHost, PopulationReason } from './populationTypes'
import { academyJobs } from './academy'
import { installedSeats } from './buildingPlan'
import { crewBusyPeople } from './crew'
import { stationSlots } from './development'
import { researchCompleted, researchParallelLines } from './research'
import { industryCapacity, industryComplete, type IndustryRun } from './industryLines'
import { STATION_MAX_CELLS } from './stationLimits'
import { validRemainder } from './adjacency'
import { stationTrainingJobs } from './training'
import { missingPeople, type RescueWorker } from './siegeRescueModel'

export interface StationStaffing { engineer: number; researcher: number; ordinary: number }
type StationPostRole = keyof StationStaffing
interface Post { work: 'refining' | 'manufacturing'; cellIndex: number; slot: number }
export interface StationHandover extends Post {
  personIndex: number
  batchesDone: number
  stage: 'after' | 'available' | 'away'
  progressMs?: number
  remainder?: number
}
export type StationJobAction = { kind: 'staff'; targets: StationStaffing }
  | { kind: 'post'; cellIndex: number; role: StationPostRole; target: number }
  | { kind: 'train-plan' }
  | (Post & { kind: 'handover'; mode: 'after' | 'leave' | 'resume' | 'cancel' })

const samePost = (a: Post, b: Post) => a.work === b.work && a.cellIndex === b.cellIndex && a.slot === b.slot
const valid = (n: number, max: number) => Number.isSafeInteger(n) && n >= 0 && n <= max
const validWork = (work: Post['work']) => work === 'refining' || work === 'manufacturing'
function validTargets(t: StationStaffing, size: number) {
  return t && typeof t === 'object' && !Array.isArray(t) && [t.engineer, t.researcher, t.ordinary].every(n => valid(n, size))
    && t.engineer + t.researcher + t.ordinary <= size
}
const postRoles: readonly StationPostRole[] = ['engineer', 'researcher', 'ordinary']
const postCapacity = (g: PlayerStationGame, host: PopulationHost, cellIndex: number) =>
  Math.max(1, Math.floor(host.workstations?.(cellIndex) ?? stationSlots(g.development, cellIndex)))
function postTotals(state: PlayerStationPopulation) {
  const totals: StationStaffing = { engineer: 0, researcher: 0, ordinary: 0 }
  const managed = new Set<StationPostRole>()
  for (const entry of Object.values(state.postTargets ?? {})) for (const role of postRoles) {
    if (entry?.[role] === undefined) continue
    if (Number.isSafeInteger(entry[role]) && entry[role]! >= 0) totals[role] += entry[role]!
    managed.add(role)
  }
  return { totals, managed }
}
const line = (g: PlayerStationGame, post: Post): IndustryRun | undefined =>
  g[post.work].runs.find(run => run.cellIndex === post.cellIndex && (run.slot ?? 0) === post.slot)

export function suspendRescueWorker(g: PlayerStationGame, worker: RescueWorker) {
  if (worker.work === 'dock') return
  const post = { work: worker.work, cellIndex: worker.cell, slot: worker.slot }
  const run = line(g, post)
  if (!run || run.personIndex !== worker.id) return
  const plans = g.population.handovers ?? []
  if (plans.some(p => samePost(p, post) && p.stage === 'after')) {
    worker.after = true
    update(g.population, plans.filter(p => !samePost(p, post)))
  }
  if (!run.shortage) {
    worker.keep = true
    run.shortage = 'return'
  }
  run.waitingFor = worker.id
  delete run.personIndex
  delete run.stalled
}

export function restoreRescueWorker(g: PlayerStationGame, worker: RescueWorker) {
  if (worker.work === 'dock') return
  const post = { work: worker.work, cellIndex: worker.cell, slot: worker.slot }
  const run = line(g, post)
  if (!run || run.waitingFor !== worker.id || run.personIndex !== undefined || industryComplete(run)) return
  run.personIndex = worker.id
  delete run.waitingFor
  delete run.waitingBlock
  delete run.stalled
  if (worker.keep && run.shortage === 'return') {
    delete run.shortage
    if (worker.after) (g.population.handovers ??= []).push({ ...post, personIndex: worker.id, stage: 'after', batchesDone: run.batchesDone })
  }
}

export function dispatchAvailable(host: PopulationHost) {
  const g = host.game?.()
  return host.dispatchUnlocked?.() ?? (!!g && researchCompleted(g.research, 'station-habitat'))
}

export function stationStaffing(state: PlayerStationPopulation, host: PopulationHost) {
  const g = host.game?.()
  const targets = { engineer: 0, researcher: 0, ordinary: 0, ...state.staffing }
  const perBuilding = postTotals(state)
  for (const role of perBuilding.managed) targets[role] = perBuilding.totals[role]
  const residents = state.people.filter(p => p.status === 'resident').length
  const current = { engineer: 0, researcher: 0, ordinary: residents }
  if (g) for (const qualification of g.training.qualifications) if (qualification) {
    current[qualification]++
    current.ordinary--
  }
  const planned = { ...current }
  if (g) for (const i of missingPeople(g)) current[g.training.qualifications[i] ?? 'ordinary']--
  const crew = g ? crewBusyPeople(g.crew).length : 0
  if (g) {
    for (const active of stationTrainingJobs(g.training)) {
      planned[active.from ?? 'ordinary']--
      planned[active.course ?? 'ordinary']++
    }
    for (const course of g.training.queue) { planned[course]++; planned.ordinary-- }
    for (const job of academyJobs(g.academy)) { planned[job.course]++; planned.ordinary-- }
  }
  const engineer = Math.max(0, targets.engineer - planned.engineer)
  const researcher = Math.max(0, targets.researcher - planned.researcher)
  const gap = Math.max(0, Math.max(targets.ordinary, crew) + engineer + researcher - planned.ordinary)
  return { targets, current, planned, crew, gap, courses: { engineer, researcher } }
}

export function stationJobView(state: PlayerStationPopulation, host: PopulationHost) {
  const g = host.game?.()
  if (!g?.station.built) return
  const idle: StationStaffing = { ordinary: 0, engineer: 0, researcher: 0 }
  const absent = missingPeople(g)
  state.people.forEach((person, i) => {
    if (person.status === 'resident' && !absent.includes(i) && host.personFree?.(i)) idle[g.training.qualifications[i] ?? 'ordinary']++
  })
  const waiting = [...g.refining.runs, ...g.manufacturing.runs].filter(run => run.waitingFor !== undefined)
  const posts = (['refining', 'manufacturing'] as const).flatMap(work => g[work].runs.flatMap(run => {
    const post = { work, cellIndex: run.cellIndex, slot: run.slot ?? 0 }
    const plan = state.handovers?.find(row => samePost(post, row))
    const personIndex = plan?.personIndex ?? run.personIndex
    if (personIndex === undefined || industryComplete(run)) return []
    const input = 'input' in run ? run.input : { [run.itemId]: run.batchUnits }
    const held = run.personIndex !== undefined && !run.paused && !industryCapacity(input, id => host.available(id), run.reserve)
    return [{ ...post, personIndex, held, stage: plan?.stage, canLeave: !run.progressMs && !run.remainder,
      canResume: !!plan && host.personFree?.(personIndex) === true }]
  }))
  const slots = (['refinery', 'manufacturing', 'research', 'training'] as const).map(kind => {
    const installed = kind === 'training' ? installedSeats(g.station, g.development, g.academy).length : g.station.cells.filter(cell => cell.kind === kind)
      .reduce((n, cell) => {
        const count = host.workstations?.(cell.cellIndex) ?? stationSlots(g.development, cell.cellIndex)
        return n + (kind === 'refinery' || kind === 'manufacturing' ? count * count : count)
      }, 0)
    const assigned = kind === 'research' ? Number(!!g.research.assignment) + researchParallelLines(g.research).length
      : kind === 'training' ? academyJobs(g.academy).length + g.crew.teams.filter(team => team.seat).length
      : (kind === 'refinery' ? g.refining : g.manufacturing).runs.filter(run => run.personIndex !== undefined).length
        + (g.workshop?.lanes.filter(l => l.seat && (l.work === 'refine') === (kind === 'refinery')).length ?? 0)
    return { kind, installed, assigned }
  })
  const reserved = state.people.filter(p => p.status !== 'resident' && p.status !== 'dormant').length
  const staffing = stationStaffing(state, host)
  const buildingPosts = g.station.cells.filter(cell => !['power', 'life-support'].includes(cell.kind)).map(cell => {
    const target = state.postTargets?.[String(cell.cellIndex)] ?? {}
    return { cellIndex: cell.cellIndex, kind: cell.kind, capacity: postCapacity(g, host, cell.cellIndex),
      targets: { ordinary: target.ordinary ?? 0, engineer: target.engineer ?? 0, researcher: target.researcher ?? 0 } }
  })
  return { posts, slots, idle, workforce: host.workforce?.(), held: posts.filter(p => p.held).length, waiting: waiting.length,
    buildingPosts, staffing: { ...staffing, unreserved: Math.max(0, staffing.gap - reserved) },
    last: state.lastHandover && { ...state.lastHandover } }
}

function record(state: PlayerStationPopulation, p: StationHandover, returned: boolean) {
  state.lastHandover = { work: p.work, personIndex: p.personIndex, cellIndex: p.cellIndex, returned }
}
function release(state: PlayerStationPopulation, run: IndustryRun, p: StationHandover) {
  delete run.stalled
  if (run.progressMs) p.progressMs = run.progressMs
  if (run.remainder) p.remainder = run.remainder
  delete run.remainder
  delete run.personIndex
  run.paused = false
  run.progressMs = 0
  p.stage = 'available'
  p.batchesDone = run.batchesDone
  record(state, p, false)
}
function resume(state: PlayerStationPopulation, run: IndustryRun, p: StationHandover) {
  run.personIndex = p.personIndex
  run.progressMs = p.progressMs ?? 0
  if (p.remainder) run.remainder = p.remainder
  record(state, p, true)
}
function update(state: PlayerStationPopulation, plans: StationHandover[]) {
  if (plans.length) state.handovers = plans
  else delete state.handovers
}

export function reconcileStationJobs(state: PlayerStationPopulation, host: PopulationHost) {
  if (!state.handovers) return
  const g = host.game?.()
  if (!g || !host.personFree) return
  const kept: StationHandover[] = []
  for (const p of state.handovers) {
    const run = line(g, p)
    if (!run) continue
    if (industryComplete(run)) {
      if (p.stage === 'after' && run.batchesDone > p.batchesDone) record(state, p, false)
      continue
    }
    if (p.stage === 'after') {
      if (run.personIndex !== p.personIndex) continue
      if (run.batchesDone > p.batchesDone) release(state, run, p)
    } else {
      if (run.personIndex !== undefined || run.batchesDone !== p.batchesDone) continue
      if (!host.personFree(p.personIndex)) p.stage = 'away'
      else if (p.stage === 'away') { resume(state, run, p); continue }
    }
    kept.push(p)
  }
  update(state, kept)
}

export function stationJobCommand(state: PlayerStationPopulation, host: PopulationHost, action: StationJobAction): PopulationReason | undefined {
  const g = host.game?.()
  if (!g || g.population !== state || !g.station.built) return 'facilities'
  if (action.kind === 'staff') {
    if (!validTargets(action.targets, state.people.length)) return 'invalid-count'
    const { engineer, researcher, ordinary } = action.targets
    state.staffing = { engineer, researcher, ordinary }
    return
  }
  if (action.kind === 'post') {
    if (!Number.isSafeInteger(action.cellIndex) || !postRoles.includes(action.role) || !valid(action.target, state.people.length)) return 'invalid-count'
    const cell = g.station.cells.find(entry => entry.cellIndex === action.cellIndex)
    if (!cell || ['power', 'life-support'].includes(cell.kind)) return 'invalid-action'
    const capacity = postCapacity(g, host, action.cellIndex)
    const current = { ordinary: 0, engineer: 0, researcher: 0, ...(state.postTargets?.[String(action.cellIndex)] ?? {}) }
    current[action.role] = action.target
    if (current.ordinary + current.engineer + current.researcher > capacity) return 'invalid-count'
    state.postTargets = { ...(state.postTargets ?? {}), [String(action.cellIndex)]: current }
    state.staffing = { ...stationStaffing(state, host).targets }
    return
  }
  if (action.kind === 'train-plan') {
    const { courses, planned, crew } = stationStaffing(state, host)
    const count = courses.engineer + courses.researcher
    if (!count || planned.engineer + planned.researcher + count + crew + stationTrainingJobs(g.training).filter(job => job.course === null).length > state.people.length) return 'requirements'
    for (const key of ['engineer', 'researcher'] as const) {
      for (let i = 0; i < courses[key]; i++) g.training.queue.push(key)
    }
    return
  }
  if (action.kind !== 'handover' || !validWork(action.work) || !valid(action.slot, 2)
    || !valid(action.cellIndex, STATION_MAX_CELLS - 1) || !host.personFree) return 'invalid-action'
  const plans = state.handovers ?? [], prior = plans.find(p => samePost(p, action)), run = line(g, action)
  if (action.mode === 'resume' || action.mode === 'cancel') {
    if (!prior) return 'no-plan'
    if (action.mode === 'resume') {
      if (!run || industryComplete(run) || run.personIndex !== undefined || run.batchesDone !== prior.batchesDone) return 'no-run'
      if (!host.personFree(prior.personIndex)) return 'person'
      resume(state, run, prior)
    }
    update(state, plans.filter(p => p !== prior))
    return
  }
  if (action.mode !== 'after' && action.mode !== 'leave') return 'invalid-action'
  if (!run || run.personIndex === undefined || industryComplete(run)) return 'no-run'
  if (prior || plans.some(p => p.personIndex === run.personIndex) || action.mode === 'leave' && (run.progressMs || run.remainder)) return 'busy'
  const p: StationHandover = { work: action.work, slot: action.slot, cellIndex: action.cellIndex,
    personIndex: run.personIndex, batchesDone: run.batchesDone, stage: 'after' }
  delete run.shortage
  if (action.mode === 'leave') release(state, run, p)
  state.handovers = [...plans, p]
}

export function cleanStationJobs(raw: Record<string, unknown>, state: PlayerStationPopulation) {
  const invalid = (): never => { throw new Error('Invalid station job plan') }
  const resident = (n: number) => valid(n, state.people.length - 1) && state.people[n].status === 'resident'
  if (raw.staffing !== undefined) {
    const t = raw.staffing as StationStaffing
    if (!validTargets(t, state.people.length)) return invalid()
    state.staffing = { engineer: t.engineer, researcher: t.researcher, ordinary: t.ordinary }
  }
  if (raw.postTargets !== undefined) {
    if (!raw.postTargets || typeof raw.postTargets !== 'object' || Array.isArray(raw.postTargets)) return invalid()
    const postTargets: Record<string, Partial<StationStaffing>> = {}
    for (const [cellIndex, value] of Object.entries(raw.postTargets as Record<string, unknown>)) {
      if (!/^\d+$/.test(cellIndex) || !value || typeof value !== 'object' || Array.isArray(value)) return invalid()
      const target: Partial<StationStaffing> = {}
      let total = 0
      for (const role of postRoles) if (Object.hasOwn(value, role)) {
        const n = (value as Record<string, unknown>)[role]
        if (!valid(n as number, state.people.length)) return invalid()
        target[role] = n as number
        total += n as number
      }
      if (!Object.keys(target).length || total > state.people.length) return invalid()
      postTargets[cellIndex] = target
    }
    if (Object.keys(postTargets).length) state.postTargets = postTargets
  }
  if (raw.lastHandover !== undefined) {
    const last = raw.lastHandover as NonNullable<PlayerStationPopulation['lastHandover']>
    if (!last || !validWork(last.work) || !valid(last.cellIndex, STATION_MAX_CELLS - 1)
      || !resident(last.personIndex) || typeof last.returned !== 'boolean') return invalid()
    state.lastHandover = { work: last.work, cellIndex: last.cellIndex, personIndex: last.personIndex, returned: last.returned }
  }
  if (raw.handovers !== undefined) {
    if (!Array.isArray(raw.handovers) || !raw.handovers.length || raw.handovers.length > state.people.length) return invalid()
    const plans: StationHandover[] = []
    for (const p of raw.handovers as StationHandover[]) {
      if (!p || !resident(p.personIndex) || !validWork(p.work) || !valid(p.cellIndex, STATION_MAX_CELLS - 1)
        || !valid(p.slot, 2) || !valid(p.batchesDone, Number.MAX_SAFE_INTEGER) || !['after','available','away'].includes(p.stage)
        || p.progressMs !== undefined && p.progressMs !== 1 || !validRemainder(p.remainder)
        || p.stage === 'after' && (p.progressMs !== undefined || p.remainder !== undefined)
        || plans.some(plan => plan.personIndex === p.personIndex || samePost(plan, p))) return invalid()
      plans.push({ work: p.work, cellIndex: p.cellIndex, slot: p.slot, personIndex: p.personIndex,
        batchesDone: p.batchesDone, stage: p.stage, ...(p.progressMs && { progressMs: p.progressMs }),
        ...(p.remainder && { remainder: p.remainder }) })
    }
    state.handovers = plans
  }
}

export function validateStationJobs(g: PlayerStationGame) {
  for (const run of [...g.refining.runs, ...g.manufacturing.runs]) {
    if (run.waitingFor !== undefined && g.population.people[run.waitingFor]?.status !== 'resident')
      throw new Error('Invalid station waiting operator')
  }
  if (g.mining.runs.some(run => run.replacement !== undefined && g.population.people[run.replacement]?.status !== 'resident')
    || (g.population.plan?.byGap || g.population.plan?.keepFree) && !researchCompleted(g.research, 'station-habitat')
    || stationTrainingJobs(g.training).some(job => job.cellIndex !== undefined && !g.station.cells.some(c => c.kind === 'service' && c.cellIndex === job.cellIndex)))
    throw new Error('Invalid station resident assignment')
  for (const p of g.population.handovers ?? []) {
    const run = line(g, p)
    if (!run || run.shortage || industryComplete(run) || run.batchesDone !== p.batchesDone || p.slot >= stationSlots(g.development, p.cellIndex)
      || run.personIndex !== (p.stage === 'after' ? p.personIndex : undefined)) throw new Error('Invalid station handover')
  }
}
