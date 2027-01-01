import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { serializeSaveFile, loadSaveFile } from '../src/save'
import { createPlayerStationGame, cleanPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import type { PlayerFacilityKind } from '../src/playerStation/types'
import { ALL_STATION_RESEARCH, EXPERIMENT_RESEARCH } from '../src/playerStation/research'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { CREW_QUALIFICATION_MS } from '../src/playerStation/crew'
import { developmentBill, developmentSpec, stationSlots } from '../src/playerStation/development'
import { BATTERY_CAPACITY, batteryView, batteryNext } from '../src/playerStation/stationBattery'
import { transferOptions } from '../src/playerStation/stationTransfer'
import { supplyReadiness } from '../src/playerStation/handoverSupply'
import { dockNext, dockView, dockRequests, dockBuilding, shipFactor, RESTOCK_MS } from '../src/playerStation/dock'
import { damageView, hitStation } from '../src/playerStation/siegeDamage'
import { takeCaptives } from '../src/playerStation/siegeRescue'
import { HOUR } from '../src/playerStation/masteryRate'
import { WORK_BOOSTS } from '../src/workBoostModel'

const ctx = buildSimContext(), minute = 60_000, ammo = 'ammo-kinetic-l'
function station(...extra: PlayerFacilityKind[]) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261227 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = g.development.expanded = true
  const cells: PlayerFacilityKind[] = ['power', 'life-support', 'service', ...extra]
  g.station.cells = cells.map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  for (const p of g.population.people.slice(0, 6)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  g.training.qualifications[5] = 'engineer'
  for (const p of [...ALL_STATION_RESEARCH, ...EXPERIMENT_RESEARCH.filter(p => p.category === 'engineering')]) {
    const done = { progressMs: p.durationMs, completed: true }
    if (p.id === g.research.projectId) Object.assign(g.research, done)
    else if (p.id !== 'station-dispatch') g.research.archives[p.id] = done
  }
  for (const id of ctx.items.keys()) state.warehouse.items[id] = 2_000_000
  return new Runtime(state, ctx)
}
function reload(rt: Runtime) {
  const { state } = loadSaveFile(serializeSaveFile(rt.state, 0))
  expect(state.playerStation).toEqual(rt.g)
  const next = new Runtime(state, ctx)
  next.validateContext()
  return next
}
function ship(rt: Runtime) { return addShipToFleet(rt.state, 'sh-falconet') }
function crew(rt: Runtime, count: number) {
  const shipIds = Array.from({ length: count }, () => {
    const shipId = ship(rt)
    expect(rt.command('crew', { kind: 'create', shipId })).toMatchObject({ ok: true })
    Object.assign(rt.g.crew.teams.at(-1)!, { activity: 'idle', qualificationMs: CREW_QUALIFICATION_MS })
    return shipId
  })
  const teamIds = rt.g.crew.teams.map(t => t.id)
  rt.state.standingsEarned = { dsi: 20 }
  expect(rt.command('security', { kind: 'save-template', slot: 0, teamIds })).toEqual({ ok: true })
  return { shipIds, teamIds }
}

describe('站体工程 · 在原建筑内加装', () => {
  it.each([
    ['power', 'battery', 'station-battery'],
    ['berth', 'install', 'station-double-berth'],
    ['shipyard', 'install', 'station-twin-yard'],
  ] as const)('%s 需科技、材料、工程师及工时，完工不增加格数', (facility, kind, id) => {
    let rt = station(facility)
    const tech = rt.g.research.archives[id]
    delete rt.g.research.archives[id]
    const action = { kind, cellIndex: 3 }
    const prior = structuredClone(rt.state.warehouse.items)
    expect(rt.command('development', action)).toMatchObject({ ok: false, reason: 'research' })
    rt.g.research.archives[id] = tech
    const spec = developmentSpec(kind, 3, rt.developmentHost)!
    const price = developmentBill(kind, 3, rt.developmentHost)!
    expect(spec.technology).toBe(id)
    expect(rt.state.warehouse.items).toEqual(prior)
    rt.g.training.qualifications[5] = null
    expect(rt.command('development', action)).toMatchObject({ ok: false, reason: 'engineer' })
    rt.g.training.qualifications[5] = 'engineer'
    expect(rt.command('development', action)).toEqual({ ok: true })
    for (const [key, amount] of Object.entries(price)) expect(rt.host.available(key)).toBe(prior[key] - amount)
    expect(rt.view().power.constructionDemand).toBe(spec.power)
    rt.advance(spec.durationMs - 1)
    rt = reload(rt)
    expect(rt.g.development.projects).toHaveLength(1)
    rt.advance(1)
    expect(rt.g.station.cells).toHaveLength(4)
    expect(rt.g.development.projects).toHaveLength(0)
    expect(stationSlots(rt.g.development, 3)).toBe(kind === 'battery' ? 1 : 2)
    if (kind === 'battery') expect(rt.g.development.batteries?.[3]).toEqual({ charge: 0 })
    expect(rt.command('development', action).ok).toBe(false)
    reload(rt)
  })
  it('余电只充一次，失去电源后限时维持供养，不能接人、开工或通过交班供电', () => {
    let rt = station('manufacturing')
    rt.g.development.batteries = { 0: { charge: 0 } }
    const surplus = rt.view().power.supply - rt.view().power.demand
    rt.advance(5001)
    expect(rt.g.development.batteries[0].charge).toBe(5001 * surplus)
    rt.advance(HOUR)
    expect(rt.g.development.batteries[0].charge).toBe(BATTERY_CAPACITY)
    rt.g.development.damaged.push(0)
    const view = batteryView(rt)!
    expect(view).toMatchObject({ lifePower: 8, supported: 6 })
    expect(rt.ready()).toBe(false)
    expect(rt.view().power).toMatchObject({ populationCapacity: 0, supply: 0 })
    expect(rt.populationView().freeBeds).toBe(0)
    expect(supplyReadiness(rt)).toMatchObject({ life: false, reason: 'power' })
    expect(rt.command('development', { kind: 'install', cellIndex: 3 }).ok).toBe(false)
    rt.advance(view.remainingMs - 1)
    rt = reload(rt)
    expect(batteryNext(rt)).toBe(1)
    rt.advance(1)
    expect(batteryView(rt)).toMatchObject({ charge: 0, lifePower: 0, supported: 0 })
  })
  it('供电中断只接回已预留床位的人，余下计划等恢复供电后再跑', () => {
    let rt = station()
    rt.g.development.levels[1] = 2
    rt.g.development.batteries = { 0: { charge: BATTERY_CAPACITY } }
    const shipId = addShipToFleet(rt.state, 'whale-king')
    expect(rt.command('population', { kind: 'start', shipId, count: 2 })).toEqual({ ok: true })
    rt.advance(4 * minute)
    expect(rt.g.population.trip).toMatchObject({ slots: 2, people: [6], phase: 'processing' })
    rt.g.development.damaged = [0]
    expect(rt.populationView()).toMatchObject({ freeBeds: 0, lanes: 1, reserved: 1 })
    rt.advance(11 * minute)
    rt = reload(rt)
    rt.advance(6 * minute)
    expect(rt.populationView()).toMatchObject({ residents: 7, reserved: 0, lanes: 0 })
    expect(rt.g.population.plan?.remaining).toBe(1)
    expect(rt.g.population.trip).toBeUndefined()
    rt.g.development.damaged = []
    rt.advance(20 * minute)
    expect(rt.populationView().residents).toBe(8)
    expect(rt.g.population.plan).toBeUndefined()
    reload(rt)
  })
  it('授权抢修独立耗电，旧档无电仍能抢修，断续供电与一次推进相同', () => {
    const rt = station()
    rt.g.development.batteries = { 0: { charge: BATTERY_CAPACITY } }
    rt.g.development.damaged.push(0)
    expect(rt.command('development', { kind: 'repair', cellIndex: 0 })).toEqual({ ok: true })
    rt.advance(minute)
    expect(rt.g.development.projects[0].progressMs).toBe(minute)
    const order = { kind: 'rescue-power', cellIndex: 0, enabled: true }
    expect(rt.command('development', order)).toEqual({ ok: true })
    const next = batteryNext(rt)
    expect(next).toBe(7 * minute)
    expect(damageView(rt).heavy[0].remainingMs).toBe(next)
    const split = reload(rt)
    rt.advance(next)
    split.advance(1001)
    const loaded = reload(split)
    loaded.advance(next - 1001)
    expect(loaded.g.development).toEqual(rt.g.development)
    expect(rt.g.development.damaged).toEqual([])
    expect(rt.g.development.batteries[0].charge).toBe(BATTERY_CAPACITY - minute * 8 - next * 12)
    const noPower = station()
    noPower.g.development.damaged.push(0)
    expect(noPower.command('development', { kind: 'repair', cellIndex: 0 }).ok).toBe(true)
    noPower.advance(15 * minute)
    expect(noPower.g.development.damaged).toEqual([])
  })
  it('只有授权电池支援抢修，耗尽后切回常速，供养继续消耗其余电池', () => {
    const rt = station('power')
    rt.g.development.batteries = { 0: { charge: 4 * minute, rescue: true }, 3: { charge: BATTERY_CAPACITY } }
    rt.g.development.damaged = [0, 3]
    expect(rt.command('development', { kind: 'repair', cellIndex: 0 }).ok).toBe(true)
    expect(damageView(rt).heavy[0].remainingMs).toBe(14 * minute)
    expect(batteryNext(rt)).toBe(minute)
    rt.advance(minute)
    expect(rt.g.development.projects[0].progressMs).toBe(2 * minute)
    expect(rt.g.development.batteries[0].charge).toBe(0)
    expect(rt.g.development.batteries[3].charge).toBe(BATTERY_CAPACITY - 8 * minute)
    expect(batteryView(rt)).toMatchObject({ lifePower: 8, repairPower: 0 })
    const split = reload(rt)
    split.advance(13 * minute)
    expect(split.g.development.damaged).toEqual([3])
    expect(split.g.development.batteries![3].charge).toBe(BATTERY_CAPACITY - 8 * 14 * minute)
  })
  it('存档拒绝超容量、非电源格、无科技授权和额外工位', () => {
    const { g } = station('berth')
    const clean = () => cleanPlayerStationGame(structuredClone(g))
    g.development.batteries = { 0: { charge: BATTERY_CAPACITY + 1 } }
    expect(clean).toThrow()
    g.development.batteries = { 1: { charge: 0 } }
    expect(clean).toThrow()
    g.development.batteries = { 0: { charge: 0, rescue: true } }
    delete g.research.archives['station-transfer']
    delete g.research.archives['station-rescue-power']
    expect(clean).toThrow()
    delete g.development.batteries
    g.development.levels[3] = 3
    expect(clean).toThrow()
  })
})

describe('站体工程 · 故障工位转产', () => {
  it('转产命令复核居民单已占用的工位，空出后才允许移交', () => {
    const rt = station('manufacturing', 'manufacturing')
    rt.g.training.qualifications[0] = 'engineer'
    rt.state.learnedRecipes = ['bp-repairkit-civ']
    rt.g.history.refiningPeak = 1
    expect(rt.command('manufacturing', { kind: 'assign', cellIndex: 3, slot: 0, personIndex: 5, batches: 3,
      blueprintId: 'bp-part-circuit' }).ok).toBe(true)
    rt.advance(13)
    rt.g.development.damaged.push(3)
    expect(rt.command('residentOrders', { kind: 'create', industry: 'manufacturing', recipe: 'bp-repairkit-civ', batches: 3 }).ok).toBe(true)
    expect(rt.g.workshop?.lanes[0].seat).toMatchObject({ cellIndex: 4, slot: 0 })
    const move = { kind: 'transfer', work: 'manufacturing', cellIndex: 3, slot: 0, toCell: 4, toSlot: 0 }
    expect(transferOptions(rt)[0].targets).toEqual([])
    expect(rt.command('development', move)).toMatchObject({ ok: false, reason: 'facility' })
    expect(rt.g.manufacturing.runs[0].cellIndex).toBe(3)
    expect(rt.command('residentOrders', { kind: 'pause', id: 1 }).ok).toBe(true)
    expect(rt.command('development', move)).toEqual({ ok: true })
    expect(rt.g.manufacturing.runs[0].cellIndex).toBe(4)
    reload(rt)
  })
  it.each(['refining', 'manufacturing'] as const)('%s 保留本批进度、已完成批数、暂停和原设施战损，仅向另一同类空位移交一次', work => {
    const kind = work === 'refining' ? 'refinery' : 'manufacturing'
    let rt = station(kind, kind, 'service')
    const recipe = work === 'refining' ? { itemId: [...ctx.items.values()].find(i => i.refine?.length)!.id } : { blueprintId: 'bp-part-circuit' }
    const assign = { kind: 'assign', cellIndex: 3, slot: 0, personIndex: 5, batches: 3, ...recipe }
    expect(rt.command(work, assign)).toEqual({ ok: true })
    const order = { kind: 'transfer', work, cellIndex: 3, slot: 0, toCell: 4, toSlot: 0 }
    expect(rt.command('development', order).ok).toBe(false)
    rt.advance(rt.g[work].runs[0].cycleMs + 13)
    expect(rt.g[work].runs[0]).toMatchObject({ batchesDone: 1 })
    expect(rt.command(work, { kind: 'pause', cellIndex: 3 }).ok).toBe(true)
    rt.g.development.damaged = [3]
    rt.g.frontier.disruption = { service: 'industry', until: rt.g.security.clockMs + minute }
    expect(rt.command('development', order).ok).toBe(false)
    delete rt.g.frontier.disruption
    expect(rt.command('development', { ...order, toCell: 5 }).ok).toBe(false)
    expect(rt.command('development', { ...order, toSlot: 1 }).ok).toBe(false)
    expect(transferOptions(rt)[0].targets).toEqual([{ toCell: 4, toSlot: 0 }])
    const original = structuredClone(rt.g[work].runs[0])
    const stock = structuredClone(rt.state.warehouse.items)
    expect(rt.command('development', order)).toEqual({ ok: true })
    expect(rt.command('development', order).ok).toBe(false)
    expect(rt.state.warehouse.items).toEqual(stock)
    rt = reload(rt)
    expect(rt.g[work].runs).toEqual([{ ...original, cellIndex: 4 }])
    expect(rt.g.development.damaged).toEqual([3])
    expect(rt.command(work, { kind: 'resume', cellIndex: 4 }).ok).toBe(true)
    rt.advance(original.cycleMs * 3)
    expect(rt.g[work].runs[0].batchesDone).toBe(3)
  })
})

describe('站体工程 · 双席双船台和返港补给', () => {
  const kit = { kind: 'kit', template: 0, itemId: ammo, target: 40, limit: 15, confirm: true }
  it('未解锁、物品无效或数量不合法均不登记授权，存档拒绝篡改的模板和超额余量', () => {
    const rt = station('berth')
    crew(rt, 1)
    const tech = rt.g.research.archives['station-kit']
    delete rt.g.research.archives['station-kit']
    expect(rt.command('dock', kit)).toMatchObject({ ok: false, reason: 'research' })
    rt.g.research.archives['station-kit'] = tech
    for (const change of [{ limit: 0 }, { target: 0.1 }, { target: NaN }, { itemId: 'part-circuit' }])
      expect(rt.command('dock', { ...kit, ...change }).ok).toBe(false)
    expect(rt.g.dock?.kits).toBeUndefined()
    expect(rt.command('dock', kit).ok).toBe(true)
    const copy = structuredClone(rt.g)
    copy.dock!.kits![0].remaining[0] = kit.limit + 1
    expect(() => cleanPlayerStationGame(copy)).toThrow()
    copy.dock!.kits![0].remaining[0] = 0
    copy.dock!.kits![0].shipIds[0] = 'invalid'
    expect(() => cleanPlayerStationGame(copy)).toThrow()
  })
  it('一份模板多种耗材，按船限额开单，缺货续做，跨档不重复扣，撤销不动已开工工单', () => {
    let rt = station('berth')
    const { shipIds } = crew(rt, 2)
    rt.g.development.levels[3] = 2
    rt.state.fleet[shipIds[0]].cargo[ammo] = 36
    rt.state.warehouse.items[ammo] = 10
    expect(rt.command('dock', { ...kit, confirm: false }).ok).toBe(false)
    expect(rt.command('dock', { ...kit, template: 1 }).ok).toBe(false)
    expect(rt.command('dock', kit)).toEqual({ ok: true })
    expect(rt.command('dock', kit).ok).toBe(false)
    expect(rt.g.dock?.runs).toMatchObject([{ count: 4 }, { count: 6, slot: 1 }])
    expect(rt.host.available(ammo)).toBe(0)
    expect(rt.command('dock', { ...kit, itemId: 'repairkit-civ', target: 1 }).ok).toBe(true)
    rt = reload(rt)
    rt.advance(RESTOCK_MS)
    expect(rt.g.dock?.runs).toMatchObject([{ itemId: 'repairkit-civ' }, { itemId: 'repairkit-civ' }])
    expect(rt.command('dock', { kind: 'kit-stop', template: 0, itemId: 'repairkit-civ' }).ok).toBe(true)
    rt.state.warehouse.items[ammo] = 100
    rt.advance(2 * RESTOCK_MS)
    expect(shipIds.map(id => rt.state.fleet[id].cargo[ammo])).toEqual([40, 15])
    expect(shipIds.map(id => rt.state.fleet[id].cargo['repairkit-civ'])).toEqual([1, 1])
    expect(rt.host.available(ammo)).toBe(91)
    const saved = reload(rt)
    saved.advance(HOUR)
    expect(saved.g.dock?.runs).toEqual([])
    expect(saved.host.available(ammo)).toBe(91)
    expect(saved.command('security', { kind: 'delete-template', slot: 0 }).ok).toBe(true)
    expect(saved.g.dock?.kits).toBeUndefined()
    reload(saved)
  })
  it('外派中授权等待返港，二次出港后重置本趟上限，取消不立刻重开', () => {
    let rt = station('berth')
    const { teamIds, shipIds: [uid] } = crew(rt, 1)
    const escort = { kind: 'start', missionKind: 'escort', route: 'local', teamIds }
    expect(rt.command('security', escort)).toEqual({ ok: true })
    expect(rt.command('dock', kit)).toEqual({ ok: true })
    expect(rt.g.shipLocks[uid]).toBe('security')
    expect(rt.g.dock?.runs).toEqual([])
    rt.advance(31 * minute)
    expect(rt.g.shipLocks[uid]).toBe('dock')
    rt = reload(rt)
    rt.advance(RESTOCK_MS)
    expect(rt.state.fleet[uid].cargo[ammo]).toBe(15)
    expect(rt.command('security', escort)).toEqual({ ok: true })
    expect(rt.g.dock?.kits?.[0].remaining).toEqual([15])
    rt.advance(minute)
    expect(rt.command('security', { kind: 'stop' })).toEqual({ ok: true })
    expect(rt.g.shipLocks[uid]).toBe('security')
    rt.advance(minute)
    expect(rt.g.dock?.runs).toMatchObject([{ shipId: uid, count: 15 }])
    const stock = rt.host.available(ammo)
    expect(rt.command('dock', { kind: 'cancel', cellIndex: 3 }).ok).toBe(true)
    rt.advance(RESTOCK_MS)
    expect(rt.g.dock?.runs).toEqual([])
    expect(rt.host.available(ammo)).toBe(stock + 15)
    expect(rt.state.fleet[uid].cargo[ammo]).toBe(15)
  })
  it('并行整备独立占人、占船和用电。第一席暂停时只损坏第二席，取消只退对应单', () => {
    let rt = station('berth')
    const order = { kind: 'restock', cellIndex: 3, itemId: ammo, target: 40, limit: 15 }
    const one = ship(rt), two = ship(rt)
    const stock = rt.host.available(ammo)
    expect(rt.command('dock', { ...order, shipId: one }).ok).toBe(true)
    expect(rt.command('dock', { ...order, shipId: two }).ok).toBe(false)
    rt.g.development.levels[3] = 2
    expect(rt.command('dock', { ...order, shipId: one }).ok).toBe(false)
    expect(rt.command('dock', { ...order, shipId: two }).ok).toBe(true)
    expect(rt.command('dock', { kind: 'cancel', cellIndex: 3, slot: null }).ok).toBe(false)
    expect(dockRequests(rt.g)).toEqual([3, 3])
    expect(rt.view().power.runningDemand).toBe(16)
    expect(rt.command('dock', { kind: 'pause', cellIndex: 3, slot: 0 }).ok).toBe(true)
    hitStation(rt, { light: true, heavy: false }, 1)
    expect(rt.g.siege.damage.light[0]).toMatchObject({ cellIndex: 3, slot: 1 })
    expect(dockRequests(rt.g)).toEqual([])
    rt = reload(rt)
    expect(rt.command('dock', { kind: 'cancel', cellIndex: 3, slot: 1 }).ok).toBe(true)
    expect(rt.g.shipLocks).toEqual({ [one]: 'dock' })
    expect(rt.host.available(ammo)).toBe(stock - 15)
    expect(rt.command('dock', { kind: 'resume', cellIndex: 3, slot: 0 }).ok).toBe(true)
    rt.advance(RESTOCK_MS)
    expect(rt.state.fleet[one].cargo[ammo]).toBe(15)
    expect(rt.state.fleet[two].cargo[ammo]).toBeUndefined()
  })
  it('双船台拒绝缺电、重复槽位和重复图纸。造船只乘一次制造精研和工业药，装货不受影响', () => {
    let rt = station('shipyard', 'power', 'berth')
    const order = { kind: 'ship', cellIndex: 3, blueprintId: 'sbp-once-thresher' }
    rt.g.development.levels[3] = 2
    rt.state.blueprintStock[order.blueprintId] = 1
    rt.state.learnedRecipes.push('sbp-falconet')
    expect(rt.command('dock', order).ok).toBe(true)
    expect(rt.command('dock', order)).toMatchObject({ ok: false, reason: 'license' })
    const second = { ...order, blueprintId: 'sbp-falconet' }
    rt.g.station.cells[4].enabled = false
    expect(rt.command('dock', second)).toMatchObject({ ok: false, reason: 'power' })
    rt.g.station.cells[4].enabled = true
    expect(rt.command('dock', second)).toEqual({ ok: true })
    expect(rt.g.dock?.runs.flatMap(r => r.people)).toEqual([0, 1, 2, 3])
    const corrupt = structuredClone(rt.g)
    corrupt.dock!.runs[1].slot = 0
    expect(() => cleanPlayerStationGame(corrupt)).toThrow()
    rt = reload(rt)
    const uid = ship(rt)
    expect(rt.command('dock', { kind: 'restock', cellIndex: 5, shipId: uid, itemId: ammo, target: 1, limit: 1 }).ok).toBe(true)
    rt.g.research.archives['mastery-make'] = { completed: true, progressMs: 3000 * HOUR }
    rt.state.workBoost = { active: { key: 'industry', remainingMs: HOUR } }
    expect(shipFactor(rt, 3, false)).toBeCloseTo(rt.factor(3, 'ship') / (1.155 * WORK_BOOSTS.industry.rate))
    expect(dockView(rt).runs[2].factor).toBe(rt.factor(5, 'restock'))
    expect(dockBuilding(rt)).toBe(true)
    rt.advance(1001)
    expect(rt.g.dock?.runs[0].progressMs).toBe(rt.g.dock?.runs[1].progressMs)
    expect(rt.command('dock', { kind: 'cancel', cellIndex: 3 }).ok).toBe(true)
    expect(rt.state.blueprintStock[order.blueprintId]).toBe(1)
    expect(rt.command('dock', { kind: 'cancel', cellIndex: 3 }).ok).toBe(false)
    expect(rt.g.dock?.runs[0]).toMatchObject({ slot: 1, blueprintId: second.blueprintId })
    const count = Object.keys(rt.state.fleet).length
    rt.advance(RESTOCK_MS)
    if (dockBuilding(rt)) rt.advance(dockNext(rt))
    expect(Object.keys(rt.state.fleet)).toHaveLength(count + 1)
  })
  it('同格双席被掳的两个工人使用各自的岗位号，读档后仍停工', () => {
    const rt = station('berth')
    rt.g.development.levels = { 0: 3, 1: 3, 3: 2 }
    for (const p of rt.g.population.people.slice(0, 40)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
    rt.g.station.cells.push({ cellIndex: 4, kind: 'life-support', enabled: true })
    rt.g.development.levels[4] = 3
    for (const id of [ship(rt), ship(rt)]) {
      expect(rt.command('dock', { kind: 'restock', cellIndex: 3, shipId: id, itemId: ammo, target: 10, limit: 10 }).ok).toBe(true)
    }
    takeCaptives(rt, { landed: 2, source: 1, warning: false, residents: 40 })
    expect(rt.g.siege.rescue.batch?.workers.map(w => w.slot)).toEqual([0, 1])
    rt.g.siege.closed = true
    rt.g.siege.incidents++
    rt.g.siege.incident = { at: rt.g.security.clockMs, kind: 'raid', captives: 2, damage: 0, source: 1 }
    expect(dockRequests(reload(rt).g)).toEqual([])
  })
  it('工程与泊位显示可操作入口、真实第二席和模板说明，预览不写运行账', async () => {
    const rt = station('berth', 'shipyard')
    rt.g.development.levels[3] = 2
    rt.g.development.batteries = { 0: { charge: 42 } }
    const { shipIds } = crew(rt, 2)
    expect(rt.command('dock', kit).ok).toBe(true)
    const before = structuredClone(rt.g)
    const props = { runtime: rt, text: (id: string) => id, onCommand: () => {} }
    const render = async (panel: string, name: string) => {
      const path = `../../../apps/desktop/src/renderer/src/features/stations/${panel}.tsx`
      const component = await import(/* @vite-ignore */ path)
      return renderToStaticMarkup(createElement(component[name], props))
    }
    const dock = await render('StationDock', 'StationDock')
    expect(dock).toContain('data-dock-slot="1"')
    expect(dock).toContain('ui.scienceEngineering.033')
    expect(dock).toContain('ui.scienceEngineering.035')
    expect(dock).toContain('ui.scienceEngineering.025')
    expect(shipIds).toHaveLength(2)
    const engineering = await render('PlayerStationGameOperations', 'PlayerStationGameDevelopment')
    expect(engineering).toContain('ui.scienceEngineering.006')
    expect(engineering).toContain('ui.scienceEngineering.004')
    expect(rt.g).toEqual(before)
  })
})
