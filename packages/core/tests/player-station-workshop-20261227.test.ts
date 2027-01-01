import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { createInitialState } from '../src/state'
import { ensureMarket } from '../src/market/initialize'
import { newAssociation } from '../src/playerStation/associationModel'
import { contractSchedule } from '../src/playerStation/contractModel'
import { contractKit } from '../src/playerStation/contractMaterials'
import { newFrontier } from '../src/playerStation/frontierSave'
import { createPlayerStationGame, cleanPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { supplyReadiness } from '../src/playerStation/handoverSupply'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { takeCaptives } from '../src/playerStation/siegeRescue'
import { workStatus } from '../src/playerStation/workshop'
import { workshopChanges, workshopSnapshot } from '../src/playerStation/workshopReport'
import { playerStationPower } from '../src/playerStation/runtime'

const hour = 3600000, kit = 'repairkit-civ', metal = 'min-tritanium', ctx = buildSimContext()
const order = { kind: 'create', industry: 'manufacturing', recipe: 'bp-' + kit }
const sign = { kind: 'sign', type: 'normal', trips: 6 }
function fixture(people = 22) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261227 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.learnedRecipes = [order.recipe]
  ensureMarket(state, ctx)
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = g.development.expanded = true
  g.station.cells = (['power', 'life-support', 'service', 'manufacturing', 'refinery', 'power'] as const)
    .map((kind, cellIndex) => ({ cellIndex, kind, enabled: true }))
  g.development.levels = { 0: 2, 1: 3, 3: 2, 4: 2 }
  for (const p of g.population.people.slice(0, people)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  g.training.qualifications.fill('engineer', 0, people)
  for (const project of ALL_STATION_RESEARCH) {
    const done = { progressMs: project.durationMs, completed: true }
    if (project.id === g.research.projectId) Object.assign(g.research, done)
    else g.research.archives[project.id] = done
  }
  g.history.refiningPeak = 1
  g.crew.sequence = 1
  g.association = { ...newAssociation(), contacted: true, callsign: '测量船', delivered: 100,
    route: { durationMs: 60000, capacityM3: 160 }, escorted: true, teamIds: ['crew-1'], teamNames: ['一队'],
    maintenance: 5, partner: true, producer: 0 }
  g.security.sources.forEach(s => { s.cleared = true })
  g.frontier = newFrontier([true, true, true])
  state.warehouse.items = { [metal]: 1000000, 'min-pyerite': 1000000, 'min-mexallon': 1000000 }
  return new Runtime(state, ctx)
}

function reload(r: Runtime) {
  const state = structuredClone(r.state)
  state.playerStation = cleanPlayerStationGame(JSON.parse(JSON.stringify(r.g)))!
  const next = new Runtime(state, ctx)
  next.validateContext()
  return next
}

function check(r: Runtime) {
  const { g } = r
  const seats = g.workshop?.lanes.flatMap(l => l.seat ? [l.seat.personIndex] : []) ?? []
  expect(new Set(seats).size).toBe(seats.length)
  expect(seats.every(i => !r.personFree(i, 'jobs'))).toBe(true)
  const power = playerStationPower(g.station, g.station.projects, r.host)
  expect(power.receptionReady).toBe(true)
  expect(power.demand).toBeLessThanOrEqual(power.supply)
}

describe('居民常备与协会共用产线', () => {
  it('两次缺口抢回工位，民修补足后让回协会，停电只收回额外负荷', () => {
    let r = fixture()
    expect(r.command('contract', sign).ok).toBe(true)
    r.advance(4 * hour)
    expect(workStatus(r.g).workers).toBe(8)
    check(r)
    expect(r.command('residentOrders', { ...order, target: 20, targetItemId: kit, maintain: true }).ok).toBe(true)
    expect(workStatus(r.g, 'r1').workers).toBe(4)
    r.g.station.cells[5].enabled = false
    r.advance(1000)
    check(r)
    expect(workStatus(r.g, 'r1').workers).toBe(4)
    expect(workStatus(r.g).workers).toBeLessThan(8)
    r = reload(r)
    r.advance(60000)
    expect(r.host.available(kit)).toBe(20)
    r.g.station.cells[5].enabled = true
    expect(r.host.take({ [kit]: 10 })).toBe(true)
    r.advance(1)
    expect(workStatus(r.g, 'r1').workers).toBe(2)
    r.advance(60000)
    expect(r.host.available(kit)).toBe(20)
    expect(workStatus(r.g, 'r1').workers).toBe(0)
    expect(workStatus(r.g).workers).toBe(8)
    expect(r.g.orders?.list[0].batchesDone).toBe(6)
    check(r)
  })

  it('自制预留与自家在制不共用最后一批，签单不扣保留的原料', () => {
    const r = fixture()
    const need = contractKit(r, 4)!.input[metal]
    const amount = r.manufacturingHost.recipe(order.recipe)!.input[metal]
    const have = need + amount + 100
    r.state.warehouse.items[metal] = have
    expect(r.command('residentOrders', { ...order, batches: 2, reserve: { [metal]: 100 } }).ok).toBe(true)
    expect(r.command('contract', { ...sign, self: true }).ok).toBe(true)
    expect(r.g.contract?.batches[0].kit).toBeUndefined()
    expect(r.host.available(metal)).toBe(have)
    r.advance(60000)
    expect(r.host.available(metal)).toBe(have - amount * 2)
    expect(r.host.available(kit)).toBe(10)
  })

  it('离线首日未签收时也汇报已收设备和加工进度，不提前记收入', () => {
    const r = fixture()
    expect(r.command('contract', sign).ok).toBe(true)
    const snapshot = workshopSnapshot(r.g)
    const wallet = r.state.wallet.isk
    r.advance(4 * hour)
    const changes = workshopChanges(snapshot, r.g)
    expect(changes).toMatchObject({ received: 8, delivered: 0, income: 0, finished: false })
    expect(changes!.operations).toBeGreaterThan(0)
    expect(r.state.wallet.isk).toBe(wallet)
    expect(workshopChanges(workshopSnapshot(r.g), reload(r).g)).toBeUndefined()
  })

  it('长期离线与分段读档交付同一批次，报告只计当段签收和补库', () => {
    const a = fixture()
    expect(a.command('contract', { ...sign, self: true }).ok).toBe(true)
    expect(a.command('residentOrders', { ...order, target: 35, targetItemId: kit, maintain: true }).ok).toBe(true)
    const snapshot = workshopSnapshot(a.g)
    let b = reload(a)
    const wallet = a.state.wallet.isk
    a.advance(72 * hour)
    for (const step of [1, 7, 8, 24, 32]) {
      b.advance(step * hour)
      b = reload(b)
      check(b)
    }
    expect(a.g.contract).toEqual(b.g.contract)
    expect(a.g.orders).toEqual(b.g.orders)
    expect(a.state.warehouse.items).toEqual(b.state.warehouse.items)
    expect(a.state.wallet.isk).toBe(wallet + 16 * 60000)
    expect(a.state.wallet).toEqual(b.state.wallet)
    expect(contractSchedule(a.g.contract!, a.g.association!.route!).finished).toBe(true)
    expect(workshopChanges(snapshot, a.g)).toMatchObject({ delivered: 16, income: 960000, finished: true, replenished: 7 })
    const after = workshopSnapshot(a.g)
    a.advance(72 * hour)
    expect(workshopChanges(after, a.g)).toBeUndefined()
    expect(a.state.wallet).toEqual(b.state.wallet)
    expect(workStatus(a.g).workers).toBe(0)
  })

  it('合同临时占满人手时，交班只读核验仍能让位，居民工位可以真实暴露', () => {
    const r = fixture(4)
    r.command('contract', sign)
    r.advance(600000)
    expect(workStatus(r.g).workers).toBe(4)
    const before = JSON.stringify(r.g)
    expect(supplyReadiness(r).production).toBe(true)
    expect(JSON.stringify(r.g)).toBe(before)
    const s = fixture()
    s.command('contract', sign)
    s.advance(600000)
    takeCaptives(s, { landed: 1, source: 0, residents: 22, warning: false })
    const lost = s.g.siege.rescue.batch!.workers[0]
    expect(lost.work).toBe('refining')
    expect(s.g.workshop?.lanes.some(l => l.seat?.personIndex === lost.id)).toBe(false)
    expect(s.personFree(lost.id, 'jobs')).toBe(false)
  })

  it('损坏的在制账和同一居民重复上岗均被拒读', () => {
    const r = fixture()
    r.command('contract', sign)
    r.advance(600000)
    const broken = structuredClone(r.g)
    const [a, b] = broken.workshop!.lanes
    b.seat!.personIndex = a.seat!.personIndex
    expect(() => cleanPlayerStationGame(broken)).toThrow()
    const bad = structuredClone(r.g)
    bad.workshop!.lanes[0].key = 'c999inspect'
    expect(() => cleanPlayerStationGame(bad)).toThrow()
  })

  it('兼容旧版普通居民占用生产线的玩家存档', () => {
    const r = fixture()
    expect(r.command('residentOrders', { ...order, batches: 2 }).ok).toBe(true)
    r.advance(1000)
    const worker = r.g.workshop?.lanes.find(lane => lane.seat)?.seat?.personIndex
    expect(worker).toBeDefined()
    r.g.training.qualifications[worker!] = null

    const restored = cleanPlayerStationGame(structuredClone(r.g))
    expect(restored?.workshop?.lanes.some(lane => lane.seat?.personIndex === worker)).toBe(true)
  })
})
