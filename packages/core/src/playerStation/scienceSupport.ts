import type { GameState } from '../state'
import type { SimContext } from '../types'

// 固定首批正式技能，后续上新不抬高门槛，退役的技能不再要求。
export const GRADUATION_SKILLS = [
  'spaceship-command', 'navigation', 'warp-drive-operation', 'acceleration-control', 'mining-frigate',
  'industrial-ops', 'armed-ops', 'armored-ops', 'frigate-ops', 'destroyer-ops',
  'cruiser-ops', 'battleship-ops', 'vector-maneuvering', 'evasion-maneuvering', 'targeting-integration',
  'mining', 'deep-space-harvesting', 'refining', 'reprocessing', 'smelting-mastery',
  'industry', 'industry-integration', 'materials', 'industrial-automation', 'industrial-ai-cap-basic',
  'industrial-ai-cap', 'industrial-ai-cap-integration', 'astro-geology', 'deep-hole-blasting', 'rich-vein-prospecting',
  'core-smelting', 'furnace-pressure', 'furnace-expansion', 'furnace-amplification', 'furnace-reconfiguration',
  'furnace-precision', 'furnace-thermal-control', 'batch-production', 'parts-line', 'component-standardization',
  'ai-servicing', 'ai-servicing-integration', 'offline-ops', 'station-engineering', 'salvage-recycling',
  'salvage-recycling-integration', 'salvage-rigging', 'salvager-overclock', 'wreck-assaying', 'salvage-refining',
  'wreck-refining', 'part-forming', 'part-forming-integration', 'precision-assembly', 'precision-assembly-integration',
  'fuel-tank-structure', 'orbital-fuel-depot', 'fuel-catalytic-cracking', 'fuel-yield-engineering', 'gunnery',
  'advanced-gunnery', 'kinetic-gunnery', 'kinetic-ballistics', 'missile-launching', 'missile-guidance',
  'laser-cannon', 'beam-focusing', 'fire-control', 'fire-control-integration', 'reload-drills',
  'rapid-reload', 'drone-warfare', 'ammunition-condensing', 'drone-servicing', 'drone-servicing-integration',
  'drone-strike', 'drone-durability', 'drone-reinforce', 'drone-recovery', 'drone-evasion',
  'fleet-command-basic', 'fleet-command-coordination', 'fleet-command-integration', 'hull-salvage-engineering', 'advanced-hull-salvage-engineering',
  'wreck-equipment-preservation', 'shield-operation', 'shield-tuning', 'energy-management', 'hull-upgrades',
  'armor-tuning', 'repair-engineering', 'hull-quick-repair', 'station-protocol', 'ai-expert',
  'ai-core-dispatch', 'accelerated-learning', 'ship-systems-engineering', 'unattended-dispatch', 'accounting',
  'trade-negotiation', 'bounty-hunting', 'marketing', 'source-sweeping', 'secondhand-market',
  'signal-analysis', 'cartography', 'signal-filtering', 'galactic-happenings', 'event-dividend',
  'chart-archive', 'salvage-diving', 'seizure-appraisal', 'lowsec-survival', 'deep-space-logistics',
  'hauler-ops', 'compression', 'hold-management',
] as const

export function remainingSkills(state: GameState, ctx: SimContext) {
  return GRADUATION_SKILLS.filter(id=>ctx.skills.has(id) && (state.skills.trained[id]??0)<5)
}
export function graduated(state: GameState, ctx: SimContext) {
  return GRADUATION_SKILLS.every(id=>(state.skills.trained[id]??0)>=5 || !ctx.skills.has(id))
}
export function assisting(state: GameState, ctx: SimContext) {
  return !state.skills.queue.length && graduated(state, ctx)
}
