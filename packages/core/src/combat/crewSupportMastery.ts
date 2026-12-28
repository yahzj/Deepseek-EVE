import type { BattleRepairLedger, BattleRepairUnit, BattleState, BattleUnitRt } from '../state'
import { isAlive } from './combatMath'
import { compareSupportTie, freeRepairCovers, urgentRepair, type SupportSpecs } from './crewSupport'
import { autonomousStation } from './stationFirePlan'

const RECENT_HIT_MS = 2_000
const MAX_RATIO_GAP_PCT = 10

export function canWaitForRepair(b: BattleState, ship: BattleUnitRt, ledger: BattleRepairLedger, paid: BattleRepairUnit,
  missing: number, leftover: number, single: boolean, amount: number, quietMs: number): boolean {
  const crew = b.crew, profile = crew?.byTag[ship.tag], max = ship.hpMax
  if (!crew || !profile?.teamId || !max || ship.hp.h < max.h || ship.hp.a < max.a * .8 || missing > leftover
    || crew.events.length >= 192 || crew.events.some(e => e.teamId === profile.teamId && e.skillId === 'bulkhead-watch' && e.masteryCount)
    || ledger.units.some(u => u !== paid && !u.free && !u.stopped)) return false
  if (leftover * (profile.effects['surplus-routing'] ?? 0) >= 1 && b.myFleet?.some(({ tag }) => {
    const rt = b.units[tag]
    return tag !== ship.tag && isAlive(b, tag) && rt.hpMax && (rt.hp.a < rt.hpMax.a || rt.hp.h < rt.hpMax.h)
  })) return false
  if (autonomousStation(b) && b.fx.some(e => e.side === 'foe' && e.to === ship.tag && e.hit && !e.pd
    && (e.dmg ?? 0) > 0 && e.atMs > b.lastTickGameMs - RECENT_HIT_MS && e.atMs <= b.lastTickGameMs)) return false
  if (freeRepairCovers(ledger, paid, missing / 2, single, amount)) return true
  const since = b.lastTickGameMs - quietMs
  if (since < b.startedAtGameMs || b.fx.length >= 48 && b.fx[0].atMs > since) return false
  return !b.fx.some(e => e.side === 'foe' && e.to === ship.tag && e.hit && !e.pd && (e.dmg ?? 0) > 0 && e.atMs > since)
}

export function splitRepairSurplus(b: BattleState, source: string, primary: string, first: string,
  budget: number, specs?: SupportSpecs) {
  const profile = b.crew?.byTag[source]
  if (!profile?.teamId || !profile.masteries?.includes('surplus-routing') || !profile.actions?.includes('surplus-routing')
    || b.ended || !b.myFleet || !isAlive(b, source) || budget < 2) return
  const a = b.units[first]
  if (a.side !== 'me' || !a.hpMax || urgentRepair(a)) return
  const recent = new Set<string>()
  const since = Math.max(b.startedAtGameMs, b.lastTickGameMs - RECENT_HIT_MS)
  for (const e of b.fx) {
    if (e.side === 'foe' && e.to && e.hit && !e.pd && (e.dmg ?? 0) > 0
      && e.atMs >= since && e.atMs <= b.lastTickGameMs) recent.add(e.to)
  }
  const maxA = a.hpMax.a + a.hpMax.h, hpA = a.hp.a + a.hp.h
  const spare = autonomousStation(b) && budget > maxA - hpA
  if (!recent.has(first) && !spare) return
  let second: string | undefined, lowest = 1
  for (const { tag } of b.myFleet) {
    if (tag === first || tag === primary || tag === source || !isAlive(b, tag)) continue
    const rt = b.units[tag]
    if (rt.side !== 'me' || !rt.hpMax) continue
    if (urgentRepair(rt)) return
    if (!recent.has(tag) && !spare) continue
    const ratio = (rt.hp.a + rt.hp.h) / (rt.hpMax.a + rt.hpMax.h)
    if (ratio < lowest || ratio === lowest && second && compareSupportTie(b, source, tag, second, specs) < 0) {
      lowest = ratio
      second = tag
    }
  }
  if (!second) return
  const c = b.units[second]
  const maxC = c.hpMax!.a + c.hpMax!.h, hpC = c.hp.a + c.hp.h
  if (spare && (!recent.has(first) || !recent.has(second))) {
    const firstAmount = maxA - hpA
    return { firstAmount, second, secondAmount: Math.min(budget - firstAmount, maxC - hpC) }
  }
  if ((hpC * maxA - hpA * maxC) * 100 > MAX_RATIO_GAP_PCT * maxA * maxC) return
  const total = Math.min(budget, maxA - hpA + (maxC - hpC))
  const equalShare = Math.round(((hpC + total) * maxA - hpA * maxC) / (maxA + maxC))
  const firstAmount = Math.min(maxA - hpA, total, Math.max(total - (maxC - hpC), equalShare))
  if (firstAmount > 0 && firstAmount < total) return { firstAmount, second, secondAmount: total - firstAmount }
}
