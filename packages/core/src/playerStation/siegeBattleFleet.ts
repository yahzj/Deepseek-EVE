import type { BattleState, GameState } from '../state'
import type { SimContext } from '../types'
import { dronePoolKey } from '../combat/combatDrones'
import { passiveShieldRateOf } from '../combat/passiveRecovery'
import { BATTLE_STEP_MS } from '../combat/constants'
import { createPlayerSpec } from '../combat/player/create'
import { droneReviveNoteLoss } from '../droneRevive'

export interface SiegeShip {
  shipId: string
  s: number
  a: number
  h: number
  weapons: number[]
  drones?: { index: number; artId: string; s: number; a: number; h: number }[]
  credits?: Record<string, number>
  dcUsed?: true
  supplyHeld?: true
  guidanceMs?: number
  cover?: { target: string; elapsedMs: number }
}

export function captureSiegeFleet(battle: BattleState): SiegeShip[] {
  const fleet = battle.myFleet ?? []
  return fleet.map(({ tag, shipId }) => {
    const { hp, weapons } = battle.units[tag]
    const saved: SiegeShip = { shipId, s: hp.s, a: hp.a, h: hp.h, weapons: [...weapons] }
    if (battle.dronePools) for (let index = 0; index < weapons.length; index++) {
      const d = battle.dronePools[dronePoolKey(tag, index)]
      if (d?.artId && (!d.alive || d.s !== d.maxS || d.a !== d.maxA || d.h !== d.maxH))
        (saved.drones ??= []).push({ index, artId: d.artId, s: d.s, a: d.a, h: d.h })
    }
    const profile = battle.crew?.byTag[tag], cover = battle.crew?.cover
    if (battle.dc?.[tag]?.used) saved.dcUsed = true
    if (profile?.supplyHeld) saved.supplyHeld = true
    if (profile?.firstDroneMs !== undefined) saved.guidanceMs = battle.lastTickGameMs - profile.firstDroneMs
    if (cover?.sourceTag === tag) {
      const target = fleet.find(row => row.tag === cover.targetTag)!
      saved.cover = { target: target.shipId, elapsedMs: battle.lastTickGameMs - cover.atMs }
    }
    for (const [key, value] of Object.entries(battle.ammoCreditByWeapon ?? {})) {
      if (key.startsWith(tag + '#')) (saved.credits ??= {})[key.slice(tag.length + 1)] = value
    }
    return saved
  })
}

function recharge(state: GameState, ctx: SimContext, id: string, current: number, max: number, gap: number) {
  if (current <= 0 || current >= max || !gap || !ctx.balance.battle.shieldRegenPerSec) return current
  const spec = createPlayerSpec(state, ctx, id)!
  const multiplier = (1 + (spec.shieldPassiveBonusPct ?? 0)) * (1 + Math.max(0, spec.repairOutputBonusPct ?? 0))
  // 与原引擎相同的步长。回到上限即停，耗时不随离线天数增长。
  for (let left = gap; left > 0 && current < max; left -= BATTLE_STEP_MS) {
    const rate = passiveShieldRateOf(current, max, ctx.balance.battle.shieldRegenPerSec, multiplier)
    if (rate <= 0) break
    current += rate * (Math.min(left, BATTLE_STEP_MS) / 1000)
  }
  return Math.min(max, current)
}

export function restoreSiegeFleet(state: GameState, ctx: SimContext, battle: BattleState, previous: readonly SiegeShip[], gap = 0): void {
  const fleet = battle.myFleet!
  if (previous.length !== fleet.length) throw new Error('Invalid siege roster')
  for (const { tag, shipId } of fleet) {
    const saved = previous.find(row => row.shipId === shipId)
    if (!saved || !saved.h) throw new Error('Unavailable siege ship')
    const rt = battle.units[tag]
    for (const layer of ['s', 'a', 'h'] as const) rt.hp[layer] = Math.min(rt.hp[layer], saved[layer])
    rt.hp.s = recharge(state, ctx, shipId, rt.hp.s, rt.hpMax!.s, gap)
    if (rt.hp.coating) rt.hp.coating.armor = Math.min(rt.hp.coating.armor, rt.hp.a)
    rt.weapons = rt.weapons.map((initial, i) => Math.max(0, (saved.weapons[i] ?? initial) - gap))
    for (const d of saved.drones ?? []) {
      const key = dronePoolKey(tag, d.index), pool = battle.dronePools?.[key]
      if (!pool || d.artId !== pool.artId) throw new Error('Invalid siege drone')
      for (const layer of ['s', 'a', 'h'] as const) pool[layer] = Math.min(pool[layer], d[layer])
      if (!pool.h) {
        pool.alive = false
        droneReviveNoteLoss(state, battle, key, battle.startedAtGameMs)
      }
    }
    for (const [key, value] of Object.entries(saved.credits ?? {})) (battle.ammoCreditByWeapon ??= {})[tag + '#' + key] = value
    if (saved.dcUsed) (battle.dc ??= {})[tag] = { used: true }
    const profile = battle.crew?.byTag[tag]
    if (!profile) continue
    if (saved.supplyHeld) profile.supplyHeld = true
    if (saved.guidanceMs !== undefined) profile.firstDroneMs = battle.startedAtGameMs - saved.guidanceMs
    if (saved.cover && battle.crew) {
      const target = fleet.find(row => row.shipId === saved.cover!.target)
      if (!target) throw new Error('Invalid siege cover')
      battle.crew.cover = { sourceTag: tag, targetTag: target.tag, atMs: battle.startedAtGameMs - saved.cover.elapsedMs - gap }
    }
  }
}
