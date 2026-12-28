import type { BattleState } from '../state'
import type { BattleCrew } from '../playerStation/crewBattle'
import type { CrewBattleEvent, CrewBattleSkill } from '../playerStation/crewBattleEvents'
import { noteCrewAction, noteCrewMastery } from '../playerStation/crewBattleEvents'
import type { UnitSpec } from './model'
import { ceilFinalQuantity } from '../quantity'
import { healArmorHp, isAlive } from './combatMath'
import { compareSupportTie, supportHabit, type SupportSpecs } from './crewSupport'
import { splitRepairSurplus } from './crewSupportMastery'
import { applyCrewWeaponTalent } from './crewTalent'

const COVER_MS = 10_000
const GUIDANCE_MS = 15_000

export function applyCrewSpec(crew: BattleCrew | undefined, spec: UnitSpec, shipId: string, initial = false): void {
  const profile = crew?.byTag[spec.tag]
  if (!profile || profile.shipId !== shipId) return
  const { defensePct } = profile
  if (defensePct > 0) {
    for (const layer of ['s', 'a', 'h'] as const) spec.hp[layer] = ceilFinalQuantity(spec.hp[layer] * (1 + defensePct))
    if (spec.shieldArmorHp) spec.shieldArmorHp = ceilFinalQuantity(spec.shieldArmorHp * (1 + defensePct))
  }
  const talent = profile.talent
  if (profile.damagePct > 0 || talent) for (const w of spec.weapons) {
    const damagePct = w.src === 'drone' ? profile.damagePct : profile.directDamagePct ?? profile.damagePct
    const amount = talent ? applyCrewWeaponTalent(w, talent, initial) : 1
    if (w.shotDmg !== undefined) w.shotDmg = w.shotDmg * (1 + damagePct) * amount
    if (w.shotsByType) for (const type of ['kinetic', 'explosive', 'plasma'] as const) {
      if (w.shotsByType[type] !== undefined) w.shotsByType[type] = w.shotsByType[type] * (1 + damagePct) * amount
    }
  }
}

function note(b: BattleState, skillId: CrewBattleSkill, source: string, target: string, amount: number,
  now = b.lastTickGameMs): CrewBattleEvent | undefined {
  const crew = b.crew, profile = crew?.byTag[source]
  if (!crew || !profile?.teamId) return
  const targetShipId = target === source ? profile.shipId : b.myFleet?.find(e => e.tag === target)?.shipId
  if (!targetShipId) return
  const old = crew.events.find(e => e.teamId === profile.teamId && e.skillId === skillId && e.targetShipId === targetShipId)
  if (old) {
    if (skillId === 'solution-calibration') old.amount = Math.max(old.amount, amount)
    else {
      old.amount += amount
      if (skillId !== 'crisis-cover') old.count++
    }
    return old
  }
  const event = { skillId, teamId: profile.teamId, shipId: profile.shipId, targetShipId,
    atMs: Math.max(0, Math.round(now - b.startedAtGameMs)), amount, count: 1 }
  crew.events.push(event)
  return event
}

export function crewJammerNet(crew: BattleCrew | undefined, tag: string, net: number): number {
  const effect = crew?.byTag[tag]?.effects['solution-calibration']
  return effect && net > 0 ? net * (1 - effect) : net
}

export function noteCrewJamming(b: BattleState): void {
  const net = b.rangeEw?.meCut
  if (!b.crew || !net) return
  for (const [tag, profile] of Object.entries(b.crew.byTag)) {
    const cut = profile.effects['solution-calibration']
    if (cut && isAlive(b, tag)) note(b, 'solution-calibration', tag, tag, net * cut)
  }
}

export function guidedDroneDamage(b: BattleState, tag: string, dmg: number, now: number): number {
  const profile = b.crew?.byTag[tag]
  const bonus = profile?.effects['stable-guidance']
  if (!profile || !bonus || dmg <= 0) return dmg
  profile.firstDroneMs ??= now
  return now - profile.firstDroneMs >= GUIDANCE_MS ? ceilFinalQuantity(dmg * (1 + bonus)) : dmg
}

export function noteGuidedHit(b: BattleState, tag: string, extra: number, now: number): void {
  if (extra > 0) note(b, 'stable-guidance', tag, tag, extra, now)
}

export function checkCrisisCover(b: BattleState, tag: string): void {
  const crew = b.crew, rt = b.units[tag]
  if (!crew || crew.cover || !b.myFleet || !rt?.hpMax?.a || rt.hp.a > .4 * rt.hpMax.a || !isAlive(b, tag)) return
  const caster = b.myFleet.find(e => e.tag !== tag && crew.byTag[e.tag]?.effects['crisis-cover'] && isAlive(b, e.tag))
  if (!caster) return
  crew.cover = { sourceTag: caster.tag, targetTag: tag, atMs: b.lastTickGameMs }
  note(b, 'crisis-cover', caster.tag, tag, 0)
}

export interface CrewMitigation { all: number; armor: number }
export function crewMitigation(b: BattleState, tag: string): CrewMitigation | undefined {
  if (!b.crew) return
  checkCrisisCover(b, tag)
  const cover = b.crew.cover
  const all = cover?.targetTag === tag && b.lastTickGameMs < cover.atMs + COVER_MS
    ? b.crew.byTag[cover.sourceTag]?.effects['crisis-cover'] ?? 0 : 0
  const armor = b.units[tag]?.hp.a > 0 ? b.crew.byTag[tag]?.effects['layered-armor'] ?? 0 : 0
  return all || armor ? { all, armor } : undefined
}

export function noteCrewDefense(b: BattleState, tag: string, covered: number, armored: number): void {
  if (covered > 0 && b.crew?.cover) note(b, 'crisis-cover', b.crew.cover.sourceTag, tag, covered)
  if (armored > 0) note(b, 'layered-armor', tag, tag, armored)
}

function applySurplus(b: BattleState, source: string, target: string, budget: number) {
  const { hp, hpMax } = b.units[target]
  const hull = Math.min(budget, Math.max(0, hpMax!.h - hp.h))
  const armor = Math.min(budget - hull, Math.max(0, hpMax!.a - hp.a))
  hp.h += hull
  healArmorHp(hp, armor)
  if (hull + armor > 0) return note(b, 'surplus-routing', source, target, hull + armor)
}

export function routeRepairSurplus(b: BattleState, source: string, primary: string, leftover: number, specs?: SupportSpecs): void {
  const fraction = b.crew?.byTag[source]?.effects['surplus-routing']
  const budget = fraction && Math.floor(leftover * fraction)
  if (!budget || budget < 0 || !b.myFleet) return
  let target: string | undefined, lowest = 1
  let preference: string | undefined
  for (const { tag } of b.myFleet) {
    if (tag === source || tag === primary || !isAlive(b, tag)) continue
    const { hp, hpMax } = b.units[tag]
    if (!hpMax || hpMax.a + hpMax.h <= 0) continue
    const ratio = (hp.a + hp.h) / (hpMax.a + hpMax.h)
    if (ratio < lowest || ratio === lowest && target && compareSupportTie(b, source, tag, target, specs) < 0) {
      preference = ratio === lowest && target && compareSupportTie(b, source, tag, target, specs, true) === 0
        ? supportHabit(b.crew?.byTag[source]) : undefined
      lowest = ratio
      target = tag
    }
  }
  if (!target) return
  const split = splitRepairSurplus(b, source, primary, target, budget, specs)
  const first = applySurplus(b, source, target, split?.firstAmount ?? budget)
  if (split) {
    const second = applySurplus(b, source, split.second, split.secondAmount)
    if (first && second && b.crew) {
      // 普通动作按技能合并，分修只把本次首舰的实修行交给进阶计数。
      noteCrewMastery({ ...b, crew: { ...b.crew, events: [first] } }, source, 'surplus-routing', target)
    }
  }
  if (preference && first) noteCrewAction(b, source, preference, target)
}
