import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { assignAiMining, assignAiSalvage } from '../src/ai/assign'
import { aiEfficiency } from '../src/ai/cores'
import { aiTaskView } from '../src/ai/view'
import { advanceGame } from '../src/engine'
import { addShipToFleet } from '../src/fleetBook'
import { haulFleetLoadOf } from '../src/hauling/load'
import { refineBaseParamsOf, refineRunViews, startRecycleRun, startRefineRun, startUnboxRun } from '../src/industry'
import { addWare, cargoCapacityM3Of, countWare } from '../src/inventory'
import { labCycleMsOf } from '../src/lab'
import { calcBuildDurationMs, manufacturingRunViews, setManufacturingLoop, startManufacturing } from '../src/manufacturing'
import { advanceMining, beltYieldRows, getMiningParams, miningStatus, startMining } from '../src/mining'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { HOUR, masteryId, type MasteryKey } from '../src/playerStation/masteryRate'
import { injectWeekendWreck, weekendWreckDensityOf } from '../src/salvage'
import { advanceSalvageOp, pullOneWreck, salvageFleetCyclesOf, startSalvageOp } from '../src/salvaging'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { simulateOffline } from '../src/simulation'
import type { GameState } from '../src/state'
import { workDurationMs, workRate } from '../src/workRate'
import { anomaly, belt, galaxy, makeTestCtx, moduleDef, ore, ship } from './helpers'
import { createCommandReadyState } from './helpers/command-ready'
import { finishDeparture } from './helpers/departure-ready'

const scrap = 'galaxy-scrap'

function world() {
  const ctx = makeTestCtx({
    quietEvents: true, marketGoods: [],
    ships: [ship('sandcat', { cargo: 800, cycle: 12, perCycle: 10 }), ship('fast', { cargo: 800, cycle: 6, perCycle: 7 })],
    galaxies: [galaxy(scrap, '废场')],
    edges: [{ from: 'galaxy-hub', to: scrap, travelMinutes: 2 }],
    anomalies: [anomaly('ano-scrap', scrap, { threat: 40 })],
    modules: [moduleDef('fast-rig', 'salvager', 0, { salvageCycleMs: 1000 }),
      moduleDef('slow-rig', 'salvager', 0, { salvageCycleMs: 2500 })],
    items: (['gas', 'ice'] as const).map(kind => ({ ...ore(kind, { refine: [{ mineralId: 'min-a', perOre: 1 }] }), kind })),
    belts: [belt('gas', 'gas'), belt('ice', 'ice')],
  })
  ctx.stationPreview = true
  ctx.balance.richVeinChance = 0
  const state = createCommandReadyState({ nowWallMs: 0, seed: 42 })
  state.skills.trained['ai-expert'] = 5
  state.aiCores.basic = 4
  state.exploredGalaxies.push(scrap)
  state.galaxyWrecks[scrap] = { density: 100, rare: 0 }
  const leader = state.shipId
  const escort = addShipToFleet(state, 'fast')
  const ai = addShipToFleet(state, 'fast')
  state.preparationSquads = { combat: [leader, escort] }
  return { state, ctx, leader, escort, ai }
}

function mastered(state: GameState, ...keys: MasteryKey[]) {
  const station = state.playerStation = createPlayerStationGame()
  station.active = station.discovered = true
  for (const key of keys) station.research.archives[masteryId(key)] = { progressMs: 3000 * HOUR, completed: true }
}

describe('玩家作业精研与整枚药效', () => {
  it('只扩实际舱容，按每船剩余空间装货，药剂不扩舱或改变承运要求', () => {
    const { state, ctx, leader, escort } = world()
    state.fleet[leader]!.fitted.low = ['mod-b']
    state.fleet[leader]!.cargo['ore-a'] = 100
    const before = cargoCapacityM3Of(state, ctx, leader)
    mastered(state, 'cargo')
    state.workBoost = { active: { key: 'mining', remainingMs: HOUR } }
    expect(before).toBe(1040)
    expect(cargoCapacityM3Of(state, ctx, leader)).toBe(1202)
    expect(cargoCapacityM3Of(state, ctx, escort)).toBe(924)
    expect(haulFleetLoadOf(state, ctx, [leader, escort], 1900)).toMatchObject({ capacityM3: 2026, loadedM3: 1900 })
    expect(() => haulFleetLoadOf(state, ctx, [leader, escort], 2027)).toThrow('hauling-load-invalid-volume')
  })

  it.each(['belt-a', 'gas', 'ice'])('%s 主控和随行舰共用一次乘区，单次采量和站内单次抽样不变', beltId => {
    const { state, ctx, leader, escort } = world()
    expect(startMining(state, beltId, ctx).ok).toBe(true)
    finishDeparture(state, ctx)
    const before = getMiningParams(state, ctx)!
    const hourly = beltYieldRows(state, ctx, ctx.belts.get(beltId)!)![0]!.perHour
    mastered(state, 'mining')
    state.workBoost = { active: { key: 'mining', remainingMs: HOUR } }
    const rate = 1.155 * 1.25
    expect(getMiningParams(state, ctx)!.effectiveCycleMs).toBeCloseTo(before.cycleMs / rate)
    expect(beltYieldRows(state, ctx, ctx.belts.get(beltId)!)![0]!.perHour).toBeCloseTo(hourly * rate)
    const sample = structuredClone(state)
    advanceMining(sample, before.cycleMs, ctx, { singleCycle: true })
    expect(sample.mining.cycleAccMs).toBe(0)
    const due = miningStatus(state, ctx).remainingMs!
    advanceGame(state, due - 1, ctx)
    expect(state.fleet[leader]!.cargo).toEqual({})
    advanceGame(state, 1, ctx)
    expect(state.fleet[leader]!.cargo[before.ore.id]).toBe(before.unitsPerCycle)
    expect(state.fleet[escort]!.cargo[before.ore.id]).toBe(2 * getMiningParams(state, ctx, { shipId: escort })!.unitsPerCycle)
  })

  it('半途到期后主控、随队、独立 AI 各自保留进度，在线和有效离线相同', () => {
    const { state, ctx, leader, escort, ai } = world()
    expect(startMining(state, 'belt-a', ctx).ok).toBe(true)
    finishDeparture(state, ctx)
    expect(assignAiMining(state, ai, 'basic', 'belt-a', ctx).ok).toBe(true)
    state.workBoost = { active: { key: 'mining', remainingMs: 4000 } }
    const aiCycle = Math.ceil(6000 / aiEfficiency(state, ctx, 'basic'))
    expect(aiTaskView(state, ctx, ai)!.remainingMs).toBe(aiCycle - 1000)
    expect(miningStatus(state, ctx).remainingMs).toBe(11_000)
    const offline = structuredClone(state)
    advanceGame(state, 3999, ctx)
    const loaded = loadSaveFile(serializeSaveFile(state, 0)).state
    advanceGame(loaded, 1, ctx)
    expect(loaded.workBoost?.active).toBeUndefined()
    expect(loaded.mining.cycleAccMs).toBe(5000)
    expect(loaded.mining.shipProgress?.[escort]?.cycleAccMs).toBe(5000)
    expect(loaded.aiAssignments[ai]!.task).toMatchObject({ cycleAccMs: 5000 })
    advanceGame(loaded, 7000, ctx)
    expect(loaded.fleet[leader]!.cargo['ore-a']).toBe(10)
    expect(loaded.fleet[escort]!.cargo['ore-a']).toBe(14)
    const totalWork = Math.max(12_000, aiCycle)
    advanceGame(loaded, totalWork - 12_000, ctx)
    simulateOffline(offline, 0, totalWork - 1000, ctx)
    expect(loaded.fleet[ai]!.cargo['ore-a']).toBe(Math.floor(totalWork / aiCycle) * 7)
    for (const uid of [leader, escort, ai]) expect(offline.fleet[uid]!.cargo).toEqual(loaded.fleet[uid]!.cargo)
  })

  it('采掘药在返航时照常计时，不能缩短航程', () => {
    const { state, ctx } = world()
    ctx.balance.mining.localLegMs = 30_000
    expect(startMining(state, 'belt-a', ctx).ok).toBe(true)
    finishDeparture(state, ctx)
    state.fleet[state.shipId]!.cargo['ore-a'] = 800
    state.mining.phase = 'returning'
    const leg = miningStatus(state, ctx).remainingMs!
    expect(leg).toBeGreaterThan(900)
    state.workBoost = { active: { key: 'mining', remainingMs: 500 } }
    advanceGame(state, 900, ctx)
    expect(miningStatus(state, ctx).remainingMs).toBe(leg - 900)
    expect(state.workBoost?.active).toBeUndefined()
  })

  it('打捞只加速各自时钟，跨药效、重读后同舰异速与同速多台均不丢拍', () => {
    const { state, ctx, leader, escort } = world()
    state.fleet[leader]!.fitted.high = ['fast-rig', 'fast-rig']
    state.fleet[escort]!.fitted.high = ['slow-rig']
    expect(startSalvageOp(state, scrap, ctx).ok).toBe(true)
    finishDeparture(state, ctx)
    state.workBoost = { active: { key: 'salvage', remainingMs: 1000 } }
    expect(salvageFleetCyclesOf(state, ctx, false, 'elapsed')[2]).toBeCloseTo(2500 / 1.3)
    const direct = structuredClone(state)
    advanceGame(direct, 2200, ctx)
    advanceGame(state, 777, ctx)
    const loaded = loadSaveFile(serializeSaveFile(state, 0)).state
    advanceGame(loaded, 1423, ctx)
    expect(loaded.firstStats?.salvageRuns).toBe(5)
    expect(loaded.salvaging.deviceAccMs).toEqual(direct.salvaging.deviceAccMs)
    expect(Object.values(loaded.salvaging.deviceAccMs)).toEqual([500, 500, 0])
    expect(loaded.fleet[escort]!.cargo).toEqual(direct.fleet[escort]!.cargo)
    expect(loaded.galaxyWrecks).toEqual(direct.galaxyWrecks)
  })

  it('多船打捞满研加药共用有限残骸池，收尽后无重复入舱', () => {
    const ctx = buildSimContext()
    const state = createCommandReadyState({ nowWallMs: 0, seed: 42 })
    const hub = 'galaxy-hub'
    const leader = state.shipId
    const escort = addShipToFleet(state, state.fleet[leader]!.defId!)
    state.preparationSquads = { combat: [leader, escort] }
    for (const uid of [leader, escort]) state.fleet[uid]!.fitted.high = ['mod-salvager-1', 'mod-salvager-1']
    expect(startSalvageOp(state, hub, ctx).ok).toBe(true)
    finishDeparture(state, ctx)
    const cycle = salvageFleetCyclesOf(state, ctx)[0]!
    const control = structuredClone(state)
    injectWeekendWreck(control, hub, 1e6, 'H')
    const stock = pullOneWreck(control, ctx, hub, cycle)!.volumeM3 * 3 + 1
    mastered(state, 'salvage')
    injectWeekendWreck(state, hub, stock, 'H')
    state.workBoost = { active: { key: 'salvage', remainingMs: HOUR } }
    const due = workDurationMs(state, 'salvage', cycle)
    expect(due).toBeCloseTo(cycle / (1.155 * 1.3), -1)
    // 单独推进作业，隔离残骸的自然衰减。
    state.gameMs += due - 1
    advanceSalvageOp(state, due - 1, ctx)
    expect(weekendWreckDensityOf(state, hub)).toBe(stock)
    state.gameMs++
    advanceSalvageOp(state, 1, ctx)
    expect(state.firstStats?.salvageRuns).toBe(4)
    expect(weekendWreckDensityOf(state, hub)).toBe(0)
    expect([leader, escort].reduce((sum, uid) => sum + (state.fleet[uid]!.cargo['wreck-h-hi'] ?? 0), 0)).toBe(stock)
  })

  it('独立 AI 先取核心效率再加速，慢速打捞器不等下一次快速打捞', () => {
    const { state, ctx, ai } = world()
    state.fleet[ai]!.fitted.high = ['fast-rig', 'slow-rig']
    expect(assignAiSalvage(state, ai, 'basic', scrap, ctx).ok).toBe(true)
    advanceGame(state, aiTaskView(state, ctx, ai)!.remainingMs!, ctx)
    const eff = aiEfficiency(state, ctx, 'basic')
    state.workBoost = { active: { key: 'salvage', remainingMs: 1000 } }
    expect(aiTaskView(state, ctx, ai)!.remainingMs).toBe(workDurationMs(state, 'salvage', Math.ceil(1000 / eff)))
    const due = Math.ceil(2500 / eff) - 300
    advanceGame(state, due - 1, ctx)
    expect(state.firstStats?.salvageRuns).toBe(2)
    expect(aiTaskView(state, ctx, ai)!.remainingMs).toBe(1)
    advanceGame(state, 1, ctx)
    expect(state.firstStats?.salvageRuns).toBe(3)
  })
})

describe('个人工业和核心接管产线', () => {
  it.each([8, 32])('%i 小时有效离线只加速最初八小时，超限不计，逐小时推进结果相同', hours => {
    const { state, ctx } = world()
    const bp = ctx.blueprints.get('bp-a')!
    state.learnedRecipes = [bp.id]
    state.warehouse.items['min-a'] = 5000
    if (hours === 32) {
      state.skills.trained['offline-ops'] = 5
      state.skills.trained['unattended-dispatch'] = 5
    }
    setManufacturingLoop(state, bp.id, true)
    expect(startManufacturing(state, bp.id, 'pilot', ctx).ok).toBe(true)
    state.workBoost = { active: { key: 'industry', remainingMs: 8 * HOUR } }
    const offline = structuredClone(state)
    simulateOffline(offline, 0, 48 * HOUR, ctx)
    for (let n = 0; n < hours; n++) advanceGame(state, HOUR, ctx)
    expect(offline.gameMs).toBe(hours * HOUR)
    expect(offline.workBoost).toBeUndefined()
    expect(offline.moduleBay['mod-a']).toBe((hours + 2) * 6)
    expect(offline.moduleBay).toEqual(state.moduleBay)
    expect(offline.manufacturingRuns).toEqual(state.manufacturingRuns)
    expect(offline.warehouse.items).toEqual(state.warehouse.items)
  })

  it('精炼与回收同时开工，工业药在半批时到期，不补算整批或加速回收', () => {
    const { state, ctx } = world()
    state.warehouse.items['ore-a'] = 100
    state.warehouse.items['wreck-ano-scrap'] = 1000
    expect(startRefineRun(state, 'ore-a', 'pilot', ctx).ok).toBe(true)
    expect(startRecycleRun(state, 'wreck-ano-scrap', 'basic', ctx).ok).toBe(true)
    const recycle = state.refineRuns[1]!.cycleMs
    state.workBoost = { active: { key: 'industry', remainingMs: 2400 } }
    expect(refineRunViews(state, ctx)[0]!.remainingMs).toBe(5400)
    advanceGame(state, 2400, ctx)
    expect(refineRunViews(state, ctx)[0]).toMatchObject({ percent: 50, remainingMs: 3000 })
    expect(refineRunViews(state, ctx)[1]!.remainingMs).toBe(recycle - 2400)
    state.workBoost = { active: { key: 'salvage', remainingMs: 1000 } }
    advanceGame(state, 3000, ctx)
    expect(countWare(state, 'ore-a')).toBe(90)
    expect(refineRunViews(state, ctx)[1]!.remainingMs).toBe(recycle - 5700)
  })

  it.each(['pilot', 'basic'] as const)('%s 精炼和残骸回收各吃一项精研，只用本工序的药，出矿率不变', worker => {
    const { state, ctx } = world()
    state.warehouse.items['ore-a'] = 1000
    state.warehouse.items['wreck-ano-scrap'] = 1000
    const wreck = ctx.items.get('wreck-ano-scrap')!
    const oreDef = ctx.items.get('ore-a')!
    state.skills.trained['furnace-expansion'] = 2
    state.skills.trained['core-smelting'] = 3
    state.skills.trained['salvage-recycling'] = 2
    const preview = { state, ctx, worker }
    const ordinary = refineBaseParamsOf(oreDef, preview)
    const recycle = refineBaseParamsOf(wreck, preview)
    mastered(state, 'refine', 'salvage')
    state.workBoost = { active: { key: 'industry', remainingMs: HOUR } }
    expect(startRefineRun(state, oreDef.id, worker, ctx).ok).toBe(true)
    const view = refineRunViews(state, ctx)[0]!
    expect(view.batchUnits).toBe(ordinary.batchUnits)
    expect(view.cycleMs).toBeCloseTo(ordinary.cycleMs / 1.155 / 1.25)
    expect(view.cycleMs).toBe(refineBaseParamsOf(oreDef, preview).cycleMs)
    expect(refineBaseParamsOf(wreck, preview).cycleMs).toBeCloseTo(recycle.cycleMs / 1.155)
    advanceGame(state, view.remainingMs, ctx)
    expect(countWare(state, oreDef.id)).toBe(1000 - ordinary.batchUnits)
    expect(countWare(state, 'min-a')).toBe(Math.ceil(ordinary.batchUnits * 2 * 1.2))
    state.workBoost = { active: { key: 'salvage', remainingMs: HOUR } }
    expect(startRecycleRun(state, wreck.id, worker, ctx).ok).toBe(true)
    const run = refineRunViews(state, ctx).find(r => r.recipe === 'recycle')!
    expect(run.cycleMs).toBeCloseTo(recycle.cycleMs / 1.155 / 1.3)
    expect(run.cycleMs).toBe(refineBaseParamsOf(wreck, preview).cycleMs)
    expect(refineBaseParamsOf(oreDef, preview).cycleMs).toBeCloseTo(ordinary.cycleMs / 1.155)
    advanceGame(state, run.remainingMs, ctx)
    expect(countWare(state, wreck.id)).toBe(1000 - recycle.batchUnits)
  })

  it.each(['pilot', 'basic'] as const)('%s 半批制造跨到期和重读，后续循环按正常时长、正常耗料和产量结算', worker => {
    const ctx = buildSimContext()
    ctx.stationPreview = true
    const state = createCommandReadyState({ nowWallMs: 0, seed: 7 })
    state.skills.trained['ai-expert'] = 5
    state.aiCores.basic = 1
    const bp = ctx.blueprints.get('bp-part-circuit')!
    for (const mat of bp.materials) addWare(state, mat.itemId, mat.count * 2)
    setManufacturingLoop(state, bp.id, true, 2)
    expect(startManufacturing(state, bp.id, worker, ctx).ok).toBe(true)
    const base = state.manufacturingRuns[0]!.durationMs
    advanceGame(state, 1000, ctx)
    state.workBoost = { active: { key: 'industry', remainingMs: 2000 } }
    expect(manufacturingRunViews(state, ctx)[0]!.remainingMs).toBe(base - 1500)
    advanceGame(state, 900, ctx)
    const loaded = loadSaveFile(serializeSaveFile(state, 0)).state
    advanceGame(loaded, base - 2401, ctx)
    expect(countWare(loaded, bp.itemId!)).toBe(0)
    expect(manufacturingRunViews(loaded, ctx)[0]!.remainingMs).toBe(1)
    advanceGame(loaded, 1, ctx)
    expect(countWare(loaded, bp.itemId!)).toBe(bp.outputUnits)
    expect(manufacturingRunViews(loaded, ctx)[0]!.remainingMs).toBe(base)
    advanceGame(loaded, base, ctx)
    expect(countWare(loaded, bp.itemId!)).toBe(2 * bp.outputUnits!)
    for (const mat of bp.materials) expect(countWare(loaded, mat.itemId)).toBe(0)
    expect(loaded.manufacturingRuns).toHaveLength(0)
  })

  it('装配与造船预估和实际交付一致，站内取到的配方工时保持原值', () => {
    for (const id of ['bp-a', 'sbp-a']) {
      const { state, ctx } = world()
      const bp = ctx.blueprints.get(id) ?? ctx.shipBlueprints.get(id)!
      state.learnedRecipes = [id]
      state.skills.trained['industrial-automation'] = 3
      for (const mat of bp.materials) addWare(state, mat.itemId, mat.count)
      const base = calcBuildDurationMs(state, ctx, bp)
      mastered(state, 'make')
      state.workBoost = { active: { key: 'industry', remainingMs: 2000 } }
      const due = calcBuildDurationMs(state, ctx, bp, 'pilot')
      expect(calcBuildDurationMs(state, ctx, bp)).toBe(base)
      expect(due).toBeCloseTo(base * 0.85 / 1.155 - 500, -1)
      expect(startManufacturing(state, id, 'pilot', ctx).ok).toBe(true)
      expect(manufacturingRunViews(state, ctx)[0]!.remainingMs).toBe(due)
      advanceGame(state, due - 1, ctx)
      expect(state.manufacturingRuns).toHaveLength(1)
      advanceGame(state, 1, ctx)
      expect(state.manufacturingRuns).toHaveLength(0)
      if (id === 'bp-a') expect(state.moduleBay['mod-a']).toBe(1)
      else expect(state.shipStore?.sandcat2).toBe(1)
    }
  })

  it('货柜拆解、制药不吃精研或工业与回收药', () => {
    const ctx = buildSimContext()
    ctx.stationPreview = true
    const state = createCommandReadyState({ nowWallMs: 0, seed: 5 })
    const box = [...ctx.items.values()].find(x => x.kind === 'container')!
    const recipe = [...ctx.labRecipes.values()][0]!
    const cycle = labCycleMsOf(state, ctx, recipe, 'pilot')
    addWare(state, box.id, 3)
    expect(startUnboxRun(state, ctx, box.id, 'pilot').ok).toBe(true)
    const unbox = refineRunViews(state, ctx)[0]!.cycleMs
    mastered(state, 'refine', 'make', 'salvage')
    expect(workRate(state, 'make')).toBeCloseTo(1.155)
    for (const key of ['industry', 'salvage'] as const) {
      state.workBoost = { active: { key, remainingMs: 1000 } }
      expect(labCycleMsOf(state, ctx, recipe, 'pilot')).toBe(cycle)
      advanceGame(state, 1000, ctx)
    }
    expect(refineRunViews(state, ctx)[0]).toMatchObject({ cycleMs: unbox, remainingMs: unbox - 2000 })
  })
})
