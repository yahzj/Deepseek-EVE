import type { CrewTeam } from './crew'
import type { CrewTalent } from './crewTraining'
import { advanceWork, validRemainder, workRemaining, type TimedStationWork } from './adjacency'

export const CREW_SELECTION_MS = 30 * 60_000
const QUALIFIED_MS = 1_800_000
export const CREW_SELECTION_CHANCES = [.25, .5, .75] as const
export const CREW_TALENT_ATTRIBUTES = ['fireControl', 'piloting', 'engineering', 'command'] as const
const qualityAtLeast = [100, 50, 20, 5] as const
const MAX_ROUNDS = 0xffffffff
export type SelectionSupport = 0 | 1 | 2
export interface SelectionRound {
  target: CrewTalent
  support: SelectionSupport
}
export interface SelectionCandidate {
  talent: CrewTalent
  round: number
  slot: 0 | 1 | 2
  source?: SelectionRound
}
export interface CrewSelection extends TimedStationWork {
  target: CrewTalent
  rounds: number
  stopped: boolean
  current?: SelectionRound
  last?: SelectionRound
  best: SelectionCandidate[]
}
export interface CrewSelectionResult {
  rounds: number
  target: CrewTalent
  chosen: SelectionCandidate
  manual: boolean
}
export interface CrewSelectionView {
  target: CrewTalent
  rounds: number
  stopped: boolean
  current?: SelectionRound
  best: CrewTalent[]
  progressMs: number
  support?: SelectionSupport
  durationMs: number
  remainingMs: number | null
  chance: number
  expectedMs: number
}

function direction(t: CrewTalent) {
  return CREW_TALENT_ATTRIBUTES.indexOf(t.attribute) * 2 + Number(t.path === 'versatile')
}

function matches(t: CrewTalent, target: CrewTalent) {
  return direction(t) === direction(target) && t.quality >= target.quality
}

export function validCrewTalent(value: unknown): value is CrewTalent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const t = value as CrewTalent
  return CREW_TALENT_ATTRIBUTES.includes(t.attribute) && (t.path === 'specialist' || t.path === 'versatile')
    && Number.isInteger(t.quality) && t.quality >= 0 && t.quality < qualityAtLeast.length
}

// 手动考核沿用原种子与取数顺序。自动选拔单独按编制和轮次取数，不消耗成长事件随机数。
export function crewTalentOptions(id: string, round = 0, source?: SelectionRound): [CrewTalent, CrewTalent] {
  const salt = source ? 0x4c39b671 : 0xb67a4b53
  let n = (Number(id.slice(5)) ^ salt ^ Math.imul(round, 0x6c8e9cf5)) >>> 0
  const roll = (size: number) => {
    n = (n + 0x9e3779b9) >>> 0
    let z = Math.imul(n ^ n >>> 16, 0x21f0aaad)
    z = Math.imul(z ^ z >>> 15, 0x735a2d97)
    return Math.floor(((z ^ z >>> 15) >>> 0) / 4294967296 * size)
  }
  const candidate = (i: number): CrewTalent => {
    const p = roll(100)
    return { attribute: CREW_TALENT_ATTRIBUTES[i >> 1], path: i % 2 ? 'versatile' : 'specialist',
      quality: p < 100 - qualityAtLeast[1] ? 0 : p < 100 - qualityAtLeast[2] ? 1 : p < 100 - qualityAtLeast[3] ? 2 : 3 }
  }
  const skip = (i: number, except: number) => i >= except ? i + 1 : i
  if (!source?.support) {
    const first = roll(8), next = roll(7)
    return [candidate(first), candidate(skip(next, first))]
  }
  const target = direction(source.target)
  const hit = roll(100) < CREW_SELECTION_CHANCES[source.support] * 100
  const other = roll(7)
  if (!hit) return [candidate(skip(other, target)), candidate(skip(skip(roll(6), other), target))]
  const second = skip(other, target)
  return roll(2) ? [candidate(second), candidate(target)] : [candidate(target), candidate(second)]
}

export function teamTalentOptions(team: CrewTeam): CrewTalent[] {
  const d = team.talentDraw
  return d ? [crewTalentOptions(team.id, d.keptRound)[d.keptSlot], ...crewTalentOptions(team.id, d.round)]
    : crewTalentOptions(team.id)
}

function keep(s: CrewSelection, c: SelectionCandidate) {
  const index = s.best.findIndex(old => direction(old.talent) === direction(c.talent))
  if (index < 0) s.best.push(c)
  else if (s.best[index].talent.quality < c.talent.quality) s.best[index] = c
}

function finish(team: CrewTeam, s: CrewSelection, chosen: SelectionCandidate, target: CrewTalent, manual: boolean) {
  team.talent = { ...chosen.talent }
  team.selectionResult = { rounds: s.rounds, target: { ...target }, chosen: structuredClone(chosen), manual }
  delete team.selection
}

function checkBest(team: CrewTeam, target: CrewTalent) {
  const s = team.selection!
  const found = s.best.find(c => matches(c.talent, target))
  if (!found) return false
  finish(team, s, found, target, false)
  return true
}

function settleRound(team: CrewTeam, s: CrewSelection, round: SelectionRound) {
  const pair = crewTalentOptions(team.id, ++s.rounds, round)
  for (const slot of [0, 1] as const) keep(s, { talent: pair[slot], round: s.rounds, slot, source: round })
  s.last = round
  s.progressMs = 0
  delete s.remainder
  delete s.current
  if (!checkBest(team, round.target)) checkBest(team, s.target)
}

function blankTeam(team: CrewTeam) {
  return team.talent === undefined && team.selectionResult === undefined && !team.archived && !team.growth && !team.progressMs
    && !team.planned && team.qualificationRemainder === undefined
    && (team.qualificationMs === QUALIFIED_MS || team.qualificationMs === 0 && !team.talentDraw)
}

export function canBeginSelection(team: CrewTeam): boolean {
  return blankTeam(team) && !!team.shipId && (team.activity === 'idle' || team.activity === 'qualifying')
}

export function beginSelection(team: CrewTeam, target: CrewTalent): boolean {
  if (!validTarget(target) || !canBeginSelection(team)) return false
  if (!team.selection) {
    const s: CrewSelection = { target: { ...target }, rounds: 0, stopped: false, best: [], progressMs: 0 }
    if (team.qualificationMs > 0) teamTalentOptions(team).forEach((talent, slot) =>
      keep(s, { talent, round: 0, slot: slot as 0 | 1 | 2 }))
    team.selection = s
  }
  const selection = team.selection
  selection.target = { ...target }
  selection.stopped = false
  if (!selection.current) checkBest(team, selection.target)
  return true
}

export function stopSelection(team: CrewTeam): boolean {
  if (!team.selection || team.selection.stopped) return false
  team.selection.stopped = true
  return true
}

export function acceptSelection(team: CrewTeam, choice: number): boolean {
  const s = team.selection
  if (!s || !Number.isSafeInteger(choice) || !s.best[choice]) return false
  finish(team, s, s.best[choice], s.target, true)
  return true
}

function validSupport(value: unknown): value is SelectionSupport {
  return value === 0 || value === 1 || value === 2
}

function canAdvance(s: CrewSelection, support: SelectionSupport | undefined, factor: number): support is SelectionSupport {
  return validSupport(support) && support >= (s.current?.support ?? 0) && s.rounds < MAX_ROUNDS
    && Number.isFinite(factor) && factor >= .6 && factor <= 1
}

export function selectionRemainingMs(team: CrewTeam, support: SelectionSupport | undefined, factor = 1): number {
  const s = team.selection
  if (!s || s.stopped || !team.shipId || !canAdvance(s, support, factor)) return Infinity
  return workRemaining(s, CREW_SELECTION_MS, factor)
}

export function advanceSelection(team: CrewTeam, elapsedMs: number, support: SelectionSupport | undefined, factor = 1): number {
  if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0) throw new Error('Invalid selection elapsed time')
  let left = elapsedMs
  while (team.shipId && team.selection && !team.selection.stopped && left > 0) {
    const s = team.selection
    if (!canAdvance(s, support, factor)) break
    s.current ??= { target: { ...s.target }, support }
    const step = Math.min(left, workRemaining(s, CREW_SELECTION_MS, factor))
    advanceWork(s, step, factor)
    left -= step
    if (s.progressMs >= CREW_SELECTION_MS) settleRound(team, s, s.current)
  }
  return elapsedMs - left
}

export function selectionView(team: CrewTeam, support?: SelectionSupport, factor = 1): CrewSelectionView | undefined {
  const s = team.selection
  if (!s) return
  const round = s.current ?? { target: s.target, support: support ?? 0 }
  const chance = CREW_SELECTION_CHANCES[round.support] * qualityAtLeast[round.target.quality] / 100
  const durationMs = workRemaining({ progressMs: 0 }, CREW_SELECTION_MS, factor >= .6 && factor <= 1 ? factor : 1)
  const remaining = selectionRemainingMs(team, support, factor)
  return { target: { ...s.target }, rounds: s.rounds, stopped: s.stopped,
    ...(s.current ? { current: structuredClone(s.current) } : {}), best: s.best.map(c => ({ ...c.talent })),
    progressMs: s.progressMs, support, durationMs, remainingMs: Number.isFinite(remaining) ? remaining : null,
    chance, expectedMs: Math.round(durationMs / chance) }
}

function record(value: unknown, keys: readonly string[]) {
  return !!value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype
    && Object.keys(value).every(k => keys.includes(k))
}

function validTarget(t: unknown): t is CrewTalent {
  return record(t, ['attribute', 'path', 'quality']) && validCrewTalent(t)
}

function validRound(round: SelectionRound) {
  return record(round, ['target', 'support']) && validSupport(round.support) && validTarget(round.target)
}

function sameTalent(t: CrewTalent, other: CrewTalent) {
  return direction(t) === direction(other) && t.quality === other.quality
}

function validCount(n: number) {
  return Number.isSafeInteger(n) && n >= 0 && n <= MAX_ROUNDS
}

function validCandidate(team: CrewTeam, c: SelectionCandidate, rounds: number) {
  if (!record(c, ['talent', 'round', 'slot', 'source']) || !validTarget(c.talent)
    || !validCount(c.round) || c.round > rounds || !Number.isInteger(c.slot) || c.slot < 0) return false
  if (c.round === 0) {
    const original = teamTalentOptions(team)[c.slot]
    return c.source === undefined && !!original && sameTalent(original, c.talent)
  }
  if (!c.source || !validRound(c.source) || c.slot !== 0 && c.slot !== 1) return false
  return sameTalent(crewTalentOptions(team.id, c.round, c.source)[c.slot], c.talent)
}

export function validSelection(team: CrewTeam): boolean {
  const s = team.selection, result = team.selectionResult
  if (result !== undefined) {
    return s === undefined && record(result, ['rounds', 'target', 'chosen', 'manual'])
      && validCount(result.rounds) && validTarget(result.target) && typeof result.manual === 'boolean'
      && validCandidate(team, result.chosen, result.rounds) && validTarget(team.talent)
      && sameTalent(team.talent, result.chosen.talent) && (result.manual || matches(team.talent, result.target))
  }
  if (s === undefined) return true
  if (!record(s, ['target', 'rounds', 'stopped', 'progressMs', 'remainder', 'current', 'last', 'best'])
    || !blankTeam(team) || team.seat !== undefined || team.paused || team.activity !== 'qualifying'
    || !validTarget(s.target) || typeof s.stopped !== 'boolean' || !validCount(s.rounds)
    || !Number.isSafeInteger(s.progressMs) || s.progressMs < 0 || s.progressMs >= CREW_SELECTION_MS
    || !validRemainder(s.remainder) || (s.progressMs === 0 && s.remainder !== undefined)
    || (s.progressMs > 0 ? !validRound(s.current!) : s.current !== undefined)
    || (s.rounds > 0 ? !validRound(s.last!) : s.last !== undefined)
    || !Array.isArray(s.best) || s.best.length > 8 || Object.keys(s.best).length !== s.best.length) return false

  // 只回放保留项的来源和最后一轮；校验开销不随离线轮数增长。
  const sources = new Map<number, SelectionRound>()
  if (s.last) sources.set(s.rounds, s.last)
  const best = new Map<number, SelectionCandidate>()
  for (const c of s.best) {
    if (!validCandidate(team, c, s.rounds) || best.has(direction(c.talent))
      || matches(c.talent, s.current?.target ?? s.target) || !c.round && !team.qualificationMs) return false
    best.set(direction(c.talent), c)
    if (!c.source) continue
    const old = sources.get(c.round)
    if (old && (old.support !== c.source.support || !sameTalent(old.target, c.source.target))) return false
    sources.set(c.round, c.source)
  }
  const retained = (t: CrewTalent, round: number) => {
    const c = best.get(direction(t))
    return c && (c.talent.quality > t.quality || c.talent.quality === t.quality && c.round <= round)
  }
  if (team.qualificationMs && !teamTalentOptions(team).every(t => retained(t, 0))) return false
  for (const [round, source] of sources) {
    if (!crewTalentOptions(team.id, round, source).every(t => retained(t, round) && !matches(t, source.target))) return false
  }
  return true
}
