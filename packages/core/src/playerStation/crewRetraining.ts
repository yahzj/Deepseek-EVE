import type { CrewRecord, CrewTeam, StationCrew, StationCrewHost, StationCrewResult } from './crew'
import { CREW_CHOICE_EVENTS, CREW_EVENTS, CREW_SKILLS } from './crewContent'
import { learnBlock, pointCost, spendCrewPoints } from './crewAbilities'
import { skillPayment, type CrewTalent } from './crewTraining'
import { acceptSelection, advanceSelection, beginSelection, canBeginSelection, selectionRemainingMs,
  selectionView, stopSelection, type SelectionSupport } from './crewSelection'

export type RetrainingAction =
  | { kind: 'exchange'; skillId: string }
  | { kind: 'teach'; teamId: string; skillId: string }
  | { kind: 'reorganize'; teamId: string; confirm: true; target?: CrewTalent }
  | { kind: 'select'; teamId: string; target: CrewTalent }
  | { kind: 'stopSelection'; teamId: string }
  | { kind: 'acceptSelection'; teamId: string; choice: number }
export interface SelectionCell { cellIndex: number; level: number; online: boolean; factor: number }
interface Retirement {
  id: string
  name: string
  successor: string
  clockMs: number
  growth: number
  log: CrewRecord[]
  pendingId?: string
}
export interface RetrainingLedger {
  version: 1
  history: Retirement[]
  purchased: Record<string, number>
  used: Record<string, number>
}

export const MACHINE_PRICES: Readonly<Record<number, number>> = Object.freeze({ 2:6, 3:12 })
export const GROWTH_PER_DRIVE = 4
const prices = new Map(CREW_SKILLS.filter(s => MACHINE_PRICES[s.cost]).map(s => [s.id, MACHINE_PRICES[s.cost]]))
const yieldFor = (team: Pick<CrewTeam, 'growth'>) => Math.floor(team.growth / GROWTH_PER_DRIVE)
const ledger = (state: StationCrew): RetrainingLedger => state.retraining ??= { version: 1, history: [], purchased: {}, used: {} }
const training = (host: StationCrewHost) => host.ready() && (host.trainingOnline?.() ?? host.trainingReady())
const service = (host: StationCrewHost) => host.ready() && !!host.serviceOnline?.()
const facilities = (host: StationCrewHost) => host.selectionCells?.() ?? []
function drives(book?: RetrainingLedger) {
  if (!book) return 0
  // 余额只从一次性退役记录和兑换记录推导，不在加载或离线推进时发放。
  return book.history.reduce((sum, entry) => sum + yieldFor(entry), 0)
    - Object.entries(book.purchased).reduce((sum, [id, n]) => sum + n * prices.get(id)!, 0)
}
function available(team: CrewTeam, host: StationCrewHost, residents = host.residents()) {
  const ship = team.shipId && host.ship(team.shipId)
  return !team.archived && !team.planned && !!ship && ship.home && (ship.crewAvailable ?? ship.available)
    && host.teamAvailable(team.id) && team.members.length === team.tier && team.members.every(p => residents.includes(p))
}
function canRetire(team: CrewTeam, host: StationCrewHost) {
  return team.activity === 'idle' && available(team, host) && service(host)
}
function canSelect(team: CrewTeam, host: StationCrewHost) {
  return canBeginSelection(team) && available(team, host) && host.ready() && facilities(host).some(c => c.online)
}
function machineBlock(team: CrewTeam, id: string, online: boolean, free: boolean) {
  if (!online) return 'training'
  if (!free) return 'busy'
  if (team.skills.includes(id)) return 'known'
  if (team.opportunities.includes(id)) return 'opportunity'
  if (team.pending?.options.some(o => o.kind === 'skill' && o.id === id)) return 'pending'
  const reason = learnBlock(team, id, true)
  return reason === 'skill' ? 'known' : reason
}
export function exchangeMachine(state: StationCrew, host: StationCrewHost, id: string): StationCrewResult {
  const price = prices.get(id)
  if (!price) return { ok: false, reason: 'skill' }
  if (!training(host)) return { ok: false, reason: 'busy' }
  if (drives(state.retraining) < price) return { ok: false, reason: 'points' }
  const book = ledger(state)
  book.purchased[id] = (book.purchased[id] ?? 0) + 1
  return { ok: true }
}
export function teachSkill(state: StationCrew, host: StationCrewHost, team: CrewTeam, id: string): StationCrewResult {
  const book = state.retraining
  if (!prices.has(id) || !book || !(book.purchased[id] > (book.used[id] ?? 0))) return { ok: false, reason: 'skill' }
  const block = machineBlock(team, id, training(host), team.activity === 'idle' && available(team, host))
  if (block) return { ok: false, reason: block === 'known' ? 'skill' : block === 'pending' ? 'choice' : block === 'training' ? 'busy' : block }
  spendCrewPoints(team, id)
  team.machineSkills ??= []
  team.machineSkills.push(id)
  book.used[id] = (book.used[id] ?? 0) + 1
  return { ok: true }
}
export function retireCrew(state: StationCrew, host: StationCrewHost, team: CrewTeam,
  action: Extract<RetrainingAction, {kind:'reorganize'}>, fresh: CrewTeam): StationCrewResult {
  if (action.confirm !== true || !Number.isSafeInteger(state.sequence + 1)) return { ok: false, reason: 'invalid-action' }
  if (!canRetire(team, host)) return { ok: false, reason: 'busy' }
  if (action.target !== undefined && (!canSelect(fresh, host) || !beginSelection(fresh, action.target))) {
    return { ok: false, reason: 'choice' }
  }
  // 在所有前置条件通过后一次替换。新身份不能重放旧指令，旧记录不保留可领取的选项。
  ledger(state).history.push({ id: team.id, name: team.name, growth: team.growth, clockMs: state.clockMs,
    successor: fresh.id, log: structuredClone(team.log ?? []), ...(team.pending ? { pendingId: team.pending.eventId } : {}) })
  state.sequence++
  state.teams[state.teams.indexOf(team)] = fresh
  return { ok: true, teamId: fresh.id }
}
export function controlSelection(team: CrewTeam, host: StationCrewHost,
  action: Extract<RetrainingAction, {kind:'select'|'stopSelection'|'acceptSelection'}>): StationCrewResult {
  if (action.kind === 'stopSelection') return stopSelection(team) ? { ok: true } : { ok: false, reason: 'choice' }
  if (action.kind === 'select' ? !canSelect(team, host) : !available(team, host)) return { ok: false, reason: 'busy' }
  if (!(action.kind === 'select' ? beginSelection(team, action.target) : acceptSelection(team, action.choice))) {
    return { ok: false, reason: 'choice' }
  }
  delete team.seat
  team.paused = false
  team.activity = team.selection || !team.qualificationMs ? 'qualifying' : 'idle'
  return { ok: true }
}

// 优先满足已经锁定高档定向概率的轮次，同档按队伍顺序分配。停机或停选不消耗时间。
export function selectionJobs(state: StationCrew, host: StationCrewHost) {
  const jobs: {team: CrewTeam; cell: SelectionCell; support: SelectionSupport; remaining: number}[] = []
  const teams = state.teams.filter(t => t.selection && !t.selection.stopped)
  if (!teams.length || !host.ready()) return jobs
  const required = (team: CrewTeam) => team.selection?.current?.support ?? 0
  teams.sort((a,b) => required(b) - required(a))
  const cells = facilities(host).filter(c => c.online).sort((a,b) => b.level - a.level || a.factor - b.factor || a.cellIndex - b.cellIndex)
  for (const team of teams) {
    if (!cells.length) break
    if (!available(team, host)) continue
    const cell = cells[0], support = (cell.level - 1) as SelectionSupport
    const remaining = selectionRemainingMs(team, support, cell.factor)
    if (!Number.isFinite(remaining)) continue
    cells.shift()
    jobs.push({ team, cell, support, remaining })
  }
  return jobs
}
export function advanceJobs(jobs: ReturnType<typeof selectionJobs>, step: number) {
  for (const { team, support, cell } of jobs) {
    advanceSelection(team, step, support, cell.factor)
    if (!team.selection && team.qualificationMs) team.activity = 'idle'
  }
}
export function retrainingView(state: StationCrew, host: StationCrewHost) {
  const jobs = selectionJobs(state, host), book = state.retraining
  const cells = facilities(host).map(c => ({ ...c, teamId: jobs.find(j => j.cell.cellIndex === c.cellIndex)?.team.id }))
  const inventory: Record<string, number> = {}
  for (const [id, n] of Object.entries(book?.purchased ?? {})) inventory[id] = n - (book?.used[id] ?? 0)
  const summary = { cells, inventory, drives: drives(book), service: service(host), training: training(host),
    history: (book?.history ?? []).map(h => ({ ...structuredClone(h), drives: yieldFor(h) })) }
  const residents = host.residents(), selecting = cells.some(c => c.online) && host.ready()
  function info(team: CrewTeam) {
    const job = jobs.find(j => j.team === team)
    const view = selectionView(team, job?.support, job?.cell.factor)
    const present = available(team, host, residents), free = team.activity === 'idle' && present
    const machineBlocks = Object.fromEntries(Array.from(prices.keys(), id => [id, machineBlock(team, id, summary.training, free)]))
    const ids = new Set([...team.opportunities, ...prices.keys()])
    return { retireYield: yieldFor(team), canReorganize: free && summary.service,
      canSelect: selecting && present && canBeginSelection(team), machineBlocks,
      skillCosts: Object.fromEntries(Array.from(ids, id => [id, skillPayment(team, id, pointCost(team, id))])),
      selectionView: view && { ...view, cellIndex: job?.cell.cellIndex } }
  }
  return { summary, info }
}

const only = (obj: unknown, fields: string[]) => !!obj && typeof obj === 'object' && !Array.isArray(obj)
  && [Object.prototype, null].includes(Object.getPrototypeOf(obj)) && Object.keys(obj).every(key => fields.includes(key))
const natural = (n: number) => Number.isSafeInteger(n) && n >= 0
function validHistory(entry: Retirement, clock: number) {
  if (!only(entry, ['id','name','successor','clockMs','growth','log','pendingId'])
    || typeof entry.name !== 'string' || entry.name.length > 48 || !entry.name || entry.name.trim() !== entry.name
    || !natural(entry.growth) || entry.growth > 72 || !natural(entry.clockMs) || entry.clockMs > clock
    || !Array.isArray(entry.log) || entry.log.length > entry.growth / 2
    || entry.pendingId !== undefined && !CREW_CHOICE_EVENTS.some(c => c.id === entry.pendingId)) return false
  let previous = 0
  const seen = new Set<string>()
  for (const e of entry.log) {
    if (!only(e, ['tag','growth','eventId','choice']) || typeof e.tag !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(e.tag)
      || !natural(e.growth) || e.growth < previous + 2 || e.growth > entry.growth || seen.has(e.eventId)) return false
    const choice = CREW_CHOICE_EVENTS.find(c => c.id === e.eventId)
    const def = choice ?? CREW_EVENTS.find(c => c.id === e.eventId)
    if (!def || def.tags.length && !def.tags.includes(e.tag)) return false
    if (choice && e.eventId !== entry.pendingId ? e.choice !== 0 && e.choice !== 1 : e.choice !== undefined) return false
    seen.add(e.eventId)
    previous = e.growth
  }
  return true
}

export function validRetraining(state: StationCrew, retiredEvents: number) {
  const book = state.retraining
  if (!book) return book === undefined && state.teams.every(t => t.machineSkills === undefined)
  const keys = Array.from(prices.keys())
  if (!only(book, ['version','history','purchased','used']) || book.version !== 1 || !Array.isArray(book.history)
    || book.history.length > state.sequence - state.teams.length || !only(book.purchased, keys) || !only(book.used, keys)) return false
  const retired = new Set(state.teams.map(t => t.id))
  const serial = (id: string) => typeof id === 'string' && /^crew-[1-9][0-9]*$/.test(id) ? Number(id.slice(5)) : 0
  let clock = 0, sequence = 0
  for (const entry of book.history) {
    if (!validHistory(entry, state.clockMs) || entry.clockMs < clock || retired.has(entry.id) || !serial(entry.id)
      || serial(entry.successor) <= Math.max(sequence, serial(entry.id)) || serial(entry.successor) > state.sequence) return false
    retired.add(entry.id)
    retiredEvents -= entry.log.length
    clock = entry.clockMs
    sequence = serial(entry.successor)
  }
  const learned = new Map<string, number>()
  for (const team of state.teams) {
    for (const id of team.machineSkills ?? []) learned.set(id, (learned.get(id) ?? 0) + 1)
  }
  return retiredEvents >= 0 && keys.every(id => {
    const bought = book.purchased[id] ?? 0, used = book.used[id] ?? 0
    return natural(bought) && natural(used) && used <= bought && used >= (learned.get(id) ?? 0)
      && used <= state.sequence - state.teams.length + (learned.get(id) ?? 0)
  }) && natural(drives(book))
}

// 离线前只记进行中队伍的身份和轮次，返站时每队至多显示一行，不重放已有结论。
export function selectionSnapshot(state?: StationCrew) {
  const before: Record<string, number> = {}
  for (const t of state?.teams ?? []) {
    if (t.selection && !t.selection.stopped) before[t.id] = t.selection.rounds
    else if (t.selectionResult && t.activity === 'qualifying') before[t.id] = -1
  }
  return before
}

export function selectionChanges(before: Record<string, number>, state: StationCrew) {
  const changes: { id:string; name:string; rounds:number; best:number; talent?:CrewTalent; qualifying:boolean }[] = []
  for (const t of state.teams) {
    if (!Object.hasOwn(before,t.id)) continue
    const previous = before[t.id], s = t.selection, result = t.selectionResult
    if (s ? s.rounds <= previous : !result || previous === -1 && t.activity === 'qualifying') continue
    changes.push({ id:t.id, name:t.name, rounds:s?.rounds ?? result!.rounds, best:s?.best.length ?? 0,
      ...(result ? { talent: { ...result.chosen.talent } } : {}), qualifying:t.activity === 'qualifying' })
  }
  return changes
}
