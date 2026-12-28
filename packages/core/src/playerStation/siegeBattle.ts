import type { BattleState } from '../state'
import { isAlive } from '../combat/combatMath'
import { PIRATE_WAVES } from './pirateDirectorFleet'
import type { StationSecurityResult } from './securityModel'
import { captureSiegeFleet, type SiegeShip } from './siegeBattleFleet'

export interface SiegeEncounter {
  line: 'trade' | 'supply' | 'near' | 'final' | 'strike' | 'chase' | 'rescue'
  round: number
  wave: number
  scale: number
  count?: number
  previous?: NonNullable<StationSecurityResult['siege']>
}
type Daily = { action: number; wave: number }
export type PirateHull = 'skiff' | 'corvette' | 'sniper' | 'warlord'
export type PiratePack = readonly [number, number, number, number]
export type SiegeRole = 'lander' | 'pickup' | 'saboteur' | 'siege' | 'jammer' | 'flagship' | 'relay'
export interface SiegeMark {
  role: SiegeRole
  hitMs?: number
  killedMs?: number
  completedMs?: number
}
export interface SiegeEvidence {
  landed: number
  light: boolean
  heavy: boolean
  flagship: boolean
  relay: boolean
  disabled: string[]
  fleet: SiegeShip[]
  targets: SiegeMark[]
  endAt?: number
}

const lanes: Record<'trade' | 'supply' | 'near', PiratePack[]> = {
  trade: [[3,3,2,0], [2,4,4,0], [4,4,3,1], [2,6,3,1], [2,5,4,1]],
  supply: [[4,3,1,0], [3,5,2,0], [3,6,2,1], [4,4,4,0], [2,6,3,1]],
  near: [[2,4,2,0], [2,5,3,0], [2,7,3,0], [2,6,3,1], [1,6,4,1]],
}
const final: PiratePack[] = [[4,6,2,0], [0,8,4,0], [4,6,0,2], [6,6,0,0],
  [2,6,4,0], [0,6,5,1], [0,6,4,2], [0,9,0,3]]
const strike: PiratePack[] = [[3,6,2,1], [4,4,4,0], [2,5,3,2]]

export function siegePack(order: SiegeEncounter): PiratePack {
  const { line, wave, round, scale, count } = order
  if (!Number.isInteger(wave) || wave < 0 || !Number.isInteger(round) || round < 0 ||
    !Number.isFinite(scale) || scale <= 0 || scale > 2.25) throw new Error('Invalid siege wave')
  if (line === 'rescue' || line === 'chase') {
    if (wave !== 0 || count !== 1 && count !== 2) throw new Error('Invalid rescue force')
    return line === 'chase' ? [count,0,0,0] : [0,count,0,0]
  }
  if (line === 'strike' || line === 'final') {
    const pack = (line === 'strike' ? strike : final)[wave]
    if (!pack) throw new Error('Invalid siege stage')
    return pack
  }
  if (round >= 12 || !Object.hasOwn(lanes, line) || !lanes[line][wave]) throw new Error('Invalid siege lane')
  let [fast, guard, sniper, leader] = lanes[line][wave]
  if (round % 4 === 1 && (wave === 0 || wave === 3)) { fast--; guard++ }
  if (round % 4 === 2 && (wave === 1 || wave === 4)) { guard--; sniper++ }
  if (round % 4 === 3 && wave === 4) { guard--; leader++ }
  return [fast, guard, sniper, leader]
}

export interface PirateTask {
  hull: PirateHull
  withdrawMs?: number
  breakOnKill?: boolean
  role?: SiegeRole
}
export type ActiveTarget = PirateTask & { tag: string; hitMs?: number; escaped?: true }
const lander: PirateTask = { hull: 'skiff', role: 'lander', withdrawMs: 60_000 }
const pickup: PirateTask = { hull: 'skiff', role: 'pickup' }
const saboteur: PirateTask = { hull: 'warlord', role: 'saboteur', withdrawMs: 60_000 }
const jammer: PirateTask = { hull: 'corvette', role: 'jammer', withdrawMs: 30_000 }
const relay: PirateTask = { hull: 'warlord', role: 'relay', breakOnKill: true }
const finalTasks: PirateTask[][] = [
  [], [jammer, jammer], [], [lander, lander], [pickup, pickup], [saboteur],
  [{ hull: 'warlord', role: 'siege', withdrawMs: 90_000 }, jammer],
  [{ hull: 'warlord', role: 'flagship', breakOnKill: true }],
]
export function siegeTasks(order: SiegeEncounter | Daily): readonly PirateTask[] {
  const { wave } = order
  if ('action' in order) {
    if (!PIRATE_WAVES[order.action]?.[wave]) throw new Error('Invalid pirate wave')
    if (order.action === 9) return [lander]
    if (order.action === 10 || order.action === 15 && wave < 2) return [saboteur]
    if (order.action === 14 && wave === 1) return [lander, lander]
    return []
  }
  if (order.line === 'final') return finalTasks[wave]
  if (order.line === 'strike' ? wave === 2 : order.round % 4 === 3 && wave === 4) return [relay]
  return []
}

export function siegeEvidence(fleet: SiegeShip[], targets: SiegeMark[]): SiegeEvidence {
  const completed = (role: SiegeRole) => targets.some(t => t.role === role && t.completedMs !== undefined)
  const killed = (role: SiegeRole) => targets.some(t => t.role === role && t.killedMs !== undefined)
  return { fleet, targets, disabled: fleet.filter(s => !s.h).map(s => s.shipId),
    landed: targets.filter(t => t.role === 'lander' && t.completedMs !== undefined).length,
    light: completed('saboteur') || targets.some(t => t.role === 'siege' && t.completedMs === 60_000),
    heavy: targets.some(t => t.role === 'siege' && t.completedMs === 90_000),
    flagship: killed('flagship'), relay: killed('relay') }
}

export function unopposedSiege(order: SiegeEncounter | Daily): SiegeEvidence {
  if ('line' in order) siegePack(order)
  return siegeEvidence([], siegeTasks(order).map(t => ({ role: t.role!, ...(t.withdrawMs && { completedMs: t.withdrawMs }) })))
}

// 逐舰预装与失能时刻只供当场演练取证，不进入正式战役的随档字段。
const combatDetails = new WeakMap<SiegeEvidence, {
  loads: { shipId: string; ids: NonNullable<BattleState['expeditionAmmo']>['idsByTag'][string] }[]
  down: Record<string, number>
  escape?: BattleState['escapeReason']
}>()

export function siegeCombatDetails(evidence: SiegeEvidence) {
  return combatDetails.get(evidence)
}

export function siegeBattleResult(battle: BattleState, targets: readonly ActiveTarget[], elapsed: number) {
  let durationMs = elapsed
  const marks: SiegeMark[] = []
  for (const t of targets) {
    if (!t.role) continue
    const unit = battle.units[t.tag]
    const mark: SiegeMark = { role: t.role }
    if (t.hitMs !== undefined) mark.hitMs = t.hitMs
    if (unit && !isAlive(battle, t.tag)) {
      mark.killedMs = Math.min(elapsed, (unit.downAtMs ?? battle.lastTickGameMs) - battle.startedAtGameMs)
      if (t.role === 'siege' && mark.killedMs > 60_000) mark.completedMs = 60_000
    } else if (t.withdrawMs && (t.escaped || unit && battle.ended === 'foe')) {
      // 守军先退场时仍要等到任务舰完成动作，不能在击溃守军那一刻直接算登陆。
      mark.completedMs = t.withdrawMs
      durationMs = Math.max(durationMs, t.withdrawMs)
    }
    marks.push(mark)
  }
  const siege = siegeEvidence(captureSiegeFleet(battle), marks)
  const down: Record<string, number> = {}
  const loads = (battle.myFleet ?? []).map(({ shipId, tag }) => {
    if (siege.disabled.includes(shipId)) {
      const at = battle.units[tag].downAtMs ?? battle.fx.filter(f => f.to === tag && f.side === 'foe' && f.dmg).at(-1)?.atMs
      if (at !== undefined) down[shipId] = at - battle.startedAtGameMs
    }
    return { shipId, ids: battle.expeditionAmmo?.idsByTag[tag] ?? {} }
  })
  combatDetails.set(siege, { loads, down, escape: battle.escapeReason ?? (battle.ended === null ? 'timeout' : undefined) })
  return { siege, durationMs }
}
