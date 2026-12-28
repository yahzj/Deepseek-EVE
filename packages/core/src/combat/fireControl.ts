import type { BattleState, GameState } from '../state'
import { masteryRate } from '../playerStation/masteryRate'
import { workBoostRate } from '../workBoost'
import { ceilFinalQuantity } from '../quantity'

// 站内战斗和靶场只带出永久成果。它们的时钟从零开始，不能带入玩家的用药时钟。
const simulations = new WeakMap<GameState, number>()

export function permanentFire(state: GameState) {
  return simulations.get(state) ?? masteryRate(state, 'fire')
}

export function copyFireControl(source: GameState, simulation: GameState) {
  const fire = permanentFire(source)
  simulations.set(simulation, fire)
  return fire
}

// 胜率预估跨线程只传永久倍率，模拟态不会携带玩家站点或药剂。
export function restoreEvalFire(simulation: GameState, fire: number) {
  simulations.set(simulation, fire)
}

export function combatRates(state: GameState, battle: BattleState, leader = state.shipId) {
  const simulated = simulations.get(state)
  const fire = simulated ?? masteryRate(state, 'fire')
  if (simulated !== undefined || battle.crew?.source === 'station' || leader !== state.shipId
    || battle.wormhole && !state.wormhole.run) return { fire, guard: 1 }
  return { fire: fire * workBoostRate(state, 'fire'), guard: workBoostRate(state, 'guard') }
}

export function shipVolley(damage: number, rate: number): number {
  return rate === 1 ? damage : ceilFinalQuantity(damage * rate)
}
