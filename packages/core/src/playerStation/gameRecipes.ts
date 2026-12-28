import { createInitialState, type GameState } from '../state'
import type { SimContext } from '../types'
import { startRefineRun } from '../industry/refining/start'
import { refineBatchOutputOf } from '../industry/refining/params'
import { startManufacturing } from '../industry/manufacturing/start'
import { canStartBlueprint, findBuildable } from '../industry/manufacturing/blueprints'
import { matNeedCount } from '../industry/manufacturing/materials'
import { advanceMining, getMiningParams, oneLegMs, oneOutboundLegMs } from '../mining'
import { cargoCapacityM3Of } from '../inventory'
import { scaledReturnMs } from '../trips'
import { departureDurationMs } from '../departure'
import { isMineableItem } from '../labels'
import { addModule, countModule } from '../ships/fitting/stock'
import { researchCompleted } from './research'
import { industryBill } from './industryLines'
import type { StationManufacturingRecipe, StationManufacturingRun, StationManufacturingHost } from './manufacturing'
import type { StationRefineryRun } from './refining'
import type { StationMiningHost, StationMiningRun } from './mining'
import { PLAYER_STATION_GALAXY_ID } from './rules'

export const STATION_GAME_ORIGIN = PLAYER_STATION_GALAXY_ID
// 仅借空闲工作位调用既有开工入口；不复制或停掉玩家的主控活动。
let industryIdle: GameState | undefined
function getIdle(): GameState {
  return industryIdle ??= createInitialState({ nowWallMs: 0, seed: 1 })
}

function industryState(state: GameState): GameState {
  return { ...getIdle(), gameMs: state.gameMs, wallMs: state.wallMs, debugQuick: state.debugQuick,
    skills: state.skills, research: state.research, learnedRecipes: [...state.learnedRecipes],
    blueprintStock: { ...state.blueprintStock }, spentOneTimeRecipes: [...(state.spentOneTimeRecipes ?? [])],
    warehouse: { items: {} }, refineRuns: [], manufacturingRuns: [], logs: [] }
}

export function refiningRecipe(state: GameState, ctx: SimContext, itemId: string): { batchUnits: number; cycleMs: number } | undefined {
  if (!ctx.items.get(itemId)?.refine?.length) return undefined
  const sim = industryState(state)
  sim.warehouse.items[itemId] = Number.MAX_SAFE_INTEGER
  if (!startRefineRun(sim, itemId, 'pilot', ctx).ok) return undefined
  const run = sim.refineRuns[0]
  return run ? { batchUnits: run.batchUnits, cycleMs: run.cycleMs } : undefined
}

export function refiningOutput(state: GameState, ctx: SimContext, itemId: string, batchUnits: number): Record<string, number> {
  const def = ctx.items.get(itemId)
  if (!def || !Number.isSafeInteger(batchUnits) || batchUnits < 1) return {}
  const output: Record<string, number> = {}
  for (const row of refineBatchOutputOf(state, ctx, def, batchUnits)) output[row.mineralId] = (output[row.mineralId] ?? 0) + row.units
  return output
}

const equipmentBlueprints = new Set(['bp-miner-civ', 'bp-miner-1', 'bp-miner-2', 'bp-miner-3',
  'bp-turret-civ', 'bp-turret-1', 'bp-turret-2', 'bp-turret-3'])
const suppliesBlueprints = new Set(['bp-ammo-kinetic', 'bp-repairkit-civ'])
const extraSupplies = new Map<string,string>([
  ...['explosive','plasma'].map(kind=>['bp-ammo-'+kind,'station-ammo'] as const),
  ...['scout','assault','heavy','sentry'].map(kind=>['bp-drone-'+kind,'station-drones'] as const),
  ...['kinetic','explosive','plasma'].map(kind=>['bp-ammo-'+kind+'-2','station-mk2'] as const),
])

function manufacturingProduct(state: GameState, ctx: SimContext, id: string) {
  const bp = ctx.blueprints.get(id)
  if (!bp || bp.singleUse) return undefined
  const equipment = equipmentBlueprints.has(id)
  const technology = extraSupplies.get(id)
  if (equipment || suppliesBlueprints.has(id) || technology) {
    const research = state.playerStation?.research
    if (!research || !researchCompleted(research, technology ?? (equipment ? 'station-equipment' : 'station-supplies'))
      || !canStartBlueprint(state, ctx, id)) return undefined
  } else if (!bp.learnless || bp.partTier !== 'basic') return undefined
  const buildable = findBuildable(ctx, id)
  if (!buildable) return undefined
  const itemId = equipment ? buildable.moduleId : buildable.itemId
  const def = itemId && (equipment ? ctx.modules.get(itemId) : ctx.items.get(itemId))
  if (!itemId || !def) return undefined
  return { blueprintId: id, itemId, name: def.name, units: equipment ? 1 : buildable.outputUnits!, equipment }
}

export function stationManufacturingItems(state: GameState, ctx: SimContext) {
  return [...ctx.blueprints.keys()].flatMap(id => {
    const product = manufacturingProduct(state, ctx, id)
    return product ? [product] : []
  })
}

export function manufacturingRecipe(state: GameState, ctx: SimContext, blueprintId: string): StationManufacturingRecipe | undefined {
  const product = manufacturingProduct(state, ctx, blueprintId)
  if (!product) return undefined
  const sim = industryState(state)
  sim.debugQuick = false
  for (const material of ctx.blueprints.get(blueprintId)!.materials) sim.warehouse.items[material.itemId] = Number.MAX_SAFE_INTEGER
  if (!startManufacturing(sim, blueprintId, 'pilot', ctx).ok) return undefined
  const run = sim.manufacturingRuns[0]
  if (!run || run.bookSpent) return undefined
  const input: Record<string, number> = {}
  for (const row of run.spentMaterials ?? []) input[row.itemId] = (input[row.itemId] ?? 0) + row.count
  return { cycleMs: run.durationMs, input, output: { [product.itemId]: product.units }, ...(product.equipment ? { equipment: true } : {}) }
}

export function validStationRefiningRun(ctx: SimContext, run: StationRefineryRun): boolean {
  const recipe = ctx.items.get(run.itemId)?.refine
  return !!recipe?.length && (!run.targetItemId || recipe.some(row => row.mineralId === run.targetItemId))
}

export function validStationManufacturingRun(state: GameState, ctx: SimContext, run: StationManufacturingRun): boolean {
  const product = manufacturingProduct(state, ctx, run.blueprintId)
  if (!product || !!run.equipment !== product.equipment || Object.keys(run.output).length !== 1
    || run.output[product.itemId] !== product.units) return false
  const materials = ctx.blueprints.get(run.blueprintId)!.materials
  return materials.length === Object.keys(run.input).length && materials.every(({ itemId, count }) =>
    ctx.items.has(itemId) && Object.hasOwn(run.input, itemId)
    && run.input[itemId] >= matNeedCount(state, count, run.blueprintId) && run.input[itemId] <= Math.ceil(count))
}

export function stationManufacturingInventory(state: GameState, ctx: SimContext): Pick<StationManufacturingHost, 'available' | 'settle'> {
  return {
    available: id => ctx.modules.has(id) ? countModule(state, id) : state.warehouse.items[id] ?? 0,
    settle(input, output) {
      if (!industryBill(input) || !industryBill(output) || Object.keys(output).length !== 1) throw new Error('Invalid station manufacturing bill')
      const [id, n] = Object.entries(output)[0], equipment = ctx.modules.has(id)
      const stock = state.warehouse.items
      if ((!equipment && !ctx.items.has(id)) || !Number.isSafeInteger((equipment ? countModule(state, id) : stock[id] ?? 0) + n)
        || Object.keys(input).some(key => !ctx.items.has(key))) throw new Error('Invalid station manufacturing inventory')
      const needs = Object.entries(input)
      if (needs.some(([key, count]) => (stock[key] ?? 0) < count)) return false
      for (const [key, count] of needs) stock[key] -= count
      if (equipment) addModule(state, id, n)
      else stock[id] = (stock[id] ?? 0) + n
      return true
    },
  }
}

export function miningParams(state: GameState, ctx: SimContext, shipId: string, beltId: string): ReturnType<StationMiningHost['params']> {
  const belt = ctx.belts.get(beltId)
  if (shipId === state.shipId || !state.fleet[shipId] || belt?.galaxyId !== STATION_GAME_ORIGIN
    || belt.outputs?.length || !isMineableItem(ctx.items.get(belt.oreId))) return undefined
  const params = getMiningParams(state, ctx, { shipId, beltId })
  if (!params) return undefined
  return { cycleMs: params.cycleMs, unitsPerCycle: params.unitsPerCycle,
    capacityM3: cargoCapacityM3Of(state, ctx, shipId),
    departureMs: departureDurationMs(ctx, 'mining', STATION_GAME_ORIGIN, belt.galaxyId).totalMs }
}

function miningState(state: GameState, run: Readonly<StationMiningRun>): GameState {
  const ship = state.fleet[run.shipId]
  if (!ship) throw new Error('Invalid station mining ship')
  return { ...state, shipId: run.shipId, fleet: { [run.shipId]: { ...ship, cargo: { ...run.cargo } } },
    mining: { active: true, beltId: run.beltId, phase: 'mining', cycleAccMs: 0, phaseAccMs: 0,
      autoCycle: true, stopAfterTrip: false, rvLeft: run.rvLeft, tripUnits: 0, originGalaxy: STATION_GAME_ORIGIN },
    rng: { ...run.rng }, firstStats: { ...state.firstStats }, logs: [], departure: undefined,
    warehouse: { ...state.warehouse, items: {} }, jumpFuel: { ...state.jumpFuel, mine: false } }
}

export function miningCycle(state: GameState, ctx: SimContext, run: Readonly<StationMiningRun>): ReturnType<StationMiningHost['cycle']> {
  const params = miningParams(state, ctx, run.shipId, run.beltId)
  if (!params) throw new Error('Invalid station mining recipe')
  const sim = miningState(state, run)
  advanceMining(sim, params.cycleMs, ctx, { singleCycle: true })
  return { cargo: { ...sim.fleet[run.shipId]!.cargo }, rng: { ...sim.rng }, rvLeft: sim.mining.rvLeft ?? 0,
    returning: sim.mining.phase === 'returning' }
}

/** 本岗位没有燃料扣款接口，返航只取真实装配/技能及当前载重，不启用主控燃料。 */
export function miningReturnMs(state: GameState, ctx: SimContext, run: Readonly<StationMiningRun>): number {
  const sim = miningState(state, run)
  return scaledReturnMs(oneLegMs(sim, ctx, run.beltId, run.shipId, STATION_GAME_ORIGIN)
    + oneOutboundLegMs(sim, ctx, run.beltId, run.shipId, STATION_GAME_ORIGIN), sim, ctx, run.shipId)
}
