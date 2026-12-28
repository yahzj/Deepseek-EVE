import type { BattleState } from '../state'
import type { UnitSpec } from './model'
import { isAlive } from './combatMath'

export function applyFleetLockAura(specs: UnitSpec[], battle?: BattleState): UnitSpec[] {
  let bonus = 0, sharedChance = -Infinity
  for (const spec of specs) {
    const own = spec.lockOwnDmgBonus ?? spec.lockedDmgBonus ?? 0
    if (!(own > 0) || battle && !isAlive(battle, spec.tag)) continue
    bonus = Math.max(bonus, own)
    const chance = spec.lockOwnTargetChance ?? spec.lockTargetChance ?? ((spec.lockedDmgBonus ?? 0) > 0 ? 1 : 0)
    sharedChance = Math.max(sharedChance, chance)
  }
  for (const spec of specs) {
    const own = spec.lockOwnDmgBonus ?? spec.lockedDmgBonus ?? 0
    const chance = spec.lockOwnTargetChance ?? spec.lockTargetChance ?? (own > 0 ? 1 : 0)
    spec.lockOwnDmgBonus = own
    spec.lockOwnTargetChance = chance
    spec.lockedDmgBonus = bonus
    spec.lockTargetChance = Math.max(own > 0 ? chance : 0, sharedChance)
  }
  return specs
}
