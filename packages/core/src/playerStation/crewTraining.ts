import { CREW_COURSES, CREW_SKILLS, CREW_TRAITS } from './crewContent'
import type { CrewAttribute, CrewCourse, CrewSkill, CrewSkillCategory, CrewReward, CrewEvent } from './crewContent'
import type { CrewTeam } from './crew'
import { advanceWork, workRemaining, validRemainder } from './adjacency'
import { CREW_TALENT_ATTRIBUTES as attributes, teamTalentOptions, validCrewTalent, validSelection,
  type CrewSelection, type CrewSelectionResult } from './crewSelection'
export { crewTalentOptions, teamTalentOptions, validCrewTalent } from './crewSelection'

export interface CrewTalent {
  attribute: CrewAttribute
  path: 'specialist' | 'versatile'
  quality: 0 | 1 | 2 | 3
}
export interface CrewTraining {
  tutorRemainder?: number
  talent?: CrewTalent
  selection?: CrewSelection
  selectionResult?: CrewSelectionResult
  talentDraw?: { round: number; keptRound: number; keptSlot: 0 | 1 }
  talentStudy?: CrewAttribute[]
  specialtySpent?: number
  guidance?: Partial<Record<'basic' | 'advanced' | 'cross1' | 'cross2' | 'cross3', string>>
}
export const TUTOR_DURATION = 0.9

export function tutorWork(team: CrewTeam, elapsedMs: number, duration: number) {
  const job = { progressMs: team.progressMs, remainder: team.tutorRemainder }
  advanceWork(job, elapsedMs, TUTOR_DURATION)
  if (job.progressMs >= duration) {
    job.progressMs = duration
    delete job.remainder
  }
  return job
}

export function simulationRemaining(team: CrewTeam, duration: number, tutored = false) {
  return tutored ? workRemaining({ progressMs: team.progressMs, remainder: team.tutorRemainder }, duration, TUTOR_DURATION)
    : duration - team.progressMs
}
const categories: Record<CrewAttribute, CrewSkillCategory[]> = {
  fireControl: ['gunnery', 'electronic'], piloting: ['maneuver', 'formation'],
  engineering: ['damage-control', 'logistics'], command: ['drones', 'formation'],
}
const goals = { fireControl: 8, piloting: 6, engineering: 7, command: 6 }
const strength = [0, 0.10, 0.20, 0.25] as const
const traits = new Map(CREW_TRAITS.map(t => [t.id, t]))
const skills = new Map(CREW_SKILLS.map(s => [s.id, s]))
const empty = () => ({ fireControl: 0, piloting: 0, engineering: 0, command: 0 })
const slots = ['basic','advanced','cross1','cross2','cross3'] as const

export function repeatQualification(team: CrewTeam, choice: 0 | 1 | 2) {
  const d = team.talentDraw
  if (d && choice === 0) d.round++
  else team.talentDraw = { round: (d?.round ?? 0) + 1, keptRound: d?.round ?? 0, keptSlot: choice === (d ? 1 : 0) ? 0 : 1 }
  team.activity = 'qualifying'
  team.qualificationMs = 0
}
export function talentBonus(talent?: CrewTalent, growth = 0): number {
  return talent ? strength[talent.quality] * Math.min(72, growth) / 72 : 0
}
export function talentAttributes(team: CrewTeam) {
  const bonus = empty()
  for (const a of team.talentStudy ?? []) bonus[a]++
  return bonus
}
export function effectiveAttributes(team: CrewTeam) {
  const total = { ...team.attributes }
  for (const a of team.talentStudy ?? []) total[a]++
  return total
}
export function specialtyEarned(team: CrewTeam) {
  return team.talent?.path === 'specialist' ? Math.floor((team.growth + 12) / 24) : 0
}
export function specialtyAvailable(team: CrewTeam) {
  return specialtyEarned(team) - (team.specialtySpent ?? 0)
}
function matches(team: CrewTeam, skill: CrewSkill) {
  return team.talent && categories[team.talent.attribute].includes(skill.category)
}
export function skillPayment(team: CrewTeam, id: string, cost: number) {
  const specialty = matches(team, skills.get(id)!) ? Math.min(specialtyAvailable(team), cost) : 0
  return { general: cost - specialty, specialty }
}
const qualifies = (values: CrewTeam['attributes'], skill: CrewSkill) =>
  attributes.every(a => values[a] >= (skill.requires[a] ?? 0))
function missing(team: CrewTeam, skill: CrewSkill) {
  return !team.opportunities.includes(skill.id) && !team.skills.includes(skill.id)
    && !team.pending?.options.some(o => o.kind === 'skill' && o.id === skill.id)
}
function nextAttribute(team: CrewTeam, primary: CrewAttribute): CrewAttribute {
  const current = effectiveAttributes(team)
  if (current[primary] < goals[primary]) return primary
  const target = team.opportunities.map(id => skills.get(id)!)
    .find(s => s.requires[primary] && !qualifies(current, s))
  const gap = (k: CrewAttribute) => (target ? target.requires[k] ?? 0 : goals[k]) - current[k]
  return attributes.reduce((a, k) => gap(k) > Math.max(0, gap(a)) ? k : a, primary)
}
function study(team: CrewTeam, slot: typeof slots[number], skill: CrewSkill) {
  const book = team.guidance ??= {}
  book[slot] = skill.id
  team.opportunities.push(skill.id)
}
const preferred: Partial<Record<string, CrewSkillCategory>> = {
  'fire-control': 'gunnery', 'damage-control': 'damage-control', drones: 'drones', maneuver: 'maneuver',
  electronic: 'electronic', formation: 'formation', guard: 'damage-control', escort: 'formation', battle: 'gunnery',
}
export function progressTalent(team: CrewTeam, tag: string) {
  const talent = team.talent
  if (!talent) return
  if (talent.path === 'versatile') {
    while ((team.talentStudy?.length ?? 0) < Math.floor(team.growth / 6)) {
      const key = nextAttribute(team, talent.attribute)
      ;(team.talentStudy ??= []).push(key)
    }
  }
  if (team.growth < 4) return
  const current = effectiveAttributes(team)
  const pair = Object.hasOwn(CREW_COURSES, tag) ? CREW_COURSES[tag as CrewCourse].primary
    : tag === 'guard' || tag === 'escort' ? 'engineering' : 'fireControl'
  const canUse = CREW_SKILLS.filter(s => qualifies(current, s) && (!s.duty || s.duty === team.activity))
  for (const slot of ['basic','advanced'] as const) {
    const cost = slot === 'basic' ? 1 : 2
    if (team.growth < (cost === 1 ? 4 : 12) || team.guidance?.[slot]) continue
    const candidates = canUse.filter(s => s.cost === cost)
    const aligned = candidates.filter(s => s.category === preferred[tag])
    const pool = aligned.length ? aligned : candidates
    if (pool.some(s => team.opportunities.includes(s.id) || team.skills.includes(s.id))) continue
    const open = pool.filter(s => missing(team, s))
    const skill = open.find(s => categories[pair].includes(s.category)) ?? open[0]
    if (skill) study(team, slot, skill)
  }
  if (talent.path !== 'versatile') return
  const sources = new Set([tag, ...(team.recent ?? []).map(r => r.tag)])
  for (const [i, slot] of (['cross1','cross2','cross3'] as const).entries()) {
    if (team.growth < (i+1) * 24 || team.guidance?.[slot]) continue
    const cross = canUse.filter(s => s.requires[talent.attribute] && missing(team, s) && !categories[pair].includes(s.category))
    const skill = cross.find(s => Array.from(sources).some(source => source === 'drones' && s.category === 'drones'
      || source === 'electronic' && s.category === 'electronic' || source === 'damage-control' && s.category === 'logistics'
      || source === 'formation' && s.category === 'formation' || source === 'maneuver' && s.category === 'maneuver'
      || source === 'fire-control' && s.category === 'gunnery'))
      ?? cross.find(s => !['drones','logistics','electronic'].includes(s.category))
    if (skill) study(team, slot, skill)
  }
}

const behavior = new Map([
  ['soft-target','target'], ['crossfire','target'], ['last-look','target'],
  ['protect-new','support'], ['tail-guard','support'], ['second-voice','support'],
  ['drone-lanes','timing'], ['handoff-zone','timing'], ['paired-post','target'],
])
export function isHabit(id: string) { return behavior.has(id) }
export function traitKind(id: string): 'numeric' | 'behavior' | 'learning' {
  if (isHabit(id)) return 'behavior'
  return traits.get(id)?.learningDiscount || id === 'compare-logs' || id === 'failure-file' ? 'learning' : 'numeric'
}
export function activeHabits(team: CrewTeam): string[] {
  const used = new Set<string>(), active: string[] = []
  for (const id of team.traits) {
    const axis = behavior.get(id)
    if (!axis || used.has(axis) || active.length >= 2) continue
    used.add(axis)
    active.push(id)
  }
  return active
}
export function traitFilter(team: CrewTeam) {
  // 已成长的旧队在选定天赋前沿用原事件池，保留已发通讯的两条选择。
  if (!team.talent && team.growth > 0) return (_item: CrewReward) => true
  const counts = { numeric: 0, behavior: 0, learning: 0 }
  const assigned = new Set<string>()
  const reserve = (id: string) => {
    const axis = behavior.get(id)
    if (axis) assigned.add(axis)
  }
  for (const id of team.traits) { counts[traitKind(id)]++; reserve(id) }
  const held = new Set<ReturnType<typeof traitKind>>()
  for (const item of team.pending?.options ?? []) {
    if (item.kind === 'trait') { held.add(traitKind(item.id)); reserve(item.id) }
  }
  const allowed = { numeric: 6, behavior: 2, learning: 1 }
  return (item: CrewReward) => {
    if (item.kind === 'skill') return true
    const type = traitKind(item.id)
    const axis = behavior.get(item.id)
    return counts[type] + Number(held.has(type)) < allowed[type] && (!axis || !assigned.has(axis))
  }
}
export function chooseCrewEvent(team: CrewTeam, ordinary: CrewEvent[], random: () => number) {
  const attrs = effectiveAttributes(team)
  const canStudy = (e: CrewEvent) => e.result.kind === 'skill' && qualifies(attrs, skills.get(e.result.id)!)
  const pick = (pool: CrewEvent[]) => pool[Math.floor(random() * pool.length)]
  if (team.traits.some(id => id === 'compare-logs' || id === 'failure-file')) {
    const ready = ordinary.filter(canStudy)
    if (ready.length) return pick(ready)
  }
  // 先照顾能发挥作用的课程，保留跨岗事件出现的可能。
  const sums: Partial<Record<CrewSkillCategory, number>> = {}
  for (const id of team.traits) {
    const t = traits.get(id)!
    for (const k of Object.keys(t.effectMods) as CrewSkillCategory[]) sums[k] = (sums[k] ?? 0) + t.effectMods[k]!
  }
  const preferred = ordinary.filter(e => {
    if (e.result.kind === 'skill') return canStudy(e)
    if (traitKind(e.result.id) !== 'numeric') return true
    const trait = traits.get(e.result.id)!
    return (!trait.requires || attrs[trait.requires] >= 6) && CREW_SKILLS.some(s =>
      (trait.effectMods[s.category] ?? 0) > 0 && (sums[s.category] ?? 0) < .4 && qualifies(attrs, s))
  })
  return pick(preferred.length && random() < .70 ? preferred : ordinary)
}

export function validTraining(team: CrewTeam) {
  if (!validRemainder(team.tutorRemainder) || team.tutorRemainder && (!team.progressMs || team.tutorRemainder % 280)) return false
  const d = team.talentDraw
  if (d !== undefined && (!d || typeof d !== 'object' || Array.isArray(d) || Object.keys(d).length !== 3 ||
    !Number.isSafeInteger(d.round) || d.round > 0xffffffff || !Number.isSafeInteger(d.keptRound) ||
    d.keptRound < 0 || d.keptRound >= d.round || d.keptSlot !== 0 && d.keptSlot !== 1 ||
    !team.talent && (team.growth || team.progressMs))) return false
  if (!validSelection(team)) return false
  const t = team.talent
  if (t === undefined) return team.talentStudy === undefined && team.specialtySpent === undefined && team.guidance === undefined
  if (!validCrewTalent(t) || Object.keys(t).length !== 3
    || !team.selectionResult && !teamTalentOptions(team).some(c => c.attribute === t.attribute && c.path === t.path && c.quality === t.quality)) return false
  const spent = team.specialtySpent ?? 0
  if (team.specialtySpent !== undefined && (!Number.isSafeInteger(team.specialtySpent) || spent < 1 || spent > specialtyEarned(team)
    || spent > team.skills.reduce((n,id) => n + (matches(team,skills.get(id)!) ? skills.get(id)!.cost : 0), 0))) return false
  const extra = team.talentStudy
  if (extra !== undefined && (t.path !== 'versatile' || !Array.isArray(extra) || !extra.length
    || Object.keys(extra).length !== extra.length || !Array.from(extra).every(a => attributes.includes(a)))) return false
  if ((extra?.length ?? 0) !== (t.path === 'versatile' ? Math.floor(team.growth / 6) : 0)) return false
  const awards = team.guidance
  if (awards === undefined) return true
  if (!awards || typeof awards !== 'object' || Array.isArray(awards)) return false
  const ids = Object.values(awards)
  if (!ids.length || new Set(ids).size !== ids.length) return false
  const current = effectiveAttributes(team)
  return Object.entries(awards).every(([key,id]) => {
    const i = slots.findIndex(k => k === key), skill = skills.get(id)
    if (i < 0 || !skill || !qualifies(current,skill) || !team.skills.includes(id) && !team.opportunities.includes(id)) return false
    return i < 2 ? skill.cost === i + 1 && team.growth >= (i ? 12 : 4)
      : t.path === 'versatile' && !!skill.requires[t.attribute] && team.growth >= (i-1)*24
  })
}
