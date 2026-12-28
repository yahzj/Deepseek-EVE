import { describe, it, expect } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState, type GameState } from '../src/state'
import { notePreparationSquad } from '../src/preparationSquads'
import { noteStandingEarned, DSI_FACTION_ID } from '../src/standing'
import { COMMAND_STANDING_REQUIRED } from '../src/combat/command/rules'
import { addShipToFleet } from '../src/fleetBook'
import { advanceGame } from '../src/engine'
import { freeCargoM3Of } from '../src/inventory'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { simulateOffline } from '../src/simulation'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { PLAYER_STATION_BODY_BILL as bill } from '../src/playerStation/rules'

const data = buildSimContext()
const ctx = { ...data, stationPreview: true, balance: { ...data.balance, encounter: { ...data.balance.encounter, lowSecMax: -10 } } }
const metal = 'min-tritanium'
const unit = ctx.items.get(metal)!.unitM3!
const reload = (s: GameState) => loadSaveFile(serializeSaveFile(s, 0)).state
const runtime = (s: GameState) => new PlayerStationGameRuntime(s, ctx)
const fleet = { target: 'body', fleet: true, repeat: true }

function setup() {
  const state = createInitialState({ nowWallMs: 0, seed: 61228 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const wing = addShipToFleet(state, 'sh-flyingfish')
  const aux = addShipToFleet(state, 'sh-falconet')
  const extra = addShipToFleet(state, 'sh-falconet')
  noteStandingEarned(state, DSI_FACTION_ID, COMMAND_STANDING_REQUIRED)
  expect(notePreparationSquad(state, 'combat', [state.shipId, wing], ctx)).toBe(true)
  const rt = runtime(state)
  rt.command('activate', {})
  rt.command('station', { kind: 'approve' })
  state.warehouse.items = { ...bill }
  const cap = (id: string) => Math.floor(freeCargoM3Of(state, ctx, id) / unit)
  const send = (shipIds: string[]) => rt.command('delivery', { target: 'body', shipIds, repeat: true })
  return { state, rt, aux, extra, wing, cap, send }
}

describe('主控和副船共用主体需求与真实库存', () => {
  it.each([true, false])('先发主控 %s，两类航单合计恰好覆盖缺口，同一艘船不重复出勤', mainFirst => {
    const { state, rt, wing, aux, extra, cap, send } = setup()
    const need = Math.max(cap(state.shipId) + cap(wing), cap(aux)) + 10
    rt.g.station.bodyMaterials = { ...bill, [metal]: bill[metal] - need }
    state.fleet[wing].cargo = { [metal]: 7 }
    if (mainFirst) expect(rt.command('delivery', fleet).ok).toBe(true)
    expect(send([aux]).ok).toBe(true)
    if (!mainFirst) expect(rt.command('delivery', fleet).ok).toBe(true)
    expect(rt.supplyView()).toMatchObject({ waiting: true, incoming: { [metal]: need } })
    expect(send([wing]).ok).toBe(false)
    expect(send([extra])).toEqual({ ok: false, reason: 'waiting' })
    expect(state.warehouse.items[metal]).toBe(bill[metal] - need + 7)
    expect(rt.g.station.project).toBeUndefined()
    const copy = reload(reload(state))
    expect(copy.transit.delivery?.construction).toEqual(state.transit.delivery?.construction)
    expect(copy.playerStation!.bodyFlights).toEqual(rt.g.bodyFlights)
    const at = Math.max(copy.transit.finishAtGameMs, copy.playerStation!.bodyFlights![0].durationMs)
    advanceGame(copy, at - 1, ctx)
    expect(copy.playerStation!.station.project).toBeUndefined()
    advanceGame(copy, 1, ctx)
    expect(copy.playerStation!.station.project).toMatchObject({ progressMs: 0, spent: bill })
    const restored = reload(copy)
    advanceGame(restored, at, ctx)
    expect(restored.transit.active).toBe(false)
    expect(restored.playerStation!.shipLocks).toEqual({})
    expect(restored.fleet[wing].cargo[metal]).toBeUndefined()
    expect(restored.warehouse.items[metal]).toBe(bill[metal] - need + 7)
  })

  it('先预选的僚舰被实际派走后拒绝主控出发，停全部只取消续趟', () => {
    const { state, rt, aux, wing, send } = setup()
    expect(send([wing, aux]).ok).toBe(true)
    const before = structuredClone(state.warehouse.items)
    expect(rt.command('delivery', fleet).ok).toBe(false)
    expect(state.warehouse.items).toEqual(before)
    expect(state.transit.active).toBe(false)
    expect(rt.command('delivery-stop', { shipId: wing }).ok).toBe(true)
    const leg = rt.g.bodyFlights!.find(l => l.shipId === wing)!
    advanceGame(state, leg.durationMs * 2, ctx)
    expect(rt.command('delivery', fleet).ok).toBe(true)
    expect(rt.command('delivery-stop', {}).ok).toBe(true)
    expect(state.transit.delivery?.construction?.repeat).toBe(false)
    expect(rt.command('delivery-stop', {}).ok).toBe(false)
    const wh = { ...state.warehouse.items }
    const copy = reload(state)
    advanceGame(copy, 2 * 3_600_000, ctx)
    expect(copy.transit.active).toBe(false)
    expect(copy.playerStation!.shipLocks).toEqual({})
    expect(copy.warehouse.items).toEqual(wh)
    expect(wh[metal] + copy.playerStation!.station.bodyMaterials[metal]).toBe(bill[metal])
  })

  it('僚舰自带建材覆盖缺口时不从仓库补货，工程减料后保留原舱余料', () => {
    const { state, rt, wing } = setup()
    rt.g.station.bodyMaterials = { ...bill, [metal]: bill[metal] - 29 }
    state.fleet[wing].cargo = { [metal]: 32 }
    expect(rt.command('delivery', fleet).ok).toBe(true)
    expect(state.warehouse.items).toEqual(bill)
    expect(state.transit.delivery!.construction!.loads.map(load => load.loaded)).toEqual([{}, {}])
    state.skills.trained['station-engineering'] = 1
    advanceGame(state, state.transit.finishAtGameMs, ctx)
    const saved = reload(state)
    advanceGame(saved, saved.transit.finishAtGameMs - saved.gameMs, ctx)
    expect(saved.warehouse.items).toEqual(bill)
    expect(saved.fleet[wing].cargo[metal]).toBe(32)
    expect(saved.transit.active).toBe(false)
  })

  it('整段离线和分段重载对混合编队多趟续运的货账、在途时间与锁一致', () => {
    const { state, rt, aux, extra, send } = setup()
    expect(send([aux, extra]).ok).toBe(true)
    expect(rt.command('delivery', fleet).ok).toBe(true)
    let online = reload(state)
    const duration = state.transit.finishAtGameMs * 5 + 1234
    simulateOffline(state, 0, duration, ctx)
    for (let left = duration; left > 0; left -= 375_821) {
      advanceGame(online, Math.min(left, 375_821), ctx)
      online = reload(online)
    }
    const end = reload(state)
    expect(online.gameMs).toBe(duration)
    expect(online.transit).toEqual(end.transit)
    expect(online.stationSupply).toEqual(end.stationSupply)
    expect(online.playerStation?.bodyFlights).toEqual(end.playerStation?.bodyFlights)
    expect(online.playerStation?.shipLocks).toEqual(end.playerStation?.shipLocks)
    expect(online.playerStation?.station).toEqual(end.playerStation?.station)
    expect(online.warehouse.items).toEqual(end.warehouse.items)
    expect(online.transit.delivery!.construction!.trips).toBeGreaterThan(1)
    for (const [id, n] of Object.entries(bill)) {
      const onsite = online.playerStation!.station.bodyMaterials[id] ?? 0
      expect((online.warehouse.items[id] ?? 0) + (runtime(online).supplyView().incoming[id] ?? 0) + onsite).toBe(n)
    }
  })
})
