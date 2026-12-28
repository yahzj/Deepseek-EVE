import type { CrewTeam } from './crew'
import { CREW_SKILLS, CREW_TRAITS, type CrewAttribute } from './crewContent'
import { effectiveAttributes, skillPayment } from './crewTraining'

export const CREW_BONUS_CAP = 0.15
const attributeKeys: CrewAttribute[] = ['fireControl', 'piloting', 'engineering', 'command']
const skills = new Map(CREW_SKILLS.map(skill => [skill.id, skill]))
const traits = new Map(CREW_TRAITS.map(trait => [trait.id, trait]))
const skillById = (id: string) => skills.get(id)
const traitById = (id: string) => traits.get(id)

export function spendCrewPoints(team: CrewTeam, id: string) {
  const cost = skillPayment(team, id, pointCost(team, id))
  if (cost.specialty) team.specialtySpent = (team.specialtySpent ?? 0) + cost.specialty
  team.spentPoints += cost.general
  team.skills.push(id)
}

export function pointCost(team: CrewTeam, id: string): number {
  const discount = team.traits.reduce((sum, trait) => {
    const def = traitById(trait)
    return sum + (def && (!def.discountFor || def.discountFor === skillById(id)?.category) ? def.learningDiscount : 0)
  }, 0)
  return Math.max(1, skillById(id)!.cost - discount)
}
export function learnBlock(team: CrewTeam, id: string, machine = false): 'skill' | 'opportunity' | 'attributes' | 'points' | undefined {
  const skill = skillById(id)
  if (!skill || team.skills.includes(id)) return 'skill'
  if (!machine && !team.opportunities.includes(id)) return 'opportunity'
  const attrs = effectiveAttributes(team)
  if (attributeKeys.some(key => attrs[key] < (skill.requires[key] ?? 0))) return 'attributes'
  if (team.earnedPoints - team.spentPoints < skillPayment(team, id, pointCost(team,id)).general) return 'points'
  return undefined
}
export function modifiers(team: CrewTeam, id: string) {
  const skill = skillById(id)!
  let strength = 0, probability = 0, cooldown = 0
  for (const key of team.traits) {
    const trait = traitById(key)
    if (!trait) continue
    if (trait.requires && effectiveAttributes(team)[trait.requires] < 6) continue
    strength += trait.effectMods[skill.category] ?? 0
    if (skill.chance) probability += trait.chanceMods?.[skill.category] ?? 0
    if (skill.cooldownMs) cooldown += trait.cooldownMods?.[skill.category] ?? 0
  }
  const absolute = Math.abs(strength)
  const magnitude = team.talent && absolute > .20
    ? 1 + Math.sign(strength) * (.40 - .04 / absolute) : 1 + Math.max(-1, Math.min(1, strength))
  return { magnitude,
    probability: skill.chance ? Math.max(0, Math.min(1, skill.chance + probability)) / skill.chance : 1,
    cooldown: skill.cooldownMs ? Math.max(0.5, Math.min(1.5, 1 + cooldown)) : 1 }
}
export function crewTeamBonuses(team: CrewTeam, withoutDrones = false): { damagePct: number; defensePct: number } {
  if (team.archived) return { damagePct: 0, defensePct: 0 }
  const attrs = effectiveAttributes(team)
  const attack = (attrs.fireControl * 2 + attrs.command) * 0.00025
  const defense = (attrs.piloting + attrs.engineering * 2) * 0.00025
  let damagePct = 0, defensePct = 0
  for (const id of team.skills) {
    const skill = skillById(id)
    if (!skill || skill.trigger || (withoutDrones && skill.category === 'drones')) continue
    const factor = modifiers(team, id).magnitude
    const focus = skill.focus ? Math.min(1, attrs[skill.focus] / 16) : 1
    const active = !skill.duty || skill.duty === team.activity
    if (active) { damagePct += skill.damagePct * factor * focus; defensePct += skill.defensePct * factor * focus }
  }
  // 只折算常驻技能合计，属性、战术动作和有代价的天赋不消耗这段预算。
  const total = (base: number, skills: number) => Math.max(0, Math.min(CREW_BONUS_CAP,
    base + (team.talent && skills > .05 ? .05 + (skills - .05) * .35 : skills)))
  return { damagePct: total(attack, damagePct), defensePct: total(defense, defensePct) }
}
export function crewCombatProfile(team: CrewTeam) {
  const active = !team.archived && (team.activity === 'idle' || team.activity === 'guard' || team.activity === 'mission')
  const skills = active ? [...new Set(team.skills)].filter(id => {
    const skill = skillById(id)
    return skill && (!skill.duty || skill.duty === team.activity)
  }) : []
  const effects: Record<string, ReturnType<typeof modifiers>> = {}
  for (const id of skills) effects[id] = modifiers(team, id)
  return { ...(active ? crewTeamBonuses(team) : { damagePct: 0, defensePct: 0 }), skills, effects }
}
