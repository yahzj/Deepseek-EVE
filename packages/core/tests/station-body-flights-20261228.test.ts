import { describe, it, expect, vi } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState, shipLockedReason, type GameState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { advanceGame } from '../src/engine'
import { lockShip } from '../src/shipyard'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { simulateOffline } from '../src/simulation'
import { freeCargoM3Of } from '../src/inventory'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { PLAYER_STATION_BODY_BILL as bill } from '../src/playerStation/rules'

const ctx = { ...buildSimContext(), stationPreview: true }
const metal = 'min-tritanium'
const unit = ctx.items.get(metal)!.unitM3!
const reload = (s: GameState) => loadSaveFile(serializeSaveFile(s, 0)).state
const runtime = (s: GameState) => new PlayerStationGameRuntime(s, ctx)
const night = 8 * 3_600_000

function world(count = 2, model = 'whale-king') {
  const state = createInitialState({ nowWallMs: 0, seed: 20261228 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const ids = Array.from({ length: count }, () => addShipToFleet(state, model))
  state.warehouse.items = { ...bill }
  const rt = runtime(state)
  expect(rt.command('activate', {}).ok).toBe(true)
  expect(rt.command('station', { kind: 'approve' }).ok).toBe(true)
  const launch = (shipIds = ids, repeat = false) => rt.command('delivery', { target: 'body', shipIds, repeat })
  return { state, ids, rt, launch }
}

function leaveMetal(rt: PlayerStationGameRuntime, remaining: number) {
  rt.g.station.bodyMaterials = { ...bill, [metal]: bill[metal] - remaining }
}

describe('主体运输按实体船结算', () => {
  it('只分配净缺口，多选超过所需运力时不派空船。到站开工，返港解锁', () => {
    const { state, ids, rt, launch } = world(3, 'sh-falconet')
    const cap = Math.floor(freeCargoM3Of(state, ctx, ids[0]) / unit)
    leaveMetal(rt, cap + 17)
    expect(launch(ids, true)).toEqual({ ok: true })
    const legs = rt.g.bodyFlights!
    expect(legs.map(leg => leg.cargo[metal])).toEqual([cap, 17])
    expect(rt.supplyView()).toMatchObject({ waiting: true, missing: [], incoming: { [metal]: cap + 17 } })
    expect(launch([ids[2]])).toEqual({ ok: false, reason: 'waiting' })
    expect(shipLockedReason(state, ids[2])).toBeNull()
    expect(state.warehouse.items[metal]).toBe(bill[metal] - cap - 17)
    const ms = legs[0].durationMs
    advanceGame(state, ms - 1, ctx)
    expect(rt.g.station.project).toBeUndefined()
    advanceGame(state, 1, ctx)
    expect(rt.g.station.project).toMatchObject({ kind: 'body', progressMs: 0, spent: bill })
    expect(rt.supplyView().incoming).toEqual({})
    expect(legs.map(leg => leg.phase)).toEqual(['return', 'return'])
    const mid = reload(reload(state))
    expect(mid.playerStation!.bodyFlights).toEqual(legs)
    advanceGame(mid, ms - 1, ctx)
    for (const id of ids.slice(0, 2)) expect(shipLockedReason(mid, id)).toContain('空间站')
    advanceGame(mid, 1, ctx)
    expect(mid.playerStation!.shipLocks).toEqual({})
    expect(runtime(mid).supplyView().plans.map(p => p.status)).toEqual(['complete', 'complete'])
    expect(mid.warehouse.items).toEqual(state.warehouse.items)
  })

  it('可超过五艘，单独停续趟后其余船仍能继续，整批停只影响尚在续趟的船', () => {
    const { state, ids, rt, launch } = world(7, 'sh-falconet')
    expect(launch(ids.slice(0, 5), true).ok).toBe(true)
    expect(launch(ids.slice(5), true).ok).toBe(true)
    expect(rt.g.bodyFlights).toHaveLength(7)
    const ms = rt.g.bodyFlights![0].durationMs
    expect(rt.command('delivery-stop', { shipId: ids[1] }).ok).toBe(true)
    expect(rt.command('delivery-stop', { shipId: ids[1] }).ok).toBe(false)
    const next = runtime(reload(state))
    next.advance(ms * 2)
    expect(next.g.bodyFlights!.map(leg => leg.shipId)).toEqual(ids.filter(id => id !== ids[1]))
    expect(next.supplyView().plans[1]).toMatchObject({ trips: 1, status: 'stopped' })
    expect(next.command('delivery-stop', {}).ok).toBe(true)
    expect(next.command('delivery-stop', {}).ok).toBe(false)
    const inventory = { ...next.state.warehouse.items }
    const end = runtime(reload(next.state))
    end.advance(night)
    expect(end.g.bodyFlights).toBeUndefined()
    expect(end.g.shipLocks).toEqual({})
    expect(end.state.warehouse.items).toEqual(inventory)
    expect(end.g.station.bodyMaterials[metal]).toBe(bill[metal] - inventory[metal])
    expect(end.supplyView().plans.map(p => p.trips)).toEqual([2, 1, 2, 2, 2, 2, 2])
  })

  it('不同船速独立交料，重载和整段离线与分段在线相同', () => {
    const { state, ids, rt, launch } = world(1)
    ids.push(addShipToFleet(state, 'sh-falconet'))
    expect(launch(ids, true).ok).toBe(true)
    const [fast, slow] = [...rt.g.bodyFlights!].sort((a, b) => a.durationMs - b.durationMs)
    expect(fast.durationMs).toBeLessThan(slow.durationMs)
    const offline = reload(state)
    const cargo = { ...fast.cargo }
    advanceGame(state, fast.durationMs, ctx)
    expect(rt.g.station.bodyMaterials).toEqual(cargo)
    expect(fast.phase).toBe('return')
    expect(slow.phase).toBe('outbound')
    let online = reload(state)
    for (let left = night - fast.durationMs; left > 0; left -= 1_300_000) {
      advanceGame(online, Math.min(1_300_000, left), ctx)
      online = reload(online)
    }
    simulateOffline(offline, 0, night, ctx)
    const end = reload(offline)
    expect(online.stationSupply).toEqual(end.stationSupply)
    expect(online.playerStation!.station).toEqual(end.playerStation!.station)
    expect(online.playerStation!.station.built).toBe(true)
    expect(online.playerStation!.shipLocks).toEqual({})
    expect(online.warehouse.items).toEqual(end.warehouse.items)
  })

  it('工程学途中升级，超过新需求的货留在返程航单，不能提前退库', () => {
    const { state, rt, launch } = world()
    leaveMetal(rt, 160_000)
    expect(launch().ok).toBe(true)
    const ms = rt.g.bodyFlights![0].durationMs
    state.skills.trained['station-engineering'] = 1
    rt.advance(ms)
    expect(rt.g.station.project!.spent[metal]).toBe(1_150_000)
    expect(rt.g.bodyFlights![0].cargo).toEqual({ [metal]: 100_000 })
    expect(state.warehouse.items[metal]).toBe(bill[metal] - 160_000)
    const back = runtime(reload(state))
    back.advance(ms - 1)
    expect(back.state.warehouse.items[metal]).toBe(bill[metal] - 160_000)
    back.advance(1)
    expect(back.state.warehouse.items[metal]).toBe(bill[metal] - 60_000)
    expect(back.g.shipLocks).toEqual({})
  })

  it('在途撤销再批准，旧货不抵新工程。已到工地的部分只可按原规则回收', () => {
    const { state, rt, ids, launch } = world(3, 'sh-falconet')
    expect(launch([ids[0]], true).ok).toBe(true)
    const ms = rt.g.bodyFlights![0].durationMs
    rt.advance(ms)
    const onsite = { ...rt.g.station.bodyMaterials }
    expect(launch([ids[1]], true).ok).toBe(true)
    expect(rt.command('station', { kind: 'cancel' }).ok).toBe(true)
    expect(rt.command('station', { kind: 'approve' }).ok).toBe(true)
    expect(rt.supplyView().incoming).toEqual({})
    expect(rt.g.station.recoveryMaterials).toEqual(onsite)
    expect(rt.command('recover', { shipId: ids[2] }).ok).toBe(true)
    expect(rt.command('recover', { shipId: ids[0] }).ok).toBe(false)
    const next = runtime(reload(state))
    next.advance(night)
    expect(next.g.station.bodyMaterials).toEqual({})
    expect(next.g.station.recoveryMaterials).toEqual({})
    expect(next.g.shipLocks).toEqual({})
    expect(next.state.warehouse.items).toEqual(bill)
  })

  it('重复选择、主控、损坏、已占用均在扣料前拒绝整批，已装普通货不被副船交付', () => {
    const { state, ids: [a, b], rt, launch } = world()
    state.fleet[b].durability = 0
    for (const ids of [[a, a], [a, b], [a, state.shipId], [a, 'missing']]) {
      expect(launch(ids).ok).toBe(false)
      expect(rt.g.bodyFlights).toBeUndefined()
      expect(state.warehouse.items).toEqual(bill)
    }
    state.fleet[b].durability = 1
    state.fleet[a].cargo = { [metal]: 1212 }
    expect(launch([a]).ok).toBe(true)
    const before = structuredClone(state)
    expect(launch([b, a]).ok).toBe(false)
    expect(state).toEqual(before)
    rt.advance(night)
    expect(state.fleet[a].cargo).toEqual({ [metal]: 1212 })
    expect(rt.g.station.bodyMaterials[metal] + state.warehouse.items[metal]).toBe(bill[metal])
  })

  it('旧单航单按旧剩余时间一次性交料和解锁，原摘要下一趟改用分段', () => {
    const { state, ids, rt } = world()
    const shipId = ids[0]
    rt.advance(500)
    state.warehouse.items[metal] -= 81
    rt.g.delivery = { shipId, target: 'body', progressMs: 500, durationMs: 7654, cargo: { [metal]: 81 } }
    rt.g.shipLocks[shipId] = 'population'
    state.stationSupply = { shipId, trips: 2, status: 'running' }
    const copy = reload(reload(state))
    const next = runtime(copy)
    expect(next.g.delivery).toBeUndefined()
    expect(next.g.bodyFlights).toMatchObject([{ shipId, phase: 'legacy', progressMs: 500, durationMs: 7654 }])
    expect(copy.warehouse.items).toEqual(state.warehouse.items)
    expect(next.supplyView().incoming).toEqual({ [metal]: 81 })
    next.advance(7153)
    expect(next.g.station.bodyMaterials).toEqual({})
    next.advance(1)
    expect(next.g.station.bodyMaterials).toEqual({ [metal]: 81 })
    expect(next.g.bodyFlights).toMatchObject([{ shipId, phase: 'outbound', progressMs: 0 }])
    expect(copy.stationSupply).toEqual({ shipId, trips: 3, status: 'running' })
    expect(copy.warehouse.items[metal] + next.g.bodyFlights![0].cargo[metal] + 81).toBe(bill[metal])
  })

  it('在途存档拒绝同船双占、未知货、叠加超额、缺锁和非法阶段', () => {
    const { state, rt, launch } = world()
    expect(launch().ok).toBe(true)
    for (const defect of ['duplicate', 'item', 'overflow', 'lock', 'phase', 'future', 'empty', 'extra', 'foreign']) {
      const s = structuredClone(state)
      const [a, b] = s.playerStation!.bodyFlights!
      if (defect === 'duplicate') b.shipId = a.shipId
      if (defect === 'item') a.cargo.extra = 1
      if (defect === 'overflow') a.cargo[metal] = bill[metal]
      if (defect === 'lock') delete s.playerStation!.shipLocks[a.shipId]
      if (defect === 'phase') a.phase = 'past' as never
      if (defect === 'future') a.progressMs = a.durationMs
      if (defect === 'empty') b.cargo = {}
      if (defect === 'extra') Object.assign(a, { injected: true })
      if (defect === 'foreign') s.shipReturns[a.shipId] = { beltId: 'belt-fortune', legMs: 60_000, phaseAccMs: 10 }
      expect(() => reload(s), defect).toThrow()
    }
    expect(reload(state).playerStation!.bodyFlights).toEqual(rt.g.bodyFlights)
  })

  it('玩家禁止入库的收藏锁独立保留，运输中上锁仍能读档和正常返港', () => {
    const { state, ids, launch } = world()
    expect(lockShip(state, ids[0], true, ctx).ok).toBe(true)
    expect(launch().ok).toBe(true)
    expect(lockShip(state, ids[1], true, ctx).ok).toBe(true)
    const back = runtime(reload(state))
    back.advance(night)
    expect(back.state.shipLocks).toEqual({ [ids[0]]: true, [ids[1]]: true })
    expect(back.g.shipLocks).toEqual({})
  })

  it('同刻续趟第二艘扣料异常时整段回滚，重试不多扣', () => {
    const { state, rt, ids, launch } = world(2, 'sh-falconet')
    expect(launch(ids, true).ok).toBe(true)
    const ms = rt.g.bodyFlights![0].durationMs
    const before = structuredClone(state)
    const take = rt.host.take
    vi.spyOn(rt.host, 'take').mockImplementationOnce(take).mockImplementationOnce(() => { throw new Error('第二船') })
    expect(() => rt.advance(ms * 2)).toThrow('第二船')
    expect(state).toEqual(before)
    rt.advance(ms * 2)
    expect(rt.supplyView().plans.map(p => p.trips)).toEqual([1, 1])
    expect(state.warehouse.items[metal] + rt.supplyView().incoming[metal] + rt.g.station.bodyMaterials[metal]).toBe(bill[metal])
  })
})
