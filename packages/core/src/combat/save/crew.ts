import type { BattleState } from '../../state'
import { asRaw, cleanPosNum } from '../../persistence/raw'
import { CREW_BONUS_CAP } from '../../playerStation/crew'
import { CREW_COURSES, CREW_SKILLS, type CrewCourse } from '../../playerStation/crewContent'
import { CREW_MASTERY_IDS } from '../../playerStation/crewCareer'
import { isHabit, validCrewTalent } from '../../playerStation/crewTraining'
import { crewEffectLimit, type BattleCrew, type CrewBattleProfile } from '../../playerStation/crewBattle'
import { CREW_BATTLE_SKILLS, cleanCrewBattleEvents } from '../../playerStation/crewBattleEvents'
import { COMBAT_MAX_SHIPS } from '../command/rules'

export function cleanBattleCrew(raw: unknown, b: BattleState): BattleCrew | undefined {
  const data = asRaw(raw)
  if (data.source !== 'player' && data.source !== 'station') return
  const byTag: BattleCrew['byTag'] = {}
  const teams = new Set<string>(), ships = new Set<string>()
  const validTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
    && v >= b.startedAtGameMs && v <= b.lastTickGameMs
  for (const [tag, value] of Object.entries(asRaw(data.byTag))) {
    if (b.units[tag]?.side !== 'me' || !/^(player|ally-[1-9]\d*)$/.test(tag) || ships.size >= COMBAT_MAX_SHIPS) return
    const p = asRaw(value), teamId = p.teamId, shipId = p.shipId
    if (typeof shipId !== 'string' || !shipId || ships.has(shipId)
      || typeof teamId !== 'string' || !/^crew-[1-9]\d*$/.test(teamId) || teams.has(teamId)) return
    if (b.myFleet ? !b.myFleet.some(row => row.tag === tag && row.shipId === shipId) : tag !== 'player') return
    const damagePct = cleanPosNum(p.damagePct), defensePct = cleanPosNum(p.defensePct)
    if (damagePct === undefined || defensePct === undefined || Math.max(damagePct, defensePct) > CREW_BONUS_CAP) return
    const directDamagePct = cleanPosNum(p.directDamagePct)
    if (p.directDamagePct !== undefined && (directDamagePct === undefined || directDamagePct > damagePct)) return
    const effects: CrewBattleProfile['effects'] = {}
    for (const id of CREW_BATTLE_SKILLS) {
      const amount = cleanPosNum(asRaw(p.effects)[id])
      if (amount && amount <= crewEffectLimit(id)) effects[id] = amount
    }
    const actions = p.actions, habits = p.habits, talent = asRaw(p.talent)
    if (actions !== undefined && (!Array.isArray(actions) || actions.length > CREW_SKILLS.length ||
      new Set(actions).size !== actions.length || !Array.from(actions).every(id => CREW_SKILLS.some(s => s.id === id)))) return
    if (habits !== undefined && (!Array.isArray(habits) || habits.length > 2 ||
      new Set(habits).size !== habits.length || !Array.from(habits).every(isHabit))) return
    const masteries = p.masteries
    if (masteries !== undefined && (!Array.isArray(masteries) || masteries.length > 3 || !actions
      || new Set(masteries).size !== masteries.length
      || !Array.from(masteries).every(id => CREW_MASTERY_IDS.includes(id) && actions.includes(id)))) return
    if (p.course !== undefined && (typeof p.course !== 'string' || !Object.hasOwn(CREW_COURSES, p.course))) return
    const growth = talent.growth
    if (p.talent !== undefined && (!validCrewTalent(talent) || typeof growth !== 'number' ||
      !Number.isInteger(growth) || growth < 0 || growth > 72)) return
    teams.add(teamId)
    ships.add(shipId)
    byTag[tag] = { teamId, shipId, effects, damagePct, defensePct,
      ...(masteries ? { masteries: [...masteries] } : {}),
      ...(p.course ? { course: p.course as CrewCourse } : {}),
      ...(directDamagePct !== undefined ? { directDamagePct } : {}),
      ...(p.supplyHeld === true && actions?.includes('supply-check') ? { supplyHeld: true } : {}),
      ...(actions ? { actions: [...actions] } : {}), ...(habits ? { habits: [...habits] } : {}),
      ...(validCrewTalent(talent) ? { talent: { attribute: talent.attribute, path: talent.path, quality: talent.quality, growth: growth as number } } : {}),
      ...(effects['stable-guidance'] && validTime(p.firstDroneMs) ? { firstDroneMs: p.firstDroneMs } : {}) }
  }
  if (!ships.size) return
  const events = cleanCrewBattleEvents(data.events).filter(e =>
    e.atMs <= b.lastTickGameMs - b.startedAtGameMs
    && Object.values(byTag).some(p => p.teamId === e.teamId && p.shipId === e.shipId &&
      (!e.masteryCount || p.masteries?.includes(e.skillId)) &&
      (Object.hasOwn(p.effects, e.skillId) || p.actions?.includes(e.skillId) || p.habits?.includes(e.skillId)))
    && (e.shipId === e.targetShipId || b.myFleet?.some(row => row.shipId === e.targetShipId)))
  const crew: BattleCrew = { source: data.source, byTag, events }
  if (data.autoRange === true) crew.autoRange = true
  if (data.settled === true) crew.settled = true
  if (data.cover !== undefined) {
    const { sourceTag, targetTag, atMs } = asRaw(data.cover)
    if (typeof sourceTag !== 'string' || typeof targetTag !== 'string' || sourceTag === targetTag
      || !byTag[sourceTag]?.effects?.['crisis-cover'] || b.units[targetTag]?.side !== 'me' || !validTime(atMs)) return
    crew.cover = { sourceTag, targetTag, atMs }
  }
  return crew
}
