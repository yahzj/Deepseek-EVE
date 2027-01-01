import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { repairCostIsk } from '../src/shipyard'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { stationJobFactor } from '../src/playerStation/facilityEfficiency'
import { advanceWork, workRemaining, type StationWork } from '../src/playerStation/adjacency'
import type { PlayerFacilityKind } from '../src/playerStation/types'
import { ALL_STATION_RESEARCH, cleanStationResearch } from '../src/playerStation/research'
import { STATION_COURSE_MS, cleanStationTraining } from '../src/playerStation/training'
import { cleanStationAcademy } from '../src/playerStation/academy'
import { CREW_QUALIFICATION_MS } from '../src/playerStation/crew'
import { industryPreview } from '../src/playerStation/industryLines'
import { cleanStationRefining } from '../src/playerStation/refining'
import { cleanStationManufacturing } from '../src/playerStation/manufacturing'
import { cleanDock, dockNext, dockView, HULL_MS, RESTOCK_MS } from '../src/playerStation/dock'
import { advanceStationSecurity, cleanStationSecurity, createStationSecurity, stationSecurityCommand, stationSecurityView,
  SECURITY_WORK_MS, STATION_SECURITY_MIN_ESCORT_MS, STATION_SECURITY_TRAVEL_MS, type StationSecurityHost } from '../src/playerStation/security'

const ctx = buildSimContext()
const eta = (ms: number, edges = 0) => Math.ceil(ms * (10 - edges) / 11)

function world(...extra: PlayerFacilityKind[]) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const g = state.playerStation = createPlayerStationGame()
  g.active = g.discovered = g.station.built = true
  const kinds: PlayerFacilityKind[] = ['power', 'life-support', 'service', 'power', ...extra]
  g.station.cells = kinds.map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  for (let i = 0; i < 5; i++) g.population.people[i] = { status: 'resident', receiveMs: 120_000 }
  for (const project of ALL_STATION_RESEARCH) {
    if (extra.includes('shipyard') && project.id === g.research.projectId) {
      g.research.completed = g.development.expanded = true
      g.research.progressMs = project.durationMs
    } else if (extra.some(k => project.id === 'station-' + k)
      || extra.includes('berth') && ['station-warning', 'station-manufacturing'].includes(project.id))
      g.research.archives[project.id] = { completed: true, progressMs: project.durationMs }
  }
  const runtime = new PlayerStationGameRuntime(state, ctx)
  const run = (domain: string, action: Record<string, unknown>) =>
    (domain === 'refining' || domain === 'manufacturing') && typeof action.personIndex === 'number'
      ? (g.training.qualifications[action.personIndex] = 'engineer', expect(runtime.command(domain, action), JSON.stringify(action)).toMatchObject({ ok: true }))
      :
    expect(runtime.command(domain, action), JSON.stringify(action)).toMatchObject({ ok: true })
  return { state, g, runtime, run }
}

describe('原有八类作业设施的工效', () => {
  it('十五道日常工序与零至四条有效边只叠加一次，逐毫秒和整段完全相同', () => {
    const jobs: [PlayerFacilityKind, StationWork[]][] = [
      ['service', ['course', 'retrain']], ['refinery', ['refine']], ['manufacturing', ['make', 'equipment']],
      ['research', ['research', 'defenseResearch']], ['training', ['academy', 'qualification']],
      ['warning', ['escort', 'patrol']], ['shipyard', ['ship', 'heavyShip']], ['berth', ['hull', 'restock']],
    ]
    for (const [kind, works] of jobs) for (const work of works) for (let n = 0; n <= 4; n++) {
      const f = stationJobFactor(kind, work, (10 - n) / 10)
      const a = { progressMs: 0 }, b = { progressMs: 0 }
      const ms = eta(1003, n)
      expect(workRemaining(a, 1003, f)).toBe(ms)
      advanceWork(a, ms - 1, f)
      for (let i = 1; i < ms; i++) advanceWork(b, 1, f)
      expect(a).toEqual(b)
      expect(a.progressMs).toBeLessThan(1003)
      expect(workRemaining(a, 1003, f)).toBe(1)
      advanceWork(b, 1, f)
      expect(b.progressMs).toBeGreaterThanOrEqual(1003)
      expect(workRemaining({ progressMs: 0 }, 1, f)).toBe(1)
    }
    expect(stationJobFactor('life-support', 'capacity', .8)).toBe(.8)
    expect(stationJobFactor('power', 'upgrade', .9)).toBe(.9)
    expect(stationJobFactor('selection', 'selection', .7)).toBe(.7)
    expect(stationJobFactor('refinery', 'install', .8)).toBe(.8)
    expect(stationJobFactor('research', 'repair')).toBe(1)
    expect(stationJobFactor(undefined, 'course')).toBe(1)
  })

  it('服务中心、培训中心在调度研究前就生效，旧进度与新余数读回后按预报结课', () => {
    const { runtime: r, g, run } = world('training')
    run('training', { kind: 'enqueue', course: 'engineer' })
    run('academy', { kind: 'assign', course: 'researcher', personIndex: 1, cellIndex: 4 })
    const old = 17 * 60_000 + 123
    g.training.active!.progressMs = g.academy.active!.progressMs = old
    g.training = cleanStationTraining(structuredClone(g.training), [0, 1, 2, 3, 4], g.population.people.length)
    g.academy = cleanStationAcademy(structuredClone(g.academy))
    const left = eta(STATION_COURSE_MS - old)
    expect(r.trainingView().active?.remainingMs).toBe(left)
    expect(r.academyView().jobs[0].remainingMs).toBe(left)
    r.advance(1)
    expect(g.training.active?.remainder).toBe(252)
    g.training = cleanStationTraining(structuredClone(g.training), [0, 1, 2, 3, 4], g.population.people.length)
    g.academy = cleanStationAcademy(structuredClone(g.academy))
    r.advance(left - 2)
    expect(r.trainingView().active?.remainingMs).toBe(1)
    expect(r.academyView().jobs[0].remainingMs).toBe(1)
    r.advance(1)
    expect(g.training.qualifications.slice(0, 2)).toEqual(['engineer', 'researcher'])
    run('training', { kind: 'retrain', personIndex: 0, course: 'researcher' })
    expect(r.trainingView().active?.remainingMs).toBe(eta(STATION_COURSE_MS))
    r.advance(eta(STATION_COURSE_MS))
    expect(g.training.qualifications[0]).toBe('researcher')
  })

  it('资格考核先叠一条科研邻边，断开后保留既有进度，培训中心停机不推进', () => {
    const { runtime: r, g, state, run } = world('training', 'research')
    g.research.archives['station-dispatch'] = { completed: true, progressMs: 90 * 60_000 }
    run('crew', { kind: 'create', shipId: addShipToFleet(state, 'sh-falconet') })
    expect(r.crewView().teams[0].qualificationRemainingMs).toBe(eta(CREW_QUALIFICATION_MS, 1))
    r.advance(90_000)
    expect(g.crew.teams[0].qualificationMs).toBe(110_000)
    g.station.cells[5].enabled = false
    const left = eta(CREW_QUALIFICATION_MS - 110_000)
    expect(r.crewView().teams[0].qualificationRemainingMs).toBe(left)
    g.station.cells[4].enabled = false
    r.advance(10_000)
    expect(g.crew.teams[0].qualificationMs).toBe(110_000)
    g.station.cells[4].enabled = true
    r.advance(left - 1)
    expect(r.crewView().teams[0].qualificationRemainingMs).toBe(1)
    r.advance(1)
    expect(g.crew.teams[0]).toMatchObject({ activity: 'idle', qualificationMs: CREW_QUALIFICATION_MS, growth: 0 })
  })

  it('研究室的主、副项目按各自余数计时，暂停不追溯，完成记录仍用原始工时', () => {
    const { runtime: r, g, run } = world('research')
    g.development.levels['4'] = 2
    g.training.qualifications[0] = g.training.qualifications[1] = 'researcher'
    run('research', { kind: 'assign', cellIndex: 4, personIndex: 0 })
    run('research', { kind: 'parallel', projectId: 'station-power-2', cellIndex: 4, personIndex: 1 })
    const duration = r.researchView().durationMs
    g.research.progressMs = duration - 5_000
    r.advance(7)
    g.research = cleanStationResearch(structuredClone(g.research))
    expect(r.researchView().remainingMs).toBe(eta(5000) - 7)
    expect(r.researchView().parallel?.remainingMs).toBe(eta(120 * 60_000) - 7)
    run('research', { kind: 'pause' })
    r.advance(1000)
    expect(r.researchView().remainingMs).toBe(eta(5000) - 7)
    expect(r.researchView().parallel?.remainingMs).toBe(eta(120 * 60_000) - 1007)
    run('research', { kind: 'resume' })
    r.advance(r.researchView().remainingMs - 1)
    expect(g.research.completed).toBe(false)
    r.advance(1)
    expect(cleanStationResearch(g.research)).toMatchObject({ completed: true, progressMs: duration })
  })

  it.each(['refining', 'manufacturing'] as const)('%s 实际配方的首批、累计三批与最后一毫秒匹配预览，单批账不变', domain => {
    const { runtime: r, g, state, run } = world('refinery', 'manufacturing')
    const ore = 'ore-veldspar', bp = 'bp-part-circuit', refining = domain === 'refining'
    const cellIndex = refining ? 4 : 5
    const host = refining ? r.refiningHost : r.manufacturingHost
    const refine = r.refiningHost.recipe(ore)!
    const recipe = refining ? { cycleMs: refine.cycleMs, input: { [ore]: refine.batchUnits },
      output: r.refiningHost.output(ore, refine.batchUnits) } : r.manufacturingHost.recipe(bp)!
    const stock = state.warehouse.items
    for (const [id, n] of Object.entries(recipe.input)) stock[id] = n * 3
    for (const id of Object.keys(recipe.output)) stock[id] = 0
    const preview = industryPreview(host, cellIndex, refining ? 'refine' : 'make', recipe, { batches: 3 }, {})
    expect([preview.cycleMs, preview.stopMs]).toEqual([eta(recipe.cycleMs), eta(3 * recipe.cycleMs)])
    run(domain, { kind: 'assign', cellIndex, personIndex: 0, batches: 3, ...(refining ? { itemId: ore } : { blueprintId: bp }) })
    r.advance(preview.cycleMs - 1)
    expect(g[domain].runs[0].batchesDone).toBe(0)
    g.refining = cleanStationRefining(structuredClone(g.refining))
    g.manufacturing = cleanStationManufacturing(structuredClone(g.manufacturing))
    r.advance(1)
    expect(g[domain].runs[0].batchesDone).toBe(1)
    r.advance(preview.stopMs - preview.cycleMs - 1)
    expect(g[domain].runs[0].batchesDone).toBe(2)
    r.advance(1)
    expect(g[domain].runs[0].batchesDone).toBe(3)
    for (const id of Object.keys(recipe.input)) expect(state.warehouse.items[id] ?? 0).toBe(0)
    for (const [id, n] of Object.entries(recipe.output)) expect(state.warehouse.items[id]).toBe(n * 3)
  })

  it('船坞保留原图纸工时，泊位保留原预付费用与装货量，读回后各交付一次', () => {
    const { runtime: r, g, state, run } = world('shipyard', 'berth')
    const shipId = addShipToFleet(state, 'sh-falconet')
    const bp = ctx.shipBlueprints.get('sbp-falconet')!
    if (!state.learnedRecipes.includes(bp.id)) state.learnedRecipes.push(bp.id)
    for (const m of bp.materials) state.warehouse.items[m.itemId] = m.count
    const before = Object.keys(state.fleet).length
    run('dock', { kind: 'ship', cellIndex: 4, blueprintId: bp.id })
    const duration = g.dock!.runs[0].durationMs
    expect(dockNext(r)).toBe(eta(duration))
    r.advance(1)
    g.dock = cleanDock(structuredClone(g.dock), g)
    expect(dockView(r).runs[0]).toMatchObject({ durationMs: duration, remainingMs: eta(duration) - 1 })
    r.advance(eta(duration) - 2)
    expect(Object.keys(state.fleet)).toHaveLength(before)
    r.advance(1)
    expect(Object.keys(state.fleet)).toHaveLength(before + 1)
    state.fleet[shipId].durability = .5
    state.wallet.isk = repairCostIsk(state, shipId, ctx)
    run('dock', { kind: 'hull', cellIndex: 5, shipId })
    expect(dockNext(r)).toBe(eta(HULL_MS))
    r.advance(eta(HULL_MS))
    expect([state.wallet.isk, state.fleet[shipId].durability]).toEqual([0, 1])
    const itemId = 'ammo-kinetic-l'
    state.warehouse.items[itemId] = 30
    run('dock', { kind: 'restock', cellIndex: 5, shipId, itemId, target: 20, limit: 9 })
    expect(dockNext(r)).toBe(eta(RESTOCK_MS))
    r.advance(eta(RESTOCK_MS) - 1)
    expect(state.fleet[shipId].cargo[itemId] ?? 0).toBe(0)
    r.advance(1)
    expect([state.warehouse.items[itemId], state.fleet[shipId].cargo[itemId]]).toEqual([21, 9])
  })

  it.each(['escort', 'patrol'] as const)('警戒阵列四邻接的 %s 只缩短作业，最短合法时间可读回，少一毫秒被拒', kind => {
    const side = kind === 'escort' ? 'berth' : 'training'
    const { runtime: r, g } = world('warning', side)
    g.research.archives['station-dispatch'] = { completed: true, progressMs: 90 * 60_000 }
    const cells: PlayerFacilityKind[] = ['power', side, 'life-support', side, 'warning', side, 'power', side, 'service']
    g.station.cells = cells.map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
    let state = createStationSecurity()
    const travel = STATION_SECURITY_TRAVEL_MS, battle = kind === 'patrol' ? 13_000 : 0
    const duration = battle + eta(SECURITY_WORK_MS - battle, 4)
    let circuits = 0
    const host: StationSecurityHost = {
      ready: r.securityHost.ready, warningOnline: r.securityHost.warningOnline, warningCell: r.securityHost.warningCell,
      factor: r.securityHost.factor,
      team: () => ({ available: true, shipId: 'test-ship' }),
      claimTeams: () => true, releaseTeams: () => {}, available: () => 100, take: () => true,
      settle: ({ reward }) => { circuits += reward['part-circuit'] ?? 0 },
      resolve: () => ({ outcome: 'victory', durationMs: battle, ammoUsed: {}, reward: {} }),
    }
    expect(stationSecurityCommand(state, host, { kind: 'start', missionKind: kind, teamIds: ['crew-1'] })).toEqual({ ok: true })
    advanceStationSecurity(state, host, travel)
    expect(stationSecurityView(state, host).missions[0].remainingMs).toBe(duration)
    if (battle) {
      advanceStationSecurity(state, host, battle)
      expect(state.mission!.progressMs).toBe(battle)
    }
    advanceStationSecurity(state, host, 60_000)
    state = cleanStationSecurity(structuredClone(state), host)
    expect(state.mission).toMatchObject({ progressMs: battle + 110_000, elapsedMs: battle + 60_000 })
    const invalid = structuredClone(state)
    invalid.mission!.elapsedMs = battle + 59_999
    expect(() => cleanStationSecurity(invalid, host)).toThrow()
    advanceStationSecurity(state, host, duration - battle - 60_001)
    expect(state.reports).toHaveLength(0)
    expect(stationSecurityView(state, host).missions[0].remainingMs).toBe(1)
    advanceStationSecurity(state, host, 1)
    expect(state.reports[0]).toMatchObject({ kind, durationMs: duration, experience: 20 })
    expect(circuits).toBe(kind === 'escort' ? 20 : 4)
    expect(state.mission?.durationMs).toBe(travel)
    advanceStationSecurity(state, host, travel)
    expect(cleanStationSecurity(state, host).mission).toBeUndefined()
    if (kind === 'escort') expect(state.exposure).toBe(STATION_SECURITY_MIN_ESCORT_MS)
  })
})
