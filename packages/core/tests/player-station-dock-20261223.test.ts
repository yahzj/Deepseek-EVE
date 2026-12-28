import { describe, expect, it, vi } from 'vitest'
import * as inventory from '../src/inventory'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { repairCostIsk, changeShip } from '../src/shipyard'
import { addModule, fitModule } from '../src/equipment'
import { cargoUnitM3, freeCargoM3Of } from '../src/inventory'
import { shipOperationBlockReason } from '../src/shipActionPolicy'
import { startManufacturing } from '../src/industry/manufacturing/start'
import { cleanPlayerStationGame, createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { dockCommand, dockNext, dockView, dockLoad, advanceDock, cleanDock, dockCells, dockWorking, dockRequests,
  dockShips, HULL_MS, RESTOCK_MS, validateDock } from '../src/playerStation/dock'
import { replaceable } from '../src/playerStation/buildingPlan'

const ctx = buildSimContext(), ammo = 'ammo-kinetic-l'
// 站内工效 110%，每条有效邻边再减去一成基础工时。
const dockMs = (baseMs: number, edges = 0) => Math.ceil(baseMs * (10 - edges) / 11)
function world() {
  const state = createInitialState({ nowWallMs: 0, seed: 20261223 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const uid = addShipToFleet(state, 'sh-falconet')
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = g.development.expanded = true
  for (const project of ALL_STATION_RESEARCH) {
    if (project.id === g.research.projectId) {
      g.research.completed = true
      g.research.progressMs = project.durationMs
    } else if (['station-warning', 'station-manufacturing', 'station-shipyard', 'station-berth'].includes(project.id)) {
      g.research.archives[project.id] = { completed: true, progressMs: project.durationMs }
    }
  }
  const cells = ['power', 'life-support', 'service', 'manufacturing', 'shipyard', 'berth', 'power', 'refinery', 'warning'] as const
  g.station.cells = cells.map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  for (let i = 0; i < 6; i++) g.population.people[i] = { status: 'resident', receiveMs: 120_000 }
  const runtime = new PlayerStationGameRuntime(state, ctx)
  const command = (action: Record<string, unknown>) => runtime.command('dock', action)
  function provision(id: string) {
    const bp = ctx.shipBlueprints.get(id)!
    if (bp.singleUse) state.blueprintStock[id] = 1
    else if (!state.learnedRecipes.includes(id)) state.learnedRecipes.push(id)
    for (const mat of bp.materials) state.warehouse.items[mat.itemId] = mat.count
    return bp
  }
  const reload = () => {
    const copy = structuredClone(state)
    copy.playerStation = cleanPlayerStationGame(JSON.parse(JSON.stringify(g)))
    const loaded = new PlayerStationGameRuntime(copy, ctx)
    loaded.validateContext()
    return loaded
  }
  return { command, provision, runtime, g, state, uid, reload }
}

describe('站内船坞', () => {
  it('无任务兼容旧档，科技、工位、岗位、许可和库存缺一不扣', () => {
    const { runtime, command, g, state, provision } = world()
    expect(cleanDock(undefined, g)).toBeUndefined()
    expect(dockNext(runtime)).toBe(Infinity)
    expect(dockView(runtime).runs).toEqual([])
    const order = { kind: 'ship', cellIndex: 4, blueprintId: 'sbp-falconet' }
    state.learnedRecipes = []
    expect(command(order)).toEqual({ ok: false, reason: 'license' })
    const bp = provision(order.blueprintId)
    const before = structuredClone(state.warehouse)
    expect(command({ ...order, cellIndex: 5 }).ok).toBe(false)
    expect(command({ ...order, people: [0, 0] }).ok).toBe(false)
    const permission = g.research.archives['station-shipyard']
    delete g.research.archives['station-shipyard']
    expect(command(order).ok).toBe(false)
    g.research.archives['station-shipyard'] = permission
    expect(state.warehouse).toEqual(before)
    const last = bp.materials.at(-1)!
    state.warehouse.items[last.itemId] = 0
    expect(command(order)).toEqual({ ok: false, reason: 'materials' })
    expect(state.warehouse.items[bp.materials[0].itemId]).toBe(bp.materials[0].count)
    expect(g.dock).toBeUndefined()
  })
  it.each(['sbp-sandcat', 'sbp-falconet'])('与主工业对账 %s，重读后交付一艘可装配实船，主控产线和船库不变', blueprintId => {
    const { state, g, command, provision, runtime, reload } = world()
    const bp = provision(blueprintId), before = Object.keys(state.fleet)
    state.skills.trained.materials = 4
    state.skills.trained['industrial-automation'] = 3
    state.shipStore = { [bp.shipId]: 3 }
    const main = structuredClone(state)
    delete main.playerStation
    expect(startManufacturing(main, blueprintId, 'pilot', ctx).ok).toBe(true)
    expect(dockView(runtime, blueprintId).durationMs).toBe(main.manufacturingRuns[0].durationMs)
    const order = { kind: 'ship', cellIndex: 4, blueprintId }
    expect(command(order)).toEqual({ ok: true })
    expect(command(order).ok).toBe(false)
    expect(state.manufacturingRuns).toHaveLength(0)
    expect(state.warehouse).toEqual(main.warehouse)
    expect(state.wallet).toEqual(main.wallet)
    expect(dockWorking(g)).toEqual([0, 1])
    expect(runtime.personFree(0, 'training')).toBe(false)
    expect(replaceable(g, 4)).toBe(false)
    const baseMs = main.manufacturingRuns[0].durationMs
    expect(dockNext(runtime)).toBe(dockMs(baseMs))
    runtime.advance(120001)
    const loaded = reload()
    const left = dockNext(loaded)
    loaded.advance(left - 1)
    expect(Object.keys(loaded.state.fleet)).toEqual(before)
    loaded.advance(1)
    expect(Object.keys(loaded.state.fleet)).toHaveLength(before.length + 1)
    loaded.advance(baseMs - dockMs(baseMs) + 20_000)
    const uid = loaded.g.dock!.last!.shipId
    expect(loaded.state.fleet[uid].defId).toBe(bp.shipId)
    expect(Object.keys(loaded.state.fleet)).toHaveLength(before.length + 1)
    expect(loaded.state.shipStore).toEqual(state.shipStore)
    expect(loaded.state.firstShipBuilt).toBe(true)
    expect(loaded.state.firstStats?.ships).toBe(1)
    expect(dockWorking(loaded.g)).toEqual([])
    if (bp.shipId === 'sandcat') {
      addModule(loaded.state, 'mod-miner-1', 1)
      expect(fitModule(loaded.state, 'mod-miner-1', ctx, { shipId: uid }).ok).toBe(true)
    }
    expect(changeShip(loaded.state, uid, ctx).ok).toBe(true)
  })
  it('一次性图纸只消耗一次，暂停保留人和格，取消按实扣退回且不可重复领取', () => {
    const { state, g, command, provision, runtime, reload } = world()
    const bp = provision('sbp-once-thresher')
    const inventory = structuredClone(state.warehouse.items)
    expect(command({ kind: 'ship', cellIndex: 4, blueprintId: bp.id }).ok).toBe(true)
    expect(state.blueprintStock[bp.id] ?? 0).toBe(0)
    expect(state.spentOneTimeRecipes).toContain(bp.id)
    runtime.advance(3001)
    expect(command({ kind: 'pause', cellIndex: 4 }).ok).toBe(true)
    expect(dockRequests(g)).toEqual([])
    expect(dockCells(g)).toEqual([4])
    expect(dockWorking(g)).toEqual([0, 1])
    const loaded = reload()
    loaded.advance(12345)
    expect(loaded.g.dock!.runs[0]).toMatchObject({ progressMs: 3301, remainder: 252 })
    loaded.state.skills.trained.materials = 5
    const cancel = { kind: 'cancel', cellIndex: 4 }
    expect(dockCommand(loaded, cancel).ok).toBe(true)
    expect(dockCommand(loaded, cancel).ok).toBe(false)
    expect(loaded.state.blueprintStock[bp.id]).toBe(1)
    expect(loaded.state.warehouse.items).toEqual(inventory)
    expect(loaded.state.spentOneTimeRecipes).not.toContain(bp.id)
  })
  it('重船叠加精炼与制造邻接，断电冻结，邻居停机及分段重读保留已做工时', () => {
    const { runtime, g, command, provision } = world()
    g.research.archives['station-dispatch'] = { completed: true, progressMs: 5_400_000 }
    const bp = provision('sbp-once-megalodon')
    expect(command({ kind: 'ship', cellIndex: 4, blueprintId: bp.id }).ok).toBe(true)
    expect(runtime.factor(4, 'ship')).toBe(9 / 11)
    expect(runtime.factor(4, 'heavyShip')).toBe(8 / 11)
    const run = g.dock!.runs[0]
    expect(dockNext(runtime)).toBe(dockMs(run.durationMs, 2))
    advanceDock(runtime, 8001)
    expect(run).toMatchObject({ progressMs: 11001, remainder: 945 })
    g.station.cells[4].enabled = false
    expect(dockNext(runtime)).toBe(Infinity)
    advanceDock(runtime, 20000)
    expect(run).toMatchObject({ progressMs: 11001, remainder: 945 })
    g.station.cells[4].enabled = true
    g.station.cells[7].enabled = false
    expect(runtime.factor(4, 'heavyShip')).toBe(9 / 11)
    const before = dockNext(runtime)
    g.dock = cleanDock(structuredClone(g.dock), g)
    expect(dockNext(runtime)).toBe(before)
    advanceDock(runtime, before)
    expect(g.dock?.last?.kind).toBe('ship')
    expect(g.dock?.runs).toEqual([])
  })
})

describe('整备泊位', () => {
  it('船坞只加速整修，警戒只加速装货，暂停和变更邻居均不改已付费用及货量', () => {
    const { runtime, state, g, command, uid } = world()
    g.research.archives['station-dispatch'] = { completed: true, progressMs: 5_400_000 }
    state.fleet[uid].durability = .5
    state.wallet.isk = repairCostIsk(state, uid, ctx)
    const cellIndex = 5
    expect(command({ kind: 'hull', cellIndex, shipId: uid }).ok).toBe(true)
    expect(dockNext(runtime)).toBe(dockMs(HULL_MS, 1))
    g.station.cells[8].enabled = false
    expect(dockNext(runtime)).toBe(dockMs(HULL_MS, 1))
    g.station.cells[4].enabled = false
    expect(dockNext(runtime)).toBe(dockMs(HULL_MS))
    g.station.cells[4].enabled = true
    runtime.advance(HULL_MS * .9)
    expect(state.wallet.isk).toBe(0)
    expect(state.fleet[uid].durability).toBe(1)
    state.warehouse.items[ammo] = 12
    expect(command({ kind: 'restock', cellIndex, shipId: uid, itemId: ammo, target: 30, limit: 9 }).ok).toBe(true)
    expect(dockNext(runtime)).toBe(dockMs(RESTOCK_MS))
    expect(command({ kind: 'pause', cellIndex }).ok).toBe(true)
    g.station.cells[8].enabled = true
    runtime.advance(RESTOCK_MS)
    expect(state.warehouse.items[ammo]).toBe(3)
    expect(g.shipLocks[uid]).toBe('dock')
    expect(command({ kind: 'resume', cellIndex }).ok).toBe(true)
    expect(dockNext(runtime)).toBe(dockMs(RESTOCK_MS, 1))
    runtime.advance(RESTOCK_MS * .9)
    expect(state.fleet[uid].cargo[ammo]).toBe(9)
    expect(state.warehouse.items[ammo]).toBe(3)
  })
  it('整修使用原维修报价并锁真实副船，资金不足、重复下单与旗舰拒绝，读档后只修一次', () => {
    const { runtime, state, g, command, uid, reload } = world()
    const ship = state.fleet[uid]
    ship.armorPct = .2
    ship.durability = .6
    const order = { kind: 'hull', cellIndex: 5, shipId: uid }
    const cost = repairCostIsk(state, uid, ctx)
    state.wallet.isk = cost - 1
    expect(command(order)).toEqual({ ok: false, reason: 'funds' })
    state.wallet.isk = cost
    expect(command({ ...order, shipId: state.shipId }).ok).toBe(false)
    expect(command(order).ok).toBe(true)
    expect(dockShips(g)).toEqual([uid])
    expect(dockNext(runtime)).toBe(dockMs(HULL_MS))
    expect(shipOperationBlockReason(state, ctx, uid, 'configure')).toBeTruthy()
    expect(command(order).ok).toBe(false)
    expect(state.wallet.isk).toBe(0)
    runtime.advance(1000)
    const loaded = reload()
    expect(command({ kind: 'cancel', cellIndex: 5 }).ok).toBe(true)
    expect(state.wallet.isk).toBe(cost)
    expect(state.fleet[uid].durability).toBe(.6)
    loaded.advance(HULL_MS)
    expect(loaded.state.wallet.isk).toBe(0)
    expect(loaded.state.fleet[uid]).toMatchObject({ durability: 1, armorPct: 1 })
    expect(loaded.g.shipLocks[uid]).toBeUndefined()
    expect(loaded.state.firstStats?.repairs).toBe(1)
    expect(dockCommand(loaded, order).ok).toBe(false)
  })
  it('装载受库存、目标差额、每趟上限及货舱四重约束，取消退货，任务跨站去重', () => {
    const { state, runtime, g, uid, command, reload } = world()
    const ship = state.fleet[uid]
    ship.cargo[ammo] = 12
    state.warehouse.items[ammo] = 90
    const order = { kind: 'restock', cellIndex: 5, shipId: uid, itemId: ammo, target: 100, limit: 30 }
    expect(dockLoad(runtime, uid, ammo, 100, 100)?.count).toBe(88)
    expect(dockLoad(runtime, uid, ammo, 200, 200)?.count).toBe(90)
    for (const limit of [0, -1, .5, NaN, Infinity]) expect(command({ ...order, limit }).ok).toBe(false)
    expect(command(order).ok).toBe(true)
    expect(state.warehouse.items[ammo]).toBe(60)
    expect(ship.cargo[ammo]).toBe(12)
    expect(dockNext(runtime)).toBe(dockMs(RESTOCK_MS))
    expect(runtime.shipFree(uid)).toBe(false)
    const loaded = reload()
    expect(command({ kind: 'cancel', cellIndex: 5 }).ok).toBe(true)
    expect(g.shipLocks[uid]).toBeUndefined()
    expect(state.warehouse.items[ammo]).toBe(90)
    loaded.advance(RESTOCK_MS * 2)
    expect(loaded.state.fleet[uid].cargo[ammo]).toBe(42)
    expect(loaded.state.warehouse.items[ammo]).toBe(60)
    expect(loaded.g.shipLocks[uid]).toBeUndefined()
    ship.cargo[ammo] += Math.floor(freeCargoM3Of(state, ctx, uid) / cargoUnitM3(state, ctx.items.get(ammo))) - 2
    expect(dockLoad(runtime, uid, ammo, 999999, 500)?.count).toBe(2)
    const nearlyFull = ship.cargo[ammo]
    expect(command({ ...order, target: 999999 }).ok).toBe(true)
    const exact = reload()
    exact.advance(RESTOCK_MS)
    expect(exact.state.fleet[uid].cargo[ammo]).toBe(nearlyFull + 2)
    expect(dockLoad(exact, uid, ammo, 999999, 500)?.blocked).toBe('capacity')
    expect(exact.state.warehouse.items[ammo]).toBe(88)
  })
  it('造船和装载同时完工，后一步异常时撤销新船、统计和进度，重试只交付一次', () => {
    const { runtime, command, g, uid, state, provision } = world()
    const bp = provision('sbp-sandcat')
    state.warehouse.items[ammo] = 60
    expect(command({ kind: 'ship', cellIndex: 4, blueprintId: bp.id }).ok).toBe(true)
    expect(command({ kind: 'restock', cellIndex: 5, shipId: uid, itemId: ammo, target: 100, limit: 30 }).ok).toBe(true)
    for (const run of g.dock!.runs) run.progressMs = run.durationMs - 1
    const before = structuredClone(state)
    const add = vi.spyOn(inventory, 'addItem').mockImplementationOnce(() => {
      expect(Object.keys(state.fleet)).toHaveLength(Object.keys(before.fleet).length + 1)
      throw new Error('interrupted')
    })
    try { expect(() => runtime.advance(1)).toThrow('interrupted') } finally { add.mockRestore() }
    expect(g.dock).toEqual(before.playerStation?.dock)
    expect(state.fleet).toEqual(before.fleet)
    expect(state.warehouse).toEqual(before.warehouse)
    expect(state.firstShipBuilt).toBe(before.firstShipBuilt)
    expect(state.firstStats).toEqual(before.firstStats)
    expect(g.shipLocks[uid]).toBe('dock')
    runtime.advance(2)
    expect(state.fleet[uid].cargo[ammo]).toBe(30)
    expect(Object.keys(state.fleet)).toHaveLength(Object.keys(before.fleet).length + 1)
    expect(g.dock!.runs).toHaveLength(0)
  })
  it('拒绝伪造船型、工时、材料、重复占人和缺失船锁', () => {
    const { runtime, command, g, uid, state, provision } = world()
    const bp = provision('sbp-sandcat')
    expect(command({ kind: 'ship', cellIndex: 4, blueprintId: bp.id }).ok).toBe(true)
    state.warehouse.items[ammo] = 60
    const order = { kind: 'restock', cellIndex: 5, shipId: uid, itemId: ammo, target: 100, limit: 30 }
    expect(command({ ...order, people: [1] }).ok).toBe(false)
    expect(command(order).ok).toBe(true)
    const data = structuredClone(g.dock!)
    data.runs[1].people = [0]
    expect(() => cleanDock(data, g)).toThrow()
    const build = g.dock!.runs[0]
    if (build.kind !== 'ship') throw new Error('ship')
    build.defId = 'sh-falconet'
    expect(() => validateDock(runtime)).toThrow()
    build.defId = bp.shipId
    const duration = build.durationMs
    build.durationMs = 1
    expect(() => validateDock(runtime)).toThrow()
    build.durationMs = duration
    build.materials[0].count *= 2
    expect(() => validateDock(runtime)).toThrow()
    build.materials[0].count /= 2
    delete g.shipLocks[uid]
    expect(() => cleanPlayerStationGame(g)).toThrow()
  })
})
