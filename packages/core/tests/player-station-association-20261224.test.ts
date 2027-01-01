import { describe, expect, it } from 'vitest'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildSimContext } from '../../data/src/context'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { cargoCapacityM3Of } from '../src/inventory'
import { ensureMarket } from '../src/market/initialize'
import { createPlayerStationGame, cleanPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { stationProsperity } from '../src/playerStation/prosperity'
import { STATION_SECURITY_JOB_MS } from '../src/playerStation/securityModel'
import { associationShip, associationSailing, interruptAssociation, cleanAssociation } from '../src/playerStation/association'
import { associationMaterials, protectedStock } from '../src/playerStation/associationLogistics'
import { tradeNext, tradeCapacity, resumeTradeBlock, cleanTrade, advanceTrade } from '../src/playerStation/trade'

const ctx = buildSimContext(), part = 'part-circuit', kit = 'repairkit-civ', ammo = 'ammo-kinetic-l'
const ask = (qty: number, price = 100) => ({ qty, price, expiresAtGameMs: 9_000_000 })

function fixture(count = 4) {
  const state = createInitialState({ nowWallMs: 0, name: '星桨', seed: 20261224 })
  state.modeChosen = true
  state.onboarding.step = 99
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.debugQuick = true
  const g = state.playerStation = createPlayerStationGame()
  g.active = g.discovered = g.station.built = true
  g.station.cells = (['power', 'life-support', 'service', 'manufacturing', 'training', 'warning'] as const)
    .map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  g.development.expanded = true
  g.development.outer = true
  for (let cellIndex = 6; cellIndex < 25; cellIndex++) {
    g.station.cells.push({ kind: cellIndex < 10 ? 'power' : 'life-support', cellIndex, enabled: true })
  }
  for (const c of g.station.cells) {
    if (c.kind === 'power' || c.kind === 'life-support') g.development.levels[c.cellIndex] = 2
  }
  for (const project of ALL_STATION_RESEARCH) {
    const progress = { progressMs: project.durationMs, completed: true }
    if (project.id === g.research.projectId) Object.assign(g.research, progress)
    else g.research.archives[project.id] = progress
  }
  g.history.refiningPeak = 1
  for (const p of g.population.people.slice(0, count)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  for (let index = 0; index < count; index++) g.training.qualifications[index] = 'engineer'
  const shipId = addShipToFleet(state, 'whale-king')
  ensureMarket(state, ctx)
  state.market.npcSell[ammo] = [ask(50, 5)]
  state.market.npcBuy[part] = [ask(1000)]
  state.wallet.isk = 10000
  state.warehouse.items = { [ammo]: 20000, [part]: 200, [kit]: 16,
    'min-pyerite': 8000, 'min-mexallon': 1000, 'min-tritanium': 10000 }
  state.learnedRecipes = ['bp-repairkit-civ']
  const rt = new PlayerStationGameRuntime(state, ctx)
  const command = (kind: string, options: Record<string, unknown> = {}) => rt.command('trade', { kind, ...options })
  const start = (options: Record<string, unknown> = {}) => command('start', {
    order: 'ammo', itemId: ammo, shipId, quantity: 1, price: 5, budget: 10000, trips: 1, reserve: 0, risk: 'open', ...options,
  })
  const contact = () => {
    expect(start()).toEqual({ ok: true })
    rt.advance(2000)
    expect(g.association?.contacted).toBe(true)
  }
  const make = (batches = 10, itemId = part) => {
    expect(rt.command('manufacturing', { kind: 'assign', personIndex: 2, cellIndex: 3,
      batches, blueprintId: 'bp-' + itemId })).toEqual({ ok: true })
  }
  const open = () => {
    contact()
    expect(command('trial', { shipId })).toEqual({ ok: true })
    make()
    rt.advance(100_000)
    expect(g.association).toMatchObject({ delivered: 100, route: { durationMs: 1000 } })
  }
  const guard = () => {
    const id = addShipToFleet(state, 'sandcat')
    expect(rt.command('crew', { kind: 'create', shipId: id, name: '南岗' })).toMatchObject({ ok: true })
    rt.advance(STATION_SECURITY_JOB_MS)
    expect(rt.command('security', { kind: 'guard', teamIds: [g.crew.teams[0].id] })).toEqual({ ok: true })
    return id
  }
  const reload = () => {
    const restored = cleanPlayerStationGame(JSON.parse(JSON.stringify(g)))!
    expect(restored.association).toEqual(g.association)
    expect(restored.trade).toEqual(g.trade)
    const next = new PlayerStationGameRuntime({ ...structuredClone(state), playerStation: restored }, ctx)
    next.validateContext()
    return next
  }
  return { rt, g, state, shipId, command, start, make, contact, open, guard, reload }
}

describe('协会接触和试单', () => {
  it('旧档不补造试单，内部转运、撤回、空返均无回执，市场成交实际返港才登记呼号', () => {
    const { rt, g, state, command, shipId, start, reload } = fixture()
    expect(cleanAssociation(undefined, g).contacted).toBe(false)
    expect(reload().g.association).toBeUndefined()
    expect(command('trial', { shipId }).ok).toBe(false)
    expect(start({ order: 'transfer', itemId: part, price: 0, budget: 0 }).ok).toBe(true)
    rt.advance(300000)
    expect(g.trade?.filled).toBe(1)
    expect(g.association).toBeUndefined()
    expect(start().ok).toBe(true)
    expect(command('stop').ok).toBe(true)
    rt.advance(3000)
    expect(g.association).toBeUndefined()
    expect(start().ok).toBe(true)
    state.market.npcSell[ammo] = []
    rt.advance(2000)
    expect(g.association).toBeUndefined()
    expect(start({ order: 'surplus', itemId: part, price: 100 }).ok).toBe(true)
    rt.advance(1999)
    expect(g.association).toBeUndefined()
    const copy = reload()
    copy.advance(1)
    expect(copy.g.association).toMatchObject({ contacted: true, callsign: '星桨', delivered: 0 })
    copy.state.character.name = '新名字'
    copy.advance(0)
    expect(copy.g.association?.callsign).toBe('星桨')
  })

  it('只计授权后站内新产出，出港锁真船，分趟撤回退专库存和在途货，已交保留', () => {
    const { rt, g, state, contact, command, shipId, make, reload } = fixture()
    contact()
    expect(command('trial', { shipId: state.shipId }).ok).toBe(false)
    const cap = cargoCapacityM3Of(state, ctx, shipId)
    state.fleet[shipId].cargo = { [part]: (cap - 1) * 10 }
    expect(command('trial', { shipId, reserve: 205 }).ok).toBe(true)
    expect(command('trial', { shipId }).ok).toBe(false)
    expect(tradeNext(rt)).toBe(Infinity)
    make(3)
    const first = rt.manufacturingView().runs[0].remainingMs
    rt.advance(first)
    expect(g.association?.trial?.leg).toMatchObject({ progressMs: 0, units: 5, capacityM3: 1 })
    expect(state.warehouse.items[part]).toBe(205)
    expect(associationShip(g)).toBe(shipId)
    expect(associationSailing(g)).toBe('trial')
    expect(g.shipLocks[shipId]).toBe('trade')
    expect(rt.shipFree(shipId)).toBe(false)
    expect(reload().g.shipLocks[shipId]).toBe('trade')
    rt.advance(2000)
    expect(g.association?.delivered).toBe(5)
    expect(associationShip(g)).toBeUndefined()
    rt.advance(rt.manufacturingView().runs[0].remainingMs + 500)
    expect(command('trial-cancel').ok).toBe(true)
    expect(command('trial-cancel').ok).toBe(false)
    expect(reload().g.association?.trial?.returnMs).toBe(500)
    rt.advance(500)
    expect(g.association?.trial).toBeUndefined()
    expect(g.association?.delivered).toBe(5)
    expect(state.warehouse.items[part]).toBe(215)
    expect(g.shipLocks[shipId]).toBeUndefined()
    rt.advance(15000)
    expect(state.warehouse.items[part]).toBe(225)
    expect(state.wallet.isk).toBe(9995)
  })

  it('备料优先，缺原料、手动暂停和换船不重扣，授权后调整留存可退回待运货', () => {
    const { rt, g, state, contact, command, shipId, make } = fixture()
    contact()
    g.station.cells.pop()
    g.plan = { queue: [], priority: [], paused: false, holdWorks: true,
      works: [{ kind: 'build', cellIndex: 24, facility: 'power', level: 1 }] }
    expect(protectedStock(rt, part, 10)).toBe(2000)
    expect(command('trial', { shipId }).ok).toBe(true)
    state.warehouse.items['min-pyerite'] = 0
    make(3)
    rt.advance(10000)
    expect(g.association?.trial?.stock).toBe(0)
    state.warehouse.items['min-pyerite'] = 500
    rt.advance(rt.manufacturingView().runs[0].remainingMs)
    expect(state.warehouse.items[part]).toBe(210)
    expect(g.association?.trial?.leg).toBeUndefined()
    delete g.plan
    state.fleet[shipId].cargo = { [part]: cargoCapacityM3Of(state, ctx, shipId) * 10 }
    rt.advance(rt.manufacturingView().runs[0].remainingMs)
    expect(g.association?.trial?.stock).toBe(10)
    expect(command('association-update', { reserve: 215 }).ok).toBe(true)
    expect(g.association?.trial?.stock).toBe(5)
    expect(command('association-pause').ok).toBe(true)
    rt.advance(20000)
    expect(state.warehouse.items[part]).toBe(225)
    const replacement = addShipToFleet(state, 'sandcat')
    expect(command('association-update', { shipId: replacement, reserve: 215 }).ok).toBe(true)
    expect(command('association-resume').ok).toBe(true)
    expect(associationShip(g)).toBe(replacement)
    rt.advance(900)
    interruptAssociation(rt)
    interruptAssociation(rt)
    rt.advance(5000)
    expect(g.association?.trial).toMatchObject({ stock: 5, paused: 'failed' })
    expect(command('trial-cancel').ok).toBe(true)
    expect(state.warehouse.items[part]).toBe(230)
  })

  it('目的地卸货后撤回，已经交付的基板不再退回，副船仍需返航', () => {
    const { rt, g, shipId, state, make, contact, command, reload } = fixture()
    contact()
    expect(command('trial', { shipId }).ok).toBe(true)
    make(1)
    rt.advance(rt.manufacturingView().runs[0].remainingMs + 1250)
    expect(associationMaterials(rt, false, 0)).toMatchObject({ delivered: 10, aboard: 0, needed: 90 })
    expect(command('trial-cancel').ok).toBe(true)
    expect(associationShip(g)).toBe(shipId)
    const copy = reload()
    copy.advance(749)
    expect(copy.g.shipLocks[shipId]).toBe('trade')
    copy.advance(1)
    expect(copy.g.association?.delivered).toBe(10)
    expect(copy.g.association?.trial).toBeUndefined()
    expect(copy.state.warehouse.items[part]).toBe(200)
    expect(copy.g.shipLocks).toEqual({})
    expect(state.wallet.isk).toBe(9995)
  })

  it('单批生产后立即记录新航迹，整段和分片结算在同刻产生同一预警', () => {
    const { rt, command, shipId, make, contact, state, reload } = fixture()
    contact()
    state.debugQuick = false
    expect(command('trial', { shipId }).ok).toBe(true)
    make(1)
    const split = reload(), batch = rt.manufacturingView().runs[0].remainingMs
    rt.advance(batch + 6000)
    split.advance(batch)
    split.advance(4000)
    split.advance(2000)
    expect(associationSailing(rt.g)).toBe('trial')
    expect(rt.g.association).toEqual(split.g.association)
    expect(rt.g.frontier.flights).toEqual(split.g.frontier.flights)
    expect(rt.g.frontier.reports).toEqual(split.g.frontier.reports)
    expect(rt.g.frontier.reports).toHaveLength(1)
    expect(reload().g.frontier).toEqual(rt.g.frontier)
  })

  it('满载分趟中途换船，按最后承运船定舱容，断电返港保留待运货', () => {
    const { rt, command, shipId, make, contact, state, g, reload } = fixture()
    contact()
    const second = addShipToFleet(state, 'sandcat')
    const secondCapacity = cargoCapacityM3Of(state, ctx, second)
    state.fleet[shipId].cargo = { [part]: (cargoCapacityM3Of(state, ctx, shipId) - 1) * 10 }
    expect(command('trial', { shipId }).ok).toBe(true)
    make()
    rt.advance(rt.manufacturingView().runs[0].remainingMs)
    expect(command('association-update', { shipId: second, reserve: 0 }).ok).toBe(true)
    expect(associationShip(g)).toBe(shipId)
    expect(reload().g.association?.trial?.shipId).toBe(second)
    g.station.cells[2].enabled = false
    rt.advance(2000)
    expect(g.association?.trial?.stock).toBe(10)
    expect(g.shipLocks).toEqual({})
    g.station.cells[2].enabled = true
    rt.advance(0)
    expect(associationShip(g)).toBe(second)
    rt.advance(90000)
    expect(g.association?.route?.capacityM3).toBe(secondCapacity)
    expect(g.shipLocks).toEqual({})
  })
})

describe('班船自提与居民保障', () => {
  it('自提复用本地市场、开线时的实船舱容和航程，不锁船，无买单不入账', () => {
    const { rt, g, state, shipId, open, start, command, reload } = fixture()
    const cap = cargoCapacityM3Of(state, ctx, shipId)
    state.fleet[shipId].cargo = { [part]: (cap - 2) * 10 }
    open()
    expect(g.association?.route?.capacityM3).toBe(2)
    expect(state.wallet.isk).toBe(9995)
    state.fleet[shipId].cargo = {}
    state.debugQuick = false
    const order = { pickup: true, order: 'surplus', itemId: part, quantity: 100, price: 99, trips: 2, reserve: 175 }
    expect(start({ pickup: true }).ok).toBe(false)
    expect(start({ ...order, order: 'transfer', budget: 0, price: 0 }).ok).toBe(false)
    expect(start(order)).toEqual({ ok: true })
    expect(associationSailing(g)).toBe('pickup')
    expect(tradeCapacity(rt, g.trade!)).toBe(20)
    expect(tradeNext(rt)).toBe(1000)
    expect(g.shipLocks).toEqual({})
    expect(start().reason).toBe('busy')
    expect(reload().g.shipLocks).toEqual({})
    state.market.npcBuy[part] = []
    rt.advance(2000)
    expect(g.trade).toMatchObject({ reason: 'demand', filled: 0, status: 'waiting' })
    expect(state.wallet.isk).toBe(9995)
    expect(state.warehouse.items[part]).toBe(200)
    state.market.npcBuy[part] = [ask(60)]
    expect(command('resume').ok).toBe(true)
    rt.advance(1000)
    expect(g.trade).toMatchObject({ filled: 20, gross: 2000 })
    const net = state.wallet.isk
    const copy = reload()
    copy.advance(5000)
    expect(copy.state.wallet.isk).toBe(net)
    expect(copy.g.trade).toMatchObject({ runs: 2, status: 'finished', reason: 'trips' })
    expect(copy.state.warehouse.items[part]).toBe(180)
    expect(copy.state.market.npcBuy[part][0].qty).toBe(40)
  })

  it('风险停航、遇袭退回、手动停单不自动续约', () => {
    const { g, rt, open, state, start, command, reload } = fixture()
    open()
    g.frontier.blockade = { source: 0, after: g.security.sequence }
    expect(start({ pickup: true, order: 'surplus', itemId: part, trips: 3, quantity: 65 }).ok).toBe(true)
    expect(resumeTradeBlock(rt)).toBe('risk')
    expect(state.warehouse.items[part]).toBe(200)
    delete g.frontier.blockade
    expect(command('resume').ok).toBe(true)
    rt.advance(300)
    interruptAssociation(rt)
    interruptAssociation(rt)
    expect(associationSailing(g)).toBeUndefined()
    expect(reload().g.trade?.reason).toBe('risk')
    rt.advance(1000)
    expect(g.trade).toMatchObject({ status: 'waiting', reason: 'risk', filled: 0 })
    expect(state.warehouse.items[part]).toBe(200)
    expect(command('stop').ok).toBe(true)
    rt.advance(15000)
    expect(g.trade).toMatchObject({ status: 'finished', reason: 'stopped', runs: 1 })
  })

  it('商业自提在途手动停航只退一次，已售部分遭拦截也不退货或重收货款', () => {
    const { g, rt, open, state, start, command, reload } = fixture()
    open()
    const options = { pickup: true, order: 'surplus', itemId: part, trips: 3, quantity: 50, reserve: 150 }
    expect(start(options).ok).toBe(true)
    rt.advance(350)
    expect(command('stop').ok).toBe(true)
    const returning = reload()
    returning.advance(750)
    expect(returning.state.warehouse.items[part]).toBe(200)
    expect(returning.g.trade?.status).toBe('finished')
    rt.advance(1000)
    expect(start(options).ok).toBe(true)
    rt.advance(1000)
    const paid = state.wallet.isk
    interruptAssociation(rt)
    expect(reload().g.trade?.filled).toBe(50)
    rt.advance(10000)
    expect(g.trade).toMatchObject({ filled: 50, status: 'finished', reason: 'fulfilled' })
    expect(state.wallet.isk).toBe(paid)
    expect(state.warehouse.items[part]).toBe(150)
    expect(state.market.npcBuy[part][0].qty).toBe(950)
  })

  it('守备缺弹暂不启航，航线拦截未结不越过交接终点', () => {
    const { rt, g, open, guard, command } = fixture(110)
    open()
    guard()
    const supplies = rt.securityHost.guardSupplies!
    rt.securityHost.guardSupplies = () => ({ need: { [ammo]: 10 }, missing: { [ammo]: 1 }, damaged: [] })
    expect(command('handover').ok).toBe(true)
    rt.advance(3000)
    expect(associationSailing(g)).toBeUndefined()
    rt.securityHost.guardSupplies = supplies
    rt.advance(1999)
    expect(associationSailing(g)).toBe('handover')
    const now = g.security.clockMs
    g.frontier.director.active = { id: 1, action: 7, source: 0, wave: 0, phase: 'approach',
      startedAt: now, dueAt: now + 20000, trip: { id: g.frontier.flights[0].id, kind: 'liner', route: 'harbor' },
      forces: [], issued: {} }
    expect(tradeNext(rt)).toBe(Infinity)
    advanceTrade(rt, 1000)
    expect(g.association?.escorted).toBe(false)
    delete g.frontier.director.active
    rt.advance(1)
    expect(g.association?.escorted).toBe(true)
    expect(g.association?.partner).toBe(false)
  })

  it('180 点授权，真守备护送完成后缺料只补维护，不动旧库存，不重打', () => {
    const { rt, g, open, state, guard, command, make, reload } = fixture(109)
    open()
    expect(stationProsperity(rt).total).toBe(179)
    expect(command('handover').ok).toBe(false)
    Object.assign(g.population.people[109], { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
    for (const source of g.security.sources) source.cleared = true
    expect(command('handover').ok).toBe(true)
    expect(associationSailing(g)).toBeUndefined()
    const ship = guard()
    expect(associationSailing(g)).toBe('handover')
    expect(g.shipLocks[ship]).toBe('security')
    expect(rt.command('security', { kind: 'unguard' }).ok).toBe(false)
    rt.advance(1999)
    expect(g.association?.escorted).toBe(false)
    expect(reload().g.association?.handover?.progressMs).toBe(1999)
    rt.advance(1)
    expect(g.association).toMatchObject({ escorted: true, partner: false, maintenance: 0 })
    expect(rt.command('security', { kind: 'unguard' }).ok).toBe(true)
    expect(state.warehouse.items[kit]).toBe(16)
    expect(g.frontier.reports).toHaveLength(0)
    const original = state.warehouse.items['min-tritanium']
    state.warehouse.items['min-tritanium'] = 0
    make(1, kit)
    rt.advance(65000)
    expect(g.association?.partner).toBe(false)
    state.warehouse.items['min-tritanium'] = original
    rt.advance(65000)
    expect(g.association).toMatchObject({ escorted: true, partner: true, maintenance: 5, producer: 2, teamIds: [g.crew.teams[0].id] })
    g.crew.teams[0].name = '改名'
    expect(g.association?.teamNames).toEqual(['南岗'])
    expect(state.warehouse.items[kit]).toBe(16)
    expect(command('handover').ok).toBe(false)
    const copy = reload()
    copy.advance(500_000)
    expect(copy.state.warehouse).toEqual(state.warehouse)
    expect(copy.g.association).toEqual(g.association)
  })

  it('先备货后失守，重试不重扣物资，护送与工位不重复占人', () => {
    const { rt, g, open, state, command, guard, make, reload } = fixture(110)
    open()
    expect(command('handover').ok).toBe(true)
    make(1, kit)
    rt.advance(65000)
    expect(g.association?.handover?.stock).toBe(5)
    expect(associationMaterials(rt, true, 0).needed).toBe(0)
    guard()
    const before = structuredClone(state.warehouse)
    rt.advance(900)
    interruptAssociation(rt)
    expect(command('association-resume').ok).toBe(false)
    rt.advance(900)
    expect(reload().g.association?.handover).toMatchObject({ paused: 'failed', stock: 5 })
    rt.advance(10000)
    expect(g.association?.partner).toBe(false)
    expect(command('association-resume').ok).toBe(true)
    rt.advance(2000)
    expect(g.association?.partner).toBe(true)
    expect(state.warehouse).toEqual(before)
  })

  it('拒绝伪造货量、从未交接的直接往来、自提改运输类型和重叠出勤', () => {
    const { g, open, start } = fixture()
    open()
    const a = g.association!
    for (const patch of [{ delivered: 99 }, { route: { ...a.route, durationMs: -1 } }, { maintenance: 5 },
      { partner: true }, { callsign: null }, { escorted: true }, { unexpected: 0 }]) {
      expect(() => cleanAssociation({ ...a, ...patch }, g)).toThrow()
    }
    expect(start({ order: 'surplus', itemId: part, pickup: true }).ok).toBe(true)
    for (const patch of [{ kind: 'ammo' }, { shipId: 'test' }, { pickup: false },
      { leg: { ...g.trade!.leg, durationMs: 42 } }]) {
      expect(() => cleanTrade({ ...g.trade, ...patch }, g)).toThrow()
    }
  })
})

it('服务中心按进度保留三条回执，点明制造入口、用料和护送团队，所有中文参数有值', async () => {
  const path = '../../../apps/desktop/src/renderer/src/features/stations/StationTrade.tsx'
  const { StationTrade } = await import(/* @vite-ignore */ path)
  const { rt, g, state, contact, make, command, shipId, guard, reload } = fixture(110)
  function text(key: string, params: Record<string, number | string> = {}) {
    const id = PLAYER_STATION_TEXT_IDS[key] ?? key
    if (!L10N[id]) throw new Error('Missing translation ' + id)
    return l10nEntryText(L10N[id], 'zh').replace(/\{(p\d+)\}/g, (_, name) => {
      if (params[name] === undefined) throw new Error('Missing parameter ' + id + ' ' + name)
      return String(params[name])
    })
  }
  function panel(runtime = rt) {
    const props = { runtime, text, onCommand: () => {} }
    const html = renderToStaticMarkup(createElement(StationTrade as ComponentType<typeof props>, props))
    expect(html).not.toMatch(/\{p\d+\}|ui\.stationAssociation\.|undefined|NaN/)
    return html
  }
  expect(panel()).not.toContain('data-station-association')
  contact()
  expect(panel()).toContain(text('ui.stationAssociation.009', { p1: '星桨' }))
  expect(panel()).toContain('生产 → 站内制造')
  expect(panel()).not.toContain(text('ui.stationAssociation.010'))
  command('trial', { shipId })
  make()
  rt.advance(100000)
  expect(panel()).toContain(text('ui.stationAssociation.010'))
  expect(panel()).toContain(text('ui.stationAssociation.037'))
  expect(panel()).toContain('850')
  state.character.name = '新名字'
  guard()
  expect(panel()).toContain('南岗')
  expect(command('handover').ok).toBe(true)
  expect(associationSailing(g)).toBe('handover')
  expect(panel()).toContain(text('ui.stationAssociation.041'))
  make(1, kit)
  rt.advance(70000)
  const html = panel(reload())
  for (const suffix of ['009', '010', '011']) {
    const receipt = text('ui.stationAssociation.' + suffix, { p1: '星桨' })
    expect(html.split(receipt)).toHaveLength(2)
  }
  expect(html).toContain(text('ui.stationAssociation.052', { p1: '南岗', p2: 3 }))
})
