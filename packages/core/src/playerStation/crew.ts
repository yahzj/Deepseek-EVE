import { CREW_CHOICE_EVENTS, CREW_COURSES, CREW_EVENTS, CREW_SKILLS, CREW_TRAITS } from './crewContent'
import type { CrewAttribute, CrewCourse, CrewReward } from './crewContent'
import { crewTeamBonuses, learnBlock, modifiers, pointCost, spendCrewPoints } from './crewAbilities'
export { CREW_BONUS_CAP, crewCombatProfile, crewTeamBonuses, pointCost } from './crewAbilities'
import { advanceJobs, controlSelection, exchangeMachine, retireCrew, retrainingView, selectionJobs, teachSkill, validRetraining,
  type RetrainingAction, type RetrainingLedger, type SelectionCell } from './crewRetraining'
import { activeHabits, chooseCrewEvent, teamTalentOptions, repeatQualification, effectiveAttributes, progressTalent, specialtyAvailable,
  specialtyEarned, talentAttributes, talentBonus, traitFilter, traitKind, validTraining, simulationRemaining, tutorWork, type CrewTraining } from './crewTraining'
import { advanceWork, validRemainder, workRemaining, type StationWork } from './adjacency'
import { STATION_MAX_PEOPLE } from './stationLimits'
import { courseUnlocked, finishTrainingTurn, queued, reconcileStationCrew, stationCrewSeats, trainingBlock, validSeat } from './crewSeats'
export { reconcileStationCrew, stationCrewSeats } from './crewSeats'
import type { PlayerStationGame } from './gameTypes'
import { stationCourseLoad } from './training'
import { academyJobs } from './academy'
import type { StationSecurityReport } from './securityModel'
import { cleanCrewBattleEvents, recordCrewBattleEvents, type CrewBattleEvent } from './crewBattleEvents'
import { CREW_TURN_GROWTH, careerAction, careerView, compareTraining, crewTickMs, mentorEvent, reconcileLesson, recordSortie, setPlan,
  stopPlan, validCareer, validPlan, type CareerAction, type CrewCareer, type CrewPlan } from './crewCareer'
import { dominantDuty, recordDutyWork, validDutyWork, type DutyContribution } from './crewCareer'
export { crewTickMs, crewTrainingMs } from './crewCareer'
export type { CrewAttribute, CrewCourse } from './crewContent'

export const CREW_TICK_MS = crewTickMs(0)
export const CREW_QUALIFICATION_MS = 30 * 60_000
export const CREW_CHOICE_INTERVAL_MS = 6 * 60 * 60_000
export type CrewTier = 1 | 2 | 3
export type CrewActivity = 'idle' | 'qualifying' | 'training' | 'mission' | 'guard'
export interface CrewTeam extends CrewTraining {
  career?: CrewCareer
  id: string
  name: string
  members: number[]
  /** 缺省表示战沉后未绑定；成员与培养记录保留，只能待命或继续考核资格。 */
  shipId?: string
  tier: CrewTier
  activity: CrewActivity
  course: CrewCourse
  progressMs: number
  qualificationMs: number
  attributes: Record<CrewAttribute, number>
  earnedPoints: number
  spentPoints: number
  growth: number
  potential: number
  opportunities: string[]
  skills: string[]
  machineSkills?: string[]
  traits: string[]
  eventCount: number
  choiceCount: number
  pending?: { eventId: string; options: [CrewReward, CrewReward] }
  planned: boolean
  paused: boolean
  tickTag: string
  tickCourse?: CrewCourse
  tickWork?: DutyContribution[]
  eventProgress: number
  eventThreshold: 2 | 3 | 4
  rng: number
  archived?: true
  seat?: { cellIndex: number; slot: number }
  qualificationRemainder?: number
  recent?: CrewExperience[]
  log?: CrewRecord[]
  battleEvents?: CrewBattleEvent[]
}
export interface StationCrew {
  version: 1
  careerVersion?: 1
  retraining?: RetrainingLedger
  clockMs: number
  sequence: number
  teams: CrewTeam[]
  eventsTotal: number
  choicesTotal: number
  lastChoiceAtMs: number | null
}
export interface CrewExperience { tag: string; ms: number }
export interface CrewRecord { eventId: string; tag: string; growth: number; choice?: 0 | 1 }
export interface CrewSeat { cellIndex: number; slot: number; online: boolean; academy?: boolean }
export interface StationCrewShip { tier: CrewTier; flagship?: boolean; crewAvailable?: boolean; available: boolean; home: boolean; trainingTags: readonly string[] }
export interface StationCrewHost {
  /** 返回已接收居民；personAvailable 只在新招募时判断普通身份与外部岗位互斥。 */
  residents(): readonly number[]
  personAvailable(index: number): boolean
  /** 正式空间站运行时启用舰船等级上限，旧的纯队务夹具保留兼容解析。 */
  strictShipTier?: boolean
  /** 长列表默认优先普通居民，只有普通池不足时才使用已有专业资格。 */
  personPriority?(index: number): number
  recruitLimit?(): number
  ship(id: string): StationCrewShip | undefined
  claimShip(id: string): boolean
  releaseShip(id: string): void
  ready(): boolean
  /** 宿主冻结的统一培训中心单席、课程及供电条件，不递归调用推进器。 */
  trainingReady(): boolean
  serviceOnline?(): boolean
  trainingOnline?(): boolean
  tutored?(id: string): boolean
  selectionCells?(): readonly SelectionCell[]
  seats?(): readonly CrewSeat[]
  professional?(): boolean
  factor?(cellIndex: number, work: StationWork): number
  teamAvailable(id: string): boolean
}
export type CrewTeamOperation = 'pause' | 'resume' | 'idle' | 'promote' | 'archive'
type CrewBulkAction =
  | { kind: 'bulk'; operation: CrewTeamOperation; teamIds: string[] }
  | { kind: 'bulk'; operation: 'create'; tier: CrewTier; ships: { shipId: string; name?: string }[] }
  | { kind: 'bulk'; operation: 'restore'; bindings: { teamId: string; shipId: string }[] }
export type StationCrewAction = RetrainingAction | CrewBulkAction | { kind: 'create'; shipId: string; name?: string; tier?: CrewTier; members?: number[] }
  | { kind: 'recall-ship'; shipId: string }
  | CareerAction
  | ({ kind: 'batch'; teamIds: string[] } & CrewPlan)
  | { kind: 'restore'; teamId: string; shipId: string; members?: number[] }
  | { kind: 'bind'; teamId: string; shipId: string }
  | ({ kind: 'plan'; teamId: string } & CrewPlan)
  | { kind: 'learn'; teamId: string; skillId: string }
  | { kind: 'talent' | 'reroll'; teamId: string; choice: 0 | 1 | 2 }
  | { kind: 'reply'; teamId: string; choice: 0 | 1 }
  | { kind: 'archive' | 'disband' | 'idle' | 'pause' | 'resume' | 'promote'; teamId: string }
export type StationCrewReason = 'invalid-action' | 'team' | 'person' | 'ship' | 'tier' | 'busy' | 'qualifying'
  | 'course' | 'skill' | 'opportunity' | 'attributes' | 'points' | 'choice' | 'name'
export type StationCrewResult = { ok: true; teamId?: string } | { ok: false; reason: StationCrewReason }

const attributeKeys: CrewAttribute[] = ['fireControl', 'piloting', 'engineering', 'command']
const isCourse = (value: unknown): value is CrewCourse => typeof value === 'string' && Object.hasOwn(CREW_COURSES, value)
const isTier = (value: unknown): value is CrewTier => value === 1 || value === 2 || value === 3
const isDuty = (activity: CrewActivity) => activity === 'mission' || activity === 'guard'
const nonnegative = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const validTag = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(value)
const skillById = (id: string) => CREW_SKILLS.find(skill => skill.id === id)
const traitById = (id: string) => CREW_TRAITS.find(trait => trait.id === id)
const teamById = (state: StationCrew, id: string) => state.teams.find(team => team.id === id)
const cloneTeam = (team: CrewTeam): CrewTeam => structuredClone(team)

export function createStationCrew(): StationCrew {
  return { version: 1, clockMs: 0, sequence: 0, teams: [], eventsTotal: 0, choicesTotal: 0, lastChoiceAtMs: null }
}
export function crewBusyPeople(state: StationCrew): number[] { return state.teams.flatMap(team => team.members) }
function random(team: CrewTeam): number {
  team.rng = (Math.imul(team.rng, 1664525) + 1013904223) >>> 0
  return team.rng / 0x100000000
}
function threshold(team: CrewTeam): 2 | 3 | 4 { return (2 + Math.floor(random(team) * 3)) as 2 | 3 | 4 }
export function crewForShip(state: StationCrew, shipId: string): CrewTeam | undefined {
  return state.teams.find(team => team.shipId === shipId && !team.archived && (team.activity === 'idle' || isDuty(team.activity)))
}
export function crewRecruitmentLimit(g: Pick<PlayerStationGame, 'population' | 'training' | 'academy' | 'crew'>) {
  return Math.max(0, g.population.people.length - stationCourseLoad(g.training) - academyJobs(g.academy).length - crewBusyPeople(g.crew).length)
}
function newPeople(state: StationCrew, host: StationCrewHost): number[] {
  const occupied = new Set(crewBusyPeople(state))
  return [...new Set(host.residents())].filter(index => nonnegative(index) && index < STATION_MAX_PEOPLE && !occupied.has(index) && host.personAvailable(index))
    .sort((a, b) => (host.personPriority?.(a) ?? 0) - (host.personPriority?.(b) ?? 0) || a - b)
}
const availableForCrew = (ship?: StationCrewShip) => !!ship?.home && (ship.crewAvailable ?? ship.available)
function validShip(state: StationCrew, host: StationCrewHost, id: string | undefined, tier: CrewTier, except?: string): boolean {
  if (!id) return false
  const ship = host.ship(id)
  return !!ship && isTier(ship.tier) && (!host.strictShipTier ? ship.tier <= tier : ship.tier === tier) && availableForCrew(ship)
    && !state.teams.some(team => team.id !== except && team.shipId === id)
}
function inUse(team: CrewTeam, host: StationCrewHost) {
  return isDuty(team.activity) || !host.teamAvailable(team.id)
    || !!team.shipId && team.activity !== 'training' && !availableForCrew(host.ship(team.shipId))
}
export function stationCrewSeatTeam(state: StationCrew): CrewTeam | undefined {
  return state.teams.find(team => team.activity === 'training')
    ?? state.teams.find(team => !team.selection && team.activity === 'qualifying')
}
function qualificationRemaining(team: CrewTeam, host: StationCrewHost, cellIndex: number) {
  return workRemaining({ progressMs: team.qualificationMs, remainder: team.qualificationRemainder },
    CREW_QUALIFICATION_MS, host.factor?.(cellIndex, 'qualification'))
}
export function workingSeats(state: StationCrew, host: StationCrewHost) {
  return stationCrewSeats(state, host).flatMap(({ team, online, cellIndex, slot }) =>
    !team || !online || trainingBlock(team, host, false) ? [] : [{ team, cellIndex, slot, remaining: team.activity === 'qualifying'
      ? qualificationRemaining(team, host, cellIndex) : simulationRemaining(team, crewTickMs(team.growth), host.tutored?.(team.id)) }])
}
export function stationCrewNextEventMs(state: StationCrew, host: StationCrewHost): number {
  if (stationCrewSeats(state, host).some(seat => !seat.team && !seat.academy && seat.online)
    && state.teams.some(team => queued(team) && !trainingBlock(team, host, true))) return 0
  return Math.min(...selectionJobs(state, host).map(job => job.remaining), ...workingSeats(state, host).map(seat => seat.remaining))
}
function owns(team: CrewTeam, reward: CrewReward): boolean {
  return reward.kind === 'trait' ? team.traits.includes(reward.id) : team.skills.includes(reward.id) || team.opportunities.includes(reward.id)
}
function eligible(team: CrewTeam, reward: CrewReward): boolean {
  return !owns(team, reward) && !team.pending?.options.some(option => option.kind === reward.kind && option.id === reward.id)
}
function applyReward(team: CrewTeam, reward: CrewReward): void {
  if (owns(team, reward)) return
  if (reward.kind === 'trait') team.traits.push(reward.id)
  else team.opportunities.push(reward.id)
}
function remember(team: CrewTeam, tag: string, ms: number) {
  if (team.growth >= team.potential) return
  const recent = team.recent ??= []
  const last = recent[recent.length - 1]
  if (last?.tag === tag && ms > 0 && team.progressMs > 0) last.ms = Math.min(last.ms + ms, CREW_TICK_MS)
  else if (ms > 0 || last?.tag !== tag) recent.push({ tag, ms: Math.min(ms, CREW_TICK_MS) })
  if (recent.length > 8) recent.shift()
}
function experienceTags(team: CrewTeam, tag: string) {
  const tags = new Set([tag])
  for (const part of team.recent ?? []) {
    if (part.ms >= 60_000 || part.tag === 'battle' || part.tag === 'refit') tags.add(part.tag)
  }
  if (tags.has('mission2')) tags.add('mission')
  if (team.growth >= 2) tags.add('handover')
  return tags
}
export function crewEventCandidates(team: CrewTeam, tag: string) {
  const tags = experienceTags(team, tag)
  const allowed = traitFilter(team)
  const matches = (event: { tags: readonly string[] }) => !event.tags.length || event.tags.some(t => tags.has(t))
  const ordinary = CREW_EVENTS.filter(event => matches(event) && eligible(team, event.result) && allowed(event.result))
  const choices = CREW_CHOICE_EVENTS.filter(event => matches(event) && event.options.every(reward => eligible(team, reward) && allowed(reward)))
  return { ordinary, choices }
}
function rollEvent(state: StationCrew, team: CrewTeam, tag: string): void {
  const { ordinary, choices } = crewEventCandidates(team, tag)
  const choiceAllowed = !team.pending && state.teams.filter(entry => entry.pending).length < 2
    && (team.choiceCount + 1) * 5 <= team.eventCount + 1 && (state.choicesTotal + 1) * 5 <= state.eventsTotal + 1
    && (state.lastChoiceAtMs === null || state.clockMs - state.lastChoiceAtMs >= CREW_CHOICE_INTERVAL_MS)
  const log = (event: { id: string; tags: readonly string[] }) => {
    const tags = experienceTags(team, tag)
    const source = event.tags.includes(tag) ? tag : event.tags.find(t => tags.has(t)) ?? event.tags[0] ?? tag
    const records = team.log ??= []
    records.push({ eventId: event.id, tag: source, growth: team.growth })
  }
  const lesson = mentorEvent(team)
  if (lesson) {
    applyReward(team, lesson.result)
    team.career!.mentorUsed = true
    delete team.career!.mentoring
    log(lesson)
  } else if (choiceAllowed && choices.length && random(team) < 0.1) {
    const event = choices[Math.floor(random(team) * choices.length)]
    team.pending = { eventId: event.id, options: event.options.map(option => ({ ...option })) as [CrewReward, CrewReward] }
    team.choiceCount++; state.choicesTotal++; state.lastChoiceAtMs = state.clockMs
    log(event)
  } else {
    if (ordinary.length === 0) return
    const practice = team.eventCount === 1 && isCourse(tag) && ordinary.find(event =>
      event.tags.includes(tag) && event.result.kind === 'skill' && skillById(event.result.id)?.trigger)
    const event = practice || chooseCrewEvent(team, ordinary, () => random(team))
    applyReward(team, event.result)
    log(event)
  }
  team.eventCount++; state.eventsTotal++
}
function growthTick(state: StationCrew, team: CrewTeam, tag: string, role?: CrewCourse): void {
  if (team.growth >= team.potential) return
  const pair = role && !isCourse(tag) ? CREW_COURSES[role] : isCourse(tag) ? CREW_COURSES[tag] : tag === 'escort'
    ? { primary: 'piloting' as const, secondary: 'command' as const } : tag === 'guard'
    ? { primary: 'engineering' as const, secondary: 'command' as const }
    : { primary: 'fireControl' as const, secondary: 'piloting' as const }
  team.attributes[team.growth % 3 === 2 ? pair.secondary : pair.primary]++
  team.growth++
  // 点数独立累计，消费余额不恢复普通点数预算。
  team.earnedPoints = Math.min(team.tier * 6, Math.floor(team.growth / 4))
  progressTalent(team, tag)
  team.eventProgress++
  if (team.eventProgress >= team.eventThreshold) {
    team.eventProgress -= team.eventThreshold
    rollEvent(state, team, tag)
    team.eventThreshold = threshold(team)
  }
}
function addExperience(state: StationCrew, team: CrewTeam, elapsed: number, tag: string, role?: CrewCourse): void {
  if (!team.talent && team.growth === 0 && elapsed > 0) team.talent = teamTalentOptions(team)[0]
  let left = elapsed
  while (left > 0 && team.growth < team.potential) {
    const duration = crewTickMs(team.growth)
    const step = Math.min(left, duration - team.progressMs)
    recordDutyWork(team, tag, step, role)
    remember(team, tag, step)
    team.progressMs += step; left -= step
    if (team.progressMs === duration) {
      const main = dominantDuty(team)
      team.progressMs = 0
      delete team.tutorRemainder
      growthTick(state, team, main?.tag ?? team.tickTag, main ? main.course : team.tickCourse)
      team.tickTag = ''
      delete team.tickCourse
      delete team.tickWork
      reconcileLesson(team)
      if (team.planned && team.growth >= (team.career?.target ?? team.potential)) stopPlan(team)
    }
  }
}
export function advanceStationCrew(state: StationCrew, host: StationCrewHost, deltaMs: number, deferBoundary = false): void {
  if (!nonnegative(deltaMs) || !Number.isSafeInteger(state.clockMs + deltaMs)) throw new Error('Invalid crew elapsed time')
  reconcileStationCrew(state, host)
  let left = deltaMs
  while (left > 0) {
    const seats = workingSeats(state, host)
    const jobs = selectionJobs(state, host)
    const step = Math.min(left, ...seats.map(seat => seat.remaining), ...jobs.map(job => job.remaining))
    advanceJobs(jobs, step)
    state.clockMs += step; left -= step
    const boundaries: CrewTeam[] = []
    for (const { team, cellIndex } of seats) {
      if (team.activity === 'qualifying') {
        const work = { progressMs: team.qualificationMs, remainder: team.qualificationRemainder }
        advanceWork(work, step, host.factor?.(cellIndex, 'qualification'))
        team.qualificationMs = Math.min(work.progressMs, CREW_QUALIFICATION_MS)
        if (work.remainder && team.qualificationMs < CREW_QUALIFICATION_MS) team.qualificationRemainder = work.remainder
        else delete team.qualificationRemainder
        if (team.qualificationMs === CREW_QUALIFICATION_MS) { team.activity = 'idle'; delete team.seat }
      } else {
        let practice = step
        if (host.tutored?.(team.id)) {
          const job = tutorWork(team, step, crewTickMs(team.growth))
          practice = job.progressMs - team.progressMs
          if (job.remainder) team.tutorRemainder = job.remainder
          else delete team.tutorRemainder
        }
        addExperience(state, team, practice, team.course)
        if (!team.planned || team.progressMs === 0 && team.growth % CREW_TURN_GROWTH === 0) boundaries.push(team)
      }
    }
    if (boundaries.length) finishTrainingTurn(state, host, boundaries)
    if (left > 0 || !deferBoundary) reconcileStationCrew(state, host)
  }
}
/** 宿主只在完成真实任务后调用一次；时间戳由 advance 推进，任务去重属于宿主。 */
export function awardCrewExperience(state: StationCrew, teamId: string, minutes: number, tag: string, role?: CrewCourse): boolean {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 0 || !nonnegative(minutes * 60_000) || !validTag(tag)) return false
  const team = teamById(state, teamId)
  if (!team || team.archived || !isDuty(team.activity) || !['guard', 'mission', 'mission2', 'escort', 'battle'].includes(tag)
    || tag !== 'battle' && (tag === 'guard') !== (team.activity === 'guard')) return false
  addExperience(state, team, minutes * 60_000, tag, role)
  return true
}
export function recordCrewBattle(state: StationCrew, shipIds: readonly string[]): void {
  for (const shipId of new Set(shipIds)) {
    const team = crewForShip(state, shipId)
    if (team) remember(team, 'battle', 0)
  }
}
/** 宿主核对本次接敌的整队和船只后才传 attendingPost。未确认的 raid 只认守备队。 */
export function applyCrewReport(state: StationCrew, report: StationSecurityReport, host?: StationCrewHost,
  attendingPost?: 'mission' | 'escort'): void {
  if (report.drill || !nonnegative(report.experience) || !report.experience || report.kind === 'returned' || report.kind === 'harassment') return
  const tag = report.kind === 'raid' ? attendingPost ?? 'guard' : report.kind === 'escort' ? 'escort' : 'mission'
  const attending = new Map<string, CrewTeam>()
  report.teamIds.forEach((id, index) => {
    const team = teamById(state, id)
    if (!team?.shipId || team.archived || team.activity !== (tag === 'guard' ? 'guard' : 'mission')
      || report.shipIds && report.shipIds[index] !== team.shipId) return
    attending.set(id, team)
  })
  if (report.kind === 'raid' && attendingPost) {
    if (!host || !nonnegative(report.battleMs) || report.battleMs === 0 || report.shipIds?.length !== report.teamIds.length
      || attending.size !== report.teamIds.length || report.teamIds.some(id => host.teamAvailable(id))) return
  }
  if (report.battleMs && report.battleMs > 0) {
    recordCrewBattle(state, [...attending.values()].map(team => team.shipId!))
    recordCrewBattleEvents(state, (report.crewEvents ?? []).filter(event => {
      const team = attending.get(event.teamId)
      return team?.shipId === event.shipId && (team.skills.includes(event.skillId) || team.traits.includes(event.skillId))
    }))
  }
  for (const [id, team] of attending) {
    const tags = host?.ship(team.shipId!)?.trainingTags
    const role = tags?.includes(team.course) ? team.course : undefined
    if (awardCrewExperience(state, id, report.experience, tag, role) && report.outcome === 'victory')
      recordSortie(team, !!report.battleMs, report.crewEvents?.filter(e => e.shipId === team.shipId))
  }
}
export function awardPlayerCrewExperience(state: StationCrew, shipIds: readonly string[], minutes: number,
  unboundTeamIds: readonly string[] = [], roles?: ReadonlyMap<string, CrewCourse>): void {
  if (!Number.isFinite(minutes) || minutes <= 0) return
  const elapsed = Math.round(minutes * 60_000)
  if (!nonnegative(elapsed) || elapsed === 0) return
  const ships = new Set(shipIds), losses = new Set(unboundTeamIds)
  for (const team of state.teams) {
    if (team.archived || team.activity !== 'idle' || !(team.shipId ? ships.has(team.shipId) : losses.has(team.id))) continue
    addExperience(state, team, elapsed, 'battle', roles?.get(team.id))
  }
}
/** 仅改职责，不代替宿主 claim/release；不能把资格期或训练船锁直接转成外派。 */
export function markCrewDuty(state: StationCrew, id: string, duty: 'mission' | 'guard' | 'idle'): boolean {
  const team = teamById(state, id)
  if (!team || team.archived || !team.shipId && duty !== 'idle' || !['mission', 'guard', 'idle'].includes(duty) || team.activity === 'qualifying' || team.activity === 'training') return false
  if (duty !== 'idle' && team.activity !== 'idle') return false
  team.activity = duty
  return true
}
export function crewCanManage(team: CrewTeam, operation: CrewTeamOperation) {
  if (team.archived || team.selection || isDuty(team.activity)) return false
  switch (operation) {
    case 'promote': return team.activity === 'idle' && !team.planned && team.tier < 3
    case 'idle': return team.planned && team.activity !== 'qualifying'
    case 'pause': return !team.paused && (team.planned || team.activity === 'qualifying')
    case 'resume': return team.paused && (team.planned || team.activity === 'qualifying')
    case 'archive': return true
    default: return false
  }
}
function applyCrewBatch(state: StationCrew, host: StationCrewHost, action: CrewBulkAction): StationCrewResult {
  const invalid = { ok: false, reason: 'invalid-action' } as const
  const rows = action.operation === 'create' ? action.ships : action.operation === 'restore' ? action.bindings : action.teamIds
  if (!Array.isArray(rows) || !rows.length || rows.length > STATION_MAX_PEOPLE) return invalid
  const draft = { ...state, teams: state.teams.map(team => ({ ...team, members: [...team.members] })) }
  const released: string[] = []
  const limit = host.recruitLimit?.() ?? STATION_MAX_PEOPLE, used = crewBusyPeople(state).length
  const pendingHost = { ...host, releaseShip: (id: string) => { released.push(id) },
    recruitLimit: () => limit + used - crewBusyPeople(draft).length }
  const changed = new Set<string>()
  for (let i = 0; i < rows.length; i++) {
    let result: StationCrewResult
    if (action.operation === 'create') {
      const row = action.ships[i]
      if (!row || !isTier(action.tier) || typeof row.shipId !== 'string') return invalid
      result = applyCrewAction(draft, pendingHost, { kind: 'create', shipId: row.shipId, name: row.name, tier: action.tier })
    } else {
      const teamId = action.operation === 'restore' ? action.bindings[i]?.teamId : action.teamIds[i]
      const team = teamById(draft, teamId)
      if (!team || changed.has(teamId)) return { ok: false, reason: 'team' }
      changed.add(teamId)
      if (action.operation === 'restore') {
        const shipId = action.bindings[i].shipId
        if (typeof shipId !== 'string') return invalid
        result = applyCrewAction(draft, pendingHost, { kind: 'restore', teamId, shipId })
      } else {
        if (!crewCanManage(team, action.operation)) return { ok: false, reason: 'busy' }
        result = applyCrewAction(draft, pendingHost, { kind: action.operation, teamId })
      }
    }
    if (!result.ok) return result
  }
  for (const id of released) host.releaseShip(id)
  state.sequence = draft.sequence
  for (let i = 0; i < draft.teams.length; i++) {
    const updated = draft.teams[i]
    if (i >= state.teams.length) state.teams.push(updated)
    else if (changed.has(updated.id)) state.teams[i] = updated
  }
  return { ok: true }
}
export function stationCrewCommand(state: StationCrew, host: StationCrewHost, action: StationCrewAction): StationCrewResult {
  if (!action || typeof action !== 'object') return { ok: false, reason: 'invalid-action' }
  const result = action.kind === 'bulk' ? applyCrewBatch(state, host, action) : applyCrewAction(state, host, action)
  if (result.ok) {
    if (state.teams.length) state.careerVersion = 1
    if ('teamId' in action) {
      const current = teamById(state, action.teamId)
      if (current) reconcileLesson(current)
    }
    reconcileStationCrew(state, host)
  }
  return result
}
function newTeam(sequence: number, name: string, members: number[], shipId: string, tier: CrewTier) {
  const team: CrewTeam = { id: `crew-${sequence}`, name: name.trim(), members: [...members], shipId, tier,
    activity: 'qualifying', course: 'fire-control', progressMs: 0, qualificationMs: 0,
    attributes: { fireControl: 0, piloting: 0, engineering: 0, command: 0 }, earnedPoints: 0, spentPoints: 0,
    growth: 0, potential: tier * 24, opportunities: [], skills: [], traits: [], eventCount: 0, choiceCount: 0,
    planned: false, paused: false, tickTag: '', eventProgress: 0, eventThreshold: 2,
    rng: (Math.imul(sequence, 2654435761) ^ 0x9e3779b9) >>> 0 }
  team.eventThreshold = threshold(team)
  return team
}
function applyCrewAction(state: StationCrew, host: StationCrewHost, action: Exclude<StationCrewAction, CrewBulkAction>): StationCrewResult {
  const fail = (reason: StationCrewReason): StationCrewResult => ({ ok: false, reason })
  if (!action || typeof action !== 'object') return fail('invalid-action')
  if (action.kind === 'create') {
    const ship = typeof action.shipId === 'string' ? host.ship(action.shipId) : undefined
    const tier = action.tier ?? ship?.tier
    if (!isTier(tier)) return fail('tier')
    if (!validShip(state, host, action.shipId, tier)) return fail('ship')
    const name = action.name === undefined ? `crew-${state.sequence + 1}` : action.name
    if (typeof name !== 'string' || !name.trim() || name.length > 48) return fail('name')
    const candidates = newPeople(state, host), members = action.members ?? candidates.slice(0, tier)
    if ((host.recruitLimit?.() ?? STATION_MAX_PEOPLE) < tier) return fail('person')
    if (!Array.isArray(members) || members.length !== tier || new Set(members).size !== tier
      || !Array.from(members).every(index => nonnegative(index) && candidates.includes(index))) return fail('person')
    if (!Number.isSafeInteger(state.sequence + 1)) return fail('invalid-action')
    const team = newTeam(++state.sequence, name, members, action.shipId, tier)
    state.teams.push(team)
    return { ok: true, teamId: team.id }
  }
  if (action.kind === 'batch') {
    if (!isCourse(action.course) || !courseUnlocked(host, action.course)) return fail('course')
    if (!Array.isArray(action.teamIds) || !action.teamIds.length || action.teamIds.length > STATION_MAX_PEOPLE
      || new Set(action.teamIds).size !== action.teamIds.length) return fail('team')
    const selected: CrewTeam[] = []
    for (const id of action.teamIds) {
      const entry = teamById(state, id)
      if (!entry || entry.archived) return fail('team')
      if (entry.activity !== 'idle' || entry.planned || entry.growth === entry.potential || inUse(entry, host)) return fail('busy')
      const ship = entry.shipId && host.ship(entry.shipId)
      if (!ship || ship.flagship || !ship.available) return fail('ship')
      if (!ship.trainingTags.includes(action.course) || !validPlan(entry, action)) return fail('course')
      selected.push(entry)
    }
    for (const entry of selected) setPlan(entry, action)

    return { ok: true }
  }
  if (action.kind === 'exchange') return exchangeMachine(state, host, action.skillId)
  const team = teamById(state, 'teamId' in action ? action.teamId : '')
  if (!team) return fail('team')
  if (action.kind === 'select' || action.kind === 'stopSelection' || action.kind === 'acceptSelection') {
    return controlSelection(team, host, action)
  }
  if (team.selection && action.kind !== 'disband' && action.kind !== 'bind') return fail('busy')
  if (action.kind === 'master' || action.kind === 'masterToggle' || action.kind === 'mentor') return careerAction(state, team, action)
  if (action.kind === 'teach') return teachSkill(state, host, team, action.skillId)
  if (action.kind === 'reorganize') {
    if (!team.shipId) return fail('ship')
    const name = team.name === team.id ? `crew-${state.sequence + 1}` : team.name
    return retireCrew(state, host, team, action, newTeam(state.sequence + 1, name, team.members, team.shipId, team.tier))
  }
  if (team.archived && action.kind !== 'restore' && action.kind !== 'disband') return fail('busy')
  if (action.kind === 'restore') {
    if (!team.archived) return fail('team')
    if (!validShip(state, host, action.shipId, team.tier)) return fail('ship')
    const candidates = newPeople(state, host), members = action.members ?? candidates.slice(0, team.tier)
    if ((host.recruitLimit?.() ?? STATION_MAX_PEOPLE) < team.tier) return fail('person')
    if (!Array.isArray(members) || members.length !== team.tier || new Set(members).size !== team.tier
      || !Array.from(members).every(index => candidates.includes(index))) return fail('person')
    team.members = [...members]; team.shipId = action.shipId; delete team.archived
    if (team.qualificationMs < CREW_QUALIFICATION_MS) team.activity = 'qualifying'
  } else if (action.kind === 'archive') {
    if (inUse(team, host)) return fail('busy')
    if (team.activity === 'training') host.releaseShip(team.shipId!)
    team.archived = true; team.activity = 'idle'; team.members = []; stopPlan(team)
    delete team.shipId; delete team.seat
  } else if (action.kind === 'talent' || action.kind === 'reroll') {
    const options = teamTalentOptions(team)
    if (team.talent || !Number.isInteger(action.choice) || !options[action.choice]) return fail('choice')
    if (team.activity !== 'idle' || team.planned || inUse(team, host)) return fail('busy')
    if (action.kind === 'reroll') {
      if (team.growth || team.progressMs || !team.shipId || team.talentDraw?.round === 0xffffffff) return fail('choice')
      repeatQualification(team, action.choice)
    } else {
      team.talent = options[action.choice]
      progressTalent(team, team.recent?.at(-1)?.tag ?? team.course)
    }
  } else if (action.kind === 'reply') {
    if ((action.choice !== 0 && action.choice !== 1) || !team.pending) return fail('choice')
    const record = team.log?.find(entry => entry.eventId === team.pending!.eventId)
    if (record) record.choice = action.choice
    applyReward(team, team.pending.options[action.choice]); delete team.pending
  } else if (action.kind === 'learn') {
    const blocked = learnBlock(team, action.skillId)
    if (blocked) return fail(blocked)
    spendCrewPoints(team, action.skillId)
    team.opportunities = team.opportunities.filter(id => id !== action.skillId)
  } else if (action.kind === 'disband') {
    if (inUse(team, host)) return fail('busy')
    if (team.activity === 'training') host.releaseShip(team.shipId!)
    state.teams = state.teams.filter(entry => entry.id !== team.id)
  } else if (action.kind === 'bind') {
    if (team.activity !== 'idle' && team.activity !== 'qualifying' || inUse(team, host)) return fail('busy')
    if (!validShip(state, host, action.shipId, team.tier, team.id)) return fail('ship')
    if (team.shipId !== action.shipId) remember(team, 'refit', 0)
    team.shipId = action.shipId
  } else if (action.kind === 'promote') {
    if (team.activity !== 'idle' || inUse(team, host)) return fail('busy')
    if (team.tier === 3) return fail('tier')
    const person = newPeople(state, host)[0]
    if (person === undefined || (host.recruitLimit?.() ?? STATION_MAX_PEOPLE) < 1) return fail('person')
    team.members.push(person); team.tier = (team.tier + 1) as CrewTier; team.potential = team.tier * 24
    team.activity = 'qualifying'; team.qualificationMs = 0; team.planned = false; team.paused = false
  } else if (action.kind === 'plan') {
    if (!isCourse(action.course) || !courseUnlocked(host, action.course)) return fail('course')
    if (team.shipId && host.ship(team.shipId)?.flagship) return fail('ship')
    if (team.activity === 'qualifying') return fail('qualifying')
    if (inUse(team, host)) return fail('busy')
    if (!validPlan(team, action) || team.growth === team.potential) return fail('course')
    if (team.activity === 'training' && team.course !== action.course) { host.releaseShip(team.shipId!); team.activity = 'idle'; delete team.seat }
    setPlan(team, action)
  } else if (action.kind === 'idle') {
    if (team.activity === 'qualifying') return fail('qualifying')
    if (inUse(team, host)) return fail('busy')
    if (team.activity === 'training') host.releaseShip(team.shipId!)
    team.activity = 'idle'; stopPlan(team); delete team.seat
  } else if (action.kind === 'pause' || action.kind === 'resume') {
    if (inUse(team, host)) return fail('busy')
    team.paused = action.kind === 'pause'
  } else return fail('invalid-action')

  return { ok: true }
}
export function stationCrewView(state: StationCrew, host: StationCrewHost, academyActive = false) {
  const seats = stationCrewSeats(state, host)
  if (!host.seats && academyActive) seats[0].academy = true
  const retraining = retrainingView(state, host)
  const queue = state.teams.filter(team => !team.archived && !team.selection && !seats.some(seat => seat.team === team)
    && (team.activity === 'qualifying' || queued(team)))
  queue.sort((a, b) => Number(b.activity === 'qualifying') - Number(a.activity === 'qualifying') || compareTraining(a, b))
  const available = seats.some(seat => !seat.academy && seat.online && !seat.team)
  return { retraining: retraining.summary, clockMs: state.clockMs, eventsTotal: state.eventsTotal, choicesTotal: state.choicesTotal, lastChoiceAtMs: state.lastChoiceAtMs,
    seatCount: seats.length, seatUsed: seats.filter(seat => seat.team || seat.academy).length, academyActive,
    seats: seats.map(({ team, ...seat }) => ({ ...seat, teamId: team?.id })),
    teams: state.teams.map(team => {
      const seat = seats.find(entry => entry.team === team)
      const blocked = team.archived || team.selection ? undefined : team.paused ? 'paused' : !seat && !queued(team) && team.activity !== 'qualifying'
        ? undefined : !host.ready() ? 'facilities' : seat && !seat.online || !seats.length || seats.every(entry => !entry.online)
          ? 'training' : trainingBlock(team, host, !seat) ?? (!seat && !available ? 'seat' : undefined)
      const tutored = team.activity === 'training' && !blocked && !!host.tutored?.(team.id)
      return { ...cloneTeam(team), ...retraining.info(team), blocked, occupied: !team.archived && inUse(team, host), queuePosition: queue.indexOf(team) + 1,
        talentOptions: team.talent || team.selection || team.archived || team.qualificationMs < CREW_QUALIFICATION_MS ? undefined : teamTalentOptions(team),
        talentBonus: talentBonus(team.talent, team.growth),
        talentAttributes: talentAttributes(team), effectiveAttributes: effectiveAttributes(team), activeHabits: activeHabits(team),
        specialtyPoints: specialtyAvailable(team), specialtyEarned: specialtyEarned(team),
        skillMagnitudes: Object.fromEntries([...team.opportunities, ...team.skills].map(id => [id, modifiers(team,id).magnitude])),
        ...careerView(state, team, tutored),
        remainingMs: team.growth === team.potential ? 0 : simulationRemaining(team, crewTickMs(team.growth), tutored),
        qualificationRemainingMs: seat ? qualificationRemaining(team, host, seat.cellIndex) : CREW_QUALIFICATION_MS - team.qualificationMs,
        pointsAvailable: team.earnedPoints - team.spentPoints, growthRemaining: team.potential - team.growth, pointPotential: team.tier * 6,
        directDamagePct: crewTeamBonuses(team, true).damagePct,
        bonuses: crewTeamBonuses(team), learnable: team.archived ? [] : team.opportunities.filter(id => !learnBlock(team, id)) }
    }),
    skills: CREW_SKILLS.map(skill => ({ ...skill, requires: { ...skill.requires } })),
    traits: CREW_TRAITS.map(trait => ({ ...trait, effectMods: { ...trait.effectMods }, kind: traitKind(trait.id),
      behavior: traitKind(trait.id) === 'behavior' ? trait.id : undefined })),
    courses: Object.entries(CREW_COURSES).map(([id, pair]) => ({ id, ...pair, unlocked: courseUnlocked(host, id as CrewCourse) })) }
}

/** 拒绝结构、账目或宿主身份不一致的快照；不修补、不调用 claim/release。 */
export function cleanStationCrew(value: unknown, host: StationCrewHost): StationCrew {
  const invalid = (): never => { throw new Error('Invalid station crew snapshot') }
  const record = (entry: unknown): entry is Record<string, unknown> => !!entry && typeof entry === 'object'
    && (Object.getPrototypeOf(entry) === Object.prototype || Object.getPrototypeOf(entry) === null)
  const keys = (entry: Record<string, unknown>, allowed: string[]) => Object.keys(entry).every(key => allowed.includes(key))
  const array = (entry: unknown): entry is unknown[] => Array.isArray(entry) && Object.getPrototypeOf(entry) === Array.prototype
    && Object.keys(entry).length === entry.length && Array.from({ length: entry.length }, (_, index) => Object.hasOwn(entry, index)).every(Boolean)
  const strings = (entry: unknown, allowed: readonly string[]): entry is string[] => array(entry)
    && entry.length <= allowed.length && new Set(entry).size === entry.length && entry.every(id => typeof id === 'string' && allowed.includes(id))
  const reward = (entry: unknown): entry is CrewReward => record(entry) && keys(entry, ['kind', 'id'])
    && typeof entry.id === 'string' && (entry.kind === 'skill' ? !!skillById(entry.id) : entry.kind === 'trait' && !!traitById(entry.id))
  if (!record(value) || !keys(value, ['version', 'careerVersion', 'clockMs', 'sequence', 'teams', 'eventsTotal', 'choicesTotal', 'lastChoiceAtMs', 'retraining'])
    || value.careerVersion !== undefined && value.careerVersion !== 1
    || value.version !== 1 || !nonnegative(value.clockMs) || !nonnegative(value.sequence)
    || !nonnegative(value.eventsTotal) || !nonnegative(value.choicesTotal) || value.choicesTotal * 5 > value.eventsTotal
    || !array(value.teams) || value.teams.length > value.sequence
    || (value.lastChoiceAtMs !== null && (!nonnegative(value.lastChoiceAtMs) || value.lastChoiceAtMs > value.clockMs))
    || (value.choicesTotal === 0) !== (value.lastChoiceAtMs === null)
    || (value.lastChoiceAtMs !== null && value.lastChoiceAtMs < (value.choicesTotal - 1) * CREW_CHOICE_INTERVAL_MS)) return invalid()
  const state = createStationCrew()
  if (value.teams.length || value.careerVersion) state.careerVersion = 1
  state.clockMs = value.clockMs; state.sequence = value.sequence; state.eventsTotal = value.eventsTotal
  state.choicesTotal = value.choicesTotal; state.lastChoiceAtMs = value.lastChoiceAtMs as number | null
  const ids = new Set<string>(), people = new Set<number>(), ships = new Set<string>()
  for (const raw of value.teams) {
    if (!record(raw) || !keys(raw, ['id', 'name', 'members', 'shipId', 'tier', 'activity', 'course', 'progressMs', 'qualificationMs',
      'attributes', 'earnedPoints', 'spentPoints', 'growth', 'potential', 'opportunities', 'skills', 'traits', 'eventCount', 'choiceCount',
      'tickCourse', 'tickWork', 'career', 'talent', 'talentDraw', 'talentStudy', 'specialtySpent', 'guidance', 'machineSkills', 'selection', 'selectionResult',
      'pending', 'planned', 'paused', 'tickTag', 'eventProgress', 'eventThreshold', 'rng', 'archived', 'seat', 'qualificationRemainder', 'tutorRemainder', 'recent', 'log', 'battleEvents'])
      || typeof raw.id !== 'string' || !/^crew-[1-9][0-9]*$/.test(raw.id) || !Number.isSafeInteger(Number(raw.id.slice(5)))
      || Number(raw.id.slice(5)) > state.sequence || ids.has(raw.id)
      || typeof raw.name !== 'string' || !raw.name.trim() || raw.name !== raw.name.trim() || raw.name.length > 48
      || raw.shipId !== undefined && (typeof raw.shipId !== 'string' || !raw.shipId || ships.has(raw.shipId)) || !isTier(raw.tier)
      || raw.archived !== undefined && raw.archived !== true
      || !array(raw.members) || raw.members.length !== (raw.archived ? 0 : raw.tier) || new Set(raw.members).size !== raw.members.length
      || !raw.members.every(index => nonnegative(index) && index < STATION_MAX_PEOPLE && host.residents().includes(index) && !people.has(index))
      || !['idle', 'qualifying', 'training', 'mission', 'guard'].includes(raw.activity as string) || !isCourse(raw.course)
      || !nonnegative(raw.progressMs)
      || !nonnegative(raw.qualificationMs) || raw.qualificationMs > CREW_QUALIFICATION_MS
      || !record(raw.attributes) || !keys(raw.attributes, attributeKeys) || !attributeKeys.every(key => nonnegative((raw.attributes as Record<string, unknown>)[key]))
      || !nonnegative(raw.growth) || raw.potential !== raw.tier * 24 || raw.growth > raw.potential
      || attributeKeys.reduce((sum, key) => sum + (raw.attributes as Record<string, number>)[key], 0) !== raw.growth
      || !nonnegative(raw.earnedPoints) || raw.earnedPoints !== Math.floor(raw.growth / 4)
      || !nonnegative(raw.spentPoints) || raw.spentPoints > raw.earnedPoints
      || !strings(raw.opportunities, CREW_SKILLS.map(skill => skill.id)) || !strings(raw.skills, CREW_SKILLS.map(skill => skill.id))
      || raw.machineSkills !== undefined && (!strings(raw.machineSkills, CREW_SKILLS.filter(s => s.cost > 1).map(s => s.id)) || !raw.machineSkills.length)
      || raw.opportunities.some(id => (raw.skills as string[]).includes(id)) || !strings(raw.traits, CREW_TRAITS.map(trait => trait.id))
      || !nonnegative(raw.eventCount) || !nonnegative(raw.choiceCount) || raw.choiceCount * 5 > raw.eventCount
      || raw.eventCount > Math.floor(raw.growth / 2) || typeof raw.planned !== 'boolean' || typeof raw.paused !== 'boolean'
      || !nonnegative(raw.rng) || raw.rng > 0xffffffff || ![2, 3, 4].includes(raw.eventThreshold as number)
      || !nonnegative(raw.eventProgress) || raw.eventProgress >= (raw.eventThreshold as number)
      || (raw.progressMs === 0 ? raw.tickTag !== '' : !validTag(raw.tickTag))) return invalid()
    const team = raw as unknown as CrewTeam, ship = team.shipId === undefined ? undefined : host.ship(team.shipId)
    const shipTierInvalid = !!ship && (host.strictShipTier ? ship.tier !== team.tier : ship.tier > team.tier)
    if (team.shipId === undefined ? team.activity !== 'idle' && team.activity !== 'qualifying'
      : !ship || !isTier(ship.tier) || shipTierInvalid) return invalid()
    if (!validRemainder(team.qualificationRemainder) || team.qualificationRemainder && team.qualificationMs >= CREW_QUALIFICATION_MS
      || team.archived && (team.activity !== 'idle' || team.shipId !== undefined || team.planned || team.paused)
      || !team.archived && (team.activity === 'qualifying') !== (!!team.selection || team.qualificationMs < CREW_QUALIFICATION_MS)
      || raw.seat !== undefined && (!record(raw.seat) || !keys(raw.seat, ['cellIndex', 'slot'])
        || !validSeat(raw.seat.cellIndex, raw.seat.slot) || team.activity !== 'training' && team.activity !== 'qualifying')
      || team.activity === 'training' && (ship?.flagship || !courseUnlocked(host, team.course))
      || (team.activity === 'training' && (!team.planned || team.growth === team.potential || !ship?.home || !ship.trainingTags.includes(team.course)))
      || (isDuty(team.activity) && team.paused && !team.planned)
      || team.progressMs >= crewTickMs(team.growth) || !validCareer(team, state.clockMs) || !validDutyWork(team)
      || team.tickCourse !== undefined && (!isCourse(team.tickCourse) || !team.progressMs || isCourse(team.tickTag))
      || (team.growth === team.potential && team.progressMs !== 0)
      || !validTraining(team)
      || team.machineSkills?.some(id => !team.skills.includes(id) || Object.values(team.guidance ?? {}).includes(id))
      || team.spentPoints + (team.specialtySpent ?? 0) < team.skills.reduce((sum, id) => sum + pointCost(team, id), 0)
      || team.spentPoints + (team.specialtySpent ?? 0) > team.skills.reduce((sum, id) => sum + skillById(id)!.cost, 0)
      || team.skills.some(id => attributeKeys.some(key => effectiveAttributes(team)[key] < (skillById(id)!.requires[key] ?? 0)))) return invalid()
    if (raw.pending !== undefined) {
      if (!record(raw.pending) || !keys(raw.pending, ['eventId', 'options']) || !array(raw.pending.options)
        || raw.pending.options.length !== 2 || !raw.pending.options.every(reward) || team.choiceCount === 0) return invalid()
      const pending = raw.pending
      const event = CREW_CHOICE_EVENTS.find(event => event.id === pending.eventId)
      if (!event || !event.options.every((option, index) => option.kind === team.pending!.options[index].kind && option.id === team.pending!.options[index].id)
        || team.pending!.options.some(option => owns(team, option))) return invalid()
    }
    if (raw.recent !== undefined && (!array(raw.recent) || raw.recent.length > 8 || raw.recent.some(part =>
      !record(part) || !keys(part, ['tag', 'ms']) || !validTag(part.tag) || !nonnegative(part.ms) || part.ms > CREW_TICK_MS
      || part.ms === 0 && part.tag !== 'battle' && part.tag !== 'refit'))) return invalid()
    if (raw.log !== undefined) {
      if (!array(raw.log) || raw.log.length > team.eventCount) return invalid()
      let previous = 0
      const results = new Set<string>([...Object.values(team.guidance ?? {}), ...team.machineSkills ?? []]), events = new Set<string>()
      for (const entry of raw.log) {
        if (!record(entry) || !keys(entry, ['tag', 'growth', 'eventId', 'choice']) || !validTag(entry.tag)
          || !nonnegative(entry.growth) || entry.growth < previous + 2 || entry.growth > team.growth) return invalid()
        previous = entry.growth
        const event = CREW_EVENTS.find(event => event.id === entry.eventId)
        const choice = CREW_CHOICE_EVENTS.find(event => event.id === entry.eventId)
        const definition = event ?? choice
        if (!definition || events.has(definition.id) || event && entry.choice !== undefined
          || definition.tags.length && !definition.tags.includes(entry.tag)) return invalid()
        events.add(definition.id)
        if (choice && entry.choice === undefined && team.pending?.eventId === choice.id) continue
        const result = event?.result ?? (entry.choice === 0 || entry.choice === 1 ? choice?.options[entry.choice] : undefined)
        if (!result || !owns(team, result) || results.has(result.id)) return invalid()
        results.add(result.id)
      }
    }
    const battleEvents = cleanCrewBattleEvents(raw.battleEvents)
    if (raw.battleEvents !== undefined && (!array(raw.battleEvents) || battleEvents.length !== raw.battleEvents.length
      || battleEvents.length > 12 + new Set(battleEvents.map(e => e.skillId)).size
      || battleEvents.some(event => event.teamId !== team.id || !team.skills.includes(event.skillId) && !team.traits.includes(event.skillId)))) return invalid()
    // 每个有效事件恰好留下一个结果；未答二择只预留、不应用结果。
    const results = team.opportunities.length + team.skills.length + team.traits.length - Object.keys(team.guidance ?? {}).length - (team.machineSkills?.length ?? 0)
    if (results + (team.pending ? 1 : 0) !== team.eventCount) return invalid()
    ids.add(team.id); if (team.shipId !== undefined) ships.add(team.shipId); team.members.forEach(index => people.add(index))
    const copy = cloneTeam(battleEvents.length ? { ...team, battleEvents } : team)
    if (!value.careerVersion) {
      if (copy.progressMs >= CREW_TICK_MS || copy.career || copy.tickCourse || copy.tickWork) return invalid()
      // 旧档按已完成的单格比例迁移一次，整数倍率不丢毫秒。
      copy.progressMs *= crewTickMs(copy.growth) / CREW_TICK_MS
    }
    state.teams.push(copy)
  }
  const retiredEvents = state.eventsTotal - state.teams.reduce((sum, team) => sum + team.eventCount, 0)
  if (value.retraining !== undefined) state.retraining = value.retraining as RetrainingLedger
  if (!validRetraining(state, retiredEvents)) return invalid()
  if (state.retraining) state.retraining = structuredClone(state.retraining)
  const retiredChoices = state.choicesTotal - state.teams.reduce((sum, team) => sum + team.choiceCount, 0)
  const seats = stationCrewSeats(state, host)
  if (state.teams.some(team => (team.seat || team.activity === 'training') && !seats.some(seat => seat.team === team))
    || state.teams.filter(team => team.pending).length > 2
    || retiredEvents < 0 || retiredChoices < 0 || retiredChoices * 5 > retiredEvents
    || (state.sequence === state.teams.length && (retiredEvents !== 0 || retiredChoices !== 0))) return invalid()
  return state
}
