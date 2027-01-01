import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { addShipToFleet } from '../src/fleetBook'
import { createInitialState } from '../src/state'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { offlineCapMsOf, simulateOffline } from '../src/simulation'
import { newFrontier } from '../src/playerStation/frontierSave'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { cleanPlayerStationGame, createPlayerStationGame } from '../src/playerStation/gameSave'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import {
  prepareResearchSupply, refreshResearchSupply, releaseResearchSupply,
  researchFreeStock, researchSupplyPlan, RESEARCH_SUPPLY_WINDOW_MS,
} from '../src/playerStation/researchSupply'
import { cleanResidentOrders, residentOffers } from '../src/playerStation/residentOrders'
import { projectBill } from '../src/playerStation/residentOrdersStock'
import { advanceWorkshop, assignWorkshop, workStatus, workshopNext, workshopReserve } from '../src/playerStation/workshop'
import { addScienceBill } from '../src/playerStation/scienceCatalog'

const ctx = buildSimContext(), hour = 3600_000
const frame = 'part-frame', circuit = 'part-circuit', gyro = 'part-gyro', cable = 'part-cable'
const metal = 'min-tritanium', silver = 'min-pyerite', gel = 'min-mexallon', tungsten = 'min-nocxium'
const ore = 'ore-veldspar', red = 'ore-hemorphite'
const regular = { kind: 'create', industry: 'manufacturing', recipe: 'bp-' + circuit }
function station(items: Record<string, number> = { [silver]: 4000, [gel]: 1000 }) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261227 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.warehouse.items = { ...items }
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = g.development.expanded = true
  g.station.cells = (['power', 'life-support', 'service', 'manufacturing', 'refinery', 'power'] as const)
    .map((kind, cellIndex) => ({ cellIndex, kind, enabled: true }))
  g.development.levels = { 0: 2, 1: 3, 3: 2, 4: 2 }
  g.history.refiningPeak = 1
  for (const p of g.population.people.slice(0, 12)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  for (let index = 0; index < 10; index++) g.training.qualifications[index] = 'engineer'
  for (const project of ALL_STATION_RESEARCH) {
    const done = { progressMs: project.durationMs, completed: true }
    if (project.id === g.research.projectId) Object.assign(g.research, done)
    else g.research.archives[project.id] = done
  }
  g.security.sources.forEach(s => { s.cleared = true })
  g.frontier = newFrontier([true, true, true])
  return new Runtime(state, ctx)
}

function reload(rt: Runtime) {
  const state = loadSaveFile(serializeSaveFile(rt.state, 1)).state
  const restored = new Runtime(state, ctx)
  restored.validateContext()
  return restored
}

function work(rt: Runtime, ms: number) {
  assignWorkshop(rt)
  while (ms > 0 && Number.isFinite(workshopNext(rt))) {
    const step = Math.min(ms, workshopNext(rt))
    advanceWorkshop(rt, step)
    assignWorkshop(rt)
    ms -= step
  }
}

function study(rt: Runtime, project: string, kind = 'stock') {
  rt.g.station.cells.push({ cellIndex: 6, kind: 'research', enabled: true })
  rt.g.training.qualifications[10] = 'researcher'
  expect(rt.command('research', { kind: 'plan', projects: [project], level: 1, cellIndex: 6,
    personIndex: 10, supply: { kind, reserve: {} } })).toEqual({ ok: true })
}

describe('实验材料可用量与授权', () => {
  it('按实际未划拨数量保护复苏和工程，保留量取最高值，预览不改仓库', () => {
    const rt = station({ [circuit]: 2000 })
    const { g } = rt
    g.population.plan = { shipId: 'ship', remaining: 5, stopped: false }
    g.population.sourceMaterials[circuit] = 20
    g.delivery = { target: 'source', shipId: 'transport', cargo: { [circuit]: 10 }, durationMs: 10, progressMs: 0 }
    expect(researchFreeStock(rt)[circuit]).toBe(1980)
    delete g.population.plan
    delete g.delivery
    expect(rt.command('plan', { kind: 'hold-works', enabled: true }).ok).toBe(true)
    expect(rt.command('plan', { kind: 'schedule', work: 'build', facility: 'power', cellIndex: 6, level: 1 })).toEqual({ ok: true })
    const held = projectBill(rt)[circuit]
    expect(held).toBeGreaterThan(0)
    rt.state.warehouse.items[circuit] = held + 30
    const before = structuredClone(rt.state)
    expect(researchFreeStock(rt, circuit)).toBe(30)
    expect(researchFreeStock(rt, circuit, held + 10)).toBe(20)
    expect(researchSupplyPlan(rt, { [circuit]: 40 })).toEqual([
      { id: circuit, target: 40, free: 30, onWay: 0, planned: 0, short: 10 },
    ])
    expect(rt.state).toEqual(before)
  })

  it('同种零件合并抵扣返航和既有工单，不把到货预期当成现货', () => {
    const rt = station()
    const { g, state } = rt
    const shipId = addShipToFleet(state, 'whale-king')
    expect(rt.command('residentOrders', { ...regular, batches: 2 }).ok).toBe(true)
    g.shipLocks[shipId] = 'trade'
    g.trade = { version: 1, kind: 'parts', itemId: circuit, shipId, risk: 'open', status: 'running',
      filled: 15, amount: 15, gross: 0, runs: 1, trips: 1, quantity: 100, price: 1, budget: 100, reserve: 0,
      escortAfter: 0, leg: { phase: 'returning', units: 100, filled: 15, durationMs: 1000, progressMs: 0 } }
    const demand = { [circuit]: 45 }
    refreshResearchSupply(rt, demand)
    refreshResearchSupply(rt, demand)
    expect(researchFreeStock(rt, circuit)).toBe(0)
    expect(researchSupplyPlan(rt, demand)[0]).toMatchObject({ onWay: 15, planned: 20, short: 10 })
    expect(residentOffers(rt).map(o => o.count)).toEqual([2, 1])
    g.trade.leg!.phase = 'outbound'
    expect(residentOffers(rt).map(o => o.count)).toEqual([2, 3])
    g.trade.leg!.phase = 'returning'
    delete g.shipLocks[shipId]
    expect(residentOffers(rt).map(o => o.count)).toEqual([2, 3])
  })

  it('手动订单和已承诺的居民批次优先，停单只释放科研工位和未领材料', () => {
    const rt = station({ [silver]: 240, [gel]: 60 })
    expect(rt.command('manufacturing', { kind: 'assign', blueprintId: regular.recipe, cellIndex: 3, personIndex: 0,
      reserve: { [silver]: 40 }, batches: 2 }).ok).toBe(true)
    expect(rt.command('residentOrders', { ...regular, priority: 0, reserve: { [silver]: 40 }, batches: 2 }).ok).toBe(true)
    expect(researchFreeStock(rt, silver)).toBe(40)
    refreshResearchSupply(rt, { [circuit]: 80 }, false, { [silver]: 40 })
    expect(residentOffers(rt).map(o => o.count)).toEqual([2, 1])
    work(rt, 100)
    expect(workStatus(rt.g, 'r:bp-' + circuit).workers).toBe(0)
    expect(workStatus(rt.g, 'r1').workers).toBe(2)
    releaseResearchSupply(rt)
    expect(workStatus(rt.g, 'r:bp-' + circuit).working).toBe(0)
    expect(rt.g.orders?.list).toHaveLength(1)
    expect(rt.g.manufacturing.runs[0].personIndex).toBe(0)
    rt.advance(60_000)
    expect(rt.host.available(circuit)).toBe(40)
    expect(rt.host.available(silver)).toBe(80)
  })

  it('双席按先断料顺序使用稀缺共料，补制停在需求的整批边界', () => {
    const rt = station({ [silver]: 80, [gel]: 30 })
    const demand = { [cable]: 9, [circuit]: 10 }
    refreshResearchSupply(rt, demand)
    work(rt, 60_000)
    expect(rt.host.available(cable)).toBe(10)
    expect(rt.host.available(circuit)).toBe(0)
    rt.host.give({ [silver]: 20 })
    work(rt, 60_000)
    expect(rt.host.available(circuit)).toBe(10)
    expect(workStatus(rt.g).workers).toBe(0)
    releaseResearchSupply(rt)
    expect(rt.host.available(cable)).toBe(10)
  })

  it('矿物授权不动原矿，按零件限制精炼，副产物抵消下一炉且最低库存不动', () => {
    const rt = station({ [ore]: 400, [red]: 200, [silver]: 120, [metal]: 26 })
    const demand = { [gyro]: 10, [frame]: 10 }
    refreshResearchSupply(rt, demand)
    work(rt, 60_000)
    expect(rt.host.available(ore)).toBe(400)
    expect(rt.host.available(red)).toBe(200)
    refreshResearchSupply(rt, demand, { [gyro]: 10 }, { [red]: 200 })
    work(rt, 60_000)
    expect(rt.host.available(red)).toBe(200)
    refreshResearchSupply(rt, demand, true, { [red]: 100 })
    work(rt, 120_000)
    expect(rt.host.available(red)).toBe(100)
    expect(rt.host.available(ore)).toBe(400)
    expect(rt.host.available(tungsten)).toBe(7)
    expect(rt.host.available(metal)).toBe(0)
    expect(rt.host.available(gyro)).toBe(10)
    expect(rt.host.available(frame)).toBe(10)
  })

  it('未授权方向不能触发精炼，已授权的方向可等返仓后单独恢复', () => {
    const rt = station({ [red]: 200, [ore]: 500, [silver]: 100 })
    refreshResearchSupply(rt, { [gyro]: 10, [frame]: 20 }, { [gyro]: 10 })
    work(rt, 100_000)
    expect(rt.host.available(gyro)).toBe(10)
    expect(rt.host.available(ore)).toBe(500)
    expect(rt.host.available(frame)).toBe(0)
    rt.host.give({ [metal]: 126, [silver]: 40 })
    work(rt, 20_000)
    expect(rt.host.available(frame)).toBe(20)
  })

  it('共料先交给授权炼矿的课题，另一席不借同一份授权反复烧矿', () => {
    const rock = 'ore-scorched'
    const rt = station({ [rock]: 1000 })
    const demand = { [circuit]: 100, [cable]: 10 }
    refreshResearchSupply(rt, demand, { [cable]: 10 })
    assignWorkshop(rt)
    work(rt, workshopNext(rt))
    expect(rt.host.available(rock)).toBe(900)
    refreshResearchSupply(rt, demand, { [cable]: 10 })
    const copy = reload(rt)
    work(copy, 120_000)
    expect(copy.host.available(cable)).toBe(10)
    expect(copy.host.available(circuit)).toBe(0)
    expect(copy.host.available(rock)).toBe(900)
  })

  it('保护线出现缺口时不替别的订单补整仓，外单只需避开已进工位的一批', () => {
    const rt = station({ [ore]: 500 })
    refreshResearchSupply(rt, { [frame]: 10 }, true, { [metal]: 10000, [silver]: 10000 })
    work(rt, 120_000)
    expect(rt.host.available(ore)).toBe(500)
    rt.host.give({ [metal]: 400, [silver]: 120 })
    refreshResearchSupply(rt, { [frame]: 30 }, false, { [metal]: 80 })
    work(rt, 100)
    expect(workshopReserve(rt, metal)).toBe(180)
    releaseResearchSupply(rt)
    expect(workshopReserve(rt, metal)).toBe(0)
    expect(rt.host.available(metal)).toBe(400)
    expect(rt.g.workshop).toBeUndefined()
  })

  it('一次单等待自己仓库收到货，预计到货撤销后按原授权补回', () => {
    const rt = station()
    expect(rt.command('residentOrders', { ...regular, batches: 2 }).ok).toBe(true)
    prepareResearchSupply(rt, { [circuit]: 20 })
    assignWorkshop(rt)
    expect(residentOffers(rt).map(o => o.count)).toEqual([2])
    rt.g.orders!.list[0].paused = true
    work(rt, 60_000)
    expect(rt.host.available(circuit)).toBe(20)
    expect(rt.g.orders?.supply).toBeUndefined()
    expect(rt.g.orders?.list[0].paused).toBe(true)
  })
})

describe('居民科研补制接续与存档', () => {
  it('实跑双席只够一席的基板，另一席仅在新补的整组入库之后开工', () => {
    const rt = station({ [circuit]: 100, 'part-lens': 100, [gyro]: 100, [frame]: 200, [cable]: 200,
      [silver]: 400, [gel]: 100 })
    study(rt, 'mastery-fire', 'parts')
    rt.g.development.outer = true
    rt.g.development.levels[6] = 2
    rt.g.training.qualifications[11] = 'researcher'
    expect(rt.command('research', { kind: 'plan', second: true, projects: ['mastery-salvage'], level: 1,
      cellIndex: 6, personIndex: 11, supply: { kind: 'parts', reserve: {} } })).toEqual({ ok: true })
    expect(residentOffers(rt).filter(o => o.recipe === regular.recipe)).toHaveLength(1)
    rt.advance(500)
    const s = rt.g.research
    expect(s.progressMs).toBeGreaterThan(0)
    expect(s.archives['mastery-salvage']?.progressMs).toBe(0)
    expect(s.program?.spent[circuit]).toBe(100)
    expect(rt.host.available(circuit)).toBe(0)
    rt.advance(120_000)
    expect(s.archives['mastery-salvage']?.progressMs).toBeGreaterThan(0)
    expect(s.program?.spent[circuit]).toBe(200)
    expect(s.program?.waits['mastery-salvage']).toBeGreaterThan(500)
    expect(rt.host.available(silver)).toBe(0)
  })

  it('正式研究命令从零件短缺开始，第一组入仓前不倒填进度，到目标不追加生产', () => {
    const rt = station({ [silver]: 10000, [gel]: 10000, [tungsten]: 10000, 'min-isotope': 10000 })
    study(rt, 'mastery-fire', 'parts')
    expect(rt.g.orders?.supply?.demand).toEqual({ [circuit]: 300, 'part-lens': 90, [gyro]: 60 })
    rt.advance(1000)
    expect(rt.g.research.progressMs).toBe(0)
    expect(rt.g.research.program?.spent).toEqual({})
    rt.advance(10 * 60_000)
    expect(rt.g.research.progressMs).toBeGreaterThan(0)
    expect(rt.g.research.program?.waits['mastery-fire']).toBeGreaterThan(1000)
    expect(rt.g.research.program?.spent).toEqual({ [circuit]: 100, 'part-lens': 30, [gyro]: 20 })
    rt.advance(12 * hour)
    expect(rt.g.research.program?.spent).toEqual({ [circuit]: 1200, 'part-lens': 360, [gyro]: 240 })
    expect(rt.host.available(circuit)).toBe(0)
    expect(rt.g.orders?.supply).toBeUndefined()
    expect(workStatus(rt.g).workers).toBe(0)
  })

  it('现货模式主动备足一次有效离线，八小时后不自动下第二单', () => {
    const rt = station({ [silver]: 10000, [gel]: 10000, [tungsten]: 10000, 'min-isotope': 10000 })
    study(rt, 'mastery-fire')
    expect(rt.g.orders).toBeUndefined()
    expect(rt.command('science-supply', { kind: 'once', refine: false })).toEqual({ ok: true })
    expect(rt.g.orders?.supply?.once).toEqual({ [circuit]: 900, 'part-lens': 270, [gyro]: 180 })
    expect(rt.command('science-supply', { kind: 'once', refine: false }).ok).toBe(false)
    const online = reload(rt)
    simulateOffline(rt.state, 0, 72 * hour, ctx)
    online.advance(2 * hour)
    const split = reload(online)
    split.advance(6 * hour)
    expect(rt.g.research.program?.spent).toEqual({ [circuit]: 900, 'part-lens': 270, [gyro]: 180 })
    expect(rt.g.research.program?.waits).toEqual(split.g.research.program?.waits)
    expect(rt.g.research.progressMs).toBe(split.g.research.progressMs)
    expect(rt.state.warehouse.items).toEqual(split.state.warehouse.items)
    expect(rt.g.orders?.supply).toBeUndefined()
    rt.advance(3 * hour)
    expect(rt.g.research.progressMs).toBe(9 * hour)
    expect(rt.host.available(circuit)).toBe(0)
    expect(rt.g.orders?.supply).toBeUndefined()
  }, 30_000)

  it('按两小时目标滚动补制，重复刷新保留同一半批，满仓释放人手', () => {
    let rt = station({ [silver]: 10000, [gel]: 10000, [tungsten]: 1000, 'min-isotope': 1000 })
    const demand = addScienceBill({}, 'mastery-fire', 0, RESEARCH_SUPPLY_WINDOW_MS)
    expect(demand).toEqual({ [circuit]: 200, 'part-lens': 60, [gyro]: 40 })
    refreshResearchSupply(rt, demand)
    work(rt, 500)
    const progress = workStatus(rt.g)
    expect(progress.workers).toBe(1)
    expect(progress.progressMs).toBeGreaterThan(0)
    refreshResearchSupply(rt, demand)
    rt = reload(rt)
    expect(workStatus(rt.g)).toEqual(progress)
    rt.g.station.cells[3].enabled = false
    work(rt, 20_000)
    expect(workStatus(rt.g)).toMatchObject({ workers: 0, progressMs: progress.progressMs })
    rt.g.station.cells[3].enabled = true
    work(rt, 600_000)
    expect(researchFreeStock(rt)).toMatchObject(demand)
    expect(workStatus(rt.g).workers).toBe(0)
    expect(rt.host.take({ [circuit]: 100 })).toBe(true)
    work(rt, 60_000)
    expect(rt.host.available(circuit)).toBe(200)
    refreshResearchSupply(rt, {})
    expect(rt.host.take({ [circuit]: 100 })).toBe(true)
    work(rt, 60_000)
    expect(rt.host.available(circuit)).toBe(100)
  })

  it('单次离线备料跨千批上限后自动停止，途中领用和重读不扩大授权', () => {
    let rt = station({ [silver]: 80_000, [gel]: 20_000, [circuit]: 20 })
    study(rt, 'mastery-fire')
    prepareResearchSupply(rt, { [circuit]: 10_030 })
    expect(residentOffers(rt)[0].count).toBe(1000)
    assignWorkshop(rt)
    rt.advance(workshopNext(rt))
    expect(rt.host.take({ [circuit]: 30 })).toBe(true)
    rt = reload(rt)
    rt.advance(2 * hour)
    expect(rt.host.available(circuit)).toBe(10_000)
    expect(rt.host.available(silver)).toBe(80_000 - 1001 * 40)
    expect(rt.g.orders?.supply).toBeUndefined()
    expect(rt.host.take({ [circuit]: 500 })).toBe(true)
    rt.advance(hour)
    expect(rt.host.available(circuit)).toBe(9500)
  }, 30_000)

  it('离线整段与分片同账，半炉读档后只算有效时间，无矿时停止', () => {
    const rt = station({ [ore]: 200 })
    study(rt, 'mastery-mining')
    prepareResearchSupply(rt, { [frame]: 30 }, true)
    rt.advance(321)
    expect(workStatus(rt.g).progressMs).toBeGreaterThan(0)
    const copy = reload(rt)
    const cap = offlineCapMsOf(rt.state)
    simulateOffline(rt.state, 0, 72 * hour, ctx)
    copy.advance(20_000)
    copy.advance(cap - 20_000)
    expect(rt.state.gameMs).toBe(cap)
    expect(rt.host.available(frame)).toBe(20)
    expect(rt.host.available(ore)).toBe(0)
    expect(copy.state.warehouse.items).toEqual(rt.state.warehouse.items)
    expect(copy.g.orders).toEqual(rt.g.orders)
    expect(rt.g.orders?.supply?.once).toEqual({ [frame]: 10 })
  }, 30_000)

  it('旧档无授权不派单，伪造物品、越权精炼和重复工位被拒绝', () => {
    const rt = station({ [ore]: 100 })
    expect(cleanPlayerStationGame(rt.g)?.orders).toBeUndefined()
    prepareResearchSupply(rt, { [frame]: 10 }, true)
    assignWorkshop(rt)
    const saved = structuredClone(rt.g)
    const orders = saved.orders!, supply = orders.supply!
    for (const forged of [{ demand: { 'ammo-kinetic': 10 } }, { demand: { [frame]: -1 } },
      { once: { [frame]: 11 } }, { refine: { [frame]: 11 } }, { reserve: { [ore]: -1 } }, { extra: 1 }]) {
      expect(() => cleanResidentOrders({ ...orders, supply: { ...supply, ...forged } }, saved)).toThrow()
    }
    supply.refine = false
    expect(() => cleanPlayerStationGame(saved)).toThrow()
    supply.refine = true
    saved.workshop!.lanes.push(structuredClone(saved.workshop!.lanes[0]))
    expect(() => cleanPlayerStationGame(saved)).toThrow()
  })
})
