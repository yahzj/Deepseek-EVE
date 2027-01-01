import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { addShipToFleet } from '../src/fleetBook'
import { cargoCapacityM3Of } from '../src/inventory'
import { createInitialState } from '../src/state'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { cleanPlayerStationGame, createPlayerStationGame } from '../src/playerStation/gameSave'
import { POPULATION_RECEIVE_MS, POPULATION_REVIVAL_BILL } from '../src/playerStation/population'
import { cleanStationPopulation } from '../src/playerStation/populationSave'
import { receptionPreview, receptionSupply } from '../src/playerStation/populationGoal'
import { PLAYER_FACILITIES } from '../src/playerStation/rules'
import { RESEARCH_OPTIONS } from '../src/playerStation/research'
import { researchFreeStock } from '../src/playerStation/researchSupply'
import { previewTrade, resumeTradeBlock } from '../src/playerStation/trade'

const ctx = buildSimContext(), minute = 60_000
const bill = (n: number) => Object.fromEntries(Object.entries(POPULATION_REVIVAL_BILL).map(([id, cost]) => [id, cost * n]))
function station(residents: number, stock: number) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261227 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const shipId = addShipToFleet(state, 'whale-king')
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = true
  g.station.cells = (['power', 'service', 'life-support'] as const).map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  for (const person of g.population.people.slice(0, residents)) Object.assign(person, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  if (residents > 0) g.training.qualifications[0] = 'engineer'
  state.warehouse.items = bill(stock)
  const rt = new Runtime(state, ctx)
  return { rt, g, state, shipId, start: (count: number, options = {}) => rt.command('population', { kind: 'start', shipId, count, ...options }) }
}
function reload(rt: Runtime) {
  const restored = loadSaveFile(serializeSaveFile(rt.state, 0)).state
  expect(restored.playerStation?.population).toEqual(rt.g.population)
  return new Runtime(restored, ctx)
}
function replay() {
  const result = station(194, 10)
  const { g } = result
  g.development.expanded = true
  g.station.cells = (['power', 'power', 'service', 'warning', 'refinery', 'manufacturing', 'training', 'research',
    'life-support', 'life-support', 'life-support', 'life-support', 'life-support', 'life-support', 'life-support', 'life-support'] as const)
    .map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  for (const cell of g.station.cells) if (cell.kind === 'power' || cell.kind === 'life-support') g.development.levels[cell.cellIndex] = 3
  return result
}

describe('人口目标与接收材料', () => {
  function transferStation(stock = 20) {
    const w = station(8, 0)
    const { g, state, rt } = w
    const dispatch = RESEARCH_OPTIONS.find(row => row.id === 'station-dispatch')!
    g.research.archives[dispatch.id] = { completed: true, progressMs: dispatch.durationMs }
    const shipId = addShipToFleet(state, 'sh-falconet'), itemId = 'part-circuit'
    state.fleet[shipId].cargo = { [itemId]: (cargoCapacityM3Of(state, ctx, shipId) - 1) * 10 }
    state.warehouse.items[itemId] = stock
    const terms = { kind: 'transfer', shipId, itemId, quantity: 20, trips: 2, risk: 'open', price: 0, budget: 0, reserve: 0 }
    expect(rt.populationView().freeBeds).toBe(0)
    expect(previewTrade(rt, terms).units).toBe(10)
    return { ...w, terms, transfer: () => rt.command('trade', { ...terms, kind: 'start', order: terms.kind }) }
  }

  it('先设满仓留存时专船首趟不出发，停止接收只释放余料，不代发船', () => {
    const { rt, g, state, start, transfer, terms } = transferStation()
    expect(start(1, { goal: 9, reserve: { [terms.itemId]: 20 } }).ok).toBe(true)
    expect(previewTrade(rt, terms).reason).toBe('stock')
    expect(transfer()).toMatchObject({ ok: false, reason: 'stock' })
    expect(rt.command('population', { kind: 'stop' }).ok).toBe(true)
    rt.advance(4 * minute)
    expect(g.trade).toBeUndefined()
    expect(state.warehouse.items[terms.itemId]).toBe(20)
    expect(previewTrade(rt, terms).units).toBe(10)
    expect(transfer().ok).toBe(true)
  })

  it('专船首趟后新设留存，四分钟自动续趟、手动恢复和预览均守住底线', () => {
    const { rt, g, state, start, transfer, terms } = transferStation()
    const id = terms.itemId
    expect(transfer().ok).toBe(true)
    expect(state.warehouse.items[id]).toBe(10)
    expect(start(1, { goal: 9, reserve: { [id]: 10 } }).ok).toBe(true)
    expect(rt.populationView().wait).toBe('capacity')
    rt.advance(4 * minute)
    expect(state.warehouse.items[id]).toBe(10)
    expect(g.population.sourceMaterials[id]).toBe(10)
    expect(g.trade).toMatchObject({ status: 'waiting', reason: 'stock', runs: 1, filled: 10 })
    expect(g.shipLocks[terms.shipId]).toBeUndefined()
    expect(resumeTradeBlock(rt)).toBe('stock')
    expect(previewTrade(rt, terms).reason).toBe('stock')
    expect(rt.command('trade', { kind: 'resume' }).ok).toBe(false)
    rt.host.give({ [id]: 6 })
    expect(previewTrade(rt, terms).units).toBe(6)
    expect(previewTrade(rt, { ...terms, reserve: 13 }).units).toBe(3)
    expect(rt.command('trade', { kind: 'resume' }).ok).toBe(true)
    rt.advance(4 * minute)
    expect(state.warehouse.items[id]).toBe(10)
    expect(g.trade).toMatchObject({ status: 'finished', runs: 2, filled: 16 })
  })

  it('已授权的专船在途只抵一次复苏用料，自动调度只取接收留存之外的余料', () => {
    const { rt, start, transfer, terms } = transferStation(36)
    expect(transfer().ok).toBe(true)
    expect(start(1, { goal: 9, reserve: { [terms.itemId]: 10 } }).ok).toBe(true)
    expect(researchFreeStock(rt, terms.itemId)).toBe(16)
    rt.advance(2 * minute)
    expect(researchFreeStock(rt, terms.itemId)).toBe(16)
    rt.advance(2 * minute)
    expect(researchFreeStock(rt, terms.itemId)).toBe(6)
    expect(rt.command('population', { kind: 'stop' }).ok).toBe(true)
    expect(researchFreeStock(rt, terms.itemId)).toBe(16)
  })

  it('暂停待建电站时目标等待备料，旧一次接收仍按共仓现货装船', () => {
    const { rt, g, state, start } = station(4, 1)
    g.plan = { queue: [{ facility: 'power', cellIndex: 3 }], priority: [], paused: true }
    expect(start(1, { goal: 5 }).ok).toBe(true)
    expect(rt.populationView()).toMatchObject({ supplied: 0, wait: 'materials', trip: undefined })
    expect(state.warehouse.items).toEqual(bill(1))
    expect(rt.command('population', { kind: 'stop' }).ok).toBe(true)
    expect(rt.populationView().supplied).toBe(1)
    expect(start(1, { reserve: bill(0) }).ok).toBe(true)
    expect(g.population.trip?.cargo).toEqual(bill(1))
  })

  it('已有无人机工单时，新设留存不能把预览里已占用的基板挪去接人，补足余料后各自复工', () => {
    const { rt, g, state, start } = station(4, 1)
    const recipe = 'bp-drone-scout', id = 'part-circuit'
    for (const project of RESEARCH_OPTIONS) {
      if (!['station-manufacturing','station-supplies','station-drones'].includes(project.id)) continue
      g.research.archives[project.id] = { completed: true, progressMs: project.durationMs }
    }
    g.station.cells.push({ kind: 'manufacturing', cellIndex: 3, enabled: true })
    state.learnedRecipes = [recipe]
    const input = rt.manufacturingHost.recipe(recipe)!.input
    Object.assign(state.warehouse.items, input)
    expect(rt.command('residentOrders', { kind: 'create', industry: 'manufacturing', recipe, batches: 1 }).ok).toBe(true)
    const before = rt.populationView()
    expect(before.jobs!.workforce!.counts.working).toBe(1)
    const draft = { goal: 5, reserve: { [id]: 10 } }
    const preview = receptionPreview(before.revivalBill, draft)
    expect(receptionSupply(preview, before.dormant).total).toBe(0)
    expect(start(1, draft).ok).toBe(true)
    expect(rt.populationView().wait).toBe('materials')
    expect(rt.populationView().revivalBill.map(row => row.floor)).toEqual(preview.map(row => row.floor))
    expect(state.warehouse.items[id]).toBe(input[id])
    expect(rt.populationView().jobs!.workforce!.counts.working).toBe(0)
    rt.host.give({ [id]: 20 })
    rt.advance(1)
    expect(g.population.trip?.cargo[id]).toBe(10)
    expect(rt.populationView().jobs!.workforce!.counts.working).toBe(1)
    rt.advance(60 * minute)
    expect(state.warehouse.items[id]).toBe(10)
    expect(rt.populationView().residents).toBe(5)
  })

  it('真实施工扩床后继续，离线大步与分段整档重读的床位、物料和船锁一致', () => {
    const run = (split: boolean) => {
      const { rt, state, shipId, start } = station(7, 0)
      state.warehouse.items = { ...PLAYER_FACILITIES['life-support'].bill }
      expect(rt.command('station', { kind: 'build', facility: 'life-support', cellIndex: 3 }).ok).toBe(true)
      Object.assign(state.warehouse.items, bill(5))
      expect(start(3, { goal: 10, reserve: bill(2) }).ok).toBe(true)
      expect(rt.populationView().wait).toBe('capacity')
      expect(rt.g.shipLocks[shipId]).toBeUndefined()
      let r = rt
      if (split) {
        r.advance(59 * minute)
        expect(r.populationView().residents).toBe(7)
        r = reload(r)
        r.advance(7 * minute)
        expect(r.populationView().processing).toBe(1)
        r = reload(r)
      }
      r.advance((split ? 474 : 540) * minute)
      expect(r.populationView()).toMatchObject({ residents: 10, reserved: 0, plan: undefined, trip: undefined })
      expect(r.g.shipLocks[shipId]).toBeUndefined()
      expect(r.state.warehouse.items).toMatchObject(bill(2))
      return r.g.population
    }
    expect(run(true)).toEqual(run(false))
  })

  it.each(Object.keys(POPULATION_REVIVAL_BILL))('只差一件 %s 时不透支留存或购买，补回后缩量续接', id => {
    const { rt, state, start } = station(1, 4)
    const wallet = state.wallet, keep = bill(2)
    state.warehouse.items[id]--
    expect(start(2, { goal: 3, reserve: keep }).ok).toBe(true)
    keep[id] = 0
    rt.advance(90 * minute)
    expect(rt.populationView()).toMatchObject({ residents: 2, wait: 'materials', plan: { remaining: 1, reserve: bill(2) } })
    expect(state.wallet).toEqual(wallet)
    const r = reload(rt)
    r.host.give({ [id]: 1 })
    r.advance(60 * minute)
    expect(r.populationView()).toMatchObject({ residents: 3, plan: undefined })
    expect(r.state.warehouse.items).toMatchObject(bill(2))
  })

  it('繁荣目标随警戒从 196 变成 198，待营救者不重复接，已装船的只接一次', () => {
    const { rt, start, g, state } = replay()
    expect(rt.populationView().prosperity).toEqual({ threshold: 250, total: 248, base: 54, target: 196 })
    g.siege.rescue.batch = { source: 0, takenAt: 0, guards: 1, chased: false, workers: [
      { id: 1, cell: 4, slot: 0, work: 'refining' }], sheltered: [] }
    expect(rt.populationView().prosperity?.total).toBe(247)
    expect(start(2, { goal: 'prosperity' }).ok).toBe(true)
    expect(g.population.trip?.slots).toBe(2)
    delete g.siege.rescue.batch
    rt.advance(5 * minute)
    g.station.cells[3].enabled = false
    expect(rt.populationView().prosperity).toMatchObject({ base: 52, target: 198 })
    rt.advance(60 * minute)
    expect(rt.populationView()).toMatchObject({ residents: 198, plan: undefined, prosperity: { total: 250 } })
    expect(state.warehouse.items).toMatchObject(bill(6))
  })

  it('繁荣上升时只完成已开始的复苏，不重复发运，余料留古站', () => {
    const { rt, start, g } = replay()
    g.station.cells[3].enabled = false
    expect(start(4, { goal: 'prosperity' }).ok).toBe(true)
    rt.advance(4 * minute)
    expect(rt.populationView().processing).toBe(2)
    g.station.cells[3].enabled = true
    rt.advance(60 * minute)
    expect(rt.populationView()).toMatchObject({ residents: 196, plan: undefined, sourceMaterials: bill(2) })
  })

  it('古站保护者不再扣料，已发出的配送不重复装载，等到货再开工', () => {
    const { rt, start, g, state } = station(1, 5)
    g.population.people[1].status = 'protected'
    const carrier = addShipToFleet(state, 'sh-falconet')
    g.shipLocks[carrier] = 'population'
    g.delivery = { shipId: carrier, target: 'source', cargo: bill(1), durationMs: 30 * minute, progressMs: 0 }
    expect(start(2, { goal: 3 }).ok).toBe(true)
    expect(g.population.trip).toMatchObject({ slots: 1, cargo: {}, protectedQueue: [1] })
    rt.advance(25 * minute)
    expect(rt.populationView()).toMatchObject({ residents: 2, wait: 'materials' })
    rt.advance(45 * minute)
    expect(rt.populationView()).toMatchObject({ residents: 3, plan: undefined, sourceMaterials: {} })
    expect(state.warehouse.items).toEqual(bill(5))
  })

  it('旧一次模式仍执行留存，停止后不续接，不伪造新目标或污染旧档', () => {
    const { rt, start, g } = station(1, 3)
    expect(start(2, { reserve: bill(3) }).ok).toBe(true)
    expect(rt.populationView().wait).toBe('materials')
    const old = structuredClone(g)
    delete old.recoveryVersion
    expect(() => cleanPlayerStationGame(old)).toThrow()
    delete old.population.plan!.reserve
    expect(cleanPlayerStationGame(old)?.population.plan).toEqual(old.population.plan)
    expect(rt.command('population', { kind: 'stop' }).ok).toBe(true)
    rt.host.give(bill(10))
    rt.advance(60 * minute)
    expect(rt.populationView()).toMatchObject({ residents: 1, plan: undefined })
    expect(start(4, { goal: 5 }).ok).toBe(true)
    rt.advance(4 * minute)
    expect(rt.command('population', { kind: 'stop' }).ok).toBe(true)
    const r = reload(rt)
    r.advance(60 * minute)
    expect(r.populationView()).toMatchObject({ residents: 2, plan: undefined, sourceMaterials: bill(3) })
  })

  it('满床等待时向古站手动备料仍保留三项共仓底线', () => {
    const { rt, start, state } = station(7, 6)
    const carrier = addShipToFleet(state, 'whale-king')
    expect(start(2, { goal: 9, reserve: bill(4) }).ok).toBe(true)
    expect(rt.command('delivery', { target: 'source', shipId: carrier }).ok).toBe(true)
    expect(rt.g.delivery?.cargo).toEqual(bill(2))
    expect(state.warehouse.items).toEqual(bill(4))
  })

  it('出航前达标，装船材料退回共仓，不再锁船', () => {
    const { rt, start, g, state, shipId } = replay()
    g.station.cells[3].enabled = false
    for (const p of g.population.people.slice(194, 196)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
    expect(start(2, { goal: 'prosperity' }).ok).toBe(true)
    expect(g.population.trip?.phase).toBe('loading')
    g.station.cells[3].enabled = true
    rt.advance(minute)
    expect(rt.populationView()).toMatchObject({ residents: 196, plan: undefined, trip: undefined })
    expect(state.warehouse.items).toEqual(bill(10))
    expect(g.shipLocks[shipId]).toBeUndefined()
  })

  it('拒绝非法目标、留存和冲突计划，等待时不抢占正忙副船', () => {
    const { rt, start, g, shipId } = station(1, 5)
    for (const option of [{ goal: -1 }, { goal: 1 }, { goal: 350 }, { goal: '250' }, { goal: 3, byGap: true },
      { reserve: { unknown: 0 } }, { reserve: { 'part-coolant': -1 } }, { reserve: { 'part-circuit': .5 } }]) {
      expect(start(2, option).ok).toBe(false)
      expect(() => cleanStationPopulation({ ...g.population, plan: { shipId, stopped: false, remaining: 2, ...option } })).toThrow()
    }
    g.delivery = { shipId, target: 'source', cargo: bill(1), durationMs: minute, progressMs: 0 }
    g.shipLocks[shipId] = 'population'
    expect(start(2, { goal: 3 }).ok).toBe(true)
    expect(rt.populationView()).toMatchObject({ wait: 'ship', trip: undefined })
    expect(start(1).ok).toBe(false)
    rt.advance(45 * minute)
    expect(rt.populationView()).toMatchObject({ residents: 3, plan: undefined })
    expect(rt.state.warehouse.items).toEqual(bill(4))
  })
})

describe('岗位与工业并行能力', () => {
  it('真实精炼工作消耗一台设备，缺料留岗不冒充开工，解除后可轮换', () => {
    const { rt, g, state } = station(6, 0)
    g.station.cells.push({ kind: 'refinery', cellIndex: 3, enabled: true })
    g.development.levels = { 0: 3, 3: 2 }
    const itemId = 'ore-veldspar'
    state.warehouse.items[itemId] = rt.refiningHost.recipe(itemId)!.batchUnits
    expect(rt.command('refining', { kind: 'assign', itemId, cellIndex: 3, personIndex: 0 }).ok).toBe(true)
    const work = () => rt.populationView().jobs!.workforce!
    expect(work()).toMatchObject({ counts: { working: 1 }, factories: [{ installed: 4, powered: 3, active: 1 }] })
    state.warehouse.items[itemId] = 0
    expect(work()).toMatchObject({ counts: { working: 0, held: 1 }, factories: [{ installed: 4, powered: 2, active: 0 }] })
    expect(rt.command('refining', { kind: 'shift', mode: 'return', cellIndex: 3 }).ok).toBe(true)
    expect(work().counts).toMatchObject({ working: 0, held: 0, rotation: 1 })
  })
  it('舰员、在岗、工程待命、轮换和未使用互斥，暂停留岗与待营救单列', () => {
    const { rt, g } = station(7, 0)
    g.training.qualifications[0] = 'engineer'
    g.training.active = { personIndex: 1, course: 'researcher', progressMs: 0, paused: false }
    g.population.handovers = [{ work: 'refining', cellIndex: 3, slot: 0, personIndex: 2, stage: 'available', batchesDone: 0 }]
    g.crew.teams.push({ members: [3, 4] } as typeof g.crew.teams[number])
    g.siege.rescue.batch = { source: 0, takenAt: 0, guards: 1, chased: false, workers: [
      { id: 5, cell: 3, slot: 0, work: 'refining' }], sheltered: [] }
    const counts = () => rt.populationView().jobs!.workforce!.counts
    expect(counts()).toEqual({ working: 1, crew: 2, standby: 1, rotation: 1, unused: 1, held: 0 })
    g.training.active.paused = true
    expect(counts()).toMatchObject({ working: 0, held: 1 })
  })
  it('两厂共享余电，按首人替换待机负荷计算，断电、损管、停用后更新', () => {
    const { rt, g } = station(6, 0)
    g.station.cells.push({ kind: 'refinery', cellIndex: 3, enabled: true }, { kind: 'manufacturing', cellIndex: 4, enabled: true })
    g.development.levels = { 3: 2, 4: 3 }
    const factories = () => rt.populationView().jobs!.workforce!.factories
    expect(factories()).toMatchObject([{ installed: 4, active: 0, powered: 2 }, { installed: 9, active: 0, powered: 1 }])
    g.development.levels[0] = 4
    g.siege.damage.light.push({ cellIndex: 4, slot: 0, until: minute })
    expect(factories().map(x => x.powered)).toEqual([4, 6])
    g.station.cells[3].enabled = false
    expect(factories().map(x => x.powered)).toEqual([0, 6])
    g.station.cells[0].enabled = false
    expect(factories().map(x => x.powered)).toEqual([0, 0])
  })
})
