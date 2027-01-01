import { describe, expect, it } from 'vitest'
import { createPlayerStationGame, cleanPlayerStationGame } from '../src/playerStation/gameSave'
import { createStationPopulation, POPULATION_REVIVAL_BILL, POPULATION_RECEIVE_MS, advanceStationPopulation,
  reconcileStationPopulation, stationPopulationView, stationPopulationCommand } from '../src/playerStation/population'
import type { PopulationAction, PopulationHost } from '../src/playerStation/populationTypes'
import { cleanStationPopulation } from '../src/playerStation/populationSave'
import { createStationTraining, stationTrainingCommand, stationTrainingNextEventMs, advanceStationTraining, stationTrainingView,
  stationCourseLoad, cleanStationTraining, type StationTrainingHost, type StationTrainingAction } from '../src/playerStation/training'
import { academyJobs, advanceStationAcademy, cleanStationAcademy, stationAcademyCommand, stationAcademyNextEventMs,
  stationAcademyView, createStationAcademy, type StationAcademyHost } from '../src/playerStation/academy'
import { cleanStationMining, stationMiningCommand, advanceStationMining, type StationMiningHost } from '../src/playerStation/mining'
import { advanceStationRefining, stationRefiningCommand, cleanStationRefining, type StationRefiningHost } from '../src/playerStation/refining'
import { validateStationJobs } from '../src/playerStation/residentJobs'
import { STATION_SOURCE_SIZE } from '../src/playerStation/stationLimits'

const minute = 60_000
const bill = (count: number) => Object.fromEntries(Object.entries(POPULATION_REVIVAL_BILL).map(([id, n]) => [id, n * count]))
function world(size = STATION_SOURCE_SIZE, stock = size) {
  const game = createPlayerStationGame()
  game.discovered = game.active = game.station.built = true
  game.station.cells = [{ kind: 'power', enabled: true, cellIndex: 0 }, { kind: 'life-support', enabled: true, cellIndex: 1 },
    { kind: 'service', enabled: true, cellIndex: 2 }]
  game.population = createStationPopulation(size)
  game.training = createStationTraining(size)
  const inventory = bill(stock)
  const status = { ready: true, capacity: size, dispatch: true, trips: 0, factor: 1 }
  const ship = { available: true, auxiliary: true, location: 'home' as 'home' | 'source', freeM3: 500 }
  const busy = new Set<number>()
  const residents = () => game.population.people.flatMap((p, i) => p.status === 'resident' ? [i] : [])
  const host: PopulationHost = {
    game: () => game, sourceKnown: () => true, reception: () => status, dispatchUnlocked: () => status.dispatch,
    personFree: i => !busy.has(i) && !game.refining.runs.some(run => run.personIndex === i) && game.training.active?.personIndex !== i,
    ship: () => ship, claimShip: id => {
      if (!ship.available) return false
      ship.available = false; status.trips++; game.shipLocks[id] = 'population'
      return true
    },
    releaseShip: (id, location) => { ship.available = true; ship.location = location; delete game.shipLocks[id] },
    available: id => inventory[id] ?? 0,
    take: cost => {
      if (Object.entries(cost).some(([id, n]) => inventory[id] < n)) return false
      for (const [id, n] of Object.entries(cost)) inventory[id] -= n
      return true
    },
    give: items => { for (const [id, n] of Object.entries(items)) inventory[id] += n },
  }
  const training: StationTrainingHost = { residents, available: i => !busy.has(i), ready: () => status.ready,
    serviceCell: () => 2, online: () => status.ready, factor: (cell, kind) => {
      if (cell !== 2 || kind !== (game.training.active?.from ? 'retrain' : 'course')) return 1
      return status.factor
    } }
  const command = (action: PopulationAction) => stationPopulationCommand(game.population, host, action)
  const settle = (n: number) => { for (let i = 0; i < n; i++) game.population.people[i] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS } }
  const reload = () => {
    game.population = cleanStationPopulation(JSON.parse(JSON.stringify(game.population)), size)
    game.training = cleanStationTraining(JSON.parse(JSON.stringify(game.training)), residents(), size)
  }
  return { game, host, ship, inventory, status, busy, residents, command, settle, training, reload,
    train: (action: StationTrainingAction) => stationTrainingCommand(game.training, training, action),
    start: (count: number) => command({ kind: 'start', count, shipId: 'carrier' }),
    advance: (ms: number) => advanceStationPopulation(game.population, host, ms),
    reconcile: () => reconcileStationPopulation(game.population, host), view: () => stationPopulationView(game.population, host) }
}

describe('古站接收和迁移', () => {
  it('按建筑详情配置岗位目标，兼容旧全站目标并在重读后保持地块配置', () => {
    const w = world(6)
    w.settle(6)
    w.game.station.cells.push({ kind: 'refinery', enabled: true, cellIndex: 3 })
    w.host.workstations = () => 2
    expect(w.view().jobs?.buildingPosts).toEqual(expect.arrayContaining([
      expect.objectContaining({ cellIndex: 3, kind: 'refinery', capacity: 2, targets: { ordinary: 0, engineer: 0, researcher: 0 } }),
    ]))
    expect(w.command({ kind: 'post', cellIndex: 3, role: 'engineer', target: 1 })).toEqual({ ok: true })
    expect(w.view().jobs?.buildingPosts.find(post => post.cellIndex === 3)?.targets.engineer).toBe(1)
    expect(w.view().jobs?.staffing.targets.engineer).toBe(1)
    expect(w.command({ kind: 'post', cellIndex: 3, role: 'researcher', target: 2 })).toEqual({ ok: false, reason: 'invalid-count' })
    w.reload()
    expect(w.view().jobs?.buildingPosts.find(post => post.cellIndex === 3)?.targets.engineer).toBe(1)
    expect(w.command({ kind: 'post', cellIndex: 3, role: 'engineer', target: 0 })).toEqual({ ok: true })
    expect(w.view().jobs?.staffing.targets.engineer).toBe(0)
  })
  it('独立六人档仅在正式迁移时扩容，旧资格、逐人预留、船锁及原航程不变', () => {
    const w = world(6)
    w.game.version = 1
    w.start(6); w.advance(18 * minute + 3 * minute + 1)
    w.game.training.qualifications[0] = 'engineer'
    const before = structuredClone(w.game)
    expect(cleanStationPopulation(before.population)).toEqual(before.population)
    expect(cleanStationTraining(before.training, [0])).toEqual(before.training)
    const next = cleanPlayerStationGame(JSON.parse(JSON.stringify(before)))!
    expect(next.population.people.slice(0, 6)).toEqual(before.population.people)
    expect(next.population.people.slice(6)).toEqual(Array.from({ length: STATION_SOURCE_SIZE - 6 }, () => ({ status: 'dormant', receiveMs: 0 })))
    expect(next.training.qualifications).toEqual(['engineer', ...Array(STATION_SOURCE_SIZE - 1).fill(null)])
    expect(next.shipLocks).toEqual(before.shipLocks)
    expect(next.population.trip).toEqual(before.population.trip)
    expect(next.population.plan).toEqual(before.population.plan)
    expect(cleanPlayerStationGame(next)).toEqual(next)
    expect(w.game).toEqual(before)
    before.population.trip!.people[0] = 6
    expect(() => cleanStationPopulation(before.population, STATION_SOURCE_SIZE)).toThrow()
    expect(() => cleanStationTraining(before.training, [0, 6], STATION_SOURCE_SIZE)).toThrow()
    expect(() => cleanStationPopulation({ ...before.population, people: before.population.people.slice(1) }, STATION_SOURCE_SIZE)).toThrow()
  })
  it('首人、第三人、满床、扩建后第七到第十一人，逐趟缩量和缺料自动续运', () => {
    const w = world(STATION_SOURCE_SIZE, 3)
    w.status.capacity = 6
    expect(w.start(11).ok).toBe(true)
    expect(w.view().trip?.slots).toBe(1)
    w.advance(18 * minute)
    expect(w.view()).toMatchObject({ residents: 1, trip: { slots: 2 } })
    w.advance(30 * minute)
    expect(w.view()).toMatchObject({ residents: 3, wait: 'materials', reserved: 0 })
    Object.assign(w.inventory, bill(8))
    for (const capacity of [6, 7, 10, 11]) {
      w.status.capacity = capacity
      w.advance(100 * minute)
      expect(w.view().residents).toBe(capacity)
      if (capacity < 11) expect(w.view().wait).toBe('capacity')
      w.reload()
    }
    expect(w.game.population.plan).toBeUndefined()
    expect(w.inventory).toEqual(bill(0))
    expect(w.start(STATION_SOURCE_SIZE).ok).toBe(false)
  })
  it.each([96, 129, 165, 201, 220, 237, 288, 300])('%i 人真实运力与材料守恒，末毫秒前不提前入驻', count => {
    const w = world()
    const trips = 1 + Math.ceil((count - 1) / 5)
    w.start(count); w.advance((6 * trips + 12 * count) * minute - 1); w.reload()
    expect(w.view()).toMatchObject({ residents: count - 1, reserved: 1, receiving: 1 })
    w.advance(1)
    expect(w.view()).toMatchObject({ residents: count, reserved: 0, dormant: STATION_SOURCE_SIZE - count })
    expect(w.status.trips).toBe(trips)
    expect(w.inventory).toEqual(bill(STATION_SOURCE_SIZE - count))
    expect(w.game.shipLocks).toEqual({})
  })
  it.each([165, 201, 220])('%i 人站在接收半程断电，原预留保留，优先接回且不再扣料', n => {
    const w = world(STATION_SOURCE_SIZE, 5)
    w.settle(n); w.start(10); w.advance(57 * minute)
    expect(w.game.population.people[n].receiveMs).toBe(minute)
    w.status.ready = false; w.advance(2 * minute)
    expect(w.view()).toMatchObject({ residents: n, protected: 5, reserved: 5, trip: undefined })
    w.reload(); w.status.ready = true; w.advance(62 * minute)
    expect(w.view()).toMatchObject({ residents: n + 5, protected: 0, wait: 'materials', reserved: 0 })
    expect(w.inventory).toEqual(bill(0))
    expect(w.command({ kind: 'stop' }).ok).toBe(true)
    w.reload(); w.advance(48 * 60 * minute)
    expect(w.view().residents).toBe(n + 5)
  })
  it('两日自动续运与逐步推进一致，停运只撤尚未开始的单位', () => {
    const large = world(), small = world()
    large.start(300); small.start(300)
    large.advance(48 * 60 * minute)
    for (let i = 0; i < 48 * 4; i++) { small.advance(15 * minute); small.reload() }
    expect(large.game.population).toEqual(small.game.population)
    expect(large.inventory).toEqual(small.inventory)
    const w = world()
    w.start(200); w.advance(22 * minute); w.command({ kind: 'stop' }); w.reload(); w.advance(100 * minute)
    expect(w.view()).toMatchObject({ residents: 2, dormant: 298, reserved: 0, sourceMaterials: bill(4) })
    expect(w.inventory).toEqual(bill(294))
  })
  it('空船折返的停运进度分段一致，重读后原货原额归仓', () => {
    const w = world(6)
    w.start(6); w.advance(2 * minute)
    expect(w.command({ kind: 'stop' }).ok).toBe(true)
    w.advance(20_000); w.reconcile(); w.reload(); w.advance(25_000)
    expect(w.view().trip).toMatchObject({ phase: 'empty-home', progressMs: 45_000, positionMs: 15_000 })
    w.advance(15_000)
    expect(w.inventory).toEqual(bill(6))
    expect(w.view()).toMatchObject({ plan: undefined, trip: undefined, residents: 0, dormant: 6 })
  })
  it('古站在途物资占用剩余需求，不再从人口船重复装货', () => {
    const w = world(6)
    w.settle(4)
    w.game.delivery = { target: 'source', cargo: bill(1), shipId: 'supplies', progressMs: 0, durationMs: minute }
    w.start(2)
    expect(w.view().trip).toMatchObject({ slots: 1, cargo: bill(1) })
    expect(w.view().revivalBill.every(r => r.inTransit === 2 * r.need)).toBe(true)
    w.advance(18 * minute)
    expect(w.view()).toMatchObject({ residents: 5, wait: 'materials' })
    w.game.population.sourceMaterials = w.game.delivery.cargo
    delete w.game.delivery
    w.advance(18 * minute)
    expect(w.view()).toMatchObject({ residents: 6, dormant: 0, sourceMaterials: {}, reserved: 0 })
    expect(w.inventory).toEqual(bill(5))
  })
  it('调度研究解锁按缺口接收和保留床位，排课不重复占缺口', () => {
    const w = world()
    w.settle(1); w.status.capacity = 10
    w.command({ kind: 'staff', targets: { ordinary: 6, engineer: 2, researcher: 1 } })
    expect(w.command({ kind: 'train-plan' }).ok).toBe(true)
    expect(w.command({ kind: 'train-plan' }).ok).toBe(false)
    expect(w.view().jobs?.staffing.gap).toBe(8)
    const action = { kind: 'start', shipId: 'carrier', count: 90, byGap: true, keepFree: 2 } as const
    w.status.dispatch = false
    expect(w.command(action)).toEqual({ ok: false, reason: 'research' })
    w.status.dispatch = true; w.command(action); w.advance(120 * minute)
    expect(w.view()).toMatchObject({ residents: 8, freeBeds: 2, wait: 'capacity', plan: { remaining: 1 } })
    w.reload(); w.status.capacity = 20; w.advance(20 * minute)
    expect(w.view()).toMatchObject({ residents: 9, jobs: { staffing: { gap: 0 } } })
    expect(w.game.population.plan).toBeUndefined()
  })
})

describe('单席基础课与多席培训中心', () => {
  it.each([165, 201, 220])('%i 人轮训不借用同段末刚释放的居民，掉电重读后只推进剩余工时', n => {
    const w = world()
    w.settle(n)
    for (let i = 0; i < n; i++) w.busy.add(i)
    expect(w.train({ kind: 'enqueue', course: 'engineer', count: 3 }).ok).toBe(true)
    for (let i = n - 3; i < n; i++) w.busy.delete(i)
    advanceStationTraining(w.game.training, w.training, 60 * minute, true)
    expect(w.game.training.active).toBeUndefined()
    const advance = (ms: number) => advanceStationTraining(w.game.training, w.training, ms)
    advance(45 * minute)
    expect(w.game.training.active).toMatchObject({ personIndex: n - 2, progressMs: 15 * minute })
    w.status.ready = false; advance(8 * 60 * minute); w.reload()
    w.status.ready = true; advance(45 * minute)
    expect(w.game.training.qualifications.slice(n - 3, n)).toEqual(Array(3).fill('engineer'))
    expect(w.game.training.qualifications.filter(Boolean)).toHaveLength(3)
    expect(w.game.training.active).toBeUndefined()
  })
  it.each(['engineer','researcher'] as const)('六人全为 %s 仍可改训、取消与退回，掉电和换速保留原工作量', from => {
    const w = world(6)
    w.settle(6); w.game.training.qualifications.fill(from)
    const course = from === 'engineer' ? 'researcher' : 'engineer'
    const action = { kind: 'retrain', personIndex: 5, course } as const
    w.busy.add(5); expect(w.train(action).ok).toBe(false)
    w.busy.clear(); expect(w.train(action).ok).toBe(true)
    const advance = (ms: number) => advanceStationTraining(w.game.training, w.training, ms)
    expect(stationCourseLoad(w.game.training)).toBe(6)
    w.status.factor = 0.8; advance(1); w.reload()
    expect(w.game.training.active?.remainder).toBeGreaterThan(0)
    expect(w.train({ kind: 'cancel' }).ok).toBe(true)
    expect(w.game.training.qualifications[5]).toBe(from)
    w.train(action); advance(12 * minute)
    w.status.ready = false; advance(7 * minute); w.reload()
    expect(stationTrainingNextEventMs(w.game.training, w.training)).toBe(Infinity)
    w.status.factor = 0.9; w.status.ready = true
    expect(stationTrainingNextEventMs(w.game.training, w.training)).toBe(13.5 * minute)
    advance(13.5 * minute - 1); expect(w.game.training.qualifications[5]).toBe(from)
    advance(1); expect(w.game.training.qualifications[5]).toBe(course)
    w.train({ ...action, course: null }); w.reload(); advance(27 * minute)
    expect(w.game.training.qualifications[5]).toBeNull()
    expect(w.residents()).toHaveLength(6)
  })
  it('六人之外可按批开课，四条有效边加速，取消暂停和异常余数', () => {
    const w = world()
    w.settle(220); w.game.training.qualifications.fill('engineer', 0, 201)
    w.status.factor = 0.6
    expect(w.train({ kind: 'enqueue', course: 'researcher', count: 19 }).ok).toBe(true)
    expect(w.train({ kind: 'enqueue', course: 'researcher', count: 99 }).ok).toBe(false)
    advanceStationTraining(w.game.training, w.training, 18 * minute - 1)
    w.reload()
    const bad = structuredClone(w.game.training); bad.active!.remainder = 2520
    expect(() => cleanStationTraining(bad, w.residents())).toThrow()
    w.train({ kind: 'pause' }); advanceStationTraining(w.game.training, w.training, 300 * minute)
    expect(w.game.training.qualifications[201]).toBeNull()
    w.train({ kind: 'resume' }); advanceStationTraining(w.game.training, w.training, 18 * 18 * minute + 1)
    expect(stationTrainingView(w.game.training, w.training)).toMatchObject({ engineers: 201, researchers: 19, seatUsed: 0 })
  })
  it('同座两席和异座独立推进，排除舰员占席，拒绝重复占人和重复席号', () => {
    const done: number[] = []
    const host: StationAcademyHost = { candidate: () => true, facility: () => true, powered: () => true,
      qualify: i => done.push(i), factor: (cell, work) => cell === 24 && work === 'academy' ? 0.7 : 1,
      seats: () => [{ cellIndex: 24, seatIndex: 0 }, { cellIndex: 24, seatIndex: 1 }, { cellIndex: 16, seatIndex: 1 }] }
    let state = createStationAcademy()
    const add = (cellIndex: number, seatIndex: number, personIndex: number) =>
      stationAcademyCommand(state, host, { kind: 'assign', personIndex, cellIndex, seatIndex, course: 'engineer' }).ok
    expect(add(24, 0, 165)).toBe(true)
    expect(add(24, 1, 165)).toBe(false)
    expect(add(24, 1, 201)).toBe(true)
    expect(add(16, 0, 219)).toBe(false)
    expect(add(16, 1, 219)).toBe(true)
    expect(add(24, 0, 222)).toBe(false)
    expect(stationAcademyNextEventMs(state, host)).toBe(21 * minute)
    advanceStationAcademy(state, host, 1)
    state = cleanStationAcademy(JSON.parse(JSON.stringify(state)))
    const bad = structuredClone(state); bad.additional![0].seatIndex = 0
    expect(() => cleanStationAcademy(bad)).toThrow()
    stationAcademyCommand(state, host, { kind: 'pause', cellIndex: 24, seatIndex: 1 })
    advanceStationAcademy(state, host, 30 * minute - 1)
    expect(done).toEqual([165, 219])
    expect(stationAcademyView(state, host).jobs[0]).toMatchObject({ personIndex: 201, paused: true, progressMs: 1 })
    stationAcademyCommand(state, host, { kind: 'resume', cellIndex: 24, seatIndex: 1 })
    advanceStationAcademy(state, host, 21 * minute - 1)
    expect(done).toEqual([165, 219, 201]); expect(academyJobs(state)).toEqual([])
  })
})

describe('生产交班', () => {
  it('工程师完成本批精炼才离岗，建设期间保留原单，空闲后自动返岗', () => {
    const w = world()
    w.settle(10); w.game.training.qualifications[8] = 'engineer'
    w.game.station.cells.push({ kind: 'refinery', cellIndex: 7, enabled: true })
    w.game.development.levels['7'] = 2
    let product = 0
    const host: StationRefiningHost = { residents: w.residents, personAvailable: i => !w.busy.has(i), powered: () => true,
      slots: () => 2, facilityAvailable: () => true, available: () => 100, recipe: () => ({ batchUnits: 1, cycleMs: 300 }),
      output: () => ({ metal: 1 }), settle: () => { product++; return true } }
    const post = { cellIndex: 7, slot: 1 }
    const action = { kind: 'handover', work: 'refining', ...post } as const
    expect(stationRefiningCommand(w.game.refining, host, { kind: 'assign', personIndex: 8, itemId: 'ore', ...post }).ok).toBe(true)
    const run = (ms: number) => { advanceStationRefining(w.game.refining, host, ms); w.reconcile() }
    run(200)
    expect(w.command({ ...action, mode: 'leave' }).ok).toBe(false)
    expect(w.command({ ...action, mode: 'after' }).ok).toBe(true)
    run(99); expect(w.game.refining.runs[0].personIndex).toBe(8)
    run(1); expect(product).toBe(1)
    expect(w.game.refining.runs[0].personIndex).toBeUndefined()
    w.busy.add(8); run(5000); w.reload()
    w.game.refining = cleanStationRefining(w.game.refining)
    validateStationJobs(w.game)
    expect(w.view().jobs?.posts[0].stage).toBe('away')
    expect(product).toBe(1)
    w.busy.clear(); w.reconcile()
    expect(w.game.refining.runs[0]).toMatchObject({ personIndex: 8, slot: 1, itemId: 'ore' })
    expect(w.view().jobs?.last?.returned).toBe(true)
    run(300); expect(product).toBe(2)
    w.command({ ...action, mode: 'leave' })
    expect(w.command({ ...action, mode: 'resume' }).ok).toBe(true)
  })
  it('返港交班只卸一次货，候补被占时安全停船，旧独立样本仍限制六人', () => {
    const w = world()
    w.settle(222)
    const state = w.game.mining
    let ore = 0, releases = 0
    const host: StationMiningHost = { residents: w.residents, personAvailable: i => !w.busy.has(i), ready: () => true,
      ship: () => ({ available: true, auxiliary: true, home: true }), claimShip: () => ({}), releaseShip: () => { releases++ },
      params: () => ({ cycleMs: 500, capacityM3: 100, departureMs: 0, unitsPerCycle: 1 }),
      cycle: r => ({ cargo: { ore: 1 }, rvLeft: 0, returning: true, rng: r.rng }), returnMs: () => 500, unload: cargo => { ore += cargo.ore } }
    stationMiningCommand(state, host, { kind: 'assign', shipId: 'mine', beltId: 'belt', personIndex: 164 })
    stationMiningCommand(state, host, { kind: 'finish-trip', shipId: 'mine', replacement: 200 })
    advanceStationMining(state, host, 999)
    expect(() => cleanStationMining(state)).toThrow()
    expect(cleanStationMining(state, STATION_SOURCE_SIZE)).toEqual(state)
    expect(ore).toBe(0); expect(state.runs[0].personIndex).toBe(164)
    advanceStationMining(state, host, 1); expect(ore).toBe(1); expect(state.runs[0].personIndex).toBe(200)
    stationMiningCommand(state, host, { kind: 'finish-trip', shipId: 'mine', replacement: 219 })
    w.busy.add(219); advanceStationMining(state, host, 3000)
    expect(ore).toBe(2); expect(releases).toBe(1); expect(state.runs).toHaveLength(0)
  })
})
