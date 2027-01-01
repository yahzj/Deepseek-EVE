import { describe, expect, it, vi } from 'vitest'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildSimContext } from '../../data/src/context'
import { addShipToFleet } from '../src/fleetBook'
import { newAssociation, TRIAL_UNITS } from '../src/playerStation/associationModel'
import { createInitialState } from '../src/state'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { cleanPlayerStationGame, createPlayerStationGame } from '../src/playerStation/gameSave'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { PLAYER_FACILITIES } from '../src/playerStation/rules'
import { playerStationBill } from '../src/playerStation/runtime'
import { cleanResidentOrders, completeResident, residentAllocation, residentOffers, residentOrdersCommand,
  residentPreview, residentProjectPlan, residentReserve, residentView, validateResidentOrders } from '../src/playerStation/residentOrders'
import { projectBill } from '../src/playerStation/residentOrdersStock'
import { workStatus, workshopNext, workshopReserve } from '../src/playerStation/workshop'
import type { PlayerFacilityKind } from '../src/playerStation/types'

const ctx = buildSimContext()
const kit = 'repairkit-civ', ore = 'ore-veldspar', metal = 'min-tritanium'
const make = { kind: 'create', industry: 'manufacturing', recipe: 'bp-' + kit }
const refine = { kind: 'create', industry: 'refining', recipe: ore }
const replenish = { ...make, targetItemId: kit, target: 45, maintain: true }
function fixture(level: 1 | 2 | 3 = 2) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261227 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.learnedRecipes = [make.recipe, 'bp-miner-1']
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = true
  g.development.expanded = true
  if (level === 3) g.development.outer = true
  g.development.levels = { 0: 3, 1: 2 }
  if (level !== 1) g.development.levels[3] = g.development.levels[4] = level
  g.history.refiningPeak = 1
  const kinds: PlayerFacilityKind[] = ['power', 'life-support', 'service', 'manufacturing', 'refinery']
  g.station.cells = kinds.map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  for (const person of g.population.people.slice(0, 10)) Object.assign(person, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  g.training.qualifications.splice(0, 10, ...Array(10).fill('engineer'))
  for (const project of ALL_STATION_RESEARCH) {
    const done = { progressMs: project.durationMs, completed: true }
    if (project.id === g.research.projectId) Object.assign(g.research, done)
    else g.research.archives[project.id] = done
  }
  const rt = new PlayerStationGameRuntime(state, ctx)
  const { input, output } = rt.manufacturingHost.recipe(make.recipe)!
  const { batchUnits } = rt.refiningHost.recipe(ore)!
  const minerals = rt.refiningHost.output(ore, batchUnits)
  const fill = (batches: number) => {
    for (const [id, n] of Object.entries(input)) state.warehouse.items[id] = n * batches
  }
  state.warehouse.items = { [ore]: batchUnits * 80, [kit]: 0 }
  fill(80)
  const command = (action: object) => expect(rt.command('residentOrders', action)).toEqual({ ok: true })
  const count = () => residentOffers(rt).map(o => o.count)
  const finish = () => {
    const ms = workshopNext(rt)
    expect(Number.isFinite(ms) && ms > 0).toBe(true)
    rt.advance(ms)
  }
  return { state, g, rt, input, output, batchUnits, minerals, fill, command, count, finish }
}

describe('居民单按实际缺口和工时交货', () => {
  it.each([1, 2, 3] as const)('同单 %i 级自动分批，完成一次即释放人手并停止扣料', level => {
    const { rt, state, g, command, finish, input, output } = fixture(level)
    command({ ...make, batches: 9 })
    expect(workStatus(g, 'r1').workers).toBe(level ** 2)
    const settle = vi.spyOn(rt.manufacturingHost, 'settle')
    for (let left = 9; left > 0; left -= level ** 2) {
      const n = Math.min(left, level ** 2)
      expect(workStatus(g, 'r1').workers).toBe(n)
      finish()
      expect(settle).toHaveBeenLastCalledWith(Object.fromEntries(Object.entries(input).map(([id, q]) => [id, q * n])), { [kit]: output[kit] * n })
    }
    expect(settle).toHaveBeenCalledTimes(Math.ceil(9 / level ** 2))
    expect(state.warehouse.items[kit]).toBe(9 * output[kit])
    expect(state.warehouse.items[metal]).toBe(71 * input[metal])
    expect(g.history.manufacturingPeak).toBe(9)
    expect(g.workshop).toBeUndefined()
    expect(residentOffers(rt)).toEqual([])
    expect(completeResident(rt, 'r1', 1)).toBe(false)
  })

  it('常备民修在两次真实消耗后分别补做，手动暂停、断电和短料跨读档保留工时', () => {
    const { g, command, rt, state, input } = fixture()
    state.warehouse.items[kit] = 45
    command(replenish)
    expect(workStatus(g).workers).toBe(0)
    expect(rt.host.take({ [kit]: 6 })).toBe(true)
    rt.advance(3000)
    const progress = workStatus(g)
    expect(progress.workers).toBe(2)
    expect(progress.progressMs).toBeGreaterThan(0)
    command({ kind: 'pause', id: 1 })
    rt.advance(60_000)
    expect(workStatus(g)).toMatchObject({ workers: 0, working: 2, progressMs: progress.progressMs })
    const copy = structuredClone(state)
    const restored = copy.playerStation = cleanPlayerStationGame(JSON.parse(JSON.stringify(g)))!
    const live = new PlayerStationGameRuntime(copy, ctx)
    live.advance(60_000)
    expect(workStatus(restored).workers).toBe(0)
    expect(residentOffers(live)[0].count).toBe(0)
    restored.station.cells[0].enabled = false
    expect(live.command('residentOrders', { kind: 'resume', id: 1 }).ok).toBe(true)
    live.advance(6000)
    expect(workStatus(restored).progressMs).toBe(progress.progressMs)
    restored.station.cells[0].enabled = true
    copy.warehouse.items[metal] = 0
    live.advance(6000)
    expect(residentOffers(live)[0].count).toBe(0)
    expect(workStatus(restored).progressMs).toBe(progress.progressMs)
    live.host.give({ [metal]: 3 * input[metal] })
    live.advance(60_000)
    expect(live.host.available(kit)).toBe(49)
    expect(workStatus(restored).workers).toBe(0)
    expect(live.host.take({ [kit]: 5 })).toBe(true)
    live.advance(60_000)
    expect(live.host.available(kit)).toBe(49)
    expect(live.host.available(metal)).toBe(0)
    expect(restored.orders?.list[0].batchesDone).toBe(3)
    expect(workStatus(restored).workers).toBe(0)
  })

  it('精炼可选副产物，目标只补一次，已承诺批次与在制不重复计入', () => {
    const { rt, state, g, command, batchUnits, finish, count } = fixture()
    const recipe = rt.refiningItems().find(row => Object.keys(rt.refiningHost.output(row.id, row.batchUnits)).length > 1)!
    const output = rt.refiningHost.output(recipe.id, recipe.batchUnits)
    const id = Object.keys(output)[1]
    state.warehouse.items = { [recipe.id]: recipe.batchUnits * 10 + batchUnits }
    command({ ...refine, recipe: recipe.id, batches: 2 })
    command({ ...refine, recipe: recipe.id, targetItemId: id, target: output[id] * 4 + 1 })
    expect(count()).toEqual([2, 3])
    rt.advance(100)
    expect(count()).toEqual([2, 3])
    finish()
    expect(count()).toEqual([1])
    finish()
    expect(count()).toEqual([])
    for (const [item, n] of Object.entries(output)) expect(rt.host.available(item)).toBe(n * 5)
    expect(rt.host.take({ [id]: output[id] * 5 })).toBe(true)
    rt.advance(60_000)
    expect(g.workshop).toBeUndefined()
    expect(rt.host.available(id)).toBe(0)
  })

  it('留存取最高值，优先级决定余料归属，失败、停单和旧键重放均不扣料', () => {
    const { state, g, rt, command, count, input, fill } = fixture()
    fill(7)
    command({ ...make, batches: 4, reserve: { [metal]: 2 * input[metal] } })
    command({ ...make, batches: 4, reserve: { [metal]: input[metal] }, priority: 2 })
    expect(residentOffers(rt).map(o => [o.key, o.count])).toEqual([['r2', 4], ['r1', 1]])
    expect(residentAllocation(rt, metal)).toEqual({ floor: 2 * input[metal], committed: 5 * input[metal] })
    command({ kind: 'priority', id: 2, priority: 0 })
    expect(residentOffers(rt)[0].key).toBe('r1')
    expect(count()).toEqual([4, 1])
    state.warehouse.items[metal] -= 1
    expect(completeResident(rt, 'r2', 1)).toBe(false)
    command({ kind: 'stop', id: 1 })
    expect(count()).toEqual([4])
    command({ kind: 'stop', id: 2 })
    command({ ...make, batches: 1 })
    expect(g.orders?.list[0].id).toBe(3)
    expect(completeResident(rt, 'r1', 1)).toBe(false)
    expect(completeResident(rt, 'r3', 0)).toBe(false)
    expect(completeResident(rt, 'r3', 2)).toBe(false)
    vi.spyOn(rt.manufacturingHost, 'settle').mockReturnValueOnce(false)
    expect(completeResident(rt, 'r3', 1)).toBe(false)
    expect(rt.host.available(kit)).toBe(0)
    expect(rt.host.available(metal)).toBe(7 * input[metal] - 1)
  })

  it('两张同配方单共用一台二级设备，另一配方仍能开工，跨档不混用工时', () => {
    const { rt, state, g, command } = fixture()
    const recipe = 'bp-part-circuit'
    const spec = rt.manufacturingHost.recipe(recipe)!
    for (const [id, n] of Object.entries(spec.input)) rt.host.give({ [id]: n * 2 })
    command({ ...make, batches: 1 })
    command({ ...make, batches: 1 })
    command({ ...make, recipe, batches: 2 })
    rt.advance(100)
    const seats = g.workshop!.lanes.map(lane => [lane.key, lane.seat?.slot])
    expect(seats).toEqual([['r1', 0], ['r2', 0], ['r3', 1], ['r3', 1]])
    const copy = structuredClone(state)
    copy.playerStation = cleanPlayerStationGame(copy.playerStation)
    const loaded = new PlayerStationGameRuntime(copy, ctx)
    loaded.advance(60000)
    expect(loaded.host.available(kit)).toBe(10)
    expect(loaded.host.available('part-circuit')).toBe(2 * spec.output['part-circuit'])
    expect(residentOffers(loaded)).toEqual([])
  })

  it('手动固定单先占整单原料与产物，多个补库目标取净缺，暂停和停单不改变旧单', () => {
    const { rt, command, count, g, fill, input } = fixture()
    fill(8)
    expect(rt.command('manufacturing', { kind: 'assign', cellIndex: 3, personIndex: 0, blueprintId: make.recipe,
      batches: 2, reserve: { [metal]: input[metal] } }).ok).toBe(true)
    const original = structuredClone(g.manufacturing)
    command({ ...replenish, target: 20 })
    command({ ...replenish, target: 40 })
    expect(count()).toEqual([2, 3])
    expect(residentReserve(rt, metal)).toBe(5 * input[metal])
    expect(workshopReserve(rt, metal)).toBe(8 * input[metal])
    command({ kind: 'pause', id: 1 })
    expect(count()).toEqual([0, 5])
    command({ kind: 'stop', id: 2 })
    expect(count()).toEqual([0])
    expect(g.manufacturing).toEqual(original)
    expect(workshopReserve(rt, metal)).toBe(3 * input[metal])
  })

  it('工程预排保护直耗，主控已扣料的批次只抵成品，不再次扣原料', () => {
    const { g, rt, state, command, count, input, finish } = fixture()
    const bill = playerStationBill(rt.host, PLAYER_FACILITIES.power.bill)
    g.plan = { queue: [], priority: [], paused: false, holdWorks: true, works: [
      { kind: 'build', facility: 'power', level: 1, cellIndex: 6 },
    ] }
    state.warehouse.items[metal] = bill[metal] + 2 * input[metal]
    state.manufacturingRuns.push({ id: 1, blueprintId: make.recipe, active: true, autoRepeat: true, worker: 'pilot',
      finishAtGameMs: 30000, durationMs: 30000, spentMaterials: Object.entries(input).map(([itemId, n]) => ({ itemId, count: n })) })
    command({ ...replenish, target: 20 })
    expect(residentView(rt)[0]).toMatchObject({ planned: 5, needed: 3 })
    expect(count()).toEqual([2])
    finish()
    expect(rt.host.available(metal)).toBe(bill[metal])
    expect(count()).toEqual([0])
    g.plan.works = []
    expect(count()).toEqual([1])
  })

  it('接近库存整数上限时暂停整批交付，腾出空间后续做', () => {
    const { rt, state, command, count, finish } = fixture()
    state.warehouse.items[kit] = Number.MAX_SAFE_INTEGER - 4
    command({ ...make, batches: 1 })
    expect(count()).toEqual([0])
    expect(workshopNext(rt)).toBe(Infinity)
    expect(rt.host.take({ [kit]: 1 })).toBe(true)
    rt.advance(1)
    finish()
    expect(rt.host.available(kit)).toBe(Number.MAX_SAFE_INTEGER)
    expect(count()).toEqual([])
  })

  it('受理交接的当班居民有可核对的交付记录，划拨后的库存才计入常备目标', () => {
    const { rt, g, command, count, finish } = fixture()
    g.association = { ...newAssociation(), contacted: true, callsign: '晨星', delivered: TRIAL_UNITS,
      route: { durationMs: 1000, capacityM3: 7000 }, handover: { reserve: 0, stock: 0 } }
    command({ ...replenish, target: 5 })
    const producer = g.workshop!.lanes[0].seat!.personIndex
    finish()
    expect(g.association.producer).toBe(producer)
    expect(g.association.handover?.stock).toBe(5)
    expect(rt.host.available(kit)).toBe(0)
    expect(count()).toEqual([1])
    finish()
    expect(rt.host.available(kit)).toBe(5)
    expect(count()).toEqual([0])
    expect(g.association.handover?.stock).toBe(5)
  })

  it('同一张精炼常备单经过两轮补充仍保留矿石底线，与整段离线计算一致', () => {
    const run = (chunk: number) => {
      const { state, command, rt, batchUnits, minerals, g } = fixture()
      const id = Object.keys(minerals)[0]
      const target = minerals[id] * 4
      state.warehouse.items = { [ore]: 9 * batchUnits, [id]: target }
      command({ ...refine, targetItemId: id, target, maintain: true, reserve: { [ore]: batchUnits } })
      for (let pass = 0; pass < 3; pass++) {
        expect(rt.host.take({ [id]: target })).toBe(true)
        for (let ms = 0; ms < 120000; ms += chunk) rt.advance(chunk)
        expect(rt.host.available(id)).toBe(pass < 2 ? target : 0)
        expect(workStatus(g).workers).toBe(0)
      }
      expect(rt.host.available(ore)).toBe(batchUnits)
      expect(g.orders?.list[0].batchesDone).toBe(8)
      return { orders: g.orders, stock: state.warehouse.items, progress: g.workshop }
    }
    expect(run(120000)).toEqual(run(3000))
  })

  it('装备只进模块仓，按真实库存计算余量', () => {
    const { state, command, rt, finish, count } = fixture()
    const recipe = 'bp-miner-1'
    const spec = rt.manufacturingHost.recipe(recipe)!
    const id = Object.keys(spec.output)[0]
    const before = rt.manufacturingHost.available(id)
    for (const [input, n] of Object.entries(spec.input)) state.warehouse.items[input] = n * 2
    command({ ...make, recipe, targetItemId: id, target: before + 2 })
    expect(residentOffers(rt)[0]).toMatchObject({ work: 'equipment', count: 2 })
    finish()
    expect(rt.manufacturingHost.available(id)).toBe(before + 2)
    expect(rt.host.available(id)).toBe(0)
    expect(count()).toEqual([])
  })

  it('只计可靠返航和已成交采购，未成交、扣留、断锁、错目的地不抵库存', () => {
    const { g, state, command, count } = fixture()
    command(replenish)
    const shipId = addShipToFleet(state, 'whale-king')
    g.shipLocks[shipId] = 'population'
    g.delivery = { shipId, target: 'source', cargo: { [kit]: 25 }, progressMs: 0, durationMs: 1000 }
    expect(count()).toEqual([9])
    g.delivery.target = 'recovery'
    expect(count()).toEqual([4])
    g.frontier.flights.push({ key: 'delivery', at: 0, id: 'v1' })
    g.frontier.delays = [{ id: 'v1', until: 300000 }]
    expect(count()).toEqual([9])
    delete g.frontier.delays
    delete g.shipLocks[shipId]
    expect(count()).toEqual([9])
    delete g.delivery
    g.trade = { version: 1, kind: 'surplus', itemId: kit, shipId, risk: 'open', status: 'running', filled: 5, amount: 0,
      gross: 0, runs: 1, trips: 1, quantity: 45, price: 1, budget: 45, reserve: 0, escortAfter: 0,
      leg: { phase: 'outbound', units: 45, filled: 5, durationMs: 1000, progressMs: 0 } }
    g.shipLocks[shipId] = 'trade'
    expect(count()).toEqual([9])
    g.trade.leg!.phase = 'returning'
    expect(count()).toEqual([1])
  })

  it('采购只抵扣已买入且正在返航的实际件数', () => {
    const { rt, g, state, command, count } = fixture()
    const itemId = 'part-circuit', recipe = 'bp-' + itemId
    const spec = rt.manufacturingHost.recipe(recipe)!
    const quantity = spec.output[itemId] * 10
    for (const [id, n] of Object.entries(spec.input)) state.warehouse.items[id] = n * 10
    command({ ...make, recipe, targetItemId: itemId, target: quantity })
    const shipId = addShipToFleet(state, 'whale-king')
    g.trade = { version: 1, kind: 'parts', itemId, shipId, risk: 'open', status: 'running', filled: 0, amount: 0,
      gross: 0, runs: 1, trips: 1, quantity, price: 1, budget: quantity, reserve: 0, escortAfter: 0,
      leg: { phase: 'returning', units: quantity, filled: 0, durationMs: 1000, progressMs: 0 } }
    g.shipLocks[shipId] = 'trade'
    expect(count()).toEqual([10])
    g.trade.filled = g.trade.leg!.filled = spec.output[itemId] * 4 + 1
    expect(count()).toEqual([6])
  })

  it('在途补足时先等实际入仓再结单，常备单保持待命', () => {
    const { rt, state, g, command, count } = fixture()
    command({ ...make, target: 45, targetItemId: kit })
    command(replenish)
    const shipId = addShipToFleet(state, 'whale-king')
    g.shipLocks[shipId] = 'population'
    g.delivery = { shipId, target: 'recovery', cargo: { [kit]: 45 }, progressMs: 0, durationMs: 1000 }
    expect(count()).toEqual([0, 0])
    delete g.delivery
    delete g.shipLocks[shipId]
    expect(count()).toEqual([9, 0])
    rt.host.give({ [kit]: 45 })
    expect(count()).toEqual([0])
    expect(g.orders?.list[0].maintain).toBe(true)
  })

  it('配方缓存跨运行时复用，技能与许可变化后重新核对，预览不改档', () => {
    const { rt, state, command } = fixture()
    const spy = vi.spyOn(rt.manufacturingHost, 'recipe')
    command(replenish)
    const before = structuredClone(state)
    for (let i = 0; i < 20; i++) {
      residentOffers(rt)
      residentView(rt)
      residentPreview(rt, { industry: 'manufacturing', recipe: make.recipe, priority: 1, batches: 1 })
    }
    expect(spy).toHaveBeenCalledTimes(1)
    const second = new PlayerStationGameRuntime(state, ctx)
    const next = vi.spyOn(second.manufacturingHost, 'recipe')
    const first = residentView(second)[0].spec.input[metal]
    expect(next).not.toHaveBeenCalled()
    expect(state).toEqual(before)
    state.skills.trained.materials = 5
    expect(residentView(second)[0].spec.input[metal]).toBeLessThan(first)
    expect(next).toHaveBeenCalledTimes(1)
    state.learnedRecipes = []
    expect(() => validateResidentOrders(second)).toThrow()
  })

  it('旧档不获授权，拒绝坏账、越权配方、伪造产物、错误工序和非法数量', () => {
    const { rt, command, g } = fixture()
    expect(g.orders).toBeUndefined()
    for (const action of [{ ...make }, { ...make, batches: 0 }, { ...make, batches: 1.2 }, { ...make, batches: 1001 },
      { ...make, batches: 1, maintain: true }, { ...replenish, targetItemId: metal }, { ...replenish, target: Infinity },
      { ...replenish, priority: -1 }, { ...replenish, output: { [kit]: 500 } }, { ...replenish, reserve: { [ore]: 4 } },
      { ...replenish, recipe: 'constructor' }, { ...replenish, recipe: 'bp-ammo-kinetic' }]) {
      expect(residentOrdersCommand(rt, action).ok).toBe(false)
    }
    expect(g.orders).toBeUndefined()
    command({ ...make, batches: 2 })
    const data = g.orders!, row = data.list[0]
    expect(cleanResidentOrders(data, g)).toEqual(data)
    for (const list of [[row, row], [{ ...row, id: 2 }], [{ ...row, paused: 1 }], [{ ...row, batchesDone: 2 }],
      [{ ...row, reserve: { [metal]: -1 } }], [{ ...row, maintain: true }], [{ ...row, cycleMs: 1 }], Array(1)]) {
      expect(() => cleanResidentOrders({ ...data, list }, g)).toThrow()
    }
    row.recipe = 'bp-no-permit'
    expect(() => validateResidentOrders(rt)).toThrow()
    row.recipe = make.recipe
    row.paused = true
    expect(() => validateResidentOrders(rt)).toThrow()
    row.paused = false
    row.batches = 1
    expect(() => validateResidentOrders(rt)).toThrow()
    row.batches = 2
    g.workshop!.lanes[0].key = 'r9'
    expect(() => validateResidentOrders(rt)).toThrow()
  })
})

describe('居民按一次授权的工程清单备料', () => {
  const circuit = 'part-circuit', frame = 'part-frame'
  const build = { work: 'build', facility: 'power', cellIndex: 6, level: 1 }
  const upgrade = { work: 'life-upgrade', facility: 'life-support', cellIndex: 1, level: 3 }
  function station() {
    const w = fixture()
    const plan = (action: object) => expect(w.rt.command('plan', action)).toEqual({ ok: true })
    plan({ kind: 'hold-works', enabled: true })
    plan({ kind: 'schedule', ...build })
    plan({ kind: 'schedule', ...upgrade })
    const bill = projectBill(w.rt)
    const stock = w.state.warehouse.items
    Object.assign(stock, bill, { 'min-pyerite': 1000000, 'min-mexallon': 1000000, [metal]: bill[metal] + 1000000 })
    return { ...w, stock, plan, bill }
  }

  it('一键合并建造和升级，抵扣旧单、居民单和可靠在途，按授权上限跨档交付', () => {
    const { rt, state, stock, bill, command, g } = station()
    stock[circuit] -= 57
    stock[frame] -= 11
    command({ ...make, recipe: 'bp-' + circuit, batches: 1 })
    expect(rt.command('manufacturing', { kind: 'assign', cellIndex: 3, personIndex: 9,
      blueprintId: 'bp-' + circuit, batches: 1 }).ok).toBe(true)
    const shipId = addShipToFleet(state, 'whale-king')
    g.shipLocks[shipId] = 'population'
    g.delivery = { shipId, target: 'recovery', cargo: { [circuit]: 20 }, durationMs: 1000, progressMs: 0 }
    const preview = residentProjectPlan(rt)
    expect(preview.action.limits).toEqual({ [circuit]: 2, [frame]: 2 })
    expect(preview.rows.find(row => row.item === circuit)?.short).toBe(17)
    delete g.delivery
    delete g.shipLocks[shipId]
    expect(rt.command('residentOrders', preview.action).ok).toBe(false)
    stock[circuit] += 20
    command(preview.action)
    expect(rt.command('residentOrders', preview.action).ok).toBe(false)
    expect(g.orders?.projects).toHaveLength(2)
    stock[circuit] -= 50
    rt.advance(100)
    const copy = structuredClone(state)
    copy.playerStation = cleanPlayerStationGame(copy.playerStation)
    const loaded = new PlayerStationGameRuntime(copy, ctx)
    loaded.advance(120000)
    expect(loaded.host.available(circuit)).toBe(bill[circuit] - 47)
    expect(loaded.host.available(frame)).toBe(bill[frame] + 9)
    expect(loaded.g.orders?.projects).toBeUndefined()
    expect(loaded.g.orders?.list).toEqual([])
  })

  it('仓内低于留存时，返航和既有补库先填留存，预览与实际派工的净缺口一致', () => {
    const { rt, state, g, command, stock, bill } = station()
    stock[circuit] = 0
    const shipId = addShipToFleet(state, 'whale-king')
    g.shipLocks[shipId] = 'trade'
    g.trade = { version: 1, kind: 'surplus', itemId: circuit, shipId, risk: 'open', status: 'running',
      filled: 5, amount: 0, gross: 0, runs: 1, trips: 1, quantity: 25, price: 1, budget: 25, reserve: 30, escortAfter: 0,
      leg: { phase: 'returning', units: 25, filled: 5, durationMs: 1000, progressMs: 0 } }
    command({ ...make, recipe: 'bp-' + circuit, targetItemId: circuit, target: 50 })
    const preview = residentProjectPlan(rt)
    const short = bill[circuit] - 20
    expect(preview.rows).toMatchObject([{ item: circuit, short }])
    command(preview.action)
    expect(residentView(rt)[1]).toMatchObject({ stock: 0, onWay: 0, planned: 20, needed: Math.ceil(short / 10) })
  })

  it('改排序保留授权，取消、同格重排和新项目不扩大原目标，暂停期间也能撤销', () => {
    const { rt, g, command, plan, stock, bill } = station()
    stock[circuit] = 1
    command(residentProjectPlan(rt).action)
    const order = g.orders!.list[0]
    plan({ kind: 'promote-work', ...upgrade })
    expect(order.target).toBe(bill[circuit])
    plan({ kind: 'unschedule', ...build })
    const remaining = projectBill(rt)[circuit]
    expect(order.target).toBe(remaining)
    expect(order.projectLimit).toBe(Math.ceil((remaining - 1) / 10))
    plan({ kind: 'schedule', ...build })
    plan({ kind: 'schedule', ...build, cellIndex: 7 })
    expect(order.target).toBe(remaining)
    expect(g.orders?.projects).toHaveLength(1)
    command({ kind: 'pause', id: order.id })
    plan({ kind: 'unschedule', ...upgrade })
    expect(residentOffers(rt)).toEqual([])
    expect(g.orders?.projects).toBeUndefined()
    expect(g.workshop).toBeUndefined()
  })

  it('开工已扣的工程从清单移除，只补余项，物资提前到仓即结单', () => {
    const { rt, g, command, stock, plan, bill } = station()
    stock[circuit] -= 27
    command(residentProjectPlan(rt).action)
    plan({ kind: 'hold-works', enabled: false })
    expect(g.station.projects.some(p => p.cellIndex === 6)).toBe(true)
    expect(g.orders?.list[0].target).toBe(bill[circuit] - PLAYER_FACILITIES.power.bill[circuit])
    expect(residentOffers(rt)[0].count).toBe(3)
    rt.host.give({ [circuit]: 27 })
    rt.advance(30000)
    expect(g.orders?.projects).toBeUndefined()
    expect(rt.host.available(circuit)).toBe(projectBill(rt)[circuit])
  })

  it('跳过无法组装的原料，保护直耗和留存，整单停止不碰既有工单', async () => {
    const { rt, g, command, stock, bill, state } = station()
    stock[metal] = 1
    stock[frame] -= 20
    command({ ...make, targetItemId: kit, target: 5, maintain: true, reserve: { [metal]: bill[metal] + 200 } })
    const before = structuredClone(state)
    const props = { runtime: rt, onCommand: vi.fn(), title: () => 'upgrade' }
    const preview = await render('StationWorkQueue', 'StationWorkQueue', props)
    expect(preview).toContain('ui.stationOrders.030')
    expect(preview).toContain('ui.stationOrders.033')
    expect(state).toEqual(before)
    const { action } = residentProjectPlan(rt)
    expect(action.limits).toEqual({ [frame]: 2 })
    command(action)
    expect(residentOffers(rt).map(o => o.count)).toEqual([0, 0])
    expect(await render('StationWorkQueue', 'StationWorkQueue', props)).toContain('ui.stationOrders.035')
    expect(state.wallet.isk).toBe(before.wallet.isk)
    expect(g.trade).toBeUndefined()
    command({ kind: 'stop-projects', sequence: g.orders!.sequence })
    expect(g.orders!.list).toEqual(before.playerStation!.orders!.list)
    expect(g.orders!.projects).toBeUndefined()
    expect(g.plan).toEqual(before.playerStation!.plan)
  })

  it('拒绝扩大数量、串用旧工程、伪造配方和清单坏档，旧单不能自行变成工程单', () => {
    const { g, command, stock, plan, rt } = station()
    stock[circuit] -= 10
    const { action } = residentProjectPlan(rt)
    expect(rt.command('residentOrders', { ...action, limits: { [circuit]: 2 } }).ok).toBe(false)
    expect(rt.command('residentOrders', { ...make, batches: 1, projectLimit: 1 }).ok).toBe(false)
    plan({ kind: 'unschedule', ...build })
    expect(rt.command('residentOrders', action).ok).toBe(false)
    plan({ kind: 'schedule', ...build })
    command(residentProjectPlan(rt).action)
    const orders = g.orders!
    for (const projects of [undefined, [], ['unplanned'], [...orders.projects!, ...orders.projects!]]) {
      expect(() => cleanResidentOrders({ ...orders, projects }, g)).toThrow()
    }
    orders.list[0].projectLimit = Number.MAX_SAFE_INTEGER
    expect(() => validateResidentOrders(rt)).toThrow()
    orders.list[0].projectLimit = 1
    orders.list[0].recipe = make.recipe
    expect(() => validateResidentOrders(rt)).toThrow()
  })
})

vi.mock('../../../apps/desktop/src/renderer/src/i18n/locale', () => ({ tr: (id: string) => id }))
async function render(panel: string, name: string, props: Record<string, unknown>) {
  const path = `../../../apps/desktop/src/renderer/src/features/stations/${panel}.tsx`
  const component = await import(/* @vite-ignore */ path)
  return renderToStaticMarkup(createElement(component[name] as ComponentType<typeof props>, props))
}

describe('居民单面板', () => {
  it('两类面板保持手动默认，折叠其余工单，显示当班和手动暂停，预览不改运行账', async () => {
    const { rt, command, state } = fixture()
    command(replenish)
    command({ ...make, batches: 1 })
    command({ ...refine, batches: 3 })
    command({ kind: 'pause', id: 3 })
    const before = structuredClone(state)
    const text = (id: string, params: object = {}) => [id, ...Object.values(params)].join('|')
    const itemName = (id: string) => id
    const props = { runtime: rt, text, itemName, onCommand: vi.fn() }
    const manufacturing = await render('PlayerStationGameOperations', 'PlayerStationGameManufacturing', props)
    expect(manufacturing).toContain('aria-pressed="true">ui.stationOrders.001')
    expect(manufacturing).toContain('aria-pressed="false">ui.stationOrders.002')
    expect(manufacturing).toContain('ui.stationOrders.020|1')
    expect(manufacturing).toContain('ui.stationOrders.017')
    expect(manufacturing).toContain('ui.stationOrders.028')
    expect(manufacturing).not.toContain('data-resident-order="2"')
    const refiningProps = { ...props, host: rt.refiningHost, view: rt.refiningView(), facilities: [4],
      recipes: rt.refiningItems(), people: [{ index: 7, available: true }] }
    const panel = 'PlayerStationRefiningPanel'
    const refining = await render(panel, panel, { ...refiningProps, onOrder: vi.fn() })
    expect(refining).toContain('ui.stationOrders.016|3|' + ore)
    expect(refining).toContain('ui.playerStationGame.status.paused')
    expect(refining).toContain('ui.playerStationGame.industry.continuous')
    expect(refining).toContain('ui.playerStation.resume')
    expect(await render(panel, panel, refiningProps)).not.toContain('ui.stationOrders.002')
    const row = residentPreview(rt, { industry: 'manufacturing', recipe: make.recipe, priority: 1, batches: 3 })
    const forecast = await render('StationResidentOrders', 'ResidentForecast', { ...props, row, facilities: [3] })
    expect(forecast).toContain('ui.stationOrders.014|4|4|')
    expect(state).toEqual(before)
  })
})
