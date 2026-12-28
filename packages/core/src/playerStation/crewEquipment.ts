import { allFittedModules } from '../fitted'
import { fleetDefOf } from '../instances'
import { RACK_SLOTS } from '../labels'
import { moduleAllowedOnShip } from '../shipFitting'
import type { GameState } from '../state'
import type { SimContext } from '../types'

export function crewTrainingTags(state: GameState, ctx: SimContext, uid: string): string[] {
  const def = fleetDefOf(state, ctx, uid), ship = state.fleet[uid]
  if (!def || !ship?.fitted || RACK_SLOTS.some(slot => !Array.isArray(ship.fitted[slot]))) return []
  const modules = allFittedModules(ship.fitted, ctx).filter(mod => moduleAllowedOnShip(def, mod))
  const trainingTags: string[] = []
  if (modules.some(mod => ['turret', 'missile', 'laser'].includes(mod.slot)
    && (mod.maxRangeM ?? 0) > 0 && (mod.reloadMs ?? 0) > 0)) trainingTags.push('fire-control')
  if (modules.some(mod => (mod.repairArmorHp ?? 0) > 0 || (mod.repairHullHp ?? 0) > 0)) trainingTags.push('damage-control')
  if (def.civilianFittingOnly !== true && Object.entries(ship.droneLoad ?? {})
    .some(([id, n]) => n > 0 && ctx.items.get(id)?.kind === 'drone')) trainingTags.push('drones')
  if (modules.some(mod => mod.slot === 'propulsion' || (mod.speedBonusPct ?? 0) > 0)) trainingTags.push('maneuver')
  if (modules.some(mod => mod.slot === 'target-lock' || (mod.foeRangeDebuffPct ?? 0) > 0 || (mod.captureWebCycleMs ?? 0) > 0)) trainingTags.push('electronic')
  if (modules.some(mod => mod.slot === 'shield-field' || mod.slot === 'support')) trainingTags.push('formation')
  return trainingTags
}
