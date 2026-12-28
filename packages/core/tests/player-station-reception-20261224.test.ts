import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { addShipToFleet } from '../src/fleetBook'
import { createInitialState } from '../src/state'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { ALL_STATION_RESEARCH, STATION_FIRST_RESEARCH } from '../src/playerStation/research'
import { incomingEstimate, receptionEstimate } from '../src/playerStation/arrivalEstimate'
import { advanceStationPopulation, createStationPopulation, POPULATION_RECEIVE_MS, POPULATION_REVIVAL_BILL,
  reconcileStationPopulation, stationPopulationCommand, stationPopulationNextEventMs, stationPopulationView } from '../src/playerStation/population'
import { cleanStationPopulation } from '../src/playerStation/populationSave'
import type { PopulationHost } from '../src/playerStation/populationTypes'
import { STATION_SOURCE_SIZE } from '../src/playerStation/stationLimits'

const min = 60_000
const bill = (units: number) => Object.fromEntries(Object.entries(POPULATION_REVIVAL_BILL).map(([id, n]) => [id, n * units]))
function world(residents = 6, seats = 8, lanes = 4, available = 20) {
  let state = createStationPopulation(STATION_SOURCE_SIZE)
  for (let i = 0; i < residents; i++) state.people[i] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
  const power = { ready: true, capacity: STATION_SOURCE_SIZE, lanes }
  const stock = bill(available)
  const ship = { available: true, auxiliary: true, location: 'home' as 'home' | 'source', freeM3: seats * 100, trips: 0 }
  const host: PopulationHost = {
    sourceKnown: () => true, dispatchUnlocked: () => true, reception: () => power, lanes: () => power.lanes,
    ship: () => ship, claimShip: () => { if (!ship.available) return false; ship.available = false; ship.trips++; return true },
    releaseShip: (_, location) => { ship.location = location; ship.available = true },
    available: id => stock[id] ?? 0,
    take: cost => {
      if (Object.entries(cost).some(([id, n]) => stock[id] < n)) return false
      for (const [id, n] of Object.entries(cost)) stock[id] -= n
      return true
    },
    give: cost => { for (const [id, n] of Object.entries(cost)) stock[id] += n },
  }
  const view = () => stationPopulationView(state, host)
  const eta = () => { const v = view(); return v.trip && incomingEstimate(v, v.trip) }
  const preview = (count: number) => {
    const v = view()
    return receptionEstimate(count, seats, !v.residents, v.lanes, { people: v.people,
      sourceSupplied: ship.location === 'source' ? v.sourceSupplied : undefined })
  }
  return { get state() { return state }, host, stock, power, ship, view, eta, preview,
    start: (count: number, keepFree = 0, byGap = false) => expect(stationPopulationCommand(state, host,
      { kind: 'start', shipId: 'carrier', count, keepFree, byGap })).toEqual({ ok: true }),
    stop: () => expect(stationPopulationCommand(state, host, { kind: 'stop' })).toEqual({ ok: true }),
    advance: (ms: number) => advanceStationPopulation(state, host, ms),
    reconcile: () => reconcileStationPopulation(state, host),
    reload: () => {
      const next = cleanStationPopulation(JSON.parse(JSON.stringify(state)))
      expect(next).toEqual(state)
      state = next
    } }
}

function station(units: number) {
  const ctx = buildSimContext(), state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const game = state.playerStation = createPlayerStationGame()
  game.discovered = game.active = game.station.built = true
  game.station.cells = (['power', 'power', 'life-support', 'life-support', 'life-support', 'life-support', 'service'] as const)
    .map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  game.population.people[0] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
  Object.assign(state.warehouse.items, bill(units))
  const shipId = addShipToFleet(state, 'whale-king')
  const expand = () => {
    game.research.completed = game.development.expanded = true
    game.research.progressMs = STATION_FIRST_RESEARCH.durationMs
  }
  const outer = () => {
    game.development.outer = true
    game.research.archives['station-truss'] = { completed: true, progressMs: ALL_STATION_RESEARCH.find(p => p.id === 'station-truss')!.durationMs }
  }
  return { ctx, state, game, shipId, expand, outer }
}

describe('分组复苏与安置', () => {
  it('正式宿主按站级和有效设施取较小值，四路复苏与安置中途整档重读不重扣', () => {
    const { ctx, state, game, shipId, expand, outer } = station(4)
    let runtime = new PlayerStationGameRuntime(state, ctx)
    expect(runtime.populationView().lanes).toBe(1)
    expand()
    expect(runtime.populationView().lanes).toBe(2)
    outer()
    expect(runtime.populationView().lanes).toBe(4)
    game.station.cells[2].enabled = false
    game.development.damaged = [3]
    expect(runtime.populationView().lanes).toBe(2)
    game.station.cells[6].enabled = false
    expect(runtime.populationView().lanes).toBe(0)
    game.station.cells[2].enabled = game.station.cells[6].enabled = true
    game.development.damaged = []
    expect(runtime.command('population', { kind: 'start', shipId, count: 4 })).toEqual({ ok: true })
    for (const [phase, ms] of [['processing', 5 * min], ['receiving', 12 * min]] as const) {
      runtime.advance(ms)
      expect(runtime.populationView()[phase]).toBe(4)
      const restored = loadSaveFile(serializeSaveFile(runtime.state, 0)).state
      expect(restored.playerStation!.population).toEqual(runtime.g.population)
      expect(restored.playerStation!.shipLocks[shipId]).toBe('population')
      runtime = new PlayerStationGameRuntime(restored, ctx)
    }
    runtime.advance(min)
    expect(runtime.populationView()).toMatchObject({ residents: 5, reserved: 0, plan: undefined })
    expect(runtime.g.campaign.chronicle?.filter(e => e.kind === 'batch')).toEqual([{ kind: 'batch', count: 4, clockMs: 18 * min }])
    expect(runtime.g.campaign.receivingBatch).toBeUndefined()
    expect(runtime.g.shipLocks[shipId]).toBeUndefined()
    for (const id of Object.keys(POPULATION_REVIVAL_BILL)) expect(runtime.state.warehouse.items[id] ?? 0).toBe(0)
  })

  it.each([false, true])('首组安置后重读，最后四单位同时入驻只记录完整航次，途中返送 %s', interrupted => {
    const { ctx, state, game, shipId, expand, outer } = station(8)
    expand(); outer()
    const first = new PlayerStationGameRuntime(state, ctx)
    expect(first.command('population', { kind: 'start', shipId, count: 8 })).toEqual({ ok: true })
    first.advance(28 * min)
    expect(first.populationView()).toMatchObject({ residents: 5, receiving: 4 })
    expect(game.campaign.receivingBatch).toBe(8)
    expect(game.campaign.chronicle?.some(e => e.kind === 'batch')).toBe(false)
    const runtime = new PlayerStationGameRuntime(loadSaveFile(serializeSaveFile(state, 0)).state, ctx)
    const campaign = runtime.g.campaign
    if (interrupted) {
      const toggleService = () => expect(runtime.command('station', { kind: 'toggle', cellIndex: 6 })).toEqual({ ok: true })
      toggleService()
      runtime.advance(2 * min)
      expect(runtime.populationView().protected).toBe(4)
      expect(campaign.receivingBatch).toBeUndefined()
      toggleService()
    }
    runtime.advance((interrupted ? 15 : 2) * min - 1)
    expect(campaign.chronicle?.some(e => e.kind === 'batch')).toBe(false)
    runtime.advance(1)
    runtime.advance(0)
    expect(runtime.populationView().residents).toBe(9)
    expect(campaign.receivingBatch).toBeUndefined()
    const saved = loadSaveFile(serializeSaveFile(runtime.state, 0)).state.playerStation!
    expect(saved.campaign.chronicle?.filter(e => e.kind === 'batch')).toEqual([
      { kind: 'batch', count: interrupted ? 4 : 8, clockMs: (interrupted ? 45 : 30) * min },
    ])
  })

  it.each([[1, 5, 180], [2, 5, 120], [3, 5, 96], [4, 5, 96], [4, 4, 72], [4, 1, 234]])(
    '%i 路、每趟 %i 单位，首趟单独接回，余数逐趟计算', (lanes, seats, minutes) => {
      const w = world(0, seats, lanes)
      const preview = w.preview(13)!
      expect(preview.ms).toBe(minutes * min)
      w.start(13)
      expect(w.state.trip?.slots).toBe(1)
      let elapsed = 0
      while (w.state.trip && elapsed < 300 * min) {
        const left = w.eta()!
        const step = Math.min(stationPopulationNextEventMs(w.state), 3.5 * min)
        expect(step).toBeGreaterThan(0)
        w.advance(step)
        if (step < left) expect(w.eta()).toBe(left - step)
        else expect(step).toBe(left)
        elapsed += step
      }
      expect({ trips: w.ship.trips, ms: elapsed }).toEqual(preview)
      expect(w.view()).toMatchObject({ residents: 13, reserved: 0, plan: undefined })
      expect(w.stock).toEqual(bill(7))
    })

  it('从 6 到 180 单位，22 趟独立装运，按组结算与长离线一致', () => {
    const w = world(6, 8, 4, 174), offline = world(6, 8, 4, 174)
    expect(w.preview(174)).toEqual({ trips: 22, ms: 660 * min })
    w.start(174); offline.start(174)
    offline.advance(660 * min)
    for (let i = 0; i < 44; i++) w.advance(15 * min)
    expect(w.state).toEqual(offline.state)
    expect(w.view()).toMatchObject({ residents: 180, reserved: 0, plan: undefined })
    expect(w.stock).toEqual(bill(0))
    expect(w.ship.trips).toBe(22)
    expect(w.ship.available).toBe(true)
  })

  it('复苏时按组预留并扣料，停止后只安置正在处理及已就绪的人口', () => {
    const w = world(6, 10, 4)
    w.start(14); w.advance(3 * min)
    expect(w.view()).toMatchObject({ processing: 4, reserved: 4, sourceMaterials: bill(6) })
    w.advance(11 * min); w.reload(); w.stop()
    expect(w.view()).toMatchObject({ processing: 4, waiting: 4, reserved: 8, sourceMaterials: bill(2) })
    expect(w.eta()).toBe(16 * min)
    w.advance(14 * min - 1)
    expect(w.view()).toMatchObject({ receiving: 4, aboard: 4, residents: 6 })
    w.reload(); w.advance(1)
    expect(w.view()).toMatchObject({ receiving: 4, residents: 10 })
    w.advance(60 * min); w.reload()
    expect(w.view()).toMatchObject({ residents: 14, plan: undefined, sourceMaterials: bill(2) })
    expect(w.stock).toEqual(bill(10))
  })

  it('船忙、无有效设施、缺料及空床保留均可续运，授权上限不随缺口扩大', () => {
    const w = world(6, 8, 4, 3)
    w.state.staffing = { ordinary: 20, researcher: 0, engineer: 0 }
    w.ship.available = false; w.start(7, 2, true)
    expect(w.view().wait).toBe('ship')
    w.ship.available = true; w.power.lanes = 0; w.advance(40 * min)
    expect(w.view()).toMatchObject({ wait: 'facilities', lanes: 0 })
    expect(w.stock).toEqual(bill(3))
    w.power.lanes = 4; w.advance(18 * min)
    expect(w.view()).toMatchObject({ residents: 9, wait: 'materials', plan: { remaining: 4 } })
    w.state.staffing.ordinary = 50
    Object.assign(w.stock, bill(10)); w.power.capacity = 13; w.advance(18 * min)
    expect(w.view()).toMatchObject({ residents: 11, wait: 'capacity', freeBeds: 2, plan: { remaining: 2 } })
    w.power.capacity = 60; w.reload(); w.advance(60 * min)
    expect(w.view()).toMatchObject({ residents: 13, plan: undefined, reserved: 0 })
    expect(w.stock).toEqual(bill(6))
  })

  it('同刻先结算已开工组，再按更新的缺口和床位开下一组', () => {
    const w = world()
    w.state.staffing = { ordinary: 14, researcher: 0, engineer: 0 }
    w.start(8, 1, true); w.advance(3 * min)
    advanceStationPopulation(w.state, w.host, 10 * min, true)
    w.state.staffing.ordinary = 11
    w.power.capacity = 13
    w.reconcile(); w.reload()
    expect(w.view()).toMatchObject({ processing: 1, waiting: 4, reserved: 5, sourceMaterials: bill(3) })
    w.advance(30 * min)
    expect(w.view()).toMatchObject({ residents: 11, plan: undefined })
  })

  it('复苏中途停电只完成必要处理，保护队列和古站余料复电后自动续接', () => {
    const w = world()
    w.start(8); w.advance(5 * min); w.power.ready = false
    w.reconcile(); w.reload()
    expect(w.eta()).toBeUndefined()
    w.advance(60 * min); w.reload()
    expect(w.view()).toMatchObject({ protected: 4, reserved: 4, sourceMaterials: bill(4), plan: { remaining: 8 } })
    expect(w.ship).toMatchObject({ available: true, location: 'source' })
    w.power.ready = true; w.reconcile()
    expect(w.eta()).toBe(27 * min)
    w.advance(27 * min)
    expect(w.view()).toMatchObject({ residents: 14, reserved: 0, sourceMaterials: {}, plan: undefined })
    expect(w.stock).toEqual(bill(12))
  })

  it('安置中途断电，原路返送后保留进度，同组进度不一时各自到点入驻', () => {
    const w = world()
    w.start(8); w.advance(27 * min)
    expect(w.view()).toMatchObject({ receiving: 4, aboard: 4, residents: 6 })
    w.power.ready = false; w.advance(2 * min); w.reload()
    expect(w.view()).toMatchObject({ protected: 8, reserved: 8, residents: 6 })
    w.stop(); w.power.ready = true; w.power.lanes = 3
    expect(w.preview(8)).toEqual({ trips: 1, ms: 38 * min })
    w.start(8); w.advance(34 * min); w.reload()
    expect(w.view()).toMatchObject({ residents: 9, receiving: 3, aboard: 2 })
    expect(w.eta()).toBe(4 * min)
    w.advance(min); w.reload()
    expect(w.view()).toMatchObject({ residents: 10, receiving: 2, aboard: 2 })
    w.advance(3 * min)
    expect(w.view()).toMatchObject({ residents: 14, reserved: 0, plan: undefined })
    expect(w.stock).toEqual(bill(12))
  })

  it('只剩两座设施时，原组多出的单位保留床位和已交耗材，安置进度可续', () => {
    const w = world()
    w.start(4); w.advance(5 * min); w.power.lanes = 2; w.reconcile(); w.reload()
    expect(w.view()).toMatchObject({ processing: 2, protected: 2, reserved: 4 })
    expect(w.eta()).toBe(25 * min)
    w.advance(8 * min); w.power.lanes = 4; w.advance(14 * min)
    expect(w.view()).toMatchObject({ receiving: 4, protected: 0 })
    w.power.lanes = 2; w.reconcile(); w.reload()
    expect(w.view()).toMatchObject({ receiving: 2, aboard: 2 })
    expect(w.eta()).toBe(2 * min)
    w.advance(2 * min)
    expect(w.view()).toMatchObject({ residents: 10, reserved: 0 })
    expect(w.stock).toEqual(bill(16))
  })

  it('古站有少量库存时先就地接回，空仓则先回站装货，预览包含调船', () => {
    for (const [local, ms] of [[0, 20 * min], [2, 33 * min], [4, 15 * min]]) {
      const w = world()
      w.ship.location = 'source'; w.state.sourceMaterials = bill(local)
      expect(w.preview(4)?.ms).toBe(ms)
      w.start(4); w.advance(ms - 1)
      expect(w.eta()).toBe(1)
      w.advance(1)
      expect(w.view()).toMatchObject({ residents: 10, reserved: 0, plan: undefined })
      expect(w.stock).toEqual(bill(16 + local))
    }
  })

  it('旧档单路组不追补工时，拒绝越权、错序、超宽和伪造安置进度', () => {
    const w = world(6, 8, 1)
    w.start(8); w.advance(4 * min); w.reload()
    w.power.lanes = 4; w.reconcile()
    expect(w.view().processing).toBe(1)
    w.advance(10 * min); w.reload()
    expect(w.view()).toMatchObject({ waiting: 1, processing: 4 })
    const tooWide = structuredClone(w.state)
    tooWide.people[6].status = 'processing'
    expect(() => cleanStationPopulation(tooWide)).toThrow()
    const exceeded = structuredClone(w.state)
    exceeded.plan!.remaining = 7
    expect(() => cleanStationPopulation(exceeded)).toThrow()
    w.advance(23 * min); w.reload()
    const wrongOrder = structuredClone(w.state)
    wrongOrder.people[7].status = 'aboard'
    expect(() => cleanStationPopulation(wrongOrder)).toThrow()
    const wrongTime = structuredClone(w.state)
    wrongTime.people[7].receiveMs++
    expect(() => cleanStationPopulation(wrongTime)).toThrow()
  })
})
