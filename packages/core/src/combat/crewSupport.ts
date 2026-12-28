import type { BattleRepairLedger, BattleRepairUnit, BattleState, BattleUnitRt } from '../state'
import type { CrewBattleProfile } from '../playerStation/crewBattle'
import type { UnitSpec, WeaponSpec } from './model'
import { ceilFinalQuantity } from '../quantity'
import { isAlive } from './combatMath'
import { dronePoolKey } from './combatDrones'
import { crewRepairAmount } from './crewTalent'

export type SupportSpecs = readonly UnitSpec[] | ReadonlyMap<string, UnitSpec>

function specOf(specs: SupportSpecs | undefined, tag: string): UnitSpec | undefined {
  if (!specs) return
  return 'get' in specs ? specs.get(tag) : specs.find(s => s.tag === tag)
}

function hasRepairDrone(b: BattleState, spec: UnitSpec | undefined): boolean {
  return !!spec?.weapons.some((w, i) => {
    if (!w.repairDrone || w.disabled || w.repairDrone.armor + w.repairDrone.hull <= 0) return false
    const pool = b.dronePools?.[dronePoolKey(spec.tag, i)]
    return !b.dronePools || !!pool?.alive && !pool.inHangar
  })
}

export function urgentRepair(rt: BattleUnitRt, max = rt.hpMax): boolean {
  return !!max && (rt.hp.h < max.h || max.a > 0 && rt.hp.a <= max.a * .4)
}

export function supportHabit(profile?: CrewBattleProfile) {
  return profile?.habits?.find(h => h === 'protect-new' || h === 'tail-guard' || h === 'second-voice')
}

export function compareSupportTie(b: BattleState, source: string, left: string, right: string, specs?: SupportSpecs,
  needOnly = false): number {
  const habit = supportHabit(b.crew?.byTag[source])
  if (!habit) return 0
  const a = b.units[left], c = b.units[right]
  const maxA = a.hpMax ?? specOf(specs, left)?.hp, maxC = c.hpMax ?? specOf(specs, right)?.hp
  if (!maxA || !maxC) return 0
  const urgency = Number(urgentRepair(c, maxC)) - Number(urgentRepair(a, maxA))
  if (urgency) return urgency
  const sizeA = maxA.a + maxA.h, sizeC = maxC.a + maxC.h
  const injury = (a.hp.a + a.hp.h) / Math.max(1, sizeA) - (c.hp.a + c.hp.h) / Math.max(1, sizeC)
  if (injury || needOnly) return injury
  if (habit === 'protect-new') return sizeA - sizeC
  if (habit === 'tail-guard') {
    const order = b.myFleet ?? (specs && !('get' in specs) ? specs : [])
    const i = order.findIndex(row => row.tag === left), j = order.findIndex(row => row.tag === right)
    return i < 0 || j < 0 ? 0 : j - i
  }
  return Number(hasRepairDrone(b, specOf(specs, right))) - Number(hasRepairDrone(b, specOf(specs, left)))
}

function repairOutput(unit: BattleRepairUnit, amount: number): number {
  return amount === 1 ? unit.armorPerPulse + unit.hullPerPulse
    : ceilFinalQuantity(unit.armorPerPulse * amount) + ceilFinalQuantity(unit.hullPerPulse * amount)
}

export function freeRepairCovers(ledger: BattleRepairLedger, paid: BattleRepairUnit, missing: number,
  single: boolean, amount: number): boolean {
  const index = ledger.units.indexOf(paid)
  if (index < 0 || single && paid.nextPulseAtMs === undefined) return false
  for (let i = index + 1; i < ledger.units.length; i++) {
    const unit = ledger.units[i]
    if (!unit.free || unit.stopped || unit.nextPulseAtMs !== paid.nextPulseAtMs) continue
    missing -= repairOutput(unit, amount)
    if (missing <= 0) return true
  }
  return false
}

export function nextPaidRepairCovers(ledger: BattleRepairLedger, paid: BattleRepairUnit, missing: number,
  single: boolean, amount: number): boolean {
  const index = ledger.units.indexOf(paid)
  if (index < 0 || single && paid.nextPulseAtMs === undefined) return false
  const next = ledger.units[index + 1]
  return !!next && !next.free && !next.stopped && next.kitId === paid.kitId
    && next.nextPulseAtMs === paid.nextPulseAtMs && repairOutput(next, amount) >= missing
}

export function repairAllocation(armorBudget: number, hullBudget: number, missingA: number, missingH: number,
  mode: 'separate' | 'convert' | 'hull-first') {
  if (mode === 'hull-first') {
    const hull = Math.min(missingH, armorBudget + hullBudget)
    return { armor: Math.min(missingA, armorBudget + hullBudget - hull), hull }
  }
  let armor = Math.min(armorBudget, missingA), hull = Math.min(hullBudget, missingH)
  if (mode === 'convert') {
    hull += Math.min(armorBudget - armor, missingH - hull)
    armor += Math.min(Math.max(0, hullBudget - hull), missingA - armor)
  }
  return { armor, hull }
}

export function repairDronePlan(b: BattleState, myUnits: readonly UnitSpec[], owner: UnitSpec,
  repair: NonNullable<WeaponSpec['repairDrone']>) {
  if (b.ended || !isAlive(b, owner.tag) || repair.armor + repair.hull <= 0) return
  const profile = b.crew?.byTag[owner.tag]
  const relay = profile?.actions?.includes('watch-relay')
  const habit = supportHabit(profile)
  let preference: string | undefined
  let target: { spec: UnitSpec; rt: BattleUnitRt } | undefined
  let best = Number.POSITIVE_INFINITY
  for (const spec of myUnits) {
    if (spec.tag === owner.tag || !isAlive(b, spec.tag)) continue
    const rt = b.units[spec.tag]
    const max = rt.hpMax ?? spec.hp
    if (rt.hp.a >= max.a && rt.hp.h >= max.h) continue
    const ratio = (rt.hp.a + rt.hp.h) / Math.max(1, max.a + max.h)
    if (!relay && habit && !(repair.armor > 0 && rt.hp.a < max.a || repair.hull > 0 && rt.hp.h < max.h)) continue
    if (ratio < best || ratio === best && target && compareSupportTie(b, owner.tag, spec.tag, target.spec.tag, myUnits) < 0) {
      preference = ratio === best && target && compareSupportTie(b, owner.tag, spec.tag, target.spec.tag, myUnits, true) === 0
        ? habit : undefined
      best = ratio
      target = { spec, rt }
    }
  }
  if (!target) return
  const max = target.rt.hpMax ?? target.spec.hp
  const amp = target.spec.repairCapacityMul ?? { a: 1, h: 1 }
  const amount = crewRepairAmount(b, owner.tag)
  const armorBudget = ceilFinalQuantity(repair.armor * amp.a * amount)
  const hullBudget = ceilFinalQuantity(repair.hull * amp.h * amount)
  const { armor, hull } = repairAllocation(armorBudget, hullBudget, Math.max(0, max.a - target.rt.hp.a),
    Math.max(0, max.h - target.rt.hp.h), relay ? 'convert' : 'separate')
  if (armor + hull <= 0) return
  return { target, max, armor, hull, leftover: armorBudget + hullBudget - armor - hull, preference,
    converted: relay && (armor > armorBudget || hull > hullBudget) }
}

export function wouldHoldLastKit(b: BattleState, source: string, target: BattleUnitRt, max: NonNullable<BattleUnitRt['hpMax']>,
  available: number, leftover: number): boolean {
  const profile = b.crew?.byTag[source]
  if (available !== 1 || !profile?.actions?.includes('supply-check') || profile.supplyHeld
    || target.hp.h < max.h || target.hp.a < max.a * .9) return false
  return !urgentSurplus(b, profile, source, target.tag, leftover)
}

export function holdLastKit(b: BattleState, source: string, target: BattleUnitRt, max: NonNullable<BattleUnitRt['hpMax']>,
  available: number, leftover: number): boolean {
  const profile = b.crew?.byTag[source]
  if (!profile || !wouldHoldLastKit(b, source, target, max, available, leftover)) return false
  profile.supplyHeld = true
  return true
}

export function urgentSurplus(b: BattleState, profile: CrewBattleProfile, source: string, primary: string, leftover: number): boolean {
  return leftover * (profile.effects['surplus-routing'] ?? 0) >= 1 && !!b.myFleet?.some(({ tag }) =>
    tag !== primary && tag !== source && isAlive(b, tag) && urgentRepair(b.units[tag]))
}
