import { canStartBlueprint } from '../industry/manufacturing/blueprints'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import { industryBill } from './industryLines'
import type { StationManufacturingRecipe as Spec } from './manufacturing'
import { researchCompleted } from './research'

export type ResidentIndustry = 'refining' | 'manufacturing'

interface Cached {
  ctx: Runtime['ctx']
  quick: boolean
  trained: Record<string, number>
  levels: Record<string, number>
  refining: Map<string, Spec>
  manufacturing: Map<string, Spec>
}
const caches = new WeakMap<PlayerStationGame, Cached>()
const empty: Record<string, number> = {}

function sameLevels(old: Record<string, number>, current: Record<string, number>) {
  for (const key in old) if (old[key] !== current[key]) return false
  for (const key in current) if (old[key] !== current[key]) return false
  return true
}

// 地图刷新会重建 Runtime，配方缓存跟随同一份站点账。技能或物质科技变化才重算。
export function residentRecipes(rt: Runtime) {
  const { g, state, ctx } = rt
  const levels = state.research?.levels ?? empty
  const cached = caches.get(g)
  if (cached && cached.ctx === ctx && cached.quick === state.debugQuick
    && sameLevels(cached.trained, state.skills.trained) && sameLevels(cached.levels, levels)) return cached
  const fresh: Cached = { ctx, quick: state.debugQuick, trained: { ...state.skills.trained }, levels: { ...levels },
    refining: new Map(), manufacturing: new Map() }
  caches.set(g, fresh)
  return fresh
}

export function residentRecipe(rt: Runtime, industry: ResidentIndustry, id: string, cache = residentRecipes(rt)): Spec | undefined {
  const recipes = cache[industry]
  const known = recipes.get(id)
  if (known) {
    if (industry === 'manufacturing') {
      const bp = rt.ctx.blueprints.get(id)
      if (!bp || !canStartBlueprint(rt.state, rt.ctx, id)) return
      if (bp.partTier !== 'basic' && !researchCompleted(rt.g.research, known.equipment ? 'station-equipment' : 'station-supplies')) return
    }
    return known
  }
  let spec: Spec | undefined
  if (industry === 'refining') {
    const recipe = rt.refiningHost.recipe(id)
    if (recipe) spec = { cycleMs: recipe.cycleMs, input: { [id]: recipe.batchUnits }, output: rt.refiningHost.output(id, recipe.batchUnits) }
  } else spec = rt.manufacturingHost.recipe(id)
  if (!spec || !Number.isSafeInteger(spec.cycleMs) || spec.cycleMs <= 0 || !industryBill(spec.input) || !industryBill(spec.output)) return
  recipes.set(id, spec)
  return spec
}
