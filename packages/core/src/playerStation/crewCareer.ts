import { CREW_COURSES, CREW_EVENTS, CREW_SKILLS, type CrewCourse } from './crewContent'
import type { CrewTeam, StationCrew, StationCrewResult } from './crew'
import { effectiveAttributes, simulationRemaining } from './crewTraining'

const minutes = [10, 30, 180, 300, 420, 540]
const levels = [12, 24, 36, 48, 60, 72]
const requirements = [3, 6, 12]
export const CREW_TURN_GROWTH = 4
export const CREW_MASTERY_IDS = ['target-reading', 'intercept-posture', 'bulkhead-watch', 'drone-coordination',
  'signal-reading', 'surplus-routing', 'shared-timing'] as const
const combatSkills = new Set(['target-reading', 'signal-reading', 'intercept-posture', 'shared-timing'])
const isMastery = (id: unknown): id is string => typeof id === 'string' && CREW_MASTERY_IDS.some(s => s === id)
export function crewTickMs(growth: number) {
  return minutes[Math.min(5, Math.max(0, Math.floor(growth / 12)))] * 60_000
}
export function crewTrainingMs(from: number, to: number) {
  return levels.reduce((sum, end, i) => sum + Math.max(0, Math.min(to, end) - Math.max(from, end - 12)) * minutes[i] * 60_000, 0)
}
export interface DutyContribution { tag: string; course?: CrewCourse; ms: number }
export function recordDutyWork(team: CrewTeam, tag: string, ms: number, course?: CrewCourse) {
  if (!team.progressMs) {
    team.tickTag = tag
    if (course) team.tickCourse = course
    return
  }
  if (!team.tickWork && team.tickTag === tag && team.tickCourse === course) return
  const parts = team.tickWork ??= [{ tag: team.tickTag, ms: team.progressMs, ...(team.tickCourse ? { course: team.tickCourse } : {}) }]
  const current = parts.find(p => p.tag === tag && p.course === course)
  if (current) current.ms += ms
  else parts.push({ tag, ms, ...(course ? { course } : {}) })
}
export function dominantDuty(team: CrewTeam) {
  return team.tickWork?.reduce((a, b) => b.ms > a.ms ? b : a)
}
export function validDutyWork(team: CrewTeam): boolean {
  const parts: DutyContribution[] | undefined = team.tickWork
  if (parts === undefined) return true
  if (!Array.isArray(parts) || parts.length < 2 || parts.length > 41
    || parts[0]?.tag !== team.tickTag || parts[0]?.course !== team.tickCourse) return false
  const seen = new Set<string>()
  for (const p of parts) {
    if (!p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).some(k => !['tag','ms','course'].includes(k))
      || typeof p.tag !== 'string' || !Number.isSafeInteger(p.ms) || p.ms <= 0 || p.ms > team.progressMs
      || p.course !== undefined && (typeof p.course !== 'string' || !Object.hasOwn(CREW_COURSES,p.course))
      || !(Object.hasOwn(CREW_COURSES,p.tag) && !p.course || ['guard','escort','battle','mission','mission2'].includes(p.tag))) return false
    const key = p.tag + '/' + (p.course ?? '')
    if (seen.has(key)) return false
    seen.add(key)
  }
  return parts.reduce((sum, p) => sum + p.ms, 0) === team.progressMs
}
export interface CrewCareer {
  sorties: number
  battles: number
  mastered: string[]
  disabled: string[]
  proven: string[]
  mentoring?: string
  mentorUsed?: boolean
  target?: number
  rotate?: boolean
  lastTurnMs?: number
  yieldedAtMs?: number
}
export type CareerAction =
  | { kind: 'master'; teamId: string; skillId: string }
  | { kind: 'masterToggle'; teamId: string; skillId: string; enabled: boolean }
  | { kind: 'mentor'; teamId: string; teacherId?: string; skillId?: string }
export type CrewPlan = { course: CrewCourse; target?: number; rotate?: boolean }
function empty(): CrewCareer { return { sorties: 0, battles: 0, mastered: [], disabled: [], proven: [] } }
export function recordSortie(team: CrewTeam, battle: boolean, events?: readonly {teamId: string; skillId: string; masteryCount?: number}[]) {
  const c = team.career ??= empty()
  if (c.sorties < Number.MAX_SAFE_INTEGER) c.sorties++
  if (battle && c.battles < c.sorties) c.battles++
  if (battle) for (const e of events ?? []) {
    if (e.teamId === team.id && e.masteryCount && c.mastered.includes(e.skillId) && !c.proven.includes(e.skillId))
      c.proven.push(e.skillId)
  }
}
export function masteryLimit(team: CrewTeam) {
  return requirements.filter((count, i) => team.growth >= (i + 1) * 24 && (team.career?.sorties ?? 0) >= count).length
}
export function activeMasteries(team: CrewTeam) {
  return team.career?.mastered.filter(id => team.skills.includes(id) && !team.career!.disabled.includes(id)) ?? []
}
function canLearnFrom(team: CrewTeam, skillId: string) {
  return !team.archived && !team.selection && team.growth < team.potential && !team.career?.mentorUsed
    && !team.skills.includes(skillId) && !team.opportunities.includes(skillId)
    && !team.pending?.options.some(o => o.kind === 'skill' && o.id === skillId)
}
function teacherOptions(state: StationCrew, team: CrewTeam) {
  if (team.archived || team.growth >= team.potential || team.career?.mentorUsed) return []
  return state.teams.flatMap(t => !t.archived && t !== team && t.growth >= 48 && t.career?.proven.length
    ? t.career.proven.filter(id => canLearnFrom(team, id)).map(skillId => ({ teamId: t.id, skillId })) : [])
}
export function careerView(state: StationCrew, team: CrewTeam, tutored = false) {
  const c = team.career ?? empty(), limit = masteryLimit(team)
  const options = CREW_MASTERY_IDS.map(skillId => {
    const learned = team.skills.includes(skillId), requiresBattle = combatSkills.has(skillId)
    return { skillId, learned, requiresBattle, eligible: !team.archived && learned && c.mastered.length < limit
      && !c.mastered.includes(skillId) && (!requiresBattle || c.battles > 0) }
  })
  const milestones = levels.filter(n => n > team.growth && n <= team.potential).map(growth => ({
    growth, remainingMs: simulationRemaining(team, crewTrainingMs(team.growth, growth), tutored) }))
  return { tickMs: crewTickMs(team.growth), milestones,
    career: { ...structuredClone(c), limit, options, teachers: teacherOptions(state, team) } }
}
export function careerAction(state: StationCrew, team: CrewTeam, a: CareerAction): StationCrewResult {
  const invalid = { ok: false, reason: 'skill' } as const
  if (team.archived || team.selection) return { ok: false, reason: 'busy' }
  if (a.kind === 'mentor') {
    if (a.teacherId === undefined && a.skillId === undefined) {
      if (!team.career?.mentoring) return invalid
      delete team.career.mentoring
    } else {
      if (!a.skillId || !teacherOptions(state, team).some(o => o.teamId === a.teacherId && o.skillId === a.skillId)) return invalid
      ;(team.career ??= empty()).mentoring = a.skillId
    }
  } else if (a.kind === 'master') {
    if (!careerView(state, team).career.options.some(o => o.skillId === a.skillId && o.eligible)) return invalid
    team.career!.mastered.push(a.skillId)
  } else {
    if (!team.career?.mastered.includes(a.skillId) || typeof a.enabled !== 'boolean') return invalid
    const off = team.career.disabled
    if (a.enabled) team.career.disabled = off.filter(id => id !== a.skillId)
    else if (!off.includes(a.skillId)) off.push(a.skillId)
  }
  return { ok: true }
}
export function mentorEvent(team: CrewTeam) {
  const id = team.career?.mentoring
  if (!id || team.career?.mentorUsed || team.skills.includes(id) || team.opportunities.includes(id)
    || team.pending?.options.some(o => o.id === id)) return
  const attrs = effectiveAttributes(team)
  const skill = CREW_SKILLS.find(s => s.id === id)
  if (!skill || Object.entries(skill.requires).some(([key, n]) => attrs[key as keyof typeof attrs] < n)) return
  return CREW_EVENTS.find(e => e.result.kind === 'skill' && e.result.id === id)
}
export function reconcileLesson(team: CrewTeam) {
  const c = team.career
  if (c?.mentoring && (team.skills.includes(c.mentoring) || team.opportunities.includes(c.mentoring)
    || team.growth === team.potential)) delete c.mentoring
}
export function validPlan(team: CrewTeam, plan: CrewPlan) {
  return (plan.target === undefined || [12,24,48,72].includes(plan.target) && plan.target > team.growth)
    && (plan.rotate === undefined || typeof plan.rotate === 'boolean')
}
export function setPlan(team: CrewTeam, plan: CrewPlan) {
  if (team.career && (plan.rotate || team.course !== plan.course)) delete team.career.yieldedAtMs
  team.course = plan.course
  team.planned = true
  team.paused = false
  if (!team.career && !plan.target && !plan.rotate) return
  const c = team.career ??= empty()
  if (plan.target) c.target = Math.min(team.potential, plan.target)
  else delete c.target
  if (plan.rotate) c.rotate = true
  else { delete c.rotate; delete c.lastTurnMs }
}
export function stopPlan(team: CrewTeam) {
  team.planned = false
  team.paused = false
  if (!team.career) return
  delete team.career.rotate
  delete team.career.target
  delete team.career.lastTurnMs
  delete team.career.yieldedAtMs
}
export function recordQualificationYield(team: CrewTeam, now: number) {
  const c = team.career ??= empty()
  c.yieldedAtMs = now
}
export function compareTraining(a: CrewTeam, b: CrewTeam) {
  const first = a.career?.yieldedAtMs, second = b.career?.yieldedAtMs
  if (first !== undefined || second !== undefined) return first === undefined ? 1 : second === undefined ? -1 : first - second
  return (a.career?.lastTurnMs ?? -1) - (b.career?.lastTurnMs ?? -1)
}
export function validCareer(team: CrewTeam, now: number): boolean {
  const c = team.career
  if (c === undefined) return true
  const allowed = ['sorties','battles','mastered','disabled','proven','mentoring','mentorUsed','target','rotate','lastTurnMs','yieldedAtMs']
  const list = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 3 && new Set(v).size === v.length && Array.from(v).every(isMastery)
  if (!c || typeof c !== 'object' || Object.keys(c).some(k => !allowed.includes(k))
    || !Number.isSafeInteger(c.sorties) || c.sorties < 0 || !Number.isSafeInteger(c.battles) || c.battles < 0 || c.battles > c.sorties
    || !list(c.mastered) || !list(c.disabled) || !list(c.proven) || c.mastered.length > masteryLimit(team)
    || c.mastered.some(id => !team.skills.includes(id) || combatSkills.has(id) && !c.battles)
    || [...c.disabled,...c.proven].some(id => !c.mastered.includes(id)) || c.proven.length && !c.battles
    || c.mentorUsed !== undefined && c.mentorUsed !== true
    || c.mentoring !== undefined && (!isMastery(c.mentoring) || c.mentorUsed || team.growth === team.potential
      || team.opportunities.includes(c.mentoring) || team.skills.includes(c.mentoring))
    || c.target !== undefined && (!team.planned || ![12,24,48,72].includes(c.target) || c.target > team.potential || c.target <= team.growth)
    || c.rotate !== undefined && (c.rotate !== true || !team.planned)
    || c.yieldedAtMs !== undefined && (!team.planned || c.rotate || team.activity === 'training' || team.activity === 'qualifying'
      || team.growth < CREW_TURN_GROWTH || !Number.isSafeInteger(c.yieldedAtMs) || c.yieldedAtMs <= 0 || c.yieldedAtMs > now)
    || c.lastTurnMs !== undefined && (!c.rotate || !Number.isSafeInteger(c.lastTurnMs) || c.lastTurnMs < 0 || c.lastTurnMs > now)) return false
  return true
}
