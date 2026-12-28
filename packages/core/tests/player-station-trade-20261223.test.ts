import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { cleanPlayerStationGame, createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { STATION_SECURITY_JOB_MS } from '../src/playerStation/securityModel'
import { cleanTrade, tradeNext, tradeCargo, advanceTrade, resumeTradeBlock, validateTrade } from '../src/playerStation/trade'
import { ensureMarket } from '../src/market/initialize'
import { netAfterTax, sellStandingMult, marketSellSkillMult } from '../src/market/pricing'

const ctx = buildSimContext(), ammo = 'ammo-kinetic-l', part = 'part-circuit'
const ask = (qty: number, price: number) => ({ qty, price, expiresAtGameMs: 9_000_000 })
function setup() {
  const state = createInitialState({ nowWallMs: 0, seed: 33 })
  state.modeChosen = true
  state.onboarding.step = 99
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.debugQuick = true
  const g = state.playerStation = createPlayerStationGame()
  g.active = g.discovered = g.station.built = true
  g.station.cells = (['power', 'life-support', 'service', 'training', 'warning'] as const)
    .map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  for (const project of ALL_STATION_RESEARCH) {
    if (!['station-warning', 'station-training', 'station-dispatch', 'station-observation', 'station-routing'].includes(project.id)) continue
    g.research.archives[project.id] = { completed: true, progressMs: project.durationMs }
  }
  g.history.refiningPeak = 1
  for (const person of g.population.people.slice(0, 4)) Object.assign(person, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  const shipId = addShipToFleet(state, 'whale-king')
  ensureMarket(state, ctx)
  state.market.npcSell[ammo] = [ask(10, 5), ask(5, 6), ask(200, 12)]
  state.market.npcSell[part] = [ask(50, 110)]
  state.wallet.isk = 10000
  state.warehouse.items = { [ammo]: 0, [part]: 8 }
  const rt = new PlayerStationGameRuntime(state, ctx)
  const start = (changes: Record<string, unknown> = {}) => rt.command('trade', {
    kind: 'start', shipId, order: 'ammo', itemId: ammo, quantity: 100, price: 7, budget: 80, trips: 3, reserve: 0, risk: 'open', ...changes,
  })
  const next = () => rt.advance(tradeNext(rt))
  return { rt, g, state, shipId, start, next }
}
describe('服务中心有限订单', () => {
  it('未授权、越权、空簿和超价均不改账，空状态可推进', () => {
    const { rt, start, shipId, state, g } = setup()
    expect(tradeNext(rt)).toBe(Infinity)
    expect(cleanTrade(undefined, g)).toBeUndefined()
    advanceTrade(rt, 100)
    validateTrade(rt)
    const before = structuredClone(state.warehouse)
    for (const input of [{ trips: 0 }, { trips: Infinity }, { quantity: -1 }, { reserve: -2 }, { order: 'constructor' }, { quantity: 2.5 },
      { shipId: state.shipId }, { price: 4 }, { budget: 0 }, { order: 'parts', itemId: part, trips: 2 }]) expect(start(input).ok).toBe(false)
    state.market.npcSell[ammo] = [{ ...ask(10, 1), expiresAtGameMs: 0 }, { ...ask(4, 1), relay: { quoteId: 'none' } }]
    expect(start()).toMatchObject({ ok: false, reason: 'supply' })
    delete g.research.archives['station-dispatch']
    expect(start()).toMatchObject({ ok: false, reason: 'research' })
    expect(state.warehouse).toEqual(before)
    expect(g.trade).toBeUndefined()
    expect(g.shipLocks[shipId]).toBeUndefined()
  })
  it('一次性零件补货到港再查缺口，返程读档和停运不会再次买入', () => {
    const { rt, g, state, shipId, start, next } = setup()
    expect(start({ order: 'parts', itemId: part, price: 110, quantity: 15, budget: 2000, trips: 1 }).ok).toBe(true)
    state.warehouse.items[part] += 3
    expect(g.shipLocks[shipId]).toBe('trade')
    expect(start()).toMatchObject({ ok: false, reason: 'busy' })
    expect(rt.command('population', { kind: 'start', shipId, count: 1 }).ok).toBe(true)
    expect(rt.populationView().wait).toBe('ship')
    expect(g.population.trip).toBeUndefined()
    expect(g.shipLocks[shipId]).toBe('trade')
    expect(rt.command('population', { kind: 'stop' }).ok).toBe(true)
    next()
    expect(g.trade).toMatchObject({ filled: 4, amount: 440, leg: { phase: 'returning' } })
    expect(state.wallet.isk).toBe(9560)
    expect(state.warehouse.items[part]).toBe(11)
    expect(tradeCargo(g.trade!)).toBe(4)
    const restored = cleanPlayerStationGame(JSON.parse(JSON.stringify(g)))!
    expect(restored.trade).toEqual(g.trade)
    state.playerStation = restored
    const reloaded = new PlayerStationGameRuntime(state, ctx)
    expect(reloaded.command('trade', { kind: 'stop' }).ok).toBe(true)
    expect(restored.shipLocks[shipId]).toBe('trade')
    reloaded.advance(10000)
    expect(state.wallet.isk).toBe(9560)
    expect(state.market.npcSell[part][0].qty).toBe(46)
    expect(state.warehouse.items[part]).toBe(15)
    expect(restored.trade?.reason).toBe('stopped')
    expect(restored.shipLocks[shipId]).toBeUndefined()
  })
  it('限价补弹吃穿可用两档，预算和市场深度有限，过期订单不动', () => {
    const { start, state, g, rt } = setup()
    const old = state.market
    expect(start().ok).toBe(true)
    rt.advance(3000)
    expect(state.wallet.isk).toBe(9920)
    expect(state.warehouse.items[ammo]).toBe(15)
    expect(g.trade).toMatchObject({ filled: 15, runs: 1, gross: 80, amount: 80, status: 'finished', reason: 'budget' })
    expect(state.market.npcSell[ammo]).toEqual([ask(200, 12)])
    expect(old.npcSell[ammo]).toHaveLength(3)
    expect(state.orders).toHaveLength(0)
  })
  it('成交后卸货异常时整段回滚，重试只成交一次', () => {
    const { rt, state, g, shipId, start } = setup()
    expect(start().ok).toBe(true)
    const before = structuredClone({ g, wallet: state.wallet, market: state.market, logs: state.logs,
      stats: state.firstStats, warehouse: state.warehouse })
    const give = rt.host.give
    rt.host.give = bill => {
      give(bill)
      if (bill[ammo]) throw new Error('unload')
    }
    const duration = 2 * tradeNext(rt)
    expect(() => rt.advance(duration)).toThrow('unload')
    expect({ g, wallet: state.wallet, market: state.market, logs: state.logs,
      stats: state.firstStats, warehouse: state.warehouse }).toEqual(before)
    expect(g.shipLocks[shipId]).toBe('trade')
    rt.host.give = give
    rt.advance(duration)
    expect(state.wallet.isk).toBe(9920)
    expect(state.warehouse.items[ammo]).toBe(15)
    expect(g.shipLocks[shipId]).toBeUndefined()
  })
  it('最后一趟失去买家，带回全部货物并结束，读档不再占船', () => {
    const { start, state, g, next, shipId } = setup()
    state.market.npcBuy[part] = [ask(20, 100)]
    expect(start({ order: 'surplus', itemId: part, quantity: 6, price: 90, budget: 1000, trips: 1 }).ok).toBe(true)
    state.market.npcBuy[part] = []
    next()
    expect(cleanTrade(g.trade, g)?.leg).toMatchObject({ phase: 'returning', filled: 0, units: 6 })
    next()
    expect(state.warehouse.items[part]).toBe(8)
    expect(state.wallet.isk).toBe(10000)
    expect(g.shipLocks[shipId]).toBeUndefined()
    expect(cleanPlayerStationGame(g)?.trade).toMatchObject({ status: 'finished', reason: 'demand', filled: 0 })
  })
  it('临港涨价、缺钱和停电均可恢复，失败返程不扣款', () => {
    const { rt, state, g, start, next } = setup()
    expect(start().ok).toBe(true)
    state.market.npcSell[ammo] = [ask(12, 8)]
    next(); next()
    expect(g.trade).toMatchObject({ reason: 'price', status: 'waiting', filled: 0 })
    state.market.npcSell[ammo] = [ask(12, 5)]
    state.wallet.isk = 1
    const waiting = structuredClone(g.trade)
    expect(resumeTradeBlock(rt)).toBe('funds')
    expect(rt.command('trade', { kind: 'resume' })).toMatchObject({ reason: 'funds' })
    expect(g.trade).toEqual(waiting)
    state.wallet.isk = 10000
    expect(resumeTradeBlock(rt)).toBeUndefined()
    expect(rt.command('trade', { kind: 'resume' }).ok).toBe(true)
    g.station.cells[2].enabled = false
    next(); next()
    expect(state.wallet.isk).toBe(10000)
    expect(g.trade?.reason).toBe('service')
    g.station.cells[2].enabled = true
    expect(rt.command('trade', { kind: 'resume' }).ok).toBe(true)
    next(); next()
    expect(g.trade).toMatchObject({ filled: 12, runs: 3, status: 'finished', reason: 'trips' })
    expect(state.wallet.isk).toBe(9940)
  })
  it('余货交付守住留存，部分成交按原税费，余货归仓，不碰原托管', () => {
    const { state, start, next, g } = setup()
    state.market.npcBuy[part] = [ask(80, 100)]
    state.escrowItems[part] = 7
    expect(start({ order: 'surplus', quantity: 20, itemId: part, price: 90, budget: 1000, reserve: 3, trips: 1 }).ok).toBe(true)
    expect(state.warehouse.items[part]).toBe(3)
    state.market.npcBuy[part] = [ask(20, 89), ask(2, 100)]
    next()
    const net = netAfterTax(state, ctx, Math.ceil(200 * sellStandingMult(state, ctx.marketGoods.get(part)) * marketSellSkillMult(state, 'item')))
    expect(state.wallet.isk).toBe(10000 + net)
    expect(state.market.npcBuy[part]).toEqual([ask(20, 89)])
    expect(tradeCargo(g.trade!)).toBe(3)
    next()
    expect(state.warehouse.items[part]).toBe(6)
    expect(state.escrowItems[part]).toBe(7)
    expect(state.orders).toEqual([])
  })
  it('专船只送古站仍需要的耗材，去程撤回保有原船锁', () => {
    const { rt, state, shipId, start, next, g } = setup()
    const transfer = { order: 'transfer', itemId: part, quantity: 5, price: 0, budget: 0, trips: 1 }
    expect(start(transfer).ok).toBe(true)
    rt.advance(5)
    expect(rt.command('trade', { kind: 'stop' }).ok).toBe(true)
    expect(g.shipLocks[shipId]).toBe('trade')
    expect(tradeNext(rt)).toBe(5)
    next()
    expect(state.warehouse.items[part]).toBe(8)
    expect(start(transfer).ok).toBe(true)
    const bound = (g.population.people.length - 4) * 10
    g.population.sourceMaterials[part] = bound - 2
    next(); next()
    expect(g.population.sourceMaterials[part]).toBe(bound)
    expect(state.warehouse.items[part]).toBe(6)
    expect(state.wallet.isk).toBe(10000)
    expect(start(transfer)).toMatchObject({ ok: false, reason: 'source' })
  })
  it('首次目击仅预警，近站不能冒充新港护航，不凭空增派固定敌舰', () => {
    const { start, rt, state, g, shipId } = setup()
    const escort = addShipToFleet(state, 'sandcat')
    state.warehouse.items[ammo] = 150
    state.warehouse.items['repairkit-civ'] = 10
    expect(start({ risk: 'hold' }).ok).toBe(true)
    expect(g.trade?.reason).toBe('risk')
    rt.command('trade', { kind: 'stop' })
    expect(start({ risk: 'escorted' }).ok).toBe(true)
    expect(g.trade?.reason).toBe('escort')
    expect(rt.command('crew', { kind: 'create', shipId: escort, name: '轮值' })).toMatchObject({ ok: true })
    rt.advance(STATION_SECURITY_JOB_MS)
    const teamIds = g.crew.teams.map(t => t.id)
    let fights = 0
    rt.securityHost.resolve = () => { fights++; return { outcome: 'victory', durationMs: 500, ammoUsed: {}, reward: {} } }
    for (const route of ['local', 'harbor']) {
      expect(rt.command('trade', { kind: 'escort', route, teamIds })).toMatchObject({ ok: true })
      expect(g.shipLocks[escort]).toBe('security')
      rt.advance(STATION_SECURITY_JOB_MS)
      expect(g.shipLocks[escort]).toBeUndefined()
      expect(fights).toBe(route==='local'?0:1)
      expect(g.frontier.reports.at(-1)?.outcome).toBe('sighting')
      if(route==='harbor')expect(g.frontier.reports[0]?.outcome).toBe('intercepted')
      expect(rt.command('trade', { kind: 'resume' }).ok).toBe(route === 'harbor')
    }
    expect(g.history.escortsReturned).toBe(2)
    expect(g.shipLocks[shipId]).toBe('trade')
    expect(g.campaign.chronicle?.find(e => e.kind === 'return')).toMatchObject({ team: '轮值' })
  })
  it('清洗拒绝重复船锁、篡改货物和非法金额', () => {
    const { rt, g, start, shipId } = setup()
    expect(start().ok).toBe(true)
    expect(cleanTrade(g.trade, g)).toEqual(g.trade)
    for (const patch of [{ gross: -1 }, { runs: 50 }, { amount: 1234 }, { risk: 'auto' }, { extra: 1 },
      { leg: { ...g.trade!.leg, filled: 6 } }, { leg: { ...g.trade!.leg, units: 900 } }]) {
      expect(() => cleanTrade({ ...g.trade, ...patch }, g)).toThrow()
    }
    g.shipLocks[shipId] = 'mining'
    expect(() => validateTrade(rt)).toThrow()
    expect(() => cleanPlayerStationGame(g)).toThrow()
  })
})
