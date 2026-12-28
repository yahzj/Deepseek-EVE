import { describe, expect, it, vi } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState, type GameState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { simulateOffline } from '../src/simulation'
import { startManufacturing } from '../src/manufacturing'
import { PlayerStationGameRuntime, stationPreparation } from '../src/playerStation/gameRuntime'
import { PLAYER_STATION_BODY_BILL as bill } from '../src/playerStation/rules'
import { advanceFindHumans, publishFindHumans, TASK_FIND_HUMANS } from '../src/onboarding'

const ctx = { ...buildSimContext(), stationPreview: true }
const night = 8 * 3_600_000
const reload = (state: GameState) => loadSaveFile(serializeSaveFile(state, 0)).state
const runtime = (state: GameState) => new PlayerStationGameRuntime(state, ctx)
function setup(fraction = 1) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261121 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const shipId = addShipToFleet(state, 'whale-king')
  for (const [id, n] of Object.entries(bill)) state.warehouse.items[id] = n * fraction
  const game = runtime(state)
  expect(game.command('activate', {}).ok).toBe(true)
  expect(game.command('station', { kind: 'approve' }).ok).toBe(true)
  const dispatch = { shipId, target: 'body', repeat: true }
  return { state, game, shipId, dispatch }
}

describe('主体运输逐趟结算与 v32 兼容', () => {
  it('满料八小时完成六趟，只建主体。中间存读、离线和小步推进收支一致', () => {
    const { state, game, shipId, dispatch } = setup()
    expect(game.command('delivery', dispatch).ok).toBe(true)
    const duration = game.g.bodyFlights![0].durationMs * 2
    expect(game.command('delivery', dispatch).ok).toBe(false)
    const offline = reload(state)
    simulateOffline(offline, 0, night, ctx)
    const end = reload(offline)
    expect(end.stationSupply).toEqual({ shipId, trips: 6, status: 'complete' })
    expect(end.playerStation!.station).toMatchObject({ built: true, cells: [], projects: [] })
    expect(end.playerStation!.bodyFlights).toBeUndefined()
    expect(end.playerStation!.shipLocks).toEqual({})
    expect(runtime(end).populationView().residents).toBe(0)
    for (const id of Object.keys(bill)) expect(end.warehouse.items[id] ?? 0).toBe(0)
    game.advance(duration - 1)
    let segmented = reload(state)
    for (let left = night - duration + 1; left > 0; left -= 60_000) {
      runtime(segmented).advance(Math.min(left, 60_000))
      if (segmented.stationSupply?.trips === 2 && left % 300_000 < 60_000) segmented = reload(segmented)
    }
    expect(segmented.stationSupply).toEqual(end.stationSupply)
    expect(segmented.playerStation!.station).toEqual(end.playerStation!.station)
    for (const id of Object.keys(bill)) expect(segmented.warehouse.items[id] ?? 0).toBe(end.warehouse.items[id] ?? 0)
  })
  it('半仓缺料停运，再上线不自动扣新货。补齐后重新派船完工', () => {
    const { state, game, shipId, dispatch } = setup(0.5)
    game.command('delivery', dispatch)
    simulateOffline(state, 0, night, ctx)
    const resumed = reload(state)
    expect(resumed.stationSupply?.status).toBe('materials')
    expect(resumed.playerStation!.shipLocks[shipId]).toBeUndefined()
    const next = runtime(resumed)
    for (const row of next.view().bill) {
      expect(row.remaining).toBe(row.need / 2)
      resumed.warehouse.items[row.itemId] = row.remaining
    }
    next.advance(night)
    expect(next.g.bodyFlights).toBeUndefined()
    expect(next.command('delivery', dispatch).ok).toBe(true)
    next.advance(night)
    expect(next.g.station.built).toBe(true)
  })
  it('另一条真实产线在首趟出发后取走材料，按实时库存结算', () => {
    const { state, game, dispatch } = setup()
    state.warehouse.items['min-pyerite'] = 20
    game.command('delivery', dispatch)
    expect(startManufacturing(state, 'bp-part-frame', 'pilot', ctx).ok).toBe(true)
    simulateOffline(state, 0, night, ctx)
    expect(state.stationSupply?.status).toBe('materials')
    expect(game.view().bill.filter(row => row.remaining)).toMatchObject([{ itemId: 'min-tritanium', remaining: 100 }])
    expect(state.warehouse.items['part-frame']).toBe(10)
    expect(game.g.station.built).toBe(false)
  })
  it('停止只取消下一趟，读档后不重复扣料、退货或锁船', () => {
    const { state, game, dispatch } = setup()
    game.command('delivery', dispatch)
    const cargo = game.g.bodyFlights![0].cargo
    const inventory = { ...state.warehouse.items }
    expect(game.command('delivery-stop', {}).ok).toBe(true)
    expect(game.command('delivery-stop', {}).ok).toBe(false)
    const after = reload(state)
    runtime(after).advance(night)
    const settled = reload(after)
    runtime(settled).advance(night)
    expect(settled.stationSupply).toMatchObject({ trips: 1, status: 'stopped' })
    expect(settled.playerStation!.station.bodyMaterials).toEqual(cargo)
    for (const id of Object.keys(bill)) expect(settled.warehouse.items[id] ?? 0).toBe(inventory[id] ?? 0)
    expect(settled.playerStation!.shipLocks).toEqual({})
  })
  it('缺口扣除在途量，暂停不自动重启，货舱不足不能空船扣料', () => {
    const { state, game, dispatch, shipId } = setup()
    game.command('delivery', dispatch)
    expect(game.supplyView().missing).toEqual([])
    expect(game.command('station', { kind: 'pause' }).ok).toBe(true)
    expect(game.command('delivery', dispatch).ok).toBe(false)
    const back = reload(state)
    const next = runtime(back)
    next.advance(night)
    expect(back.stationSupply).toMatchObject({ status: 'stopped', trips: 1 })
    expect(next.command('station', { kind: 'resume' }).ok).toBe(true)
    next.advance(night)
    expect(next.g.bodyFlights).toBeUndefined()
    back.fleet[shipId].cargo = { 'min-tritanium': 700000 }
    const before = structuredClone(back.warehouse)
    expect(next.command('delivery', dispatch)).toEqual({ ok: false, reason: 'capacity' })
    expect(back.warehouse).toEqual(before)
    expect(next.g.shipLocks).toEqual({})
  })
  it('在途取消，已到货的留待回收，未到货的只退一次', () => {
    const { state, game, dispatch, shipId } = setup()
    game.command('delivery', dispatch)
    game.advance(game.g.bodyFlights![0].durationMs * 2)
    expect(game.command('station', { kind: 'cancel' }).ok).toBe(true)
    const after = reload(state), next = runtime(after)
    next.advance(night)
    expect(after.stationSupply?.status).toBe('stopped')
    expect(next.command('recover', { shipId }).ok).toBe(true)
    next.advance(night)
    expect(next.command('recover', { shipId }).ok).toBe(false)
    for (const [id, n] of Object.entries(bill)) expect(after.warehouse.items[id]).toBe(n)
  })
  it('短离线上限、旧单趟、损坏的计划与关闭开关均不越权续运', () => {
    const { state, game, dispatch } = setup()
    expect(game.command('delivery', { ...dispatch, target: 'source' }).ok).toBe(false)
    game.command('delivery', dispatch)
    const delivery = game.g.bodyFlights![0]
    const capped = reload(state)
    simulateOffline(capped, 0, night, ctx, delivery.durationMs - 1)
    expect(capped.stationSupply?.trips).toBe(0)
    expect(capped.playerStation!.bodyFlights![0].progressMs).toBe(delivery.durationMs - 1)
    for (const summary of [undefined, { ...state.stationSupply!, shipId: state.shipId }, { ...state.stationSupply!, trips: -1 }]) {
      const single = reload({ ...state, stationSupply: summary })
      expect(single.stationSupply).toBeUndefined()
      runtime(single).advance(night)
      expect(single.playerStation!.station.bodyMaterials).toEqual(delivery.cargo)
    }
    const disabled = new PlayerStationGameRuntime(state, { ...ctx, stationPreview: false })
    expect(disabled.command('station', { kind: 'cancel' }).ok).toBe(false)
    disabled.advance(night)
    expect(state.stationSupply).toMatchObject({ trips: 1, status: 'stopped' })
  })
  it('新趟发生异常时回滚整段货账和计划，重试只计一趟', () => {
    const { state, game, dispatch } = setup()
    game.command('delivery', dispatch)
    const before = structuredClone(state)
    vi.spyOn(game.host, 'take').mockImplementationOnce(() => { throw new Error('test') })
    expect(() => game.advance(game.g.bodyFlights![0].durationMs * 2)).toThrow('test')
    expect(state).toEqual(before)
    game.advance(game.g.bodyFlights![0].durationMs * 2)
    expect(state.stationSupply?.trips).toBe(1)
  })
  it('提前备料不写入，旧发现标记不绕过星图，晚领任务同样检查正式居民', () => {
    const { state, game, dispatch } = setup()
    const last = state.exploredGalaxies.pop()!
    const before = structuredClone(state)
    expect(stationPreparation(state, ctx).map(row => row.need)).toEqual(game.view().bill.map(row => row.need))
    expect(game.command('delivery', dispatch).ok).toBe(false)
    expect(state).toEqual(before)
    state.exploredGalaxies.push(last)
    publishFindHumans(state)
    advanceFindHumans(state, ctx)
    expect(state.importantTasks[TASK_FIND_HUMANS]).toMatchObject({ allExplored: true, done: false })
    game.g.population.people[0].status = 'receiving'
    advanceFindHumans(state, ctx)
    expect(state.importantTasks[TASK_FIND_HUMANS].done).toBe(false)
    game.g.population.people[0].status = 'resident'
    advanceFindHumans(state, ctx)
    expect(state.importantTasks[TASK_FIND_HUMANS].done).toBe(true)
    delete state.importantTasks[TASK_FIND_HUMANS]
    publishFindHumans(state)
    advanceFindHumans(state, ctx)
    expect(state.importantTasks[TASK_FIND_HUMANS].done).toBe(true)
  })
})
