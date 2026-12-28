import type { BattleState, GameState } from '../state'
import type { UnitSpec, WeaponSpec } from './model'
import { cargoOfShip, countWare } from '../inventory'
import { isAlive, playerWeaponInRange } from './combatMath'
import { dronePoolKey, isFoeEngageable } from './combatDrones'
import { repairDronePlan, urgentRepair, wouldHoldLastKit } from './crewSupport'
import { noteCrewAction, noteCrewMastery } from '../playerStation/crewBattleEvents'
import { BATTLE_STEP_MS } from './constants'
import { autonomousStation } from './stationFirePlan'

export function escortRepairDrone(b: BattleState, owner: UnitSpec, foes: readonly UnitSpec[], original: UnitSpec) {
  const p = b.crew?.byTag[owner.tag]
  if (!p?.teamId || !p.actions?.includes('drone-coordination') || !p.masteries?.includes('drone-coordination')
    || !autonomousStation(b) || owner.lockOwnTargetChance || owner.lockTargetChance || owner.lockedDmgBonus
    || b.foeCharges?.[original.tag]?.on) return
  const since = b.lastTickGameMs - 2000
  for (let i = b.fx.length - 1; i >= 0; i--) {
    const repair = b.fx[i]
    if (repair.side !== 'me' || repair.src !== 'drone' || repair.tag !== owner.tag || !repair.repair
      || repair.repair.armor + repair.repair.hull <= 0 || !repair.to || b.units[repair.to]?.side !== 'me'
      || repair.atMs < since || repair.atMs > b.lastTickGameMs || !isAlive(b, repair.to)) continue
    const wi = repair.repair.droneIndex
    if (wi == null || !owner.weapons[wi]?.repairDrone || owner.weapons[wi].disabled) continue
    const pool = b.dronePools?.[dronePoolKey(owner.tag, wi)]
    if (!pool?.alive || pool.inHangar || pool.launchRequeued || pool.launched === false) continue
    const hit = b.fx.find(e => e.side === 'foe' && e.to === repair.to && e.hit && !e.pd && (e.dmg ?? 0) > 0
      && e.atMs >= since && e.atMs <= b.lastTickGameMs && isFoeEngageable(b, e.tag))
    if (hit && hit.tag !== original.tag) {
      const foe = foes.find(f => f.tag === hit.tag)
      if (foe) return { foe, targetTag: repair.to }
    }
  }
}

function availableKits(state: GameState, b: BattleState, unit: UnitSpec, kit: string): number {
  const run = state.wormhole.run
  if (b.wormhole && run && (run.supplyVersion === 1 || run.expeditionRules !== undefined))
    return run.supplies?.items[kit] ?? 0
  if (state.resupplyFromWarehouse !== false) return countWare(state, kit)
  const cargo = cargoOfShip(state, unit.shipId ?? state.shipId)
  return Object.isFrozen(cargo) ? 0 : Math.floor(cargo[kit] ?? 0)
}

function dispatchTarget(state: GameState, b: BattleState, units: readonly UnitSpec[], owner: UnitSpec, w: WeaponSpec) {
  const repair = w.repairDrone
  if (!repair) return
  const count = availableKits(state, b, owner, repair.kitId)
  if (count < 1) return
  const plan = repairDronePlan(b, units, owner, repair)
  if (plan && !wouldHoldLastKit(b, owner.tag, plan.target.rt, plan.max, count, plan.leftover)) return plan.target.spec
}

function alliedRepairReady(state: GameState, b: BattleState, units: readonly UnitSpec[], owner: UnitSpec,
  target: UnitSpec, gapMs: number): boolean {
  const rt = b.units[target.tag]
  if (rt.side !== 'me' || urgentRepair(rt, rt.hpMax ?? target.hp)) return false
  const current = units.indexOf(owner)
  return units.some((ally, index) => {
    if (ally.tag === owner.tag || ally.tag === target.tag || ally.side !== 'me' || !isAlive(b, ally.tag)) return false
    return ally.weapons.some((w, i) => {
      if (w.src !== 'drone' || !w.repairDrone || w.disabled) return false
      const key = dronePoolKey(ally.tag, i)
      const p = b.dronePools?.[key]
      if (!p?.alive || p.launchRequeued || p.inHangar) return false
      const cd = b.units[ally.tag].weapons[i] ?? 0
      if (p.launched === false) {
        const book = b.droneLaunchBy?.[ally.tag]
        if (index <= current || cd > 0 || !book || book.q.length !== 1 || book.q[0] !== key
          || b.lastTickGameMs - b.startedAtGameMs < book.nextAtMs) return false
      }
      const delay = (Math.ceil(cd / BATTLE_STEP_MS) + Number(index < current)) * BATTLE_STEP_MS
      return delay <= gapMs && dispatchTarget(state, b, units, ally, w)?.tag === target.tag
    })
  })
}

export function prepareCrewDroneLaunch(
  state: GameState, b: BattleState, units: readonly UnitSpec[], unit: UnitSpec, foes: readonly UnitSpec[], blinkHold: boolean,
): void {
  const profile = b.crew?.byTag[unit.tag]
  const book = b.droneLaunchBy?.[unit.tag]
  if (!profile?.actions?.length || !book || book.q.length < 2 || b.ended || !isAlive(b, unit.tag)
    || b.lastTickGameMs - b.startedAtGameMs < book.nextAtMs) return
  const coordination = profile.actions.includes('drone-coordination')
  const weave = profile.actions.includes('drone-weave')
  const lanes = profile.habits?.includes('drone-lanes')
  const handoff = profile.habits?.includes('handoff-zone')
  if (!coordination && !weave && (!(lanes || handoff) || !profile.actions.some(id => id === 'drone-observation'
    || id === 'drone-picket' || id === 'stable-guidance'))) return
  const pools = b.dronePools
  if (!pools) return
  const q = book.q
  const ready = (key: string): WeaponSpec | undefined => {
    const i = Number(key.slice(unit.tag.length + 1))
    const w = unit.weapons[i]
    const p = pools[key]
    if (key !== `${unit.tag}:${i}` || !p?.alive || p.launched !== false || p.launchRequeued || p.inHangar
      || w?.src !== 'drone' || w.disabled || (b.units[unit.tag]!.weapons[i] ?? 0) > 0) return
    return w
  }
  const head = ready(q[0]!)
  if (!head) return
  const canFight = !blinkHold && foes.some(f => isFoeEngageable(b, f.tag))
  const inRange = (w: WeaponSpec) => canFight && playerWeaponInRange(b.distanceM, w)
  const repairTarget = (w: WeaponSpec) => dispatchTarget(state, b, units, unit, w)
  let fighters = 0, repairs = 0
  unit.weapons.forEach((w, i) => {
    const p = pools[`${unit.tag}:${i}`]
    if (w.src !== 'drone' || w.disabled || !p?.alive || p.launched === false || p.inHangar) return
    if (w.repairDrone) repairs++
    else fighters++
  })
  const coordinate = coordination && repairs === 0
  const mastered = coordinate && canFight && !!profile.teamId && profile.masteries?.includes('drone-coordination')
  const covered = (target: UnitSpec) => alliedRepairReady(state, b, units, unit, target, book.gapMs)
  const preferRepair = !head.repairDrone && (
    coordinate || (inRange(head) && (handoff && repairs === 0 || lanes && fighters > repairs)))
  const headTarget = head.repairDrone && (mastered || lanes && repairs > fighters) ? repairTarget(head) : undefined
  const deferRepair = mastered && headTarget && covered(headTarget)
  const preferFighter = head.repairDrone ? deferRepair || lanes && repairs > fighters && !!headTarget
    : weave && !inRange(head)
  if (!preferRepair && !preferFighter) return
  let fighter = -1
  for (let i = 1; i < q.length; i++) {
    const key = q[i]!
    if (pools[key]?.launchRequeued) break
    const w = ready(key)
    if (!w) continue
    const target = preferRepair && repairTarget(w)
    if (target) {
      if (mastered && inRange(head) && (head.shotDmg ?? 0) > 0 && covered(target)) {
        noteCrewAction(b, unit.tag, 'drone-coordination')
        noteCrewMastery(b, unit.tag, 'drone-coordination')
        return
      }
      q.unshift(...q.splice(i, 1))
      noteCrewAction(b, unit.tag, coordinate ? 'drone-coordination' : handoff ? 'handoff-zone' : 'drone-lanes')
      return
    }
    if (preferFighter && fighter < 0 && !w.repairDrone && inRange(w) && (!deferRepair || (w.shotDmg ?? 0) > 0)) fighter = i
  }
  if (fighter >= 0) {
    q.unshift(...q.splice(fighter, 1))
    if (deferRepair) {
      noteCrewAction(b, unit.tag, 'drone-coordination')
      noteCrewMastery(b, unit.tag, 'drone-coordination')
    } else noteCrewAction(b, unit.tag, head.repairDrone ? 'drone-lanes' : 'drone-weave')
  }
}
