import type { BattleState, GameState } from '../state'
import type { SimContext } from '../types'
import type { CrewCourse } from './crewContent'
import { crewTrainingTags } from './crewEquipment'
import { activeMasteries, recordSortie } from './crewCareer'
import { activeHabits, type CrewTalent } from './crewTraining'
import { CREW_BONUS_CAP, awardPlayerCrewExperience, crewCombatProfile, crewForShip, crewTeamBonuses } from './crew'
import { CREW_BATTLE_SKILLS, recordCrewBattleEvents, type CrewBattleEvent, type CrewBattleSkill } from './crewBattleEvents'

export { cleanCrewBattleEvents, recordCrewBattleEvents, type CrewBattleEvent } from './crewBattleEvents'

export interface CrewBattleBonus { damagePct: number; defensePct: number }
export interface CrewBattleProfile extends CrewBattleBonus {
  teamId: string
  shipId: string
  effects: Partial<Record<CrewBattleSkill, number>>
  actions?: string[]
  masteries?: string[]
  course?: CrewCourse
  directDamagePct?: number
  habits?: string[]
  supplyHeld?: true
  talent?: CrewTalent & { growth: number }
  firstDroneMs?: number
}
export interface BattleCrew {
  autoRange?: true
  source: 'station' | 'player'
  byTag: Record<string, CrewBattleProfile>
  events: CrewBattleEvent[]
  cover?: { sourceTag: string; targetTag: string; atMs: number }
  settled?: true
}

const base: Record<CrewBattleSkill, number> = {
  'surplus-routing': .5, 'crisis-cover': .2, 'layered-armor': .1, 'stable-guidance': .05, 'solution-calibration': .2,
}
export function crewEffectLimit(skill: CrewBattleSkill): number { return base[skill] * 2 }

function selectCrew(state: GameState, ids: readonly string[], source: BattleCrew['source'],
  bonuses?: Readonly<Record<string, CrewBattleBonus>>): BattleCrew | undefined {
  const crew = state.playerStation?.crew
  if (!crew && !bonuses) return
  const byTag: BattleCrew['byTag'] = {}
  ids.forEach((shipId, index) => {
    const team = crew && crewForShip(crew, shipId)
    if (source === 'player' && (!team || team.activity !== 'idle' || state.aiAssignments[shipId]
      || state.playerStation?.shipLocks[shipId])) return
    const profile = team && crewCombatProfile(team)
    const bonus = bonuses?.[shipId] ?? profile
    if (!bonus || !profile && !(bonus.damagePct || bonus.defensePct)) return
    const effects: CrewBattleProfile['effects'] = {}
    for (const skill of CREW_BATTLE_SKILLS) {
      if (!profile?.skills.includes(skill)) continue
      const factor = profile.effects[skill]?.magnitude ?? 1
      if (factor > 0) effects[skill] = Math.min(crewEffectLimit(skill), base[skill] * factor)
    }
    const direct = team && profile?.skills.some(id => id.startsWith('drone-'))
      ? crewTeamBonuses(team, true).damagePct : undefined
    const masteries = team ? activeMasteries(team).filter(id => profile?.skills.includes(id)) : []
    byTag[index === 0 ? 'player' : `ally-${index}`] = {
      ...(masteries.length ? { masteries } : {}),
      teamId: team?.id ?? '', shipId, effects,
      ...(profile?.skills.length ? { actions: [...profile.skills] } : {}),
      ...(direct !== undefined && direct < bonus.damagePct ? { directDamagePct: direct } : {}),
      ...(team?.traits.length && activeHabits(team).length ? { habits: activeHabits(team) } : {}),
      ...(team?.talent ? { talent: { ...team.talent, growth: team.growth } } : {}),
      damagePct: Math.max(0, Math.min(CREW_BONUS_CAP, bonus.damagePct)),
      defensePct: Math.max(0, Math.min(CREW_BONUS_CAP, bonus.defensePct)),
    }
  })
  if (Object.keys(byTag).length) return { source, byTag, events: [] }
}

export function playerBattleCrew(state: GameState, ordered: readonly string[], ctx?: SimContext): BattleCrew | undefined {
  if (!state.playerStation?.active || ordered[0] !== state.shipId) return
  const crew = selectCrew(state, ordered, 'player')
  if (crew && ctx) for (const profile of Object.values(crew.byTag)) {
    const team = crewForShip(state.playerStation.crew, profile.shipId)
    if (team && crewTrainingTags(state, ctx, profile.shipId).includes(team.course)) profile.course = team.course
  }
  return crew
}

export function stationBattleCrew(state: GameState, ids: readonly string[],
  bonuses: Readonly<Record<string, CrewBattleBonus>> = {}): BattleCrew | null {
  return selectCrew(state, ids, 'station', bonuses) ?? null
}

export function settlePlayerBattleCrew(state: GameState, battle: BattleState): void {
  const g = state.playerStation, crew = battle.crew
  if (!g || !crew || crew.source !== 'player' || crew.settled) return
  crew.settled = true
  const elapsed = Math.round(battle.lastTickGameMs - battle.startedAtGameMs)
  if (!(elapsed > 0)) return
  const ids: string[] = [], lost: string[] = []
  const roles = new Map<string, CrewCourse>()
  for (const [tag, profile] of Object.entries(crew.byTag)) {
    if (battle.units[tag]?.side !== 'me' || g.shipLocks[profile.shipId]) continue
    if (battle.myFleet && !battle.myFleet.some(row => row.tag === tag && row.shipId === profile.shipId)) continue
    const team = crewForShip(g.crew, profile.shipId)
    if (profile.course) roles.set(profile.teamId, profile.course)
    if (team?.id === profile.teamId && team.activity === 'idle') {
      ids.push(profile.shipId)
      if (battle.ended === 'me' && (battle.stats?.foeShots > 0 || battle.stats?.meDmg > 0 && elapsed >= 30_000))
        recordSortie(team, true, crew.events.filter(e => e.shipId === profile.shipId))
    }
    else if (!state.fleet[profile.shipId] && battle.units[tag].hp.h <= 0) lost.push(profile.teamId)
  }
  awardPlayerCrewExperience(g.crew, ids, elapsed / 60_000, lost, roles)
  recordCrewBattleEvents(g.crew, crew.events.filter(e => ids.includes(e.shipId) || lost.includes(e.teamId)))
  g.history.crewGrowthPeak = Math.max(g.history.crewGrowthPeak, ...g.crew.teams.map(team => team.growth))
}
