import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { addModule, fitModule } from '../src/equipment'
import { addShipToFleet } from '../src/fleetBook'
import { ensureMarket } from '../src/market/initialize'
import { createInitialState } from '../src/state'
import { MAINTENANCE_ITEM, MAINTENANCE_UNITS, newAssociation, TRIAL_UNITS } from '../src/playerStation/associationModel'
import { cleanPlayerStationGame, createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { supplyReadiness } from '../src/playerStation/handoverSupply'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { stationProsperity } from '../src/playerStation/prosperity'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import type { PlayerFacilityKind } from '../src/playerStation/types'

const ctx = buildSimContext()
const blueprintId = 'bp-' + MAINTENANCE_ITEM
const metal = 'min-tritanium', ore = 'ore-veldspar'
const ready = { life: true, production: true, association: true }

function fixture(residents = 2, extra: PlayerFacilityKind[] = []) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261226 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.learnedRecipes = [blueprintId]
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = true
  g.development.expanded = true
  g.history.refiningPeak = 1
  const kinds: PlayerFacilityKind[] = ['power', 'life-support', 'service', 'manufacturing', ...extra]
  g.station.cells = kinds.map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  for (const p of g.population.people.slice(0, residents)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  if (residents > 0) g.training.qualifications[0] = 'engineer'
  for (const project of ALL_STATION_RESEARCH) {
    const completed = { progressMs: project.durationMs, completed: true }
    if (project.id === g.research.projectId) Object.assign(g.research, completed)
    else g.research.archives[project.id] = completed
  }
  g.crew.sequence = 1
  g.association = { ...newAssociation(), contacted: true, callsign: '晨星', delivered: TRIAL_UNITS,
    route: { durationMs: 1000, capacityM3: 7000 }, escorted: true, teamIds: ['crew-1'], teamNames: ['一队'],
    maintenance: MAINTENANCE_UNITS, partner: true, producer: 0 }
  const rt = new PlayerStationGameRuntime(state, ctx)
  const { input } = rt.manufacturingHost.recipe(blueprintId)!
  state.warehouse.items = { ...input }
  const command = (domain: string, action: object) => expect(rt.command(domain, action)).toEqual({ ok: true })
  const make = (plan: object = { batches: 1 }) =>
    command('manufacturing', { kind: 'assign', cellIndex: 3, personIndex: 0, blueprintId, ...plan })
  const check = () => supplyReadiness(rt)
  return { state, g, rt, input, command, make, check }
}

describe('交班供养和协会往来', () => {
  it('空工位有原料和人即可补产，未开商业自提，重复读取不改状态', () => {
    const { state, check } = fixture()
    const before = structuredClone(state)
    expect(check()).toEqual(ready)
    expect(check()).toEqual(ready)
    expect(state).toEqual(before)
  })

  it('180 常住、50 建筑和 20 站级的合成站回读后满足经营条件，八项纪事不作前置', () => {
    const { g, state } = fixture(180, [...Array<PlayerFacilityKind>(4).fill('power'), ...Array<PlayerFacilityKind>(17).fill('life-support')])
    g.development.outer = true
    for (const cell of g.station.cells) {
      if (cell.kind === 'power' || cell.kind === 'life-support') g.development.levels[cell.cellIndex] = 2
    }
    const copy = new PlayerStationGameRuntime({ ...state, playerStation: cleanPlayerStationGame(structuredClone(g)) }, ctx)
    copy.validateContext()
    expect(copy.g.campaign.achieved).toEqual([])
    expect(stationProsperity(copy)).toMatchObject({ residents: 180, buildings: 50, stationLevel: 20, total: 250 })
    expect(supplyReadiness(copy)).toEqual(ready)
  })

  it.each([0, 1, 2])('供电、生命维持或服务中心第 %i 格停用时定位到该格', cellIndex => {
    const { command, check } = fixture()
    command('station', { kind: 'toggle', cellIndex })
    expect(check()).toMatchObject({ life: false, reason: 'power', cellIndex })
    command('station', { kind: 'toggle', cellIndex })
    expect(check()).toEqual(ready)
  })

  it('在途预留占床位，未复苏人口不占，待救和紧急避难都阻止交班', () => {
    const { rt, g, check } = fixture()
    const { capacity } = rt.populationView()
    for (const p of g.population.people.slice(2, capacity)) p.status = 'receiving'
    expect(check()).toEqual(ready)
    g.population.people[capacity].status = 'protected'
    expect(check()).toMatchObject({ life: false, reason: 'residents' })
    g.population.people[capacity].status = 'dormant'
    g.siege.rescue.batch = { takenAt: 0, source: 0, guards: 1, chased: false, sheltered: [],
      workers: [{ id: 0, cell: 3, slot: 0, work: 'manufacturing' }] }
    expect(check()).toMatchObject({ life: false, reason: 'residents' })
    g.siege.rescue.batch.sheltered.push(0)
    expect(check()).toMatchObject({ life: false, reason: 'residents' })
  })

  it('护送后仍需完成真实维护交付，交付后不用再挂卖单', () => {
    const { rt, g, state, input, make, check } = fixture()
    const a = g.association!
    a.partner = false
    a.maintenance = 0
    delete a.producer
    a.handover = { reserve: 0, stock: 0 }
    expect(check()).toEqual({ life: true, production: true, association: false, reason: 'association' })
    rt.host.give(input)
    make()
    rt.advance(rt.manufacturingView().runs[0].remainingMs)
    expect(a.partner).toBe(true)
    expect(state.warehouse.items[MAINTENANCE_ITEM] ?? 0).toBe(0)
    expect(check()).toEqual(ready)
  })
})

describe('交班时的民用修理组件产能', () => {
  it('旧库存和历史产量不能替代设备、补给研究或蓝图资格', () => {
    const { state, g, check } = fixture()
    state.warehouse.items[MAINTENANCE_ITEM] = MAINTENANCE_UNITS
    g.history.manufacturingPeak = 100
    state.learnedRecipes = []
    expect(check()).toMatchObject({ production: false, reason: 'industry' })
    state.learnedRecipes = [blueprintId]
    delete g.research.archives['station-supplies']
    expect(check()).toMatchObject({ production: false, reason: 'industry' })
    const empty = fixture(6)
    empty.g.station.cells.pop()
    expect(empty.check()).toEqual({ life: true, production: false, association: true, reason: 'industry' })
  })

  it('一个居民不能同时操作两个制造工位，也不能从另一个岗位临时借用', () => {
    const { g, make, check } = fixture(1)
    make()
    g.development.levels[3] = 2
    g.manufacturing.runs.push({ ...g.manufacturing.runs[0], slot: 1 })
    expect(check()).toMatchObject({ production: false, reason: 'crew' })
    g.manufacturing.runs.pop()
    g.training.active = { personIndex: 0, course: 'engineer', progressMs: 0, paused: false }
    expect(check()).toMatchObject({ production: false, reason: 'crew' })
  })

  it('库存目标刚好达标时认可待命，库存消耗后仍需能补产', () => {
    const { rt, g, state, make, check, input } = fixture(1)
    make({ target: MAINTENANCE_UNITS })
    expect(check()).toEqual(ready)
    rt.advance(rt.manufacturingView().runs[0].remainingMs)
    expect(g.manufacturing.runs[0].targetReached).toBe(true)
    expect(rt.host.available(metal)).toBe(0)
    expect(check()).toEqual(ready)
    state.warehouse.items[MAINTENANCE_ITEM]--
    expect(check()).toMatchObject({ production: false, reason: 'materials', cellIndex: 3 })
    rt.host.give(input)
    expect(rt.command('training', { kind: 'enqueue', course: 'engineer' })).toEqual({ ok: true })
    expect(check()).toEqual(ready)
  })

  it('停用、损坏和暂停的工位不能工作，另一完好工位可接替', () => {
    const { g, make, command, check } = fixture()
    g.training.qualifications[1] = 'engineer'
    make()
    command('manufacturing', { kind: 'pause', cellIndex: 3 })
    expect(check()).toMatchObject({ production: false, reason: 'industry', cellIndex: 3 })
    g.development.levels[3] = 2
    expect(check()).toEqual(ready)
    g.siege.damage.light.push({ cellIndex: 3, slot: 1, until: 600000 })
    expect(check()).toMatchObject({ production: false, reason: 'industry' })
    g.station.cells.push({ cellIndex: 4, kind: 'manufacturing', enabled: false })
    expect(check().production).toBe(false)
    g.station.cells[4].enabled = true
    expect(check()).toEqual(ready)
    g.development.damaged.push(4)
    expect(check().production).toBe(false)
  })

  it('按派工时的料单和留存量算整批，原工人冲突时仅允许有资格的替班', () => {
    const { state, g, make, command, check } = fixture()
    make({ batches: 1, shortage: 'return', reserve: { [metal]: 1 } })
    expect(g.manufacturing.runs[0].waitingFor).toBe(0)
    state.skills.trained.materials = 5
    expect(check()).toMatchObject({ production: false, reason: 'materials' })
    command('training', { kind: 'enqueue', course: 'engineer' })
    state.warehouse.items[metal]++
    expect(check()).toEqual(ready)
    g.training.qualifications[1] = 'researcher'
    command('manufacturing', { kind: 'shift', mode: 'handoff', cellIndex: 3 })
    expect(check()).toEqual(ready)
    g.training.qualifications[1] = null
    const before = structuredClone(state)
    expect(check()).toEqual(ready)
    expect(state).toEqual(before)
  })

  it('先完成一批精炼再让电，停电或暂停的工单不能补料', () => {
    const { rt, state, g, make, command, check } = fixture(2, ['refinery', 'life-support', 'life-support'])
    const { batchUnits } = rt.refiningHost.recipe(ore)!
    state.warehouse.items[ore] = batchUnits
    g.training.qualifications[1] = 'engineer'
    command('refining', { kind: 'assign', cellIndex: 4, personIndex: 1, itemId: ore, batches: 1 })
    make()
    expect(rt.manufacturingView().runs[0].blocked).toBe('power')
    expect(check()).toEqual(ready)
    state.warehouse.items[metal]--
    expect(check()).toEqual(ready)
    command('refining', { kind: 'pause', cellIndex: 4 })
    expect(check()).toMatchObject({ production: false, reason: 'materials' })
    command('refining', { kind: 'resume', cellIndex: 4 })
    rt.advance(rt.refiningView().runs[0].remainingMs)
    expect(rt.manufacturingView().runs[0].blocked).toBeUndefined()
    expect(check()).toEqual(ready)
    g.station.cells.push({ kind: 'warning', cellIndex: 7, enabled: true })
    g.plan = { priority: [7], queue: [], paused: false }
    expect(check()).toMatchObject({ life: true, production: false, reason: 'power', cellIndex: 3 })
  })

  it('待机耗电够用但开工会断电时不能交班', () => {
    const { rt, check } = fixture(2, ['life-support', 'life-support', 'warning'])
    rt.g.plan = { priority: [6], queue: [], paused: false }
    expect(rt.operational(3)).toBe(true)
    expect(check()).toMatchObject({ life: true, reason: 'power', cellIndex: 3 })
  })

  it('同一份原料不能抵两条线的用量，其他产品也不能代替民用组件', () => {
    const { rt, g, command, check } = fixture()
    const other = 'bp-part-armor-plate'
    g.training.qualifications[1] = 'engineer'
    command('manufacturing', { kind: 'assign', cellIndex: 3, personIndex: 1, blueprintId: other, batches: 1 })
    expect(check()).toMatchObject({ production: false, reason: 'industry' })
    g.development.levels[3] = 2
    expect(check()).toMatchObject({ production: false, reason: 'materials' })
    rt.host.give(rt.manufacturingHost.recipe(other)!.input)
    expect(check()).toEqual(ready)
  })

  it('两座工位同时补到同一库存目标，只计一次缺口', () => {
    const { rt, g, state, input, command, check } = fixture(3, ['refinery'])
    g.development.levels[4] = 2
    const { batchUnits } = rt.refiningHost.recipe(ore)!
    const output = rt.refiningHost.output(ore, batchUnits)[metal]
    state.warehouse.items[ore] = batchUnits * 4
    state.warehouse.items[metal] -= output * 2 + 1
    g.training.qualifications[1] = g.training.qualifications[2] = 'engineer'
    for (const slot of [0, 1]) {
      command('refining', { kind: 'assign', cellIndex: 4, slot, personIndex: slot + 1, itemId: ore,
        targetItemId: metal, target: input[metal] - 1 })
    }
    expect(check()).toMatchObject({ production: false, reason: 'materials' })
    rt.advance(rt.refiningView().runs[0].remainingMs)
    expect(rt.host.available(metal)).toBe(input[metal] - 1)
    expect(check().reason).toBe('materials')
  })

  it('有回岗安排且短工能收尾时认可错峰，短工暂停时不借用同一个人', () => {
    const { rt, state, g, make, command, check } = fixture(1, ['refinery'])
    make()
    command('population', { kind: 'handover', work: 'manufacturing', cellIndex: 3, slot: 0, mode: 'leave' })
    state.warehouse.items[ore] = rt.refiningHost.recipe(ore)!.batchUnits
    command('refining', { kind: 'assign', cellIndex: 4, personIndex: 0, itemId: ore, batches: 1 })
    expect(g.population.handovers?.[0].stage).toBe('away')
    expect(check()).toEqual(ready)
    command('refining', { kind: 'pause', cellIndex: 4 })
    expect(check()).toMatchObject({ production: false, reason: 'crew' })
    command('refining', { kind: 'resume', cellIndex: 4 })
    rt.advance(rt.refiningView().runs[0].remainingMs)
    expect(g.manufacturing.runs[0].personIndex).toBe(0)
    expect(check()).toEqual(ready)
  })

  it('返航矿石必须有整批、有可执行的精炼工位才能补上料差', () => {
    const { rt, g, state, command, check } = fixture(3, ['refinery'])
    g.training.qualifications[1] = 'engineer'
    const shipId = addShipToFleet(state, 'sandcat')
    addModule(state, 'mod-miner-1', 1)
    expect(fitModule(state, 'mod-miner-1', ctx, { shipId }).ok).toBe(true)
    const { batchUnits } = rt.refiningHost.recipe(ore)!
    state.fleet[shipId].cargo = { [ore]: batchUnits }
    state.warehouse.items[metal]--
    command('mining', { kind: 'assign', shipId, personIndex: 2, beltId: rt.belts()[0].id })
    command('refining', { kind: 'assign', cellIndex: 4, personIndex: 1, itemId: ore, batches: 1 })
    const run = g.mining.runs[0]
    if (run.phase === 'departure') rt.advance(run.durationMs)
    expect(check().reason).toBe('materials')
    command('mining', { kind: 'stop', shipId })
    expect(run.phase).toBe('returning')
    expect(check()).toEqual(ready)
    run.cargo[ore]--
    expect(check().reason).toBe('materials')
    run.cargo[ore]++
    command('refining', { kind: 'pause', cellIndex: 4 })
    expect(check().reason).toBe('materials')
    command('refining', { kind: 'resume', cellIndex: 4 })
    rt.advance(run.durationMs)
    rt.advance(rt.refiningView().runs[0].remainingMs)
    expect(check()).toEqual(ready)
  })

  it('外售出港不算补货，只计真实返航的未售材料', () => {
    const { state, g, rt, check, command } = fixture()
    ensureMarket(state, ctx)
    state.market.npcBuy[metal] = [{ qty: 20, price: 100, expiresAtGameMs: 9000000 }]
    const start = () => command('trade', { kind: 'start', order: 'surplus', pickup: true, risk: 'open',
      itemId: metal, quantity: 1, price: 1, budget: 10000, trips: 1, reserve: 0 })
    start()
    expect(check().reason).toBe('materials')
    command('trade', { kind: 'stop' })
    expect(check()).toEqual(ready)
    rt.advance(g.trade!.leg!.durationMs)
    start()
    rt.advance(g.trade!.leg!.durationMs)
    expect(g.trade?.leg).toMatchObject({ phase: 'returning', filled: 1 })
    expect(check().reason).toBe('materials')
  })

  it('按实际回收运单核补货数量和船锁，不把尚未出发或运往来源站的货算入共仓', () => {
    const { state, g, input, command, check } = fixture()
    state.warehouse.items[metal] = 0
    g.station.recoveryMaterials[metal] = input[metal]
    expect(check()).toMatchObject({ production: false, reason: 'materials' })
    const shipId = addShipToFleet(state, 'whale-king')
    command('recover', { shipId })
    const before = structuredClone(state)
    expect(check()).toEqual(ready)
    expect(state).toEqual(before)
    g.delivery!.cargo[metal]--
    expect(check().reason).toBe('materials')
    g.delivery!.cargo[metal]++
    g.delivery!.target = 'source'
    expect(check().reason).toBe('materials')
    g.delivery!.target = 'recovery'
    delete g.shipLocks[shipId]
    expect(check().reason).toBe('materials')
  })
})
