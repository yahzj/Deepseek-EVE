import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { endSiege } from '../src/playerStation/siegePort'
import { buildSimContext } from '../../data/src/context'
import { createInitialState } from '../src/state'
import { ensureMarket } from '../src/market/initialize'
import { createPlayerStationGame, cleanPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { newFrontier } from '../src/playerStation/frontierSave'
import { delayFlight, gatherTraffic } from '../src/playerStation/frontierRoutes'
import { associationSailing, interruptAssociation } from '../src/playerStation/association'
import { cleanContract, completeContract, contractNext, contractOffers } from '../src/playerStation/contract'
import { contractSchedule, CONTRACT_CYCLE_MS, CONTRACT_MINERALS } from '../src/playerStation/contractModel'
import { contractKit } from '../src/playerStation/contractMaterials'
import { workStatus, workshopNext } from '../src/playerStation/workshop'

const ctx = buildSimContext(), hour = 3600000, leg = 60000
function station(capacityM3 = 80) {
  const state = createInitialState({ nowWallMs: 0, name: '牧鲸', seed: 20261227 })
  const g = state.playerStation = createPlayerStationGame()
  state.modeChosen = true
  state.onboarding.step = 99
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  g.active = g.discovered = g.station.built = true
  g.development.expanded = g.development.outer = true
  g.station.cells = (['power', 'life-support', 'service', 'refinery', 'manufacturing', 'manufacturing'] as const)
    .map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  for (let cellIndex = 6; cellIndex < 25; cellIndex++) {
    g.station.cells.push({ kind: cellIndex < 20 ? 'power' : 'life-support', cellIndex, enabled: true })
  }
  for (const c of g.station.cells) {
    if (c.kind === 'power' || c.kind === 'life-support') g.development.levels[c.cellIndex] = 4
    if (c.kind === 'refinery' || c.kind === 'manufacturing') g.development.levels[c.cellIndex] = 3
  }
  for (const project of ALL_STATION_RESEARCH) {
    const done = { progressMs: project.durationMs, completed: true }
    if (project.id === g.research.projectId) Object.assign(g.research, done)
    else g.research.archives[project.id] = done
  }
  g.history.refiningPeak = g.history.manufacturingPeak = 1
  for (const p of g.population.people.slice(0, 40)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  for (let index = 0; index < 40; index++) g.training.qualifications[index] = 'engineer'
  g.security.sources.forEach(s => { s.cleared = true })
  g.frontier = newFrontier([true, true, true])
  g.crew.sequence = 1
  g.association = { version: 1, contacted: true, callsign: '牧鲸', delivered: 100, escorted: true, maintenance: 5,
    partner: true, route: { durationMs: leg, capacityM3 }, teamIds: ['crew-1'], teamNames: ['环港队'], producer: 0 }
  state.wallet.isk = 1000
  state.learnedRecipes = ['bp-repairkit-civ']
  state.warehouse.items = { 'min-tritanium': 1000000, 'min-pyerite': 1000000, 'min-mexallon': 1000000,
    'part-circuit': 10000, 'part-coolant': 10000, 'repairkit-civ': 500 }
  ensureMarket(state, ctx)
  return new Runtime(state, ctx)
}
function reload(rt: Runtime) {
  const state = structuredClone(rt.state)
  state.playerStation = cleanPlayerStationGame(JSON.parse(JSON.stringify(rt.g)))!
  const copy = new Runtime(state, ctx)
  copy.validateContext()
  expect(copy.g.contract).toEqual(rt.g.contract)
  return copy
}
const sign = (rt: Runtime, options: Record<string, unknown> = {}) =>
  rt.command('contract', { kind: 'sign', ...options })
const schedule = (rt: Runtime) => contractSchedule(rt.g.contract!, rt.g.association!.route!)
const pickup = { kind: 'start', order: 'surplus', pickup: true, itemId: 'part-circuit', quantity: 20, price: 1,
  budget: 1000000, trips: 2, risk: 'open', reserve: 0 }
const inactive = (rt: Runtime) => {
  expect(contractOffers(rt)).toEqual([])
  expect(contractNext(rt)).toBe(Infinity)
}

describe('协会长期合同', () => {
  it('仅限交接后签一期，20 趟收发 18 批，满仓时来料不进共仓，221 小时可完成且不续签', () => {
    const rt = station(709), { g, state } = rt
    state.warehouse.items['part-circuit'] = Number.MAX_SAFE_INTEGER
    const before = structuredClone(state.warehouse)
    g.association!.partner = false
    expect(sign(rt).ok).toBe(false)
    g.association!.partner = true
    for (const trips of [0, 1, 21, 1.1, NaN]) expect(sign(rt, { trips }).ok).toBe(false)
    expect(sign(rt)).toEqual({ ok: true })
    expect(sign(rt).ok).toBe(false)
    expect(contractNext(rt)).toBe(leg)
    rt.advance(4 * leg)
    expect(schedule(rt)).toMatchObject({ received: 2, units: 16, paid: 0 })
    expect(g.contract!.batches).toHaveLength(2)
    expect(state.wallet.isk).toBe(1000)
    rt.advance(221 * hour)
    expect(schedule(rt)).toMatchObject({ paid: 18, finished: true })
    expect(g.contract!.runs).toBe(20)
    expect(state.wallet.isk).toBe(1000 + 288 * 30000)
    expect(state.warehouse).toEqual(before)
    expect(g.shipLocks).toEqual({})
    expect(g.frontier.director.active).toBeUndefined()
    inactive(rt)
    const next = reload(rt)
    next.advance(7 * 24 * hour)
    expect(next.state.wallet).toEqual(state.wallet)
    expect(sign(next).ok).toBe(true)
    next.advance(leg)
    expect(contractOffers(next)[0].key).toBe('c19inspect')
  })

  it('首批优先占满九席，暂停时两批原键归零，恢复后依次交回直至末批', () => {
    const rt = station(709)
    expect(sign(rt).ok).toBe(true)
    rt.advance(hour)
    const offers = contractOffers(rt)
    expect(offers.map(o => o.key)).toEqual(['c1inspect', 'c2inspect'])
    for (const o of offers) {
      expect(o.count).toBe(16)
      expect(o.cycleMs).toBe(CONTRACT_CYCLE_MS)
      expect(o.count).toBeGreaterThanOrEqual(workStatus(rt.g, o.key).working)
    }
    const before = workStatus(rt.g, 'c1inspect')
    expect(before).toMatchObject({ workers: 9, working: 9 })
    expect(workStatus(rt.g, 'c2inspect')).toMatchObject({ workers: 0, working: 0 })
    expect(before.progressMs).toBeGreaterThan(0)
    expect(rt.command('contract', { kind: 'pause' }).ok).toBe(true)
    const paused = reload(rt)
    paused.advance(48 * hour)
    expect(workStatus(paused.g)).toMatchObject({ workers: 0, working: before.working, progressMs: before.progressMs })
    expect(contractOffers(paused)).toEqual(offers.map(o => ({ ...o, count: 0 })))
    expect(completeContract(paused, offers[0].key, 1)).toBe(false)
    expect(paused.command('contract', { kind: 'resume' }).ok).toBe(true)
    expect(contractOffers(paused)).toEqual(offers)
    expect(workStatus(paused.g, 'c1inspect')).toEqual(before)
    expect(paused.command('contract', { kind: 'stop' }).ok).toBe(true)
    paused.advance(workshopNext(paused))
    expect(paused.g.contract!.batches[0].inspect).toBe(9)
    expect(workStatus(paused.g, 'c1inspect').workers).toBe(7)
    expect(workStatus(paused.g, 'c2inspect').workers).toBe(2)
    expect(reload(paused).g.workshop).toEqual(paused.g.workshop)
    paused.advance(72 * hour)
    expect(paused.g.contract!.runs).toBe(4)
    expect(schedule(paused)).toMatchObject({ received: 2, paid: 2, finished: true })
    expect(paused.g.contract!.batches.map(b => b.assemble)).toEqual([16, 16])
    expect(paused.state.wallet.isk).toBe(1000 + 32 * 30000)
    inactive(paused)
  })

  it('大型每套须两份拆检、一份自制配件才能开放四份装配，拒收超量及重复交货', () => {
    const rt = station()
    expect(sign(rt, { type: 'large', self: true, trips: 2 }).ok).toBe(true)
    rt.advance(leg)
    const before = structuredClone(rt.state.warehouse)
    const check = (key: string, count: number) => expect(contractOffers(rt).find(o => o.key === key)?.count ?? 0).toBe(count)
    check('c1inspect', 4)
    check('c1parts', 2)
    expect(completeContract(rt, 'c1assemble', 1)).toBe(false)
    expect(completeContract(rt, 'c1inspect', 1)).toBe(true)
    expect(completeContract(rt, 'c1parts', 1)).toBe(true)
    check('c1assemble', 0)
    expect(completeContract(rt, 'c1inspect', 3)).toBe(true)
    check('c1assemble', 4)
    for (const n of [0, -1, 0.2, 5, Infinity]) expect(completeContract(rt, 'c1assemble', n)).toBe(false)
    expect(completeContract(rt, 'c1assemble', 4)).toBe(true)
    check('c1assemble', 0)
    expect(completeContract(rt, 'c1parts', 1)).toBe(true)
    expect(completeContract(rt, 'c1assemble', 4)).toBe(true)
    expect(completeContract(rt, 'c1assemble', 1)).toBe(false)
    expect(contractOffers(rt)).toEqual([])
    rt.advance(3 * leg - 1)
    expect(rt.state.wallet.isk).toBe(1000)
    const copy = reload(rt)
    copy.advance(1)
    expect(copy.state.wallet.isk).toBe(241000)
    expect(copy.state.warehouse).toEqual(before)
    inactive(copy)
  })

  it('自制按当批真实蓝图锁工时和原料，保留量使后续整批改来料，不动仓内成品', () => {
    const rt = station(640), { state } = rt
    state.skills.trained.materials = 5
    state.skills.trained['part-forming'] = 2
    const kit = contractKit(rt, 16)!
    const stock = structuredClone(state.warehouse.items)
    const reserve = { 'min-tritanium': stock['min-tritanium'] - kit.input['min-tritanium'] }
    expect(sign(rt, { self: true, reserve, trips: 4 }).ok).toBe(true)
    for (const id of CONTRACT_MINERALS) expect(state.warehouse.items[id]).toBe(stock[id] - kit.input[id])
    rt.advance(leg)
    expect(contractOffers(rt).find(o => o.key === 'c1parts')).toMatchObject({ count: 16, cycleMs: kit.cycleMs })
    const copy = reload(rt)
    copy.advance(72 * hour)
    expect(copy.g.contract!.batches.map(b => !!b.kit)).toEqual([true, false])
    expect(copy.state.warehouse).toEqual(state.warehouse)
    expect(copy.state.wallet.isk).toBe(1000 + 16 * 90000)
    const noRecipe = station()
    noRecipe.state.learnedRecipes = []
    expect(sign(noRecipe, { self: true }).ok).toBe(true)
    expect(noRecipe.g.contract!.batches[0].kit).toBeUndefined()
  })

  it('自制须在留存以外另留足居民单已承诺的原料', () => {
    const rt = station()
    const item = 'min-tritanium', kit = contractKit(rt, 2)!
    const reserve = { [item]: 5000 }
    const bill = rt.manufacturingHost.recipe('bp-part-coolant')!.input[item]
    const initial = reserve[item] + kit.input[item] + 2 * bill - 1
    rt.state.warehouse.items[item] = initial
    expect(rt.command('residentOrders', { kind: 'create', industry: 'manufacturing',
      recipe: 'bp-part-coolant', batches: 2, priority: 1 }).ok).toBe(true)
    expect(sign(rt, { trips: 2, self: true, reserve }).ok).toBe(true)
    expect(rt.g.contract!.batches[0].kit).toBeUndefined()
    expect(rt.state.warehouse.items[item]).toBe(initial)
    rt.advance(leg)
    expect(rt.state.warehouse.items[item]).toBe(initial - 2 * bill)
  })

  it('委托在途先行，拦截时保留预扣，解除封锁后只跑完已接的一批', () => {
    const rt = station(), { g, state } = rt
    state.market.npcBuy['part-circuit'] = [{ qty: 100, price: 100, expiresAtGameMs: 9000000 }]
    expect(rt.command('trade', pickup).ok).toBe(true)
    const initial = structuredClone(state.warehouse)
    expect(sign(rt, { self: true }).ok).toBe(true)
    expect(g.contract!.batches).toEqual([])
    expect(state.warehouse).toEqual(initial)
    rt.advance(2 * leg)
    const funds = state.wallet.isk
    expect(associationSailing(g)).toBe('contract')
    const committed = structuredClone(state.warehouse)
    rt.advance(10000)
    const trip = gatherTraffic(rt).trips.find(t => t.kind === 'liner')!
    delayFlight(g, trip.id)
    expect(contractNext(rt)).toBe(Infinity)
    interruptAssociation(rt)
    interruptAssociation(rt)
    g.frontier.blockade = { source: 0, after: g.security.sequence }
    rt.advance(10000)
    expect(contractNext(rt)).toBe(Infinity)
    expect(associationSailing(g)).toBeUndefined()
    expect(rt.command('contract', { kind: 'stop' }).ok).toBe(true)
    rt.advance(hour)
    expect(g.contract!.runs).toBe(0)
    expect(state.wallet.isk).toBe(funds)
    expect(state.warehouse).toEqual(committed)
    delete g.frontier.blockade
    rt.advance(24 * hour)
    expect(g.contract!.runs).toBe(2)
    expect(state.wallet.isk).toBe(funds + 120000)
    expect(state.warehouse).toEqual(committed)
    inactive(rt)
  })

  it('大型实派二十趟，按真实装配量核销；只够前五批自制时余下全部转来料', () => {
    const rt = station(709), { state } = rt
    const before = structuredClone(state.warehouse.items)
    const kit = contractKit(rt, 16)!
    const reserve = { 'min-tritanium': before['min-tritanium'] - 5 * kit.input['min-tritanium'] }
    expect(sign(rt, { type: 'large', self: true, reserve }).ok).toBe(true)
    rt.advance(500 * hour)
    const c = rt.g.contract!
    expect(c.runs).toBe(20)
    expect(c.batches).toHaveLength(18)
    for (const [i, b] of c.batches.entries()) {
      expect(b).toMatchObject({ inspect: 32, assemble: 64, parts: i < 5 ? 16 : 0 })
      expect(!!b.kit).toBe(i < 5)
    }
    expect(state.wallet.isk).toBe(1000 + 288 * 90000 + 80 * 30000)
    for (const id of CONTRACT_MINERALS) expect(state.warehouse.items[id]).toBe(before[id] - 5 * kit.input[id])
    inactive(reload(rt))
  })

  it('拆箱按实舱计趟，分趟到齐才开工，成套交回才结款，途中读档不多发一套', () => {
    let rt = station(13.5)
    expect(sign(rt, { trips: 5 })).toMatchObject({ ok: false, reason: 'capacity' })
    expect(sign(rt, { trips: 6, self: true }).ok).toBe(true)
    const stock = structuredClone(rt.state.warehouse)
    rt.advance(5 * leg - 1)
    expect(contractOffers(rt)).toEqual([])
    expect(rt.g.contract!.runs).toBe(2)
    rt = reload(rt)
    rt.advance(1)
    expect(contractOffers(rt).map(o => o.count)).toEqual([1, 1])
    for (let i = 0; i < 8 && workshopNext(rt) < Infinity; i++) rt.advance(workshopNext(rt))
    rt.advance(6 * leg - 1)
    expect(rt.g.contract!.runs).toBe(5)
    expect(rt.state.wallet.isk).toBe(1000)
    rt = reload(rt)
    rt.advance(1)
    expect(rt.g.contract!.runs).toBe(6)
    expect(rt.state.wallet.isk).toBe(61000)
    expect(rt.state.warehouse).toEqual(stock)
    inactive(rt)
    expect(sign(station(3)).ok).toBe(false)
  })

  it('只在运输期间占航线，等价的自提委托不占船，等待时可读档，停接不撤销贸易', () => {
    const rt = station(), { state, g } = rt
    state.market.npcBuy['part-circuit'] = [{ qty: 100, price: 100, expiresAtGameMs: 9000000 }]
    expect(sign(rt).ok).toBe(true)
    expect(associationSailing(g)).toBe('contract')
    expect(rt.command('trade', pickup)).toMatchObject({ ok: false, reason: 'busy' })
    rt.advance(4 * leg)
    expect(associationSailing(g)).toBeUndefined()
    expect(rt.command('trade', pickup).ok).toBe(true)
    expect(associationSailing(g)).toBe('pickup')
    state.market.npcBuy['part-circuit'] = []
    rt.advance(2 * leg)
    expect(g.trade).toMatchObject({ status: 'waiting', reason: 'demand' })
    expect(rt.command('contract', { kind: 'stop' }).ok).toBe(true)
    for (let i = 0; i < 16 && !g.contract?.leg && workshopNext(rt) < Infinity; i++) rt.advance(workshopNext(rt))
    expect(associationSailing(g)).toBe('contract')
    const restored = reload(rt)
    restored.advance(24 * hour)
    expect(restored.g.trade).toMatchObject({ status: 'waiting', filled: 0 })
    expect(restored.state.wallet.isk).toBe(121000)
    expect(restored.g.shipLocks).toEqual({})
  })

  it('缺电保留已经领料的合同和在制进度，来电后交回；长段与分段一致', () => {
    const rt = station()
    expect(sign(rt, { self: true, trips: 4 }).ok).toBe(true)
    rt.advance(hour)
    const before = workStatus(rt.g)
    expect(before.progressMs).toBeGreaterThan(0)
    const generators = rt.g.station.cells.filter(c => c.kind === 'power')
    for (const c of generators) c.enabled = false
    rt.advance(3 * hour)
    expect(workStatus(rt.g)).toMatchObject({ workers: 0, progressMs: before.progressMs })
    for (const c of generators) c.enabled = true
    const split = reload(rt)
    rt.advance(24 * hour)
    for (let i = 0; i < 96; i++) split.advance(hour / 4)
    expect(split.g.contract).toEqual(rt.g.contract)
    expect(split.state.warehouse).toEqual(rt.state.warehouse)
    expect(split.state.wallet.isk).toBe(241000)
    expect(split.state.wallet).toEqual(rt.state.wallet)
    inactive(rt)
  })

  it('清洗拒绝伪造航次、提前完工、未知矿物、超额在制和错误回款字段', () => {
    const rt = station()
    expect(sign(rt, { self: true }).ok).toBe(true)
    const source = rt.g.contract!, b = source.batches[0]
    const bad = [
      null, { runs: 1 }, { type: 'constructor' }, { base: Number.MAX_SAFE_INTEGER }, { paid: 1 },
      { leg: { phase: 'returning', remainingMs: leg } }, { leg: { phase: 'recall', remainingMs: 0 } },
      { reserve: { 'part-circuit': 5 } }, { self: false }, { batches: [] }, { batches: [b, b] },
      { batches: [{ ...b, inspect: 1 }] }, { batches: [{ ...b, assemble: 1 }] },
      { batches: [{ ...b, kit: { ...b.kit, input: { ore: 2 } } }] },
      { batches: [{ ...b, kit: { ...b.kit, cycleMs: -1 } }] },
    ]
    for (const change of bad) expect(() => cleanContract(change && { ...source, ...change }, rt.g)).toThrow()
    const copy = cleanContract(source, rt.g)
    copy.batches[0].kit!.input['min-tritanium'] = 0
    expect(b.kit!.input['min-tritanium']).toBeGreaterThan(0)
    rt.advance(4 * leg)
    const snap = structuredClone(rt.g.contract!)
    snap.batches[0].inspect = 3
    expect(() => cleanContract(snap, rt.g)).toThrow()
  })

  it('协会面板只在交接后显示，签约、停工、收尾和结清的提示均能填齐中文参数', async () => {
    const path = '../../../apps/desktop/src/renderer/src/features/stations/StationAssociation.tsx'
    const { StationAssociation } = await import(/* @vite-ignore */ path)
    const runtime = station()
    const text = (key: string, params: Record<string, number | string> = {}) => {
      const id = PLAYER_STATION_TEXT_IDS[key] ?? key
      return l10nEntryText(L10N[id], 'zh').replace(/\{(p\d+)\}/g, (_, k) => String(params[k]))
    }
    const props = { runtime, text, onCommand: () => {} }
    const panel = () => {
      const html = renderToStaticMarkup(createElement(StationAssociation as ComponentType<typeof props>, props))
      expect(html).not.toMatch(/undefined|NaN|\{p\d+\}|ui\.stationContract\./)
      return html
    }
    runtime.g.association!.partner = false
    expect(panel()).not.toContain('data-station-contract')
    runtime.g.association!.partner = true
    expect(panel()).toContain('data-contract-sign')
    expect(sign(runtime, { type: 'large', self: true }).ok).toBe(true)
    expect(panel()).toContain(text('ui.stationContract.003'))
    runtime.advance(hour)
    expect(panel()).toContain(text('ui.stationContract.028'))
    runtime.command('contract', { kind: 'pause' })
    expect(panel()).toContain(text('ui.stationContract.045'))
    runtime.command('contract', { kind: 'stop' })
    expect(panel()).toContain(text('ui.stationContract.044'))
    runtime.advance(72 * hour)
    expect(panel()).toContain(text('ui.stationContract.046'))
    expect(panel()).toContain(text('ui.stationContract.011'))
  })
})

const sample = new URL('../../../tools/_ui-artifacts/station-empty-run-20261226/161.save.json', import.meta.url)
function loadSampleState() {
  const state = loadSaveFile(readFileSync(sample, 'utf8')).state
  const game = state.playerStation
  if (game) for (let index = 0; index < game.population.people.length; index++) {
    if (game.population.people[index].status === 'resident') game.training.qualifications[index] = 'engineer'
  }
  if (game) {
    game.crew.teams = []
    game.crew.sequence = 0
    game.crew.eventsTotal = 0
    game.crew.choicesTotal = 0
    game.crew.lastChoiceAtMs = null
    delete game.crew.careerVersion
    if (game.association) {
      game.association.escorted = true
      game.association.maintenance = 5
      game.association.partner = true
      game.association.producer = game.population.people.findIndex(person => person.status === 'resident')
      game.crew.sequence = Math.max(1, game.crew.sequence)
      game.association.teamIds = ['crew-1']
      game.association.teamNames = ['合同队']
      const supplies = ALL_STATION_RESEARCH.find(project => project.id === 'station-supplies')!
      game.research.archives['station-supplies'] = { progressMs: supplies.durationMs, completed: true }
    }
    game.security.mission = undefined
    game.security.mission2 = undefined
    game.security.guard = undefined
    game.shipLocks = {}
  }
  return state
}
const roundtrip = (rt: Runtime) => {
  const state = structuredClone(rt.state)
  const game = state.playerStation
  if (game?.association) {
    game.association.escorted = true
    game.association.maintenance = 5
    game.association.partner = true
    game.association.producer = game.population.people.findIndex(person => person.status === 'resident')
    game.crew.sequence = Math.max(1, game.crew.sequence)
    game.association.teamIds = ['crew-1']
    game.association.teamNames = ['合同队']
    const supplies = ALL_STATION_RESEARCH.find(project => project.id === 'station-supplies')!
    game.research.archives['station-supplies'] = { progressMs: supplies.durationMs, completed: true }
  }
  if (game) game.shipLocks = {}
  return new Runtime(loadSaveFile(serializeSaveFile(state)).state, ctx)
}
describe.skipIf(!existsSync(sample))('本机合成站 #161', () => {
  it.each([false, true])('按事件推进普通合同，自制 %s', self => {
    let rt = new Runtime(loadSampleState(), ctx)
    const funds = rt.state.wallet.isk, stock = { ...rt.state.warehouse.items }
    const start = rt.g.station.clockMs
    expect(sign(rt, { self })).toEqual({ ok: true })
    const receipts: number[] = []
    for (const h of [24, 72, 168, 221, 360]) {
      const target = start + h * hour
      while (!schedule(rt).finished && rt.g.station.clockMs < target) {
        const delta = Math.min(target - rt.g.station.clockMs, contractNext(rt), workshopNext(rt))
        if (delta <= 0) throw new Error('No contract event')
        const paid = schedule(rt).paid
        rt.advance(delta)
        if (schedule(rt).paid > paid) {
          receipts.push(rt.g.station.clockMs - start)
          expect(rt.state.wallet.isk - funds).toBe(receipts.length * (self ? 960000 : 480000))
        }
      }
      if (h === 72) rt = roundtrip(rt)
      if (h === 221) {
        expect(receipts).toHaveLength(16)
        expect(receipts[0] / hour).toBeCloseTo(16.82, 1)
        console.info('#161', { self, h, paid: receipts.length, amount: rt.state.wallet.isk - funds })
      }
    }
    const spent = CONTRACT_MINERALS.map(id => stock[id] - rt.state.warehouse.items[id])
    console.info('#161', { self, firstMs: receipts[0], lastMs: receipts.at(-1), amount: rt.state.wallet.isk - funds, spent })
    expect(receipts).toHaveLength(18)
    expect(rt.g.contract!.runs).toBe(20)
    expect(spent).toEqual(self ? [444384, 141696, 57600] : [0, 0, 0])
    const restored = roundtrip(rt)
    restored.advance(24 * hour)
    expect(restored.state.wallet.isk).toBe(rt.state.wallet.isk)
    inactive(restored)
  }, 30000)

  it('预扣后遭拦截、封港停接，复航和返程读档各一次，原料和回款只记一次', () => {
    let rt = new Runtime(loadSampleState(), ctx)
    const funds = rt.state.wallet.isk
    const duration = rt.g.association!.route!.durationMs
    expect(sign(rt, { self: true }).ok).toBe(true)
    const stock = structuredClone(rt.state.warehouse)
    rt.advance(100000)
    expect(gatherTraffic(rt).trips).toContainEqual(expect.objectContaining({ route: 'harbor', kind: 'liner', loaded: true }))
    endSiege(rt, { defeat: true, landed: 0, light: false, heavy: false, tradeBlocked: false })
    expect(rt.g.siege.closed).toBe(true)
    expect(rt.g.contract!.leg).toEqual({ phase: 'recall', remainingMs: 100000 })
    rt = roundtrip(rt)
    expect(rt.command('contract', { kind: 'stop' }).ok).toBe(true)
    rt.advance(100000)
    expect(rt.g.siege.closed).toBe(false)
    expect(contractNext(rt)).toBe(duration)
    rt.advance(2 * duration)
    for (let i = 0; i < 64 && !rt.g.contract?.leg && workshopNext(rt) < Infinity; i++) rt.advance(workshopNext(rt))
    rt.advance(duration + 8000)
    interruptAssociation(rt)
    expect(rt.g.contract!.leg?.phase).toBe('diverted')
    rt = roundtrip(rt)
    rt.advance(duration - 8001)
    expect(rt.state.wallet.isk).toBe(funds)
    rt.advance(1)
    expect(rt.state.wallet.isk).toBe(funds + 960000)
    rt = roundtrip(rt)
    rt.advance(72 * hour)
    expect(rt.state.wallet.isk).toBe(funds + 960000)
    expect(rt.state.warehouse).toEqual(stock)
    expect(rt.g.contract!.batches).toHaveLength(1)
    inactive(rt)
  })
})
