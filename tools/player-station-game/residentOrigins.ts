import assert from 'node:assert/strict'
import { buildSimContext } from '../../packages/data/src/context'
import { createInitialState, type GameState } from '../../packages/core/src/state'
import { addShipToFleet } from '../../packages/core/src/fleetBook'
import { addModule, adjustDroneLoad, fitModule } from '../../packages/core/src/equipment'
import { blueprintProducingItem, canStartBlueprint, findBuildable, matNeedCount,
  setManufacturingLoop, startManufacturing } from '../../packages/core/src/manufacturing'
import { marketGoodOf } from '../../packages/core/src/market/access'
import { buyAtMarket } from '../../packages/core/src/market/trading'
import { learnBlueprint } from '../../packages/core/src/market/holdings'
import { PLAYER_FACILITIES, PLAYER_STATION_BODY_BILL } from '../../packages/core/src/playerStation/rules'
import { DEVELOPMENT_RULES } from '../../packages/core/src/playerStation/development'
import { POPULATION_REVIVAL_BILL } from '../../packages/core/src/playerStation/population'
import { STATION_SECURITY_ESCORT_BILL } from '../../packages/core/src/playerStation/security'
import { PlayerStationGameRuntime } from '../../packages/core/src/playerStation/gameRuntime'
import { advanceGame } from '../../packages/core/src/engine'
import { startScan } from '../../packages/core/src/explore'
import { ANCIENT_STATION_GALAXY_ID } from '../../packages/core/src/playerStation/discovery'
import { lastScanState } from './lastScan'
import { stationGrowthJourney } from './growthJourney'
import { loadSaveFile, serializeSaveFile } from '../../packages/core/src/save'
import { offlineCapMsOf, simulateOffline } from '../../packages/core/src/simulation'
import { cargoCapacityM3Of, cargoUsedM3Of } from '../../packages/core/src/inventory'

type Bill = Record<string, number>
export const ctx = { ...buildSimContext(), stationPreview: true }
export const seed = 20261121
export const H = 3_600_000
export const hours = (n: number) => +(n / H).toFixed(5)
export const origins = ['满料', '半仓补购', '市购', '自造'] as const
export type Origin = typeof origins[number]
export const starter = ['power', 'life-support', 'service'] as const
const facilities = [...starter, 'refinery', 'research', 'manufacturing', 'training', 'warning'] as const
const sum = (...bills: Bill[]) => {
  const items: Bill = {}
  for (const bill of bills) for (const [id, n] of Object.entries(bill)) items[id] = (items[id] ?? 0) + n
  return items
}
export const first = sum(PLAYER_STATION_BODY_BILL, ...starter.map(f => PLAYER_FACILITIES[f].bill), POPULATION_REVIVAL_BILL)
export const needs = sum(PLAYER_STATION_BODY_BILL, ...facilities.map(f => PLAYER_FACILITIES[f].bill),
  ...Object.values(DEVELOPMENT_RULES).map(r => r.bill), ...Array(6).fill(POPULATION_REVIVAL_BILL),
  { 'repairkit-civ': STATION_SECURITY_ESCORT_BILL['repairkit-civ'] })
export const common = { 'ammo-kinetic-l': 1000, 'repairkit-mil': 100, 'ore-veldspar': 2000,
  'min-pyerite': 100, 'min-mexallon': 100, 'min-tritanium': 100, 'drone-scout': 1 }
export const budget = 200_000_000
const value = (bill: Bill) => Object.entries(bill).reduce((n, [id, count]) => n + count * (ctx.items.get(id)?.baseSellPriceIsk ?? 0), 0)

interface SupplierSnapshot { state: GameState; due: Bill; bought: Bill; outlay: number; next: number }
export function prepare(origin: Origin, single = false, resume?: SupplierSnapshot) {
  let state = createInitialState({ seed, nowWallMs: 0 })
  state.modeChosen = true
  state.onboarding.step = 99
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.wallet.isk = budget
  const freight = addShipToFleet(state, 'whale-king')
  const miner = addShipToFleet(state, 'sandcat')
  const patrol = addShipToFleet(state, 'sh-hammerhead')
  const fit = (id: string, shipId: string) => {
    addModule(state, id, 1)
    assert(fitModule(state, id, ctx, { shipId }).ok, id)
  }
  fit('mod-miner-1', miner)
  for (const id of ['mod-turret-kin-2', 'mod-turret-kin-2', 'mod-turret-kin-2', 'mod-shield-kin-1', 'mod-hullrep-1', 'mod-armor-plate-1']) fit(id, patrol)
  const need = single ? first : needs
  const initial: Bill = {}, due: Bill = {}, bought: Bill = {}
  const jobs: { id: string; batches: number }[] = []
  let outlay = 0
  for (const [id, count] of Object.entries(need)) {
    if (origin === '自造') {
      const bp = blueprintProducingItem(ctx, id)
      if (!bp) { assert.equal(id, 'min-tritanium'); initial[id] = (initial[id] ?? 0) + count; continue }
      const units = findBuildable(ctx, bp.id)?.outputUnits
      assert(units && !bp.singleUse, id)
      const batches = Math.ceil(count / units)
      for (const m of bp.materials) {
        assert(m.itemId.startsWith('min-'), m.itemId)
        initial[m.itemId] = (initial[m.itemId] ?? 0) + batches * matNeedCount(state, m.count, bp.id)
      }
      if (!canStartBlueprint(state, ctx, bp.id)) {
        const book = marketGoodOf(ctx, 'blueprint', bp.id)
        assert(book, bp.id)
        const purchase = buyAtMarket(state, ctx, book.key, 1)
        assert.equal(purchase.bought, 1)
        assert(learnBlueprint(state, ctx, bp.id).ok)
        outlay += purchase.total
      }
      jobs.push({ id: bp.id, batches })
    } else {
      initial[id] = origin === '满料' ? count : origin === '半仓补购' ? Math.floor(count / 2) : 0
      if (initial[id] < count) due[id] = count - initial[id]
    }
  }
  const supplied = sum(initial, single ? {} : common)
  state.warehouse.items = sum(state.warehouse.items, supplied)
  if (!single) assert(adjustDroneLoad(state, ctx, 'drone-scout', 1, patrol).ok)
  const spentOnBooks = outlay
  let next = 0
  if (resume) {
    state = structuredClone(resume.state)
    Object.assign(due, resume.due)
    Object.assign(bought, resume.bought)
    outlay = resume.outlay
    next = resume.next
  }
  const prepareVisit = (note: (event: string) => void) => {
    for (const [id, n] of Object.entries(due)) if (n) {
      const good = marketGoodOf(ctx, 'item', id)
      assert(good, id)
      const order = buyAtMarket(state, ctx, good.key, n)
      if (order.bought) {
        due[id] -= order.bought
        bought[id] = (bought[id] ?? 0) + order.bought
        outlay += order.total
        note('buy.' + id)
      }
      if (order.blocked && order.blocked !== 'no-stock') throw new Error(id + ' ' + order.blocked)
    }
    if (next < jobs.length && !state.manufacturingRuns.some(run => run.active)) {
      const job = jobs[next++]
      assert(setManufacturingLoop(state, job.id, true, job.batches).ok)
      const result = startManufacturing(state, job.id, 'pilot', ctx)
      assert(result.ok, JSON.stringify(result))
      note('manufacture.' + job.id)
    }
  }
  const checkpoint = (): SupplierSnapshot => structuredClone({ state, due, bought, outlay, next })
  return { state, freight, miner, patrol, prepareVisit, checkpoint, costs: () => ({
    openingValue: value(supplied), outlay, spentOnBooks, bought: { ...bought }, due: { ...due },
    jobsStarted: next, jobsPlanned: jobs.length, wallet: state.wallet.isk,
  }) }
}

export function snapshot(state: GameState) {
  const copy = loadSaveFile(serializeSaveFile(state, 0)).state
  assert.deepEqual(copy.playerStation, state.playerStation)
  assert.deepEqual(copy.stationSupply, state.stationSupply)
  return copy
}

export function natural() {
  const state = lastScanState(0)
  assert(startScan(state, ANCIENT_STATION_GALAXY_ID, ctx).ok)
  advanceGame(state, state.scanning.finishAtGameMs - state.gameMs, ctx)
  const rt = new PlayerStationGameRuntime(state, ctx)
  assert(rt.command('activate', {}).ok && rt.command('station', { kind: 'approve' }).ok)
  const ship = rt.shipsView().filter(s => s.auxiliary && s.available && s.location === 'home').sort((a, b) => b.freeM3 - a.freeM3)[0]
  const stock = () => Object.fromEntries(Object.keys(first).map(id => [id, state.warehouse.items[id] ?? 0]))
  const opening = { wallet: state.wallet.isk, items: stock(), freeM3: ship?.freeM3, gameH: hours(state.gameMs) }
  const shopping = Object.fromEntries(Object.entries(first).map(([id, n]) => [id, Math.max(0, n - stock()[id])]))
  let dispatches = 0, previousTrips = 0
  const end = (reason: string, visits: number) => ({ opening, seed: 20260917, reason, visits, wallet: state.wallet.isk, remainingPurchases: shopping,
    remainingBody: Object.fromEntries(rt.view().bill.map(row => [row.itemId, row.remaining])), remainingBaseValue: value(shopping),
    dispatches, trips: previousTrips + (state.stationSupply?.trips ?? 0), capH: hours(offlineCapMsOf(state)), seenWallH: visits * 8,
    gameH: +(hours(state.gameMs) - opening.gameH).toFixed(5), residents: rt.populationView().residents })
  if (!ship) return end('没有可用副船', 0)
  const shipId = ship.id
  assert(cargoCapacityM3Of(state, ctx, shipId) - cargoUsedM3Of(state, ctx, shipId) >= 100)
  for (const [cellIndex, facility] of starter.entries()) assert(rt.command('plan', { kind: 'add', cellIndex, facility }).ok)
  for (let i = 0; i < 90; i++) {
    if (rt.populationView().residents) return end('已接收首人', i)
    let blocked = ''
    for (const [id, n] of Object.entries(shopping)) if (n) {
      const good = marketGoodOf(ctx, 'item', id)
      if (!good) return end('无可交易货品 ' + id, i)
      const order = buyAtMarket(state, ctx, good.key, n)
      shopping[id] -= order.bought
      if (order.blocked && order.blocked !== 'no-stock') blocked ||= id + ' ' + order.blocked
    }
    if (!rt.g.station.built && !rt.g.station.project && !rt.g.bodyFlights) {
      const previous = state.stationSupply?.trips ?? 0
      const sent = rt.command('delivery', { shipId, target: 'body', repeat: true })
      if (sent.ok) { dispatches++; previousTrips += previous }
      if (!sent.ok && blocked) { snapshot(state); return end(blocked, i) }
    }
    if (rt.view().receptionReady && !rt.g.population.plan) assert(rt.command('population', { kind: 'start', shipId, count: 1 }).ok)
    simulateOffline(state, i * 8 * H, (i + 1) * 8 * H, ctx)
  }
  return end('已到观察上限', 90)
}

export function mismatch(key: 'allResearch' | 'allEngineer' | 'noCrew' | 'ninePower', capture?: (state: GameState) => void) {
  const start = stationGrowthJourney(0, 'power')
  let runtime = start.runtime
  const freight = Object.keys(start.state.fleet).find(id => start.state.fleet[id].defId === 'whale-king')!
  const patrol = Object.keys(start.state.fleet).find(id => start.state.fleet[id].defId === 'sh-hammerhead')!
  const cmd = (domain: string, action: object) => {
    const r = runtime.command(domain, action)
    assert(r.ok, JSON.stringify({ domain, action, r }))
  }
  const until = (done: () => boolean) => {
    for (let i = 0; i < 300 && !done(); i++) runtime.advance(Math.max(1, Math.min(H, runtime.nextEventMs())))
    assert(done())
  }
  const build = (facility: string, cellIndex: number) => cmd('station', { kind: 'build', facility, cellIndex })
  const read = () => {
    const view = runtime.trainingView()
    return { people: view.residents, engineers: view.engineers, researchers: view.researchers,
      ordinary: view.ordinary, cells: runtime.g.station.cells.length, teams: runtime.g.crew.teams.length, time: hours(runtime.g.station.clockMs) }
  }
  const load = () => { runtime = new PlayerStationGameRuntime(snapshot(runtime.state), ctx) }
  let before: ReturnType<typeof read> | undefined, blocked: unknown
  if (key === 'ninePower') {
    for (const [id, n] of Object.entries(PLAYER_FACILITIES.power.bill)) start.state.warehouse.items[id] = (start.state.warehouse.items[id] ?? 0) + 8 * n
    for (let i = 1; i < 9; i++) { build('power', i); until(() => !runtime.g.station.projects.length) }
    load(); before = read(); capture?.(runtime.state)
    blocked = runtime.command('station', { kind: 'build', cellIndex: 1, facility: 'service' })
    for (const [i, facility] of ['life-support', 'service'].entries()) {
      const cellIndex = i + 1
      cmd('station', { kind: 'toggle', cellIndex })
      cmd('station', { kind: 'replace', cellIndex, facility })
      until(() => !runtime.g.station.projects.length)
    }
  } else {
    build('life-support', 1); build('service', 2)
  }
  until(() => runtime.view().receptionReady)
  cmd('population', { kind: 'start', count: 6, shipId: freight })
  until(() => runtime.populationView().residents === 6)
  const engineers = key === 'allEngineer' ? 6 : key === 'allResearch' ? 0 : 2
  if (engineers) cmd('training', { kind: 'enqueue', course: 'engineer', count: engineers })
  const researchers = key === 'ninePower' ? 1 : 6 - engineers
  if (researchers) cmd('training', { kind: 'enqueue', course: 'researcher', count: researchers })
  until(() => !runtime.g.training.active && !runtime.g.training.queue.length)
  load(); before ??= read()
  const turn = (personIndex: number, course: string | null) => {
    cmd('training', { kind: 'retrain', personIndex, course })
    until(() => !runtime.g.training.active)
  }
  if (key === 'allResearch') {
    capture?.(runtime.state)
    blocked = runtime.command('station', { kind: 'build', facility: 'research', cellIndex: 3 })
    turn(0, 'engineer')
  }
  if (key === 'ninePower') {
    cmd('station', { kind: 'toggle', cellIndex: 3 })
    cmd('station', { kind: 'replace', cellIndex: 3, facility: 'research' })
  } else build('research', 3)
  until(() => !runtime.g.station.projects.length)
  const projectId = key === 'noCrew' ? 'station-training' : 'station-expansion-1'
  if (key === 'allEngineer') {
    load(); before = read(); capture?.(runtime.state)
    blocked = runtime.command('research', { kind: 'assign', cellIndex: 3, personIndex: 2, projectId })
    turn(2, 'researcher')
  }
  cmd('research', { kind: 'assign', cellIndex: 3, personIndex: 2, projectId })
  until(() => runtime.g.research.completed)
  if (key === 'ninePower') {
    cmd('development', { kind: 'expand' })
    until(() => runtime.g.development.expanded)
  }
  if (key === 'noCrew') {
    build('training', 4); until(() => !runtime.g.station.projects.length); load()
    before = read(); capture?.(runtime.state)
    blocked = runtime.command('crew', { kind: 'create', shipId: patrol, tier: 3 })
    turn(3, null); turn(4, null); turn(5, null)
    cmd('crew', { kind: 'create', shipId: patrol, tier: 3 })
    until(() => runtime.g.crew.teams[0].activity === 'idle')
    cmd('crew', { kind: 'plan', teamId: runtime.g.crew.teams[0].id, course: 'fire-control' })
    until(() => runtime.g.history.crewGrowthPeak > 0)
  }
  load()
  assert(blocked && typeof blocked === 'object' && 'ok' in blocked && !blocked.ok)
  return { key, before, blocked, after: read(), researched: projectId, expanded: runtime.g.development.expanded, growth: runtime.g.history.crewGrowthPeak }
}
