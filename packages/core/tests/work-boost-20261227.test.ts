import { describe, expect, it } from 'vitest'
import { buildSimContext, L10N } from '@whale/data'
import { startBattleFor } from '../src/combat'
import { consumableStockOf, useSynapticAccelerant } from '../src/consumables'
import { advanceGame } from '../src/engine'
import { addShipToFleet } from '../src/fleetBook'
import { startRecycleRun } from '../src/industry/refining/recycle'
import { startRefineRun } from '../src/industry/refining/start'
import { addItem, addWare, countItem, countWare, visibleItemDefs } from '../src/inventory'
import { advanceLab, labCycleMsOf, labRecipeUnlocked, labRunViews, setLabLoop, startLabRun, stopLabRun } from '../src/lab'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { newSettleStats } from '../src/settleStats'
import { simulateOffline } from '../src/simulation'
import { createInitialState, type GameState } from '../src/state'
import { workBoostRate } from '../src/workBoost'
import { WORK_BOOST_MS, WORK_BOOST_KEYS, WORK_BOOSTS, type WorkBoostKey } from '../src/workBoostModel'
import { prepareWorkBoostStep, finishWorkBoostStep, workBoostCommand, workBoostView } from '../src/workBoostRuntime'
import { APPROVED_WORK_BOOST_IDS, WORK_BOOST_COPY } from './helpers/approved-static-content-20261104'

const ctx = { ...buildSimContext(), stationPreview: true }
const off = { ...ctx, stationPreview: false }
const hour = 3_600_000
const beltId = [...ctx.belts.values()].find(b => b.oreId === 'ore-veldspar')!.id
const miningId = WORK_BOOSTS.mining.itemId
const industryId = WORK_BOOSTS.industry.itemId
const recipes = [
  ['fire', 1.12, 15_100_000, { 'gas-ionstorm': 80000, 'ice-darkstar': 40000, 'min-darkiron': 5000 }],
  ['guard', .9, 15_100_000, { 'gas-phosphor': 40000, 'ice-marrow': 80000, 'min-darkiron': 5000 }],
  ['mining', 1.25, 8_060_000, { 'gas-neon': 80000, 'ice-frost': 80000, 'min-starcore': 12000 }],
  ['salvage', 1.3, 8_220_000, { 'gas-neon': 80000, 'ice-marrow': 40000, 'min-starcore': 12000 }],
  ['industry', 1.25, 11_940_000, { 'gas-aurora': 30000, 'ice-darkstar': 30000, 'min-isotope': 60000 }],
] as const

function fresh() {
  const state = createInitialState({ seed: 61, nowWallMs: 0 })
  for (const site of ctx.stations.values()) state.stationSites[site.id] = { stage: site.tiers.length, delivered: {} }
  state.aiCores.basic = 3
  state.skills.trained[ctx.balance.aiCore.skillId] = 5
  return state
}
function reload(s: GameState) { return loadSaveFile(serializeSaveFile(s, 0)).state }
function authorize(s: GameState, key: WorkBoostKey, limit = 1, reserve = 0) {
  expect(workBoostCommand(s, ctx, { kind: 'authorize', key, limit, reserve })).toEqual({ ok: true })
}
function use(s: GameState, key: WorkBoostKey) { return workBoostCommand(s, ctx, { kind: 'use', key }) }
function line(s: GameState, durationMs: number) {
  s.manufacturingRuns.push({ active: true, id: 1, worker: 'pilot', blueprintId: 'bp-part-frame',
    finishAtGameMs: s.gameMs + durationMs, durationMs })
}

describe('实验室作业药', () => {
  it('只开放五种，旧档没有自动授权，本机关闭时不可见、不可制、不可用', () => {
    const s = fresh()
    expect(WORK_BOOST_KEYS.map(k => WORK_BOOSTS[k].itemId)).toEqual(APPROVED_WORK_BOOST_IDS)
    expect(WORK_BOOST_MS).toBe(8 * hour)
    expect(reload(s).workBoost).toBeUndefined()
    for (const key of WORK_BOOST_KEYS) {
      const id = WORK_BOOSTS[key].itemId
      const r = ctx.labRecipes.get(id)!
      expect(ctx.marketGoods.has(id)).toBe(false)
      expect(visibleItemDefs(off).some(d => d.id === id)).toBe(false)
      expect(visibleItemDefs(ctx).some(d => d.id === id)).toBe(true)
      expect(labRecipeUnlocked(s, off, r)).toBe(false)
      addWare(s, id, 2)
      expect(startLabRun(s, off, id, 'pilot')).toMatchObject({ ok: false, errorId: 'ui.workBoost.016' })
      expect(workBoostCommand(s, off, { kind: 'use', key }).ok).toBe(false)
      expect(workBoostCommand(s, off, { kind: 'authorize', key, limit: 1, reserve: 0 }).ok).toBe(false)
      expect(countWare(s, id)).toBe(2)
      expect(workBoostRate(s, key)).toBe(1)
    }
    expect(s.workBoost).toBeUndefined()
  })
  it.each(recipes)('%s 按整份投料，短料不扣，取消退料，成品和药效相符', (key, rate, cost, bill) => {
    const s = fresh(), id = WORK_BOOSTS[key].itemId
    const item = ctx.items.get(id)!, recipe = ctx.labRecipes.get(id)!
    expect(item).toMatchObject({ kind: 'consumable', baseSellPriceIsk: cost, unitM3: .01, unreleased: true })
    expect(item.name).toBe(L10N[WORK_BOOST_COPY[id].name].zh)
    expect(item.description).toBe(L10N[WORK_BOOST_COPY[id].description].zh)
    expect(recipe).toMatchObject({ category: 'accelerant', outputUnits: 1, outputItemId: id, name: item.name, cycleMs: hour / 2 })
    expect(Object.fromEntries(recipe.materials.map(m => [m.itemId, m.units]))).toEqual(bill)
    expect(recipe.materials.reduce((v, m) => v + m.units * ctx.marketGoods.get(m.itemId)!.basePrice, 0)).toBe(cost)
    for (const [mat, units] of Object.entries(bill)) s.warehouse.items[mat] = units
    const last = recipe.materials.at(-1)!.itemId
    s.warehouse.items[last]--
    const short = { ...s.warehouse.items }
    expect(startLabRun(s, ctx, id, 'pilot').ok).toBe(false)
    expect(s.warehouse.items).toEqual(short)
    s.warehouse.items[last]++
    s.skills.trained['industrial-automation'] = 5
    expect(startLabRun(s, ctx, id, 'pilot').ok).toBe(true)
    expect(s.labRuns![0].cycleMs).toBe(hour / 2 * .75)
    const saved = reload(s)
    expect(stopLabRun(saved, ctx, saved.labRuns![0].id).ok).toBe(true)
    expect(saved.warehouse.items).toMatchObject(bill)
    s.gameMs = s.labRuns![0].finishAtGameMs
    advanceLab(s, ctx)
    expect(countWare(s, id)).toBe(1)
    expect(use(s, key).ok).toBe(true)
    expect(countWare(s, id)).toBe(0)
    for (const other of WORK_BOOST_KEYS) expect(workBoostRate(s, other)).toBe(other === key ? rate : 1)
    expect(use(s, key).ok).toBe(false)
    expect(s.workBoost).toEqual({ active: { key, remainingMs: 8 * hour } })
  })
  it('同种续时，异种仅可排队，保留突触加速剂时钟，切船读档不复制', () => {
    const s = fresh()
    addWare(s, 'synaptic-accelerant', 1)
    expect(useSynapticAccelerant(s).ok).toBe(true)
    addItem(s, miningId, 1)
    addWare(s, miningId, 2)
    addWare(s, industryId, 1)
    expect(use(s, 'mining').ok).toBe(true)
    expect(countItem(s, miningId)).toBe(0)
    advanceGame(s, 4000, ctx)
    expect(use(s, 'mining').ok).toBe(true)
    expect(use(s, 'industry')).toMatchObject({ ok: false, errorId: 'ui.workBoost.017' })
    expect(s.skillBoostUntilMs).toBe(24 * hour)
    expect(workBoostRate(s, 'mining')).toBe(1.25)
    expect(s.workBoost?.active?.remainingMs).toBe(16 * hour - 4000)
    s.shipId = addShipToFleet(s, 'whale')
    authorize(s, 'industry')
    const next = reload(s)
    expect(next.workBoost).toEqual(s.workBoost)
    expect(consumableStockOf(next, miningId)).toBe(1)
    expect(countWare(next, industryId)).toBe(1)
    finishWorkBoostStep(next, 16 * hour - 4000)
    advanceGame(next, 500, ctx)
    expect(workBoostRate(next, 'mining')).toBe(1)
    expect(countWare(next, industryId)).toBe(1)
    line(next, 60_000)
    advanceGame(next, 1000, ctx)
    expect(next.workBoost).toEqual({ active: { key: 'industry', remainingMs: 8 * hour - 1000 } })
    expect(countWare(next, industryId)).toBe(0)
  })
  it('校验存档键和整份授权，非法输入不能改动现有安排', () => {
    const s = fresh()
    authorize(s, 'guard', 2, 3)
    for (const [limit, reserve] of [[0, 0], [-1, 0], [.5, 0], [1, -1], [1, NaN], [Infinity, 1]]) {
      expect(workBoostCommand(s, ctx, { kind: 'authorize', key: 'fire', limit, reserve }).ok).toBe(false)
    }
    expect(s.workBoost?.renewal).toEqual({ key: 'guard', left: 2, reserve: 3 })
    expect(workBoostCommand(s, ctx, { kind: 'cancel' }).ok).toBe(true)
    expect(s.workBoost).toBeUndefined()
    Object.assign(s, { workBoost: { active: { key: 'toString', remainingMs: 20 }, renewal: { key: 'industry', left: 1, reserve: -1 } } })
    expect(reload(s).workBoost).toBeUndefined()
    Object.assign(s, { workBoost: { active: { key: 'guard', remainingMs: .5 }, renewal: { key: '__proto__', left: 1, reserve: 0 } } })
    expect(reload(s).workBoost).toBeUndefined()
  })
  it('关闭本机开关后退还在制原料和核心，已用药效暂停且不能续用', () => {
    const s = fresh()
    const recipe = ctx.labRecipes.get(industryId)!
    for (const mat of recipe.materials) addWare(s, mat.itemId, mat.units)
    expect(startLabRun(s, ctx, industryId, 'basic').ok).toBe(true)
    expect(s.aiCores.basic).toBe(2)
    expect(labRunViews(s, ctx)).toHaveLength(1)
    expect(labRunViews(s, off)).toHaveLength(0)
    addWare(s, industryId, 2)
    expect(use(s, 'industry').ok).toBe(true)
    authorize(s, 'industry')
    line(s, 3 * hour)
    const prior = structuredClone(s.workBoost)
    advanceGame(s, 2000, off)
    expect(workBoostRate(s, 'industry')).toBe(1)
    expect(s.workBoost).toEqual(prior)
    expect(s.labRuns).toHaveLength(0)
    expect(s.aiCores.basic).toBe(3)
    for (const mat of recipe.materials) expect(countWare(s, mat.itemId)).toBe(mat.units)
    expect(s.manufacturingRuns[0].finishAtGameMs).toBe(3 * hour)
    advanceGame(s, 2000, ctx)
    expect(workBoostRate(s, 'industry')).toBe(1.25)
    expect(s.workBoost?.active?.remainingMs).toBe(WORK_BOOST_MS - 2000)
    expect(countWare(s, industryId)).toBe(1)
  })
})

describe('按有效游戏时长和实际工序续用', () => {
  it('授权不会立即扣药。仅在有工作且库存高于保留量时启用，耗尽额度后停止', () => {
    const s = fresh()
    addWare(s, industryId, 3)
    authorize(s, 'industry', 2, 2)
    advanceGame(s, 100, ctx)
    expect(s.workBoost?.active).toBeUndefined()
    line(s, 100 * hour)
    advanceGame(s, 200, ctx)
    expect(countWare(s, industryId)).toBe(2)
    expect(workBoostView(s, ctx, 'industry')).toMatchObject({ canUse: false, dailyLimit: 1 })
    expect(use(s, 'industry').ok).toBe(false)
    finishWorkBoostStep(s, WORK_BOOST_MS - 200)
    advanceGame(s, 200, ctx)
    expect(s.workBoost).toEqual({ renewal: { key: 'industry', reserve: 2, left: 1 } })
    addItem(s, industryId, 1)
    advanceGame(s, 1, ctx)
    expect(countItem(s, industryId)).toBe(0)
    expect(s.workBoost?.renewal).toBeUndefined()
    finishWorkBoostStep(s, WORK_BOOST_MS - 1)
    addWare(s, industryId, 1)
    advanceGame(s, 1, ctx)
    expect(s.workBoost).toBeUndefined()
    expect(countWare(s, industryId)).toBe(3)
  })
  it('整段工时在药效截止处分开，正好收工不续下一份', () => {
    const s = fresh()
    line(s, 10_000)
    addWare(s, industryId, 3)
    use(s, 'industry')
    finishWorkBoostStep(s, WORK_BOOST_MS - 1000)
    const split = reload(s)
    advanceGame(s, 2000, ctx)
    advanceGame(split, 1000, ctx)
    advanceGame(split, 1000, ctx)
    expect(s.manufacturingRuns[0].finishAtGameMs).toBe(9750)
    expect(split.manufacturingRuns[0].finishAtGameMs).toBe(9750)
    expect(s.workBoost).toBeUndefined()
    use(s, 'industry')
    authorize(s, 'industry')
    finishWorkBoostStep(s, WORK_BOOST_MS - 6200)
    advanceGame(s, 6300, ctx)
    expect(s.manufacturingRuns).toHaveLength(0)
    expect(countWare(s, industryId)).toBe(1)
    expect(s.workBoost?.renewal?.left).toBe(1)
  })
  it('AI 副船出航不扣，抵达才扣一份，两个矿工共用时钟，停工继续计时', () => {
    const s = fresh()
    s.debugQuick = true
    const ids = [addShipToFleet(s, 'whale'), addShipToFleet(s, 'pioneer')]
    for (const id of ids) s.aiAssignments[id] = { coreType: 'basic', startedAtGameMs: 0,
      task: { kind: 'mining', phase: 'outbound', phaseAccMs: 0, cycleAccMs: 0, tripUnits: 0, beltId } }
    addWare(s, miningId, 2)
    authorize(s, 'mining', 2)
    const travel = prepareWorkBoostStep(s, ctx)
    expect(Number.isFinite(travel) && travel > 0).toBe(true)
    const continuous = structuredClone(s)
    advanceGame(s, travel, ctx)
    expect(countWare(s, miningId)).toBe(2)
    advanceGame(s, 200, ctx)
    advanceGame(continuous, travel + 200, ctx)
    expect(continuous.workBoost).toEqual(s.workBoost)
    expect(countWare(s, miningId)).toBe(1)
    for (const id of ids) expect(s.aiAssignments[id].task).toMatchObject({ phase: 'mining', cycleAccMs: 250 })
    s.aiAssignments = {}
    advanceGame(s, 100, ctx)
    expect(s.workBoost?.active?.remainingMs).toBe(WORK_BOOST_MS - 300)
  })
  it('回收炉和精炼炉按工序分开，拆箱、缺料、实验室均不触发续用', () => {
    const s = fresh()
    addWare(s, WORK_BOOSTS.salvage.itemId, 1)
    addWare(s, industryId, 1)
    const wreck = [...ctx.items.values()].find(item => item.kind === 'wreck')!.id
    addWare(s, wreck, 10000)
    expect(startRecycleRun(s, wreck, 'basic', ctx).ok).toBe(true)
    expect(workBoostView(s, ctx, 'salvage').working).toBe(true)
    expect(workBoostView(s, ctx, 'industry').working).toBe(false)
    s.refineRuns[0].recipe = 'unbox'
    expect(workBoostView(s, ctx, 'salvage').working).toBe(false)
    expect(workBoostView(s, ctx, 'industry').working).toBe(false)
    s.refineRuns = []
    const ore = 'ore-veldspar'
    addWare(s, ore, 10000)
    expect(startRefineRun(s, ore, 'pilot', ctx).ok).toBe(true)
    expect(workBoostView(s, ctx, 'industry').working).toBe(true)
    expect(workBoostView(s, ctx, 'salvage').working).toBe(false)
    s.warehouse.items[ore] = 0
    expect(workBoostView(s, ctx, 'industry').working).toBe(false)
    authorize(s, 'industry')
    advanceGame(s, 1000, ctx)
    expect(countWare(s, industryId)).toBe(1)
  })
  it('独立打捞和回收炉同期开工只扣最后一份，出航和无打捞器时不预支', () => {
    const s = fresh()
    const shipId = addShipToFleet(s, 'whale')
    s.debugQuick = true
    s.aiAssignments[shipId] = { coreType: 'basic', startedAtGameMs: 0, task: {
      kind: 'salvage', galaxyId: 'galaxy-hub', phase: 'outbound', phaseAccMs: 0, cycleAccMs: 0, deviceAccMs: {}, tripM3: 0,
    } }
    const id = WORK_BOOSTS.salvage.itemId
    addWare(s, id, 1)
    authorize(s, 'salvage', 2)
    expect(prepareWorkBoostStep(s, ctx)).toBe(Infinity)
    s.fleet[shipId].fitted.high = ['mod-salvager-1']
    const travel = prepareWorkBoostStep(s, ctx)
    expect(Number.isFinite(travel) && travel > 0).toBe(true)
    advanceGame(s, travel, ctx)
    expect(s.aiAssignments[shipId].task).toMatchObject({ phase: 'salvaging' })
    expect(countWare(s, id)).toBe(1)
    const wreck = [...ctx.items.values()].find(item => item.kind === 'wreck')!.id
    addWare(s, wreck, 10000)
    expect(startRecycleRun(s, wreck, 'basic', ctx).ok).toBe(true)
    const finish = s.refineRuns[0].finishAtGameMs
    advanceGame(s, 100, ctx)
    expect(s.aiAssignments[shipId].task).toMatchObject({ cycleAccMs: 130 })
    expect(s.refineRuns[0].finishAtGameMs).toBe(finish - 30)
    expect(countWare(s, id)).toBe(0)
    expect(s.workBoost?.renewal?.left).toBe(1)
    expect(s.logs.filter(l => l.textId === 'ui.workBoost.020')).toHaveLength(1)
  })
  it('实验室未交付不预支，交付后只加速余段。制药本身不加速', () => {
    const s = fresh()
    const recipe = ctx.labRecipes.get(industryId)!
    for (const mat of recipe.materials) addWare(s, mat.itemId, mat.units * 2)
    setLabLoop(s, industryId, true, 2)
    expect(startLabRun(s, ctx, industryId, 'basic').ok).toBe(true)
    expect(workBoostView(s, ctx, 'industry').working).toBe(false)
    const cycle = labCycleMsOf(s, ctx, recipe, 'basic')
    line(s, cycle * 3)
    authorize(s, 'industry', 2)
    advanceGame(s, cycle + 4000, ctx)
    expect(s.workBoost?.active?.remainingMs).toBe(WORK_BOOST_MS - 4000)
    expect(s.manufacturingRuns[0].finishAtGameMs).toBe(cycle * 3 - 1000)
    expect(s.labRuns![0].finishAtGameMs).toBe(2 * cycle)
    expect(countWare(s, industryId)).toBe(0)
  })
  it('居民多席共用一份，开工前共享仓已经断料不扣，补料后第一段即生效', () => {
    const s = fresh()
    s.exploredGalaxies = [...ctx.galaxies.keys()]
    const recipe = 'bp-repairkit-civ'
    s.learnedRecipes = [recipe]
    const g = s.playerStation = createPlayerStationGame()
    g.active = g.discovered = g.station.built = g.development.expanded = true
    g.station.cells = (['power', 'life-support', 'service', 'manufacturing', 'refinery', 'power'] as const)
      .map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
    g.development.levels = { 0: 2, 1: 3, 3: 2, 4: 2 }
    for (const p of g.population.people.slice(0, 6)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
    g.training.qualifications.fill('engineer', 0, 6)
    for (const project of ALL_STATION_RESEARCH) {
      const done = { progressMs: project.durationMs, completed: true }
      if (project.id === g.research.projectId) Object.assign(g.research, done)
      else g.research.archives[project.id] = done
    }
    const rt = new PlayerStationGameRuntime(s, ctx)
    for (const id of Object.keys(rt.manufacturingHost.recipe(recipe)!.input)) addWare(s, id, 1_000_000)
    const order = { kind: 'create', industry: 'manufacturing', recipe, batches: 4 }
    expect(rt.command('residentOrders', order)).toMatchObject({ ok: true })
    expect(g.workshop?.lanes.length).toBeGreaterThan(1)
    addWare(s, industryId, 3)
    authorize(s, 'industry', 2)
    s.warehouse.items['min-tritanium'] = 0
    advanceGame(s, 1000, ctx)
    expect(countWare(s, industryId)).toBe(3)
    expect(s.workBoost?.active).toBeUndefined()
    addWare(s, 'min-tritanium', 1_000_000)
    advanceGame(s, 1000, ctx)
    expect(countWare(s, industryId)).toBe(2)
    expect(s.workBoost?.active?.remainingMs).toBe(WORK_BOOST_MS - 1000)
    expect(g.workshop?.lanes.every(l => l.progressMs >= 1250)).toBe(true)
  })
  it.each(['fire', 'guard'] as const)('%s 只为实际出击续用，冻结、站内守卫和已结束的战斗不扣', key => {
    const s = fresh(), id = WORK_BOOSTS[key].itemId
    addWare(s, id, 2)
    authorize(s, key)
    const anomaly = [...ctx.anomalies.values()].find(a => !a.id.startsWith('wh-'))!
    const battle = startBattleFor(s, ctx, s.shipId, anomaly.id)!
    expect(battle).toBeTruthy()
    Object.assign(s.expedition, { active: true, phase: 'battle', battle, anomalyId: anomaly.id })
    expect(prepareWorkBoostStep(s, ctx, true)).toBe(Infinity)
    battle.ended = 'me'
    expect(prepareWorkBoostStep(s, ctx)).toBe(Infinity)
    Object.assign(battle, { ended: null, crew: { source: 'station' } })
    expect(prepareWorkBoostStep(s, ctx)).toBe(Infinity)
    delete battle.crew
    expect(countWare(s, id)).toBe(2)
    expect(prepareWorkBoostStep(s, ctx)).toBe(WORK_BOOST_MS)
    expect(countWare(s, id)).toBe(1)
  })
  it('32 小时上限，七天离线只扣四份，和分段读档相同，归来仅汇总一行', () => {
    const s = fresh()
    s.skills.trained['offline-ops'] = s.skills.trained['unattended-dispatch'] = 5
    line(s, 100 * hour)
    addWare(s, industryId, 9)
    authorize(s, 'industry', 8)
    expect(workBoostView(s, ctx, 'industry').dailyLimit).toBe(3)
    const stats = newSettleStats()
    let split = structuredClone(s)
    simulateOffline(s, 0, 7 * 24 * hour, ctx, undefined, { stats })
    for (const n of [3, 6, 7, 16]) {
      advanceGame(split, n * hour, ctx)
      split = reload(split)
    }
    expect(s.gameMs).toBe(32 * hour)
    expect(stats.workBoost).toEqual({ industry: 4 })
    expect(s.logs.filter(l => l.textId === 'ui.workBoost.020').map(l => l.textParams?.p2)).toEqual([4])
    expect(countWare(s, industryId)).toBe(5)
    expect(s.workBoost).toEqual({ renewal: { key: 'industry', left: 4, reserve: 0 } })
    expect(split.workBoost).toEqual(s.workBoost)
    expect(split.manufacturingRuns[0].finishAtGameMs).toBe(s.manufacturingRuns[0].finishAtGameMs)
    expect(countWare(split, industryId)).toBe(5)
    s.manufacturingRuns = []
    simulateOffline(s, 0, 1000, ctx, undefined, { stats })
    expect(stats.workBoost).toBeUndefined()
  }, 30_000)
})
