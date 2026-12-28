import { aiEfficiency } from './ai/cores'
import { findBuildable } from './industry/manufacturing/blueprints'
import { industryAvailable } from './industry/refining/params'
import { nearestStationGalaxyId } from './location'
import { getMiningParams, miningStatus, oneLegMs, oneOutboundLegMs } from './mining'
import { dockView } from './playerStation/dock'
import { PlayerStationGameRuntime } from './playerStation/gameRuntime'
import { stationMiningBlock } from './playerStation/mining'
import { recycleProfileOf } from './salvage'
import { legMsFor, outboundLegMsFor, salvageReturnMs, salvagerCyclesOf } from './salvaging'
import { HOME_GALAXY_ID, type GameState } from './state'
import { scaledReturnMs } from './trips'
import type { SimContext } from './types'
import type { WorkBoostKey } from './workBoostModel'
import { workFleetShipIds } from './workFleet'

function stationWorking(state: GameState, ctx: SimContext, key: WorkBoostKey, reconcile = false): boolean {
  const g = state.playerStation
  if (!g?.active || !g.station.built) return false
  if (key === 'mining' && g.mining.runs.some(run => run.phase === 'mining')) {
    const host = new PlayerStationGameRuntime(state, ctx).miningHost
    return g.mining.runs.some(run => run.phase === 'mining' && !stationMiningBlock(run, host))
  }
  if (key !== 'industry') return false
  // 共仓可能在上段排班后被主控取空或补齐。实际扣药前按新库存重新排班，面板查询不推进。
  if (reconcile && (g.orders?.list.length || g.orders?.supply || g.contract || g.workshop)) {
    new PlayerStationGameRuntime(state, ctx).advance(0)
  }
  const disruption = g.frontier.disruption?.service
  if (disruption !== 'industry' && g.workshop?.lanes.some(l => l.seat && l.progressMs < l.cycleMs)) return true
  const lines = disruption !== 'industry' && (g.refining.runs.length || g.manufacturing.runs.length)
  const shipyard = disruption !== 'berth' && g.dock?.runs.some(run => run.kind === 'ship')
  if (!lines && !shipyard) return false
  const runtime = new PlayerStationGameRuntime(state, ctx)
  if (lines && (runtime.refiningView().runs.some(run => !run.blocked && run.remainingMs > 0)
    || runtime.manufacturingView().runs.some(run => !run.blocked && run.remainingMs > 0))) return true
  return !!shipyard && dockView(runtime).runs.some(run => run.kind === 'ship' && !run.blocked && run.remainingMs > 0)
}

function furnaceWorking(state: GameState, ctx: SimContext, recipe: 'refine' | 'recycle'): boolean {
  return state.refineRuns.some(run => {
    if (!run.active || run.recipe !== recipe || !run.itemId || run.finishAtGameMs <= state.gameMs) return false
    const item = ctx.items.get(run.itemId)
    if (!item || (recipe === 'recycle' ? !recycleProfileOf(ctx, run.itemId) : !item.refine?.length)) return false
    const units = run.claimedUnits ?? industryAvailable(state, ctx, run.itemId)
    return Math.min(units, run.lockUnits ?? Infinity) >= run.batchUnits
  })
}

// 0 表示正在作业，正值是到下一次状态切换的时间。抵达、交货和开战前不预支药。
export function workBoostWait(state: GameState, ctx: SimContext, key: WorkBoostKey, freezeBattle = false, reconcile = false): number {
  const { expedition, encounter, mining, salvaging } = state
  if (key === 'fire' || key === 'guard') {
    if (freezeBattle) return Infinity
    const run = state.wormhole.run
    const battles = [
      expedition.active && expedition.phase === 'battle' && expedition.battle,
      encounter.active && state.departure?.kind !== 'flagship' && (!encounter.shipId || encounter.shipId === state.shipId) && encounter.battle,
      run?.attending && state.departure?.kind !== 'wormhole' && (run.expeditionRules === undefined || run.expeditionRules === 2)
        && run.fleet[0] === state.shipId && run.battle,
    ]
    if (battles.some(battle => battle && !battle.ended && battle.crew?.source !== 'station')) return 0
    if (expedition.active && expedition.phase === 'out' && !state.pendingBattleRange && state.departure?.kind !== 'expedition') {
      return Math.max(1, expedition.finishAtGameMs - state.gameMs)
    }
    return Infinity
  }
  if (key === 'industry') {
    if (state.manufacturingRuns.some(run => run.active && run.blueprintId && run.finishAtGameMs > state.gameMs
      && findBuildable(ctx, run.blueprintId)) || furnaceWorking(state, ctx, 'refine') || stationWorking(state, ctx, key, reconcile)) return 0
    return Infinity
  }
  if (key === 'salvage' && furnaceWorking(state, ctx, 'recycle')) return 0
  let next = Infinity
  const paused = encounter.active && (encounter.pirate || encounter.automatic)
  if (!paused && state.fleet[state.shipId]) {
    if (key === 'mining' && mining.active && mining.beltId && state.departure?.kind !== 'mining') {
      if (mining.phase !== 'mining') next = Math.max(1, miningStatus(state, ctx).remainingMs ?? Infinity)
      else if (workFleetShipIds(state).some(shipId => getMiningParams(state, ctx, { shipId }))) return 0
    }
    if (key === 'salvage' && salvaging.active && salvaging.galaxyId && state.departure?.kind !== 'salvaging') {
      if (salvaging.phase !== 'salvaging') {
        const leg = salvaging.phase === 'returning' ? salvageReturnMs(state, ctx, salvaging.galaxyId)
          : outboundLegMsFor(state, ctx, salvaging.galaxyId)
        next = Math.max(1, leg - salvaging.phaseAccMs)
      } else if (workFleetShipIds(state).some(id => salvagerCyclesOf(state, ctx, id).length)) return 0
    }
  }
  for (const [id, { task, coreType }] of Object.entries(state.aiAssignments)) {
    if (id === state.shipId || !state.fleet[id] || task.kind !== key) continue
    let leg: number
    if (task.kind === 'mining') {
      if (!getMiningParams(state, ctx, { shipId: id, beltId: task.beltId })) continue
      if (task.phase === 'mining') return 0
      const galaxy = ctx.belts.get(task.beltId)?.galaxyId
      const base = galaxy ? nearestStationGalaxyId(state, ctx, galaxy) : HOME_GALAXY_ID
      leg = task.phase === 'outbound' ? oneOutboundLegMs(state, ctx, task.beltId, id, base)
        : scaledReturnMs(oneLegMs(state, ctx, task.beltId, id, base), state, ctx, id, task.fuelMul)
    } else {
      if (!salvagerCyclesOf(state, ctx, id).length) continue
      if (task.phase === 'salvaging') return 0
      const full = legMsFor(state, ctx, task.galaxyId, id)
      leg = task.phase === 'outbound' ? Math.round(full / 2) : scaledReturnMs(full, state, ctx, id, task.fuelMul)
    }
    const duration = Math.round(task.phase === 'outbound' ? leg / aiEfficiency(state, ctx, coreType) : leg)
    next = Math.min(next, Math.max(1, duration - task.phaseAccMs))
  }
  return stationWorking(state, ctx, key) ? 0 : next
}
