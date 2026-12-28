import type { StationCrew } from './crew'
import type { BattleState } from '../state'
import { CREW_SKILLS, CREW_TRAITS } from './crewContent'
import { isHabit } from './crewTraining'
import { CREW_MASTERY_IDS } from './crewCareer'

export const CREW_BATTLE_SKILLS = ['surplus-routing', 'crisis-cover', 'layered-armor', 'stable-guidance', 'solution-calibration'] as const
export type CrewBattleSkill = typeof CREW_BATTLE_SKILLS[number]
const actions = new Map([...CREW_SKILLS.filter(s => !s.trigger), ...CREW_TRAITS.filter(t => isHabit(t.id))]
  .map(row => [row.id, row]))
export interface CrewBattleEvent {
  skillId: string
  teamId: string
  shipId: string
  targetShipId: string
  atMs: number
  amount: number
  count: number
  masteryCount?: number
}

export function crewBattleEventText(event: CrewBattleEvent, text: (id: string, params: Record<string, string | number>) => string,
  shipName: (id: string) => string = id => id): string {
  const p1 = Math.round(event.atMs / 100) / 10, p2 = shipName(event.shipId)
  const amount = Math.round(event.amount * 100) / 100
  switch (event.skillId) {
    case 'surplus-routing': return text('ui.playerStationGame.battle.surplus', { p1, p2, p3: shipName(event.targetShipId), p4: amount, p5: event.count })
    case 'crisis-cover': return text('ui.playerStationGame.battle.cover', { p1, p2, p3: shipName(event.targetShipId), p4: amount })
    case 'layered-armor': return text('ui.playerStationGame.battle.armor', { p1, p2, p3: amount, p4: event.count })
    case 'stable-guidance': return text('ui.playerStationGame.battle.guidance', { p1, p2, p3: amount, p4: event.count })
    case 'solution-calibration': return text('ui.playerStationGame.battle.calibration', { p1, p2, p3: Math.round(event.amount * 10000) / 100 })
    default: {
      const action = actions.get(event.skillId)
      if (!action) return ''
      const detail = isHabit(action.id) ? 'ui.playerStationGame.crew.habit.' + action.id : action.descId
      return text('ui.playerStationGame.battle.action', { p1, p2, p3: text(action.nameId, {}), p4: event.count, p5: text(detail, {}) })
    }
  }
}

/** 只在改变决定后记账。同一技能当场只占一行，记录首次时刻和累计次数。 */
export function noteCrewAction(b: BattleState, sourceTag: string, id: string, targetTag = sourceTag): void {
  const crew = b.crew, p = crew?.byTag[sourceTag]
  if (!crew || !p?.teamId || !actions.has(id) || !(p.actions?.includes(id) || p.habits?.includes(id))) return
  const previous = crew.events.find(e => e.teamId === p.teamId && e.skillId === id)
  if (previous) { previous.count++; return }
  if (crew.events.length >= 192) return
  const targetShipId = b.myFleet?.find(m => m.tag === targetTag)?.shipId ?? p.shipId
  crew.events.push({ skillId: id, teamId: p.teamId, shipId: p.shipId, targetShipId,
    atMs: Math.max(0, Math.round(b.lastTickGameMs - b.startedAtGameMs)), amount: 0, count: 1 })
}

export function noteCrewMastery(b: BattleState, sourceTag: string, skillId: string, targetTag = sourceTag): void {
  const crew = b.crew, p = crew?.byTag[sourceTag]
  if (!crew || !p?.teamId || !p.masteries?.includes(skillId) || !p.actions?.includes(skillId)) return
  const find = () => crew.events.find(e => e.teamId === p.teamId && e.skillId === skillId)
  if (!find()) noteCrewAction(b, sourceTag, skillId, targetTag)
  const entry = find()
  if (entry) {
    entry.masteryCount = (entry.masteryCount ?? 0) + 1
    entry.count = Math.max(entry.count, entry.masteryCount)
  }
}

export function cleanCrewBattleEvents(raw: unknown): CrewBattleEvent[] {
  if (!Array.isArray(raw)) return []
  const result: CrewBattleEvent[] = []
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object') continue
    const { skillId, teamId, shipId, targetShipId, atMs, amount, count, masteryCount } = entry
    if (masteryCount !== undefined && (!CREW_MASTERY_IDS.includes(skillId)
      || !Number.isSafeInteger(masteryCount) || masteryCount < 1 || masteryCount > count)) continue
    if ((!CREW_BATTLE_SKILLS.includes(skillId) && !actions.has(skillId)) || typeof teamId !== 'string' || !/^crew-[1-9]\d*$/.test(teamId)
      || ![shipId, targetShipId].every(id => typeof id === 'string' && id.length > 0 && id.length <= 256)
      || !Number.isSafeInteger(atMs) || atMs < 0 || !Number.isFinite(amount) || amount < 0
      || !Number.isSafeInteger(count) || count < 1) continue
    result.push({ skillId, teamId, shipId, targetShipId, atMs, amount, count, ...(masteryCount ? { masteryCount } : {}) })
    if (result.length >= 192) break
  }
  return result
}

export function recordCrewBattleEvents(crew: StationCrew, events: readonly CrewBattleEvent[]): void {
  if (!events.length) return
  for (const team of crew.teams) {
    const rows = events.filter(event => event.teamId === team.id)
    if (!rows.length) continue
    const first = new Map<string, CrewBattleEvent>(), recent: CrewBattleEvent[] = []
    for (const event of [...team.battleEvents ?? [], ...rows]) {
      if (first.has(event.skillId)) recent.push(event)
      else first.set(event.skillId, event)
    }
    team.battleEvents = [...first.values(), ...recent.slice(-12)].map(row => ({ ...row }))
  }
}
