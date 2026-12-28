import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import { advanceWork, workRemaining } from './adjacency'
import { installedSeats } from './buildingPlan'
import { calibrationMs, contractSchedule, shipped, fieldTech } from './contractModel'
import { workingSeats, crewTickMs } from './crew'
import { tutorWork } from './crewTraining'
import { fieldCapacity } from './fieldSave'
import { atlasOffer, newAtlas, type AtlasContract, ATLAS_COUNT, assignWaitingAtlas, validAtlasHours } from './fieldAtlas'
import { industryRecord } from './industryLines'
import { researchCompleted } from './research'
import { playerStationPower } from './runtime'
import { integer } from './securityModel'
import { HOUR } from './masteryRate'
import { damageHeld } from './siegeDamageModel'

export { reviewReady, reviewComplete, atlasOffer, atlasPage, atlasRemaining, atlasStart, atlasRotation, ATLAS_COUNT, ATLAS_FEE, ATLAS_MS } from './fieldAtlas'
export { cleanField, validateFieldLinks } from './fieldSave'

type Seat = { cellIndex: number; slot: number }
type Work = { kind: 'tutor'; teamId: string } | { kind: 'contract'; batch: number; unit: number }
export type FieldPost = Work & { personIndex: number; lab: number }
export interface StationField {
  version: 1
  normal: boolean
  large: boolean
  training: Seat[]
  trainingFirst: boolean
  posts: FieldPost[]
  fees: number
  savedMs: number
  atlas?: AtlasContract
}

const sameSeat = (a: Seat, b: Seat) => a.cellIndex === b.cellIndex && a.slot === b.slot
export const fieldTutored = (g: PlayerStationGame, id: string) =>
  !!g.field?.posts.some(p => p.kind === 'tutor' && p.teamId === id)

export function fieldCommand(rt: Runtime, action: Record<string, unknown>) {
  const { g } = rt
  const fail = (reason: string) => ({ ok: false as const, reason })
  if (!g.active || !g.station.built || !g.development.expanded) return fail('requirements')
  if (!industryRecord(action)) return fail('invalid-action')
  const f: StationField = g.field ?? { version: 1, normal: false, large: false, training: [], trainingFirst: false,
    posts: [], fees: 0, savedMs: 0 }
  const { kind, enabled, cellIndex, slot, period, hours } = action
  const only = (...keys: string[]) => Object.keys(action).every(k => k === 'kind' || keys.includes(k))
  if (kind === 'atlas' && only('period','hours') && integer(period) && period === atlasOffer(rt)
    && (hours===undefined || validAtlasHours(hours))) {
    f.atlas = newAtlas(period, g.station.clockMs, hours)
  } else if(kind==='atlas-schedule' && only('period','hours') && validAtlasHours(hours)
    && f.atlas?.waiting && f.atlas.period===period && f.atlas.done<ATLAS_COUNT) {
    if(!hours)delete f.atlas.rotation
    else f.atlas.rotation={hours,workedMs:Math.min(hours*HOUR,f.atlas.rotation?.workedMs??0)}
  } else if (kind === 'atlas-pause' && only('period','enabled') && typeof enabled === 'boolean'
    && f.atlas && f.atlas.period === period && f.atlas.done < ATLAS_COUNT) {
    f.atlas.paused = enabled
  } else if ((kind === 'normal' || kind === 'large') && only('enabled') && typeof enabled === 'boolean') {
    if (!researchCompleted(g.research, fieldTech(kind)) || !g.association?.partner) return fail('requirements')
    f[kind] = enabled
  } else if (kind === 'tutor' && only('cellIndex','slot','enabled') && typeof enabled === 'boolean'
    && integer(cellIndex) && integer(slot)) {
    if (!researchCompleted(g.research, 'station-tutor')) return fail('requirements')
    const target = { cellIndex, slot }
    if (!installedSeats(g.station, g.development, g.academy).some(s => sameSeat(s, target))) return fail('facility')
    f.training = f.training.filter(s => !sameSeat(s, target))
    if (enabled) f.training.push(target)
  } else if (kind === 'training-first' && only('enabled') && typeof enabled === 'boolean'
    && researchCompleted(g.research, 'station-tutor')) {
    f.trainingFirst = enabled
  } else return fail('invalid-action')
  g.field = f
  return { ok: true as const }
}

export function releaseField(g: PlayerStationGame) {
  if (!g.field) return
  g.field.posts = []
}

function calibrationJobs(rt: Runtime): Work[] {
  const { g } = rt, c = g.contract, route = g.association?.route
  if (!c || !route || c.paused || !g.field?.[c.type] || !researchCompleted(g.research, fieldTech(c.type))) return []
  const plan = contractSchedule(c, route), jobs: Work[] = []
  for (let batch = plan.paid; batch < plan.received && jobs.length < 4; batch++) {
    if (shipped(c, plan, batch)) continue
    const b = c.batches[batch]
    for (let unit = 0; unit < plan.units - (b.reports ?? 0) && jobs.length < 4; unit++)
      jobs.push({ kind: 'contract', batch, unit })
  }
  return jobs
}

function fieldLab(rt: Runtime, online: ReadonlySet<number>) {
  const { g } = rt
  return g.station.cells.filter(c => c.kind === 'research' && rt.researchHost.facilityAvailable(c.cellIndex)
    && online.has(c.cellIndex) && !damageHeld(g, c.cellIndex))
    .map(c => c.cellIndex).sort((a,b) => fieldCapacity(g,b) - fieldCapacity(g,a)
      || rt.factor(a,'research') - rt.factor(b,'research') || a - b)[0]
}

export function fieldPlan(rt: Runtime, contracts = calibrationJobs(rt)) {
  const { g } = rt, f = g.field
  const power = playerStationPower(g.station, g.station.projects, rt.host)
  const lab = fieldLab(rt, power.onlineCells)
  const capacity = lab === undefined ? 0 : fieldCapacity(g, lab)
  const spare = power.supply - power.runningDemand - power.constructionRequested + (rt.host.fieldPower?.() ?? 0)
  const offline = contracts.length > 0 && (g.frontier.disruption?.service === 'industry' ||
    !g.station.cells.some(s => s.kind === 'manufacturing' && rt.manufacturingHost.facilityAvailable(s.cellIndex)
      && power.onlineCells.has(s.cellIndex) && !damageHeld(g, s.cellIndex)))
  const available = offline ? [] : contracts
  const tutors: Work[] = f?.training.length && researchCompleted(g.research, 'station-tutor')
    ? workingSeats(g.crew, rt.crewHost).flatMap(s => s.team.activity === 'training' && f.training.some(t => sameSeat(t,s))
      ? [{ kind: 'tutor' as const, teamId: s.team.id }] : []) : []
  const jobs = f?.trainingFirst ? [...tutors, ...available] : [...available, ...tutors]
  const people: number[] = []
  const ready = power.receptionReady && power.populationCapacity >= g.population.people.filter(p => p.status !== 'dormant').length
  if (ready && jobs.length && capacity && spare > 0) for (const i of rt.researchHost.researchers()) {
    if (rt.personFree(i, 'field')) people.push(i)
    if (people.length >= Math.min(capacity, spare, jobs.length)) break
  }
  const count = ready ? Math.max(0, Math.min(capacity, spare, people.length, jobs.length)) : 0
  const posts: FieldPost[] = jobs.slice(0, count).map((job, i) => ({ ...job, personIndex: people[i], lab }))
  const block = !capacity ? 'lab' : !ready ? 'power' : offline ? 'industry'
    : count >= Math.min(capacity, jobs.length) ? undefined : spare <= count ? 'power' : 'person'
  return { posts, capacity, block }
}

export function assignField(rt: Runtime) {
  const { g } = rt, f = g.field
  if (!f) return
  if (f.atlas?.waiting || f.atlas?.idle) assignWaitingAtlas(rt)
  if (f.training.length) {
    const seats = installedSeats(g.station, g.development, g.academy)
    f.training = f.training.filter(t => seats.some(s => sameSeat(t,s)))
  }
  const contracts = calibrationJobs(rt)
  f.posts = f.training.length || contracts.length ? fieldPlan(rt, contracts).posts : []
}

export function fieldNext(rt: Runtime) {
  const { g } = rt, c = g.contract
  let next = Infinity
  if (c) for (const post of g.field?.posts ?? []) if (post.kind === 'contract') {
    const job = c.batches[post.batch].calibration?.[post.unit] ?? { progressMs: 0 }
    next = Math.min(next, workRemaining(job, calibrationMs(c.type), rt.factor(post.lab, 'research')))
  }
  return next
}

export function advanceField(rt: Runtime, step: number) {
  const { g } = rt, f = g.field, c = g.contract
  if (!step || !f?.posts.length) return
  if (!integer(step) || step > fieldNext(rt)) throw new Error('Invalid station field interval')
  const changed = new Set<number>()
  for (const post of f.posts) {
    if (post.kind === 'tutor') {
      const team = g.crew.teams.find(t => t.id === post.teamId)!
      f.savedMs += tutorWork(team, step, crewTickMs(team.growth)).progressMs - team.progressMs - step
    } else if (c) {
      const batch = c.batches[post.batch], jobs = batch.calibration ??= []
      const job = jobs[post.unit] ??= { progressMs: 0 }
      advanceWork(job, step, rt.factor(post.lab, 'research'))
      changed.add(post.batch)
    }
  }
  if (c) for (const index of changed) {
    const batch = c.batches[index], jobs = batch.calibration!
    const pending = jobs.filter(j => j.progressMs < calibrationMs(c.type))
    if (jobs.length > pending.length) batch.reports = (batch.reports ?? 0) + jobs.length - pending.length
    if (pending.length) batch.calibration = pending.sort((a,b) => b.progressMs - a.progressMs || (b.remainder ?? 0) - (a.remainder ?? 0))
    else delete batch.calibration
  }
}
