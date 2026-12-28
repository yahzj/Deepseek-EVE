import assert from 'node:assert/strict'
import { buildSimContext } from '../../packages/data/src/index'
import { createInitialState, HOME_GALAXY_ID } from '../../packages/core/src/state'
import { advanceGame, enqueueSkill } from '../../packages/core/src/engine'
import { beginAfterAwaken, TASK_FIND_HUMANS } from '../../packages/core/src/onboarding'
import { claimFirstTask } from '../../packages/core/src/firstRewards'
import { claimableFirstTasks } from '../../packages/core/src/firstTasks'
import { acknowledgeScanView, frontierGalaxyIds, startScan, stopScan } from '../../packages/core/src/explore'
import { changeShip, repairShip } from '../../packages/core/src/shipyard'
import { fitModule } from '../../packages/core/src/equipment'
import { startMining, stopMining } from '../../packages/core/src/mining'
import { startRefineRun } from '../../packages/core/src/industry'
import { startExpedition } from '../../packages/core/src/expedition'
import { startSalvageOp, stopSalvageOp } from '../../packages/core/src/salvaging'
import { assignAiMining, cancelAiTask } from '../../packages/core/src/ai'
import { learnBlueprint, placeSellOrder } from '../../packages/core/src/market'
import { startManufacturing } from '../../packages/core/src/manufacturing'
import { commsPopupQueue, dismissCommsPopup } from '../../packages/core/src/comms'
import { ANCIENT_STATION_GALAXY_ID } from '../../packages/core/src/playerStation/discovery'

export const LAST_SCAN_MS = 3500

// 复用 flow-newgame 的路线。首次任务、探索进度和通讯都由游戏产生。
export function lastScanState(now: number, lateClaim = false) {
  const ctx = buildSimContext()
  const state = createInitialState({ nowWallMs: now, seed: 20260917, prologue: true })
  state.modeChosen = true
  const advance = (ms: number) => advanceGame(state, ms, ctx, { nowWallMs: now })
  const run = (result: { ok: boolean; error?: string }) => assert(result.ok, result.error)
  const until = (done: () => boolean, label: string) => {
    for (let step = 0; !done() && step < 120; step++) advance(30_000)
    assert(done(), label)
  }
  const claim = (id: string) => {
    until(() => claimableFirstTasks(state, ctx).some(task => task.id === id), id)
    run(claimFirstTask(state, ctx, id))
  }
  run(beginAfterAwaken(state, ctx))
  run(startScan(state, HOME_GALAXY_ID, ctx))
  claim('first-scan')
  run(changeShip(state, 'sandcat', ctx))
  run(fitModule(state, 'mod-miner-1', ctx))
  run(startMining(state, 'belt-fortune', ctx))
  claim('first-mine')
  assert(stopMining(state, ctx))
  run(startRefineRun(state, 'ore-veldspar', 'pilot', ctx))
  claim('first-refine')
  until(() => !state.refineRuns.some(row => row.active), '精炼收工')
  run(startExpedition(state, 'ano-training', ctx))
  until(() => !state.expedition.active, '演习返航')
  claim('first-bounty')
  run(changeShip(state, 'sh-falconet', ctx))
  run(repairShip(state, state.shipId, ctx))
  claim('first-repair')
  run(fitModule(state, 'mod-salvager-1', ctx))
  run(startSalvageOp(state, HOME_GALAXY_ID, ctx))
  claim('first-salvage')
  assert(stopSalvageOp(state, ctx))
  run(enqueueSkill(state, 'ai-expert', 1, ctx.skills))
  claim('first-skill')
  run(assignAiMining(state, 'sandcat', 'basic', 'belt-fortune', ctx))
  claim('first-ai')
  assert(cancelAiTask(state, 'sandcat', ctx))
  run(learnBlueprint(state, ctx, 'bp-ammo-kinetic'))
  run(startManufacturing(state, 'bp-ammo-kinetic', 'pilot', ctx))
  claim('first-produce')
  const good = [...ctx.marketGoods.values()].find(g => g.playerSellable !== false && state.warehouse.items[g.refId] > 0)
  assert(good)
  assert(placeSellOrder(state, ctx, good.key, Math.max(1, Math.round(good.basePrice ?? 1)), 1))
  claim('first-order')
  run(learnBlueprint(state, ctx, 'sbp-sandcat'))
  run(startManufacturing(state, 'sbp-sandcat', 'pilot', ctx))
  until(() => claimableFirstTasks(state, ctx).some(task => task.id === 'first-ship'), '造船交付')
  if (!lateClaim) claim('first-ship')
  assert.equal(ctx.galaxies.size, 20)
  while (state.exploredGalaxies.length < ctx.galaxies.size - 1) {
    const next = frontierGalaxyIds(state, ctx).find(id => id !== ANCIENT_STATION_GALAXY_ID)
    assert(next)
    run(startScan(state, next, ctx))
    advance(state.scanning.finishAtGameMs - state.gameMs)
    assert(state.exploredGalaxies.includes(next))
  }
  acknowledgeScanView(state)
  run(startScan(state, ANCIENT_STATION_GALAXY_ID, ctx))
  advance(state.scanning.finishAtGameMs - state.gameMs - LAST_SCAN_MS)
  run(stopScan(state, ctx))
  assert.equal(state.exploredGalaxies.length, 19)
  assert.equal(!!state.importantTasks[TASK_FIND_HUMANS], !lateClaim)
  assert(!state.playerStation?.discovered)
  for (const id of commsPopupQueue(state)) assert(dismissCommsPopup(state, id))
  return state
}
