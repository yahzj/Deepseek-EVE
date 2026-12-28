import type { CrewBattleProfile } from '../playerStation/crewBattle'
import { talentBonus } from '../playerStation/crewTraining'
import type { BattleState } from '../state'
import type { BattleBalance } from '../types'
import type { UnitSpec, WeaponSpec } from './model'
import { battleSpeedBonusOf } from './alienEquipment'
import { BATTLE_STEP_MS } from './constants'
import { thrusterPhase, unitSpeedMulOf, unitThrusterCycle } from './movement'

type Talent = CrewBattleProfile['talent']

function sustainedBonus(talent: NonNullable<Talent>): number {
  return talentBonus(talent, Math.max(0, talent.growth))
}

export function crewTalentFactors(talent: Talent): { amount: number; period: number } {
  if (!talent) return { amount: 1, period: 1 }
  const b = sustainedBonus(talent)
  if (talent.path === 'versatile' || talent.attribute === 'piloting') return { amount: 1 + b, period: 1 }
  const z = b / .25
  if (talent.attribute === 'command') {
    const amount = 1 - .05 * z
    return { amount, period: amount / (1 + b) }
  }
  const period = 1 + .08 * z
  return { amount: (1 + b) * period, period }
}

export function crewRepairAmount(battle: Pick<BattleState, 'crew'>, tag: string): number {
  const talent = battle.crew?.byTag[tag]?.talent
  return talent?.attribute === 'engineering' ? crewTalentFactors(talent).amount : 1
}

export function crewRepairIntervalMs(battle: Pick<BattleState, 'crew'>, tag: string, baseMs: number): number {
  const talent = battle.crew?.byTag[tag]?.talent
  if (talent?.attribute !== 'engineering') return baseMs
  return Math.round(baseMs * crewTalentFactors(talent).period)
}

function ticks(ms: number): number {
  return Math.ceil(ms / BATTLE_STEP_MS)
}

export function applyCrewWeaponTalent(w: WeaponSpec, talent: NonNullable<Talent>, initial: boolean): number {
  const role = w.repairDrone ? 'engineering' : w.src === 'drone' ? 'command' : 'fireControl'
  if (role !== talent.attribute || !w.src || w.disabled) return 1
  const { amount, period } = crewTalentFactors(talent)
  if (period !== 1) {
    // 连射的发间距不变，整轮新增的等待放在最后一发之后。
    const gaps = w.burst ? Math.max(0, Math.floor(w.burst.shots) - 1)
      * Math.max(1, ticks(Math.round(w.burst.gapMs))) * BATTLE_STEP_MS : 0
    const scaled = (ms: number) => Math.round((ms + gaps) * period - gaps)
    const drive = w.overlayDrive
    const minMs = drive?.floorMs ?? w.reloadMs
    if (!w.repairDrone && (scaled(minMs) < 1 || ticks(scaled(minMs)) === ticks(minMs)
      || (drive && drive.stepMs < 1))) return 1 + sustainedBonus(talent)
    if (!(initial && role === 'command')) w.reloadMs = scaled(w.reloadMs)
    if (drive) w.overlayDrive = { stepMs: drive.stepMs * period, floorMs: scaled(drive.floorMs) }
  }
  return w.repairDrone ? 1 : amount
}

export function crewSpeedMulOf(unit: UnitSpec, battle: BattleState, bal: BattleBalance): number {
  const profile = battle.crew?.byTag[unit.tag]
  if (profile?.talent?.attribute !== 'piloting' || (unit.shipId && unit.shipId !== profile.shipId)) {
    return unitSpeedMulOf(unit, battle, bal, 'me')
  }
  const talent = profile.talent
  const b = sustainedBonus(talent)
  const cycle = unitThrusterCycle(unit, bal)
  if (!b || talent.path === 'versatile' || cycle.boostMs <= 0 || cycle.cooldownMs <= 0) {
    return (1 + b) * unitSpeedMulOf(unit, battle, bal, 'me')
  }
  const boost = 1 + battleSpeedBonusOf(unit, battle, true)
  const normal = 1 + battleSpeedBonusOf(unit, battle, false)
  const transfer = boost > normal ? b / .25 * Math.min(.2 * boost * cycle.boostMs, .3 * normal * cycle.cooldownMs) : 0
  return thrusterPhase(battle, bal, cycle).boosting
    ? (1 + b) * boost + transfer / cycle.boostMs
    : (1 + b) * normal - transfer / cycle.cooldownMs
}
