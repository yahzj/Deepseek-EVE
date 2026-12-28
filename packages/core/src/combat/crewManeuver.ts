import type { BattleState } from '../state'
import type { BattleBalance } from '../types'
import { isFoeEngageable } from './combatDrones'
import { isAlive, playerWeaponInRange } from './combatMath'
import { foeGunMaxRangeOf } from './foeRange'
import type { UnitSpec, WeaponSpec } from './model'
import { steerStep, thrusterPhase, unitThrusterCycle } from './movement'
import { WEB_BREAK_DIST_M } from './player/factors'
import { noteCrewAction } from '../playerStation/crewBattleEvents'

export { prepareCrewDroneLaunch } from './crewDroneLaunch'

export function crewDroneTarget(b: BattleState, unit: UnitSpec, w: WeaponSpec, foes: readonly UnitSpec[]): UnitSpec | undefined {
  if (w.src !== 'drone' || w.repairDrone || w.disabled || !playerWeaponInRange(b.distanceM, w)
    || !b.crew?.byTag[unit.tag]?.actions?.includes('drone-observation')
    || (unit.lockTargetChance ?? 0) > 0 || (unit.lockedDmgBonus ?? 0) > 0) return
  let pick: UnitSpec | undefined
  let lowest = 1
  for (const foe of foes) {
    if (!isFoeEngageable(b, foe.tag)) continue
    const rt = b.units[foe.tag]!
    const max = rt.hpMax ?? foe.hp
    const fraction = (rt.hp.s + rt.hp.a + rt.hp.h) / Math.max(1, max.s + max.a + max.h)
    if (fraction < lowest) {
      lowest = fraction
      pick = foe
    }
  }
  return pick
}

export function crewManeuverRange(
  b: BattleState, me: UnitSpec, foes: readonly UnitSpec[], bal: BattleBalance,
  meV: number, foeV: number, foeDesire: number, dtSec: number, maxDistanceM: number,
): number {
  const plan = b.myDesireM
  const actions = b.crew?.byTag[me.tag]?.actions
  if (!actions?.length || !b.crew?.autoRange || me.tag !== 'player' || !isAlive(b, me.tag)
    || b.ended || b.wormhole?.desireRangeMul !== undefined || meV <= 0 || dtSec <= 0) return plan
  const web = b.meWebDebuffs?.[me.tag]
  const maneuver = actions.includes('exit-burn') || actions.includes('skid-turn')
  if (!maneuver && !(web && actions.includes('evasive-routing'))) return plan
  const foeStep = steerStep(b.distanceM, foeDesire, foeV, dtSec)
  const closing = Math.max(0, -foeStep)
  const canOpen = meV * dtSec > closing
  const steer = (id: string, range: number) => {
    if (steerStep(b.distanceM, plan, meV, dtSec) !== steerStep(b.distanceM, range, meV, dtSec)) noteCrewAction(b, me.tag, id)
    return range
  }
  if (web && actions.includes('evasive-routing') && isAlive(b, web.byTag) && canOpen
    && b.distanceM <= WEB_BREAK_DIST_M && maxDistanceM > WEB_BREAK_DIST_M + closing) {
    return steer('evasive-routing', Math.max(plan, Math.min(maxDistanceM, WEB_BREAK_DIST_M + 1 + closing)))
  }
  if (!maneuver) return plan
  let reach = 0
  for (const [i, w] of me.weapons.entries()) {
    if (w.disabled || w.repairDrone || (w.src === 'drone' && !b.dronePools?.[`${me.tag}:${i}`]?.alive)) continue
    reach = Math.max(reach, w.maxRangeM)
  }
  if (reach < plan || !foes.some(f => isFoeEngageable(b, f.tag))) return plan
  if (actions.includes('exit-burn') && !web && canOpen && (me.thrusterBoost ?? 0) > 0
    && thrusterPhase(b, bal, unitThrusterCycle(me, bal)).boosting) {
    let outside = plan
    for (const f of foes) {
      const gun = f.weapons[0]
      if (!gun || gun.disabled || gun.src === 'drone' || f.acidBurst || !isFoeEngageable(b, f.tag)) continue
      const range = foeGunMaxRangeOf(b, f, gun)
      if (range >= plan && range < reach) outside = Math.max(outside, range + 1)
    }
    if (outside > plan) return steer('exit-burn', Math.min(maxDistanceM, outside + closing))
  }
  if (actions.includes('skid-turn') && closing > 0 && b.distanceM >= plan
    && b.distanceM + steerStep(b.distanceM, plan, meV, dtSec) + foeStep < plan) {
    return steer('skid-turn', Math.min(maxDistanceM, plan + closing))
  }
  return plan
}
