import assert from 'node:assert/strict'
import { buildSimContext } from '../../packages/data/src/context'
import { createInitialState, type GameState } from '../../packages/core/src/state'
import { offlineCapMsOf, offlineSplit, simulateOffline } from '../../packages/core/src/simulation'
import { addShipToFleet } from '../../packages/core/src/fleetBook'
import { cargoCapacityM3Of, cargoUsedM3Of } from '../../packages/core/src/inventory'
import { advanceManufacturing, blueprintProducingItem, calcBuildDurationMs, canStartBlueprint,
  findBuildable, matNeedCount, setManufacturingLoop, startManufacturing } from '../../packages/core/src/manufacturing'
import { advanceMarket } from '../../packages/core/src/market/advance'
import { goodLockedReason, marketGoodOf, playerTradingGood } from '../../packages/core/src/market/access'
import { buyAtMarket } from '../../packages/core/src/market/trading'
import { learnBlueprint } from '../../packages/core/src/market/holdings'
import { PlayerStationGameRuntime, stationPreparation } from '../../packages/core/src/playerStation/gameRuntime'
import { PLAYER_FACILITIES, PLAYER_STATION_BODY_BILL } from '../../packages/core/src/playerStation/rules'
import { POPULATION_REVIVAL_BILL } from '../../packages/core/src/playerStation/population'

type Bill = Record<string, number>
const ctx = buildSimContext()
const seed = 20261121
const hour = 3_600_000
const hours = (ms: number) => +(ms / hour).toFixed(4)
const body = PLAYER_STATION_BODY_BILL
const power = PLAYER_FACILITIES.power.bill
const support = sum(PLAYER_FACILITIES['life-support'].bill, PLAYER_FACILITIES.service.bill)
const need = sum(body, power, support, POPULATION_REVIVAL_BILL)
const ids = Object.keys(need)
const kit = 'repairkit-civ'
const budget = 200_000_000

function sum(...bills: Bill[]) {
  const out: Bill = {}
  for (const bill of bills) for (const [id, n] of Object.entries(bill)) out[id] = (out[id] ?? 0) + n
  return out
}
function measure(bill: Bill, field: 'unitM3' | 'baseSellPriceIsk') {
  return Object.entries(bill).reduce((total, [id, n]) => {
    const value = ctx.items.get(id)?.[field]
    assert(value !== undefined && value > 0, id)
    return total + value * n
  }, 0)
}
function fresh() {
  const state = createInitialState({ seed, nowWallMs: 0 })
  state.modeChosen = true
  state.onboarding.step = 99
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.wallet.isk = budget
  for (const id of ids) assert.equal(state.warehouse.items[id] ?? 0, 0, id)
  return state
}
const base = fresh()
assert.deepEqual(Object.fromEntries(stationPreparation(base, ctx).map(row => [row.itemId, row.need])), body)
assert.equal(base.playerStation, undefined)
const goods = new Map(ids.map(id => {
  const good = marketGoodOf(ctx, 'item', id)
  assert(good && playerTradingGood(ctx, good) && good.playerBuyable !== false && !goodLockedReason(base, good), id)
  return [id, good]
}))
const jobs = ids.flatMap(id => {
  const bp = blueprintProducingItem(ctx, id)
  if (!bp) {
    assert.equal(id, 'min-tritanium')
    return []
  }
  const units = findBuildable(ctx, bp.id)?.outputUnits
  assert(units && units > 0 && !bp.singleUse, id)
  const batches = Math.ceil(need[id] / units)
  const raw: Bill = {}
  for (const m of bp.materials) {
    assert(m.itemId.startsWith('min-'), m.itemId)
    raw[m.itemId] = (raw[m.itemId] ?? 0) + batches * matNeedCount(base, m.count, bp.id)
  }
  const duration = calcBuildDurationMs(base, ctx, bp) * batches
  return [{ id, bp, batches, duration, raw, surplus: units * batches - need[id] }]
})
const longest = [...jobs].sort((a, b) => b.duration - a.duration).slice(0, 2).map(job => job.id)
const routes = ['满料', '自造', '市购', '半仓补购', '混合', '预留一船钛钢'] as const
type Route = typeof routes[number]

function contention(state: GameState, cadence: number) {
  const copy = structuredClone(state)
  const rt = new PlayerStationGameRuntime(copy, ctx)
  const stock = copy.warehouse.items
  const frame = jobs.find(j => j.id === 'part-frame')!
  const metal = 'min-tritanium'
  for (const m of frame.bp.materials) {
    if (m.itemId !== metal) stock[m.itemId] = matNeedCount(copy, m.count, frame.bp.id)
  }
  assert(startManufacturing(copy, frame.bp.id, 'pilot', ctx).ok)
  const service = { kind: 'build', facility: 'service', cellIndex: 2 }
  assert(rt.command('station', { kind: 'build', facility: 'life-support', cellIndex: 1 }).ok)
  const short = PLAYER_FACILITIES.service.bill[metal] - stock[metal]
  assert(short > 0)
  assert.deepEqual(rt.command('station', service), { ok: false, reason: 'materials' })
  copy.gameMs += cadence
  advanceManufacturing(copy, ctx)
  rt.advance(cadence)
  assert.equal(copy.manufacturingRuns.length, 0)
  stock[metal] += short
  assert(rt.command('station', service).ok)
  let elapsed = cadence
  while (!rt.view().receptionReady) {
    const step = rt.nextEventMs()
    assert(Number.isFinite(step) && step > 0 && elapsed < 24 * hour)
    rt.advance(step)
    elapsed += step
  }
  return { short, supportStartH: hours(state.gameMs), readyH: hours(state.gameMs + elapsed),
    pickupH: hours(state.gameMs + Math.ceil(elapsed / cadence) * cadence) }
}

function simulate(route: Route, cadence: number, ship = 'whale-king') {
  const state = fresh()
  const stock = state.warehouse.items
  const shipId = addShipToFleet(state, ship)
  const capacity = cargoCapacityM3Of(state, ctx, shipId) - cargoUsedM3Of(state, ctx, shipId)
  const runtime = new PlayerStationGameRuntime(state, ctx)
  const command = (domain: string, action: object) => {
    const result = runtime.command(domain, action)
    assert(result.ok, JSON.stringify({ route, domain, action, result }))
  }
  command('activate', {})
  command('station', { kind: 'approve' })
  assert.deepEqual(Object.fromEntries(runtime.view().bill.map(r => [r.itemId, r.need])), body)

  const market = route === '市购' || route === '半仓补购' || route === '预留一船钛钢'
  const make = jobs.filter(j => route === '自造' || (route === '混合' && j.id !== kit && !longest.includes(j.id)))
  const initial: Bill = {}, buy: Bill = {}, purchased: Bill = {}, opening: Bill = {}
  for (const id of ids) {
    if (route === '满料') initial[id] = need[id]
    else if (market) {
      initial[id] = route === '半仓补购' ? Math.floor(need[id] / 2) : 0
      if (route === '预留一船钛钢' && id === 'min-tritanium') {
        initial[id] = Math.min(need[id], Math.floor(capacity / measure({ [id]: 1 }, 'unitM3')))
      }
      buy[id] = need[id] - initial[id]
    } else if (!make.some(j => j.id === id)) {
      if (id === 'min-tritanium') initial[id] = need[id]
      else buy[id] = need[id]
    }
  }
  const supplied = sum(initial, ...make.map(j => j.raw))
  Object.assign(stock, supplied)
  const actions = new Set<number>()
  const note = () => actions.add(state.gameMs)
  let bookCost = 0
  for (const { bp } of make) {
    if (canStartBlueprint(state, ctx, bp.id)) continue
    const book = marketGoodOf(ctx, 'blueprint', bp.id)
    assert(book, bp.id)
    const order = buyAtMarket(state, ctx, book.key, 1)
    assert.equal(order.bought, 1)
    assert(learnBlueprint(state, ctx, bp.id).ok)
    bookCost += order.total
  }
  const work = make.reduce((n, j) => n + j.duration, 0)
  let nextJob = 0, finish = 0, lastBuy = 0, purchaseVisits = 0, purchaseCost = 0
  const boughtAt: Bill = {}
  const shopping = () => Object.values(buy).some(n => n > 0)
  function prepare() {
    const t = state.gameMs
    let traded = false
    for (const id of Object.keys(buy)) {
      if (!buy[id]) continue
      const result = buyAtMarket(state, ctx, goods.get(id)!.key, buy[id])
      assert(!result.blocked || result.blocked === 'no-stock', id)
      purchaseCost += result.total
      buy[id] -= result.bought
      purchased[id] = (purchased[id] ?? 0) + result.bought
      if (t === 0) opening[id] = result.bought
      if (result.bought) { traded = true; lastBuy = t; boughtAt[id] = hours(t) }
    }
    if (traded) { purchaseVisits++; note() }
    if (nextJob === make.length || t < finish) return
    const job = make[nextJob++]
    assert.equal(state.manufacturingRuns.length, 0)
    assert(setManufacturingLoop(state, job.bp.id, true, job.batches).ok)
    const result = startManufacturing(state, job.bp.id, 'pilot', ctx)
    assert(result.ok, JSON.stringify(result))
    assert.equal(state.manufacturingRuns[0].durationMs * job.batches, job.duration)
    finish = t + job.duration
    note()
  }

  const trips: { at: number; m3: number; cargo: Bill }[] = []
  const gaps: { before: string; hours: number; blockedVisits: number }[] = []
  let diversion: ReturnType<typeof contention> | undefined
  let freeSince = 0, blocked = 0, firstGap = '', started = 0, resident = -1
  const station = runtime.g.station
  const busy = () => !!(runtime.g.bodyFlights || station.project || station.projects.length || runtime.g.population.trip)
  function launch(label: string) {
    gaps.push({ before: label, hours: hours(state.gameMs - freeSince), blockedVisits: blocked })
    blocked = 0
    note()
  }
  function dispatch() {
    if (busy()) return
    const has = (bill: Bill) => Object.entries(bill).every(([id, n]) => (stock[id] ?? 0) >= n)
    let missing: Bill
    if (!station.built) {
      const rows = runtime.view().bill
      const available = Object.fromEntries(rows.map(r => [r.itemId, Math.min(r.remaining, stock[r.itemId] ?? 0)]))
      missing = Object.fromEntries(rows.map(r => [r.itemId, r.remaining]))
      const loaded = measure(available, 'unitM3')
      if (has(missing) || loaded >= capacity - 1e-6) {
        launch('运' + (trips.length + 1))
        command('delivery', { target: 'body', shipId })
        const cargo = runtime.g.bodyFlights![0].cargo
        const m3 = measure(cargo, 'unitM3')
        assert(m3 > 0 && m3 <= capacity + 1e-6)
        trips.push({ at: hours(state.gameMs), m3: +m3.toFixed(4), cargo })
        return
      }
      const gap = Math.min(capacity, measure(missing, 'unitM3')) - loaded
      firstGap ||= hours(state.gameMs) + 'h 距发船差' + gap.toFixed(2) + 'm³'
    } else if (!station.cells.some(c => c.kind === 'power')) {
      missing = power
      if (has(power)) {
        launch('发电')
        command('station', { kind: 'build', facility: 'power', cellIndex: 0 })
        return
      }
    } else if (!runtime.view().receptionReady) {
      missing = support
      if (has(support)) {
        if (route === '满料' && ship === 'whale-king') diversion = contention(state, cadence)
        launch('保障')
        command('station', { kind: 'build', facility: 'life-support', cellIndex: 1 })
        command('station', { kind: 'build', facility: 'service', cellIndex: 2 })
        return
      }
    } else {
      missing = POPULATION_REVIVAL_BILL
      if (has(missing)) {
        launch('接人')
        command('population', { kind: 'start', shipId, count: 1 })
        return
      }
    }
    blocked++
    if (!firstGap) {
      const id = Object.keys(missing).find(k => missing[k] > (stock[k] ?? 0))!
      firstGap = hours(state.gameMs) + 'h ' + ctx.items.get(id)!.name + '缺' + (missing[id] - (stock[id] ?? 0))
    }
  }

  while (resident < 0) {
    assert(state.gameMs < 90 * 24 * hour, JSON.stringify({ route, buy, firstGap }))
    prepare()
    dispatch()
    let left = cadence
    while (left > 0) {
      const wasBusy = busy()
      const step = Math.min(left, runtime.nextEventMs())
      assert(step > 0)
      runtime.advance(step)
      left -= step
      const time = state.gameMs + cadence - left
      if (!started && station.project) started = time
      if (wasBusy && !busy()) freeSince = time
      if (runtime.populationView().residents === 1) { resident = time; break }
    }
    if (resident >= 0) break
    state.gameMs += cadence
    advanceManufacturing(state, ctx)
    if (shopping()) advanceMarket(state, cadence, ctx)
  }
  assert(!shopping() && nextJob === make.length && !state.manufacturingRuns.length)
  assert.equal(budget - state.wallet.isk, bookCost + purchaseCost)
  assert(started > 0 && resident > started && !runtime.g.shipLocks[shipId])
  for (const j of make) assert.equal(state.manufacturingLoops[j.bp.id].produced, j.batches)
  for (const id of Object.keys(sum(supplied, need))) {
    assert.equal(stock[id] ?? 0, make.find(j => j.id === id)?.surplus ?? 0, id)
  }
  assert.deepEqual(sum(...trips.map(t => t.cargo)), body)
  const longestGap = gaps.reduce((a, b) => a.hours >= b.hours ? a : b)
  return {
    route, cadenceH: hours(cadence), ship, capacity, initialValue: measure(supplied, 'baseSellPriceIsk'),
    spent: budget - state.wallet.isk, bookCost, purchaseVisits, lastBuyH: hours(lastBuy),
    lastItems: Object.keys(boughtAt).filter(id => boughtAt[id] === hours(lastBuy)),
    workH: hours(work), switchWaitH: hours(finish - work), supplyH: hours(Math.max(finish, lastBuy)),
    firstGap, trips: trips.length, bodyStartH: hours(started), firstResidentH: hours(resident),
    revisits: actions.size - 1, blockedVisits: gaps.reduce((n, g) => n + g.blockedVisits, 0), longestGap,
    diversion, detail: { supplied, opening, purchased, boughtAt, trips, gaps },
  }
}

const results = routes.flatMap(route => [hour / 4, 12 * hour].map(cadence => simulate(route, cadence)))
const small = simulate('满料', hour / 4, 'sandcat')
const fullCargo = results.find(r => r.route === '满料')!.detail.trips.map(t => t.cargo)

// 另起满料合成档。只有实际离线结算后的状态能决定下次下令，副本只用于定位段内事件。
function compareDelivery(cadence: number, repeat: boolean) {
  const state = fresh()
  const shipId = addShipToFleet(state, 'whale-king')
  Object.assign(state.warehouse.items, need)
  for (const row of stationPreparation(state, ctx)) {
    assert.equal(row.available, need[row.itemId])
    assert(row.available >= row.need)
  }
  const cap = offlineCapMsOf(state)
  assert.equal(cap, 8 * hour)
  const { deltaMs } = offlineSplit(cadence, cap)
  const runtime = new PlayerStationGameRuntime(state, ctx)
  const command = (domain: string, action: object) => {
    const result = runtime.command(domain, action)
    assert(result.ok, JSON.stringify({ cadence, repeat, domain, action, result }))
  }
  command('activate', {})
  command('station', { kind: 'approve' })
  const g = runtime.g
  const cargo: Bill[] = []
  let wall = 0, dispatches = 0, revisits = 0, powerAt = 0, pickup = 0
  let started = 0, built = 0, resident = 0, residentGame = 0
  let firstReturn: { gameH: number; trips: number; built: boolean; status: string } | undefined
  while (!runtime.populationView().residents) {
    assert(wall < 14 * 24 * hour, 'No first resident')
    if (!g.bodyFlights && !g.station.project && !g.station.projects.length && !g.population.trip) {
      if (wall) revisits++
      if (!g.station.built) {
        if (repeat) assert.equal(dispatches, 0, 'Unexpected manual restart')
        command('delivery', repeat ? { shipId, target: 'body', repeat: true } : { shipId, target: 'body' })
        dispatches++
      } else if (!g.station.cells.some(c => c.kind === 'power')) {
        powerAt = wall
        command('station', { kind: 'build', facility: 'power', cellIndex: 0 })
      } else if (!runtime.view().receptionReady) {
        command('station', { kind: 'build', facility: 'life-support', cellIndex: 1 })
        command('station', { kind: 'build', facility: 'service', cellIndex: 2 })
      } else {
        pickup = wall
        command('population', { kind: 'start', shipId, count: 1 })
      }
    }
    const timeline = new PlayerStationGameRuntime(structuredClone(state), ctx)
    const before = state.gameMs
    let elapsed = 0
    while (elapsed < deltaMs) {
      const step = Math.min(deltaMs - elapsed, timeline.nextEventMs())
      assert(step > 0)
      const leg = timeline.g.bodyFlights?.[0]
      if (leg && leg.phase !== 'return' && leg.progressMs + step >= leg.durationMs) cargo.push(leg.cargo)
      timeline.advance(step)
      elapsed += step
      if (!started && timeline.g.station.project) started = wall + elapsed
      if (!built && timeline.g.station.built) built = wall + elapsed
      if (!resident && timeline.populationView().residents) {
        resident = wall + elapsed
        residentGame = before + elapsed
      }
    }
    simulateOffline(state, wall, wall + cadence, ctx)
    wall += cadence
    assert.equal(state.gameMs, before + deltaMs)
    assert.deepEqual(state.stationSupply, timeline.state.stationSupply)
    if (repeat) assert.equal(state.stationSupply?.trips, cargo.length - Number(g.bodyFlights?.[0].phase === 'return'))
    else assert.equal(state.stationSupply, undefined)
    assert.deepEqual(g.station, timeline.g.station)
    assert.deepEqual(g.bodyFlights, timeline.g.bodyFlights)
    assert.deepEqual(g.shipLocks, timeline.g.shipLocks)
    assert.equal(runtime.populationView().residents, timeline.populationView().residents)
    if (!firstReturn) {
      firstReturn = { gameH: hours(state.gameMs), trips: cargo.length, built: g.station.built,
        status: state.stationSupply?.status ?? 'manual' }
      if (cadence >= cap) {
        assert.equal(cargo.length, repeat ? fullCargo.length : 1)
        assert.equal(g.station.built, repeat)
        assert(!g.bodyFlights && !g.shipLocks[shipId] && !g.station.cells.length && !g.station.projects.length)
        assert.equal(runtime.populationView().residents, 0)
        const delivered = sum(...cargo)
        for (const id of ids) assert.equal(state.warehouse.items[id] ?? 0, need[id] - (delivered[id] ?? 0), id)
      }
    }
  }
  assert.deepEqual(cargo, fullCargo)
  assert.deepEqual(state.stationSupply, repeat ? { shipId, trips: cargo.length, status: 'complete' } : undefined)
  assert(started > 0 && started < built && built <= powerAt && powerAt < pickup && pickup < resident)
  assert(!g.shipLocks[shipId] && ids.every(id => !state.warehouse.items[id]))
  const baseline = results.find(r => r.route === '满料' && r.cadenceH === hours(cadence))
  if (!repeat && baseline) {
    assert.equal(hours(started), baseline.bodyStartH)
    assert.equal(hours(resident), baseline.firstResidentH)
    assert.equal(revisits, baseline.revisits)
  }
  return { cadenceH: hours(cadence), capH: hours(cap), repeat, firstReturn, trips: cargo.length,
    dispatches, revisits, bodyStartWallH: hours(started), builtWallH: hours(built), powerVisitH: hours(powerAt),
    pickupVisitH: hours(pickup), firstResidentWallH: hours(resident), firstResidentGameH: hours(residentGame),
    seenWallH: hours(wall) }
}
const deliveryComparison = [hour / 4, 8 * hour, 12 * hour].flatMap(interval =>
  [false, true].map(repeat => compareDelivery(interval, repeat)))

const materials = ids.map(id => {
  const job = jobs.find(j => j.id === id)
  return { id, name: ctx.items.get(id)!.name, body: body[id] ?? 0, total: need[id], key: goods.get(id)!.key,
    firstBuy: results.find(r => r.route === '市购')!.detail.opening[id], batches: job?.batches ?? 0,
    workH: hours(job?.duration ?? 0), raw: job?.raw }
})
console.log(JSON.stringify({ seed, bodyM3: measure(body, 'unitM3'), bodyValue: measure(body, 'baseSellPriceIsk'),
  totalValue: measure(need, 'baseSellPriceIsk'), longest, materials,
  results: [...results, small].map(({ detail, ...row }) => process.argv.includes('--detail') ? { ...row, detail } : row),
  deliveryComparison,
}, null, 2))
