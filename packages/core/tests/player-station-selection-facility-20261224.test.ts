import { describe, expect, it } from 'vitest'
import { advanceWork, stationEffects, stationNeighbours, stationShape, workFactor, workRemaining } from '../src/playerStation/adjacency'
import { buildingPlanCommand, cleanBuildingPlan, installedSeats } from '../src/playerStation/buildingPlan'
import { cleanChronicleFields } from '../src/playerStation/chronicleSave'
import { advanceStationDevelopment, developmentPower, maxLevel, stationDevelopmentCommand, stationSlots,
  type StationDevelopmentHost } from '../src/playerStation/development'
import { cleanPlayerStationGame, createPlayerStationGame } from '../src/playerStation/gameSave'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { ALL_STATION_RESEARCH, researchCompleted, type StationResearchProjectId } from '../src/playerStation/research'
import { PLAYER_FACILITIES, STATION_BEDS, STATION_LIFE_DRAW, STATION_OUTPUT } from '../src/playerStation/rules'
import { advancePlayerStation, playerStationCommand, playerStationPower, playerStationView } from '../src/playerStation/runtime'
import { cleanPlayerStation, loadPlayerStation, serializePlayerStation } from '../src/playerStation/save'
import type { PlayerFacilityKind, PlayerStationBill, PlayerStationHost } from '../src/playerStation/types'

const minute = 60_000
const cell = (kind: PlayerFacilityKind, cellIndex: number) => ({ kind, cellIndex, enabled: true })

function world(size: 9 | 16 | 25 = 16) {
  const g = createPlayerStationGame(), s = g.station, d = g.development
  g.active = g.discovered = s.built = true
  s.cells = [cell('power', 0), cell('life-support', 1), cell('service', 2)]
  g.population.people[0] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
  g.training.qualifications[0] = 'engineer'
  function learn(...ids: StationResearchProjectId[]) {
    for (const id of ids) {
      const progress = { completed: true, progressMs: ALL_STATION_RESEARCH.find(p => p.id === id)!.durationMs }
      if (g.research.projectId === id) Object.assign(g.research, progress)
      else g.research.archives[id] = progress
      if (id === 'station-dispatch') g.history.refiningPeak = 1
    }
  }
  if (size >= 16) { d.expanded = true; learn('station-expansion-1') }
  if (size === 25) { d.outer = true; learn('station-truss') }
  const paid: PlayerStationBill[] = [], returned: PlayerStationBill[] = []
  const host: PlayerStationHost = {
    engineeringLevel: () => 0, available: () => 1e8, itemName: id => id, engineers: () => [0],
    take: bill => { paid.push(bill); return true }, give: bill => { returned.push(bill) },
    cellCount: () => stationShape(d), priority: () => g.plan?.priority ?? [],
    adjacency: () => ({ active: researchCompleted(g.research, 'station-dispatch'), layout: d.layout }),
    facilityState: i => ({ level: stationSlots(d, i), damaged: d.damaged.includes(i) }),
  }
  const basePower = () => playerStationPower(s, s.projects, { ...host, externalConstructionPower: undefined })
  const power = () => playerStationPower(s, s.projects, host)
  const dev: StationDevelopmentHost = {
    ...host, state: () => d, built: () => s.built, engineers: () => [0],
    facility: i => s.cells.find(c => c.cellIndex === i)?.kind,
    ready: () => basePower().receptionReady, availablePower: () => basePower().availableForDevelopment,
    technology: id => researchCompleted(g.research, id),
    factor: (i, work) => workFactor(g, i, work, power().onlineCells),
  }
  host.externalConstructionPower = () => developmentPower(d, dev).demand
  const view = () => playerStationView(s, host)
  const build = (cellIndex = 4) => playerStationCommand(s, host, { kind: 'build', facility: 'selection', cellIndex })
  const install = (cellIndex = 4) => stationDevelopmentCommand(d, dev, { kind: 'install', cellIndex })
  const toggle = (cellIndex: number) => playerStationCommand(s, host, { kind: 'toggle', cellIndex })
  return { g, s, d, host, dev, learn, paid, returned, build, install, toggle, power, view }
}

describe('舰员选拔中心的建造、定向升级和存档', () => {
  it('3×3 拒绝建造、改建和越级快照，4×4 起走培训中心的施工账', () => {
    const small = world(9)
    expect(small.view().facilityOptions.selection.canBuild).toBe(false)
    expect(small.build()).toEqual({ ok: false, reason: 'research' })
    small.host.canReplace = () => true
    small.toggle(2)
    expect(playerStationCommand(small.s, small.host, { kind: 'replace', facility: 'selection', cellIndex: 2 }).ok).toBe(false)
    expect(small.paid).toEqual([])
    const { g, s, build, host, paid, view } = world()
    expect(view().facilityOptions.selection).toMatchObject({ canBuild: true, runPower: 2, workPower: 2, engineers: 1, constructionPower: 4 })
    expect(build().ok).toBe(true)
    expect(paid).toEqual([PLAYER_FACILITIES.training.bill])
    expect(s.projects[0]).toMatchObject({ engineerIndex: 0, durationMs: 90 * minute })
    advancePlayerStation(s, host, 42 * minute)
    expect(cleanPlayerStationGame(g)).toEqual(g)
    expect(() => cleanPlayerStation(s, 9)).toThrow()
    advancePlayerStation(s, host, 48 * minute)
    expect(view().cells.find(c => c.kind === 'selection')).toMatchObject({ level: 1, operational: true })
    expect(() => cleanPlayerStation(s, 9)).toThrow()
    expect(installedSeats(s, g.development, g.academy)).toEqual([])
    expect(cleanPlayerStationGame(g)).toEqual(g)
  })

  it('工程师、材料与暂停取消沿用原工程规则', () => {
    const { s, host, build, paid, returned } = world()
    host.engineers = () => []
    expect(build()).toEqual({ ok: false, reason: 'engineer' })
    host.engineers = () => [0]
    const take = host.take
    host.take = () => false
    expect(build()).toEqual({ ok: false, reason: 'materials' })
    host.take = take
    expect(build().ok).toBe(true)
    advancePlayerStation(s, host, 45 * minute)
    playerStationCommand(s, host, { kind: 'pause', cellIndex: 4 })
    advancePlayerStation(s, host, 90 * minute)
    expect(s.projects[0].progressMs).toBe(45 * minute)
    expect(playerStationCommand(s, host, { kind: 'cancel', cellIndex: 4 }).ok).toBe(true)
    expect(returned).toEqual([Object.fromEntries(Object.entries(paid[0]).map(([id, n]) => [id, n / 2]))])
  })

  it('模拟科研解锁安装，4×4 到二级，5×5 到三级；升级与停用状态均可往返', () => {
    const { g, s, d, dev, learn, install, toggle, power, paid } = world()
    s.cells.push(cell('selection', 4))
    expect(install()).toEqual({ ok: false, reason: 'research' })
    learn('station-training', 'station-simulation')
    for (const level of [1, 2]) {
      expect(maxLevel('selection', d)).toBe(level + 1)
      expect(install().ok).toBe(true)
      expect(d.projects[0].durationMs).toBe(45 * minute * level)
      expect(paid[level - 1]['part-circuit']).toBe(PLAYER_FACILITIES.training.bill['part-circuit'] * level)
      expect(cleanPlayerStationGame(g)).toEqual(g)
      advanceStationDevelopment(d, dev, d.projects[0].durationMs)
      expect(stationSlots(d, 4)).toBe(level + 1)
      expect(cleanPlayerStationGame(g)).toEqual(g)
      expect(install().ok).toBe(false)
      if (level === 1) { learn('station-truss'); d.outer = true }
    }
    expect(toggle(4).ok).toBe(true)
    expect(power().onlineCells.has(4)).toBe(false)
    expect(cleanPlayerStationGame(g)).toEqual(g)
    expect(loadPlayerStation(serializePlayerStation(s, 25), 25)).toEqual(s)
    toggle(4)
    expect(power().runningDemand).toBe(10)
    delete d.outer
    expect(() => cleanPlayerStationGame(g)).toThrow()
    d.levels[4] = 2
    delete g.research.archives['station-simulation']
    expect(() => cleanPlayerStationGame(g)).toThrow()
  })

  it('交接快照拒绝超过当时站体的定向档位', () => {
    const { g } = world()
    g.campaign.independent = true
    g.campaign.handover = { clockMs: 0, entries: 0, residents: 3, size: 16, research: 6, guardMs: 0, defenses: 1,
      escorts: 1, focus: 'research', cells: [cell('power', 0), cell('life-support', 1), cell('selection', 2)]
        .map(c => ({ position: c.cellIndex, kind: c.kind, level: 2, status: 'idle' as const })) }
    expect(cleanChronicleFields(g.campaign).handover).toEqual(g.campaign.handover)
    g.campaign.handover.cells[2].level = 3
    expect(() => cleanChronicleFields(g.campaign)).toThrow()
    g.campaign.handover.size = 25
    expect(cleanChronicleFields(g.campaign).handover).toEqual(g.campaign.handover)
  })
})

describe('选拔供电与居住协同', () => {
  it('各级发电与保障容量按原值提升一成并四舍五入，生活耗电照旧', () => {
    expect(STATION_OUTPUT).toEqual([0, 26, 40, 70, 106])
    expect(STATION_BEDS).toEqual([0, 7, 11, 26, 53])
    expect(STATION_LIFE_DRAW).toEqual([0, 6, 8, 11, 14])
    const { d, power, view } = world(25)
    for (const level of [1, 2, 3, 4] as const) {
      if (level !== 1) d.levels[0] = d.levels[1] = level
      expect(power()).toMatchObject({ supply: STATION_OUTPUT[level], populationCapacity: STATION_BEDS[level] })
      expect(view().cells[1].populationCapacity).toBe(STATION_BEDS[level])
    }
  })

  it('常规负荷和施工先分电，选拔不能插队，施工暂停恢复供电', () => {
    const { g, s, d, host, power, toggle, learn, view } = world()
    learn('station-power-2', 'station-grid')
    s.cells.push(cell('selection', 3), cell('selection', 4), cell('training', 5), cell('warning', 6))
    host.workingCells = () => [5, 5]
    expect(buildingPlanCommand(g, { kind: 'priority', cellIndex: 3 }).ok).toBe(false)
    expect(() => cleanBuildingPlan({ queue: [], paused: false, priority: [4] }, g)).toThrow()
    expect(power()).toMatchObject({ availableForDevelopment: 6, runningDemand: 24 })
    expect(view().facilityOptions.service.canBuild).toBe(true)
    expect(playerStationCommand(s, host, { kind: 'build', facility: 'service', cellIndex: 7 }).ok).toBe(true)
    expect(power().onlineCells).toEqual(new Set([0, 1, 2, 5, 6, 3]))
    playerStationCommand(s, host, { kind: 'pause', cellIndex: 7 })
    expect(power().onlineCells.has(4)).toBe(true)
    host.externalConstructionPower = () => 6
    expect(power().onlineCells).toEqual(new Set([0, 1, 2, 5, 6]))
    host.externalConstructionPower = () => 0
    d.damaged.push(0)
    expect(power().onlineCells.size).toBe(0)
    d.damaged = []
    toggle(3)
    expect(power().onlineCells.has(4)).toBe(true)
    expect(power().runningDemand).toBe(22)
  })

  it('5×5 三电源六生活舱，损失一座电源仍维持选拔，损失相邻生活舱按新布局重算', () => {
    const { s, d, host, learn, power } = world(25)
    learn('station-dispatch')
    s.cells = [cell('power', 3), cell('power', 17), cell('power', 22), cell('service', 5),
      ...[0, 16, 4, 10, 7, 11].map(id => cell('life-support', id)),
      cell('training', 1), cell('training', 9), cell('research', 2), cell('warning', 8), cell('selection', 6),
      cell('manufacturing', 13), cell('manufacturing', 15), cell('refinery', 14), cell('shipyard', 21), cell('berth', 23)]
    for (const c of s.cells) {
      const level = maxLevel(c.kind, d)
      if (level === 2 || level === 3 || level === 4) d.levels[c.cellIndex] = level
    }
    host.workingCells = () => [1, 1, 9, 9, 2, 2, 13, 13, 13, 15, 15, 15, 14, 14, 14, 21, 23]
    host.externalConstructionPower = () => 6
    expect(power()).toMatchObject({ supply: 318, demand: 188, populationCapacity: 350 })
    d.damaged = [3]
    expect(power()).toMatchObject({ supply: 212, demand: 188, populationCapacity: 350 })
    expect(power().onlineCells.has(6)).toBe(true)
    d.damaged.push(4)
    expect(power().populationCapacity).toBe(281)
    d.damaged = []
    expect(power().populationCapacity).toBe(350)
  })

  it('只叠加在线正交邻边，逐舱取整，受损或停用不贡献容量，换位不改人口身份', () => {
    const { g, s, d, toggle, learn, power, view } = world(25)
    s.cells = [cell('power', 0), cell('life-support', 4), cell('life-support', 3), cell('service', 1),
      cell('service', 5), cell('life-support', 7), cell('service', 8)]
    d.levels = { 0: 4, 4: 4 }
    const before = structuredClone(g.population)
    expect(power().populationCapacity).toBe(67)
    learn('station-dispatch')
    const capacity = () => view().cells.find(c => c.cellIndex === 4)!.populationCapacity
    expect(capacity()).toBe(74)
    expect(power().populationCapacity).toBe(90)
    expect(workFactor(g, 4, 'capacity', power().onlineCells)).toBe(1.4)
    expect(workFactor(g, 4, 'repair', power().onlineCells)).toBe(.8)
    toggle(1)
    expect(capacity()).toBe(69)
    d.damaged = [3]
    expect(capacity()).toBe(64)
    expect(power().capacityByCell[3]).toBeUndefined()
    d.layout = Array.from({ length: 25 }, (_, i) => i)
    d.layout[7] = 24
    d.layout[24] = 7
    expect(capacity()).toBe(58)
    toggle(4)
    expect(capacity()).toBe(0)
    expect(g.population).toEqual(before)
  })

  it('电量不足时不借用失电生活舱或服务中心的相邻加成', () => {
    const { s, d, learn, power, toggle } = world(25)
    learn('station-dispatch')
    s.cells = [cell('power', 0), cell('life-support', 4), cell('life-support', 1), cell('service', 3)]
    d.levels = { 4: 4, 1: 3 }
    expect(power().onlineCells.has(3)).toBe(false)
    expect(power().populationCapacity).toBe(58 + 29)
    d.levels[1] = 4
    expect(power().onlineCells.has(1)).toBe(false)
    expect(power().populationCapacity).toBe(58)
    toggle(3)
    expect(power().populationCapacity).toBe(53)
  })

  it('培训和科研共计四条有效边，选拔 30 分钟缩至 18 分钟，断边只影响余下工时', () => {
    const { g, s, d, power, learn, toggle } = world(25)
    s.cells = [cell('power', 0), cell('selection', 4), cell('training', 1), cell('research', 3),
      cell('training', 5), cell('research', 7), cell('research', 8)]
    const factor = () => workFactor(g, 4, 'selection', power().onlineCells)
    expect(factor()).toBe(1)
    learn('station-dispatch')
    expect(factor()).toBe(.6)
    const job = { progressMs: 0 }
    expect(workRemaining(job, 30 * minute, factor())).toBe(18 * minute)
    advanceWork(job, 9 * minute, factor())
    toggle(1)
    expect(workRemaining(job, 30 * minute, factor())).toBe(10.5 * minute)
    d.layout = Array.from({ length: 25 }, (_, i) => i)
    d.layout[7] = 8
    d.layout[8] = 7
    expect(stationEffects(g, 4, power().onlineCells).flatMap(e => e.ids).sort()).toEqual([3, 5, 8])
    toggle(4)
    expect(factor()).toBe(1)
    expect(job.progressMs).toBe(15 * minute)
  })

  it('5×5 每个格的所有开关组合，逐边验证容量与工时方向', () => {
    const { g, s, learn } = world(25)
    learn('station-dispatch')
    for (let i = 0; i < 25; i++) {
      const neighbours = stationNeighbours(i, 25)
      for (const kind of ['selection', 'life-support'] as const) {
        const selecting = kind === 'selection'
        s.cells = [cell(kind, i), ...neighbours.map((id, n) => cell(selecting
          ? n % 2 ? 'training' : 'research' : n % 2 ? 'life-support' : 'service', id))]
        for (let mask = 0; mask < 2 ** neighbours.length; mask++) {
          const active = neighbours.filter((_, n) => mask & 1 << n)
          const online = new Set([i, ...active])
          expect(workFactor(g, i, selecting ? 'selection' : 'capacity', online)).toBe((10 + (selecting ? -1 : 1) * active.length) / 10)
        }
      }
    }
  })
})
