import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { L10N } from '../../data/src/l10n/table'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { createPlayerStationGame, cleanPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { STATION_ADVANCED_RESEARCH, STATION_RESEARCH_CATALOG } from '../src/playerStation/research'
import { STATION_MAX_CELLS } from '../src/playerStation/stationLimits'
import { STATION_SECURITY_JOB_MS } from '../src/playerStation/securityModel'
import { cleanStationCampaign, stationGoalProved, STATION_STAGE_GOALS } from '../src/playerStation/campaign'
import { stationProsperity } from '../src/playerStation/prosperity'
import { validateStationChronicle } from '../src/playerStation/chronicleSave'
import { STATION_CHRONICLE_KINDS } from '../src/playerStation/chronicle'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { entryText, finaleAct, finaleScript, stationChecklist } from '../../../apps/desktop/src/renderer/src/features/stations/stationFinaleFacts'

const minute = 60_000
const ctx = buildSimContext()
function station() {
  const state = createInitialState({ nowWallMs: 0, seed: 7 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.modeChosen = true
  state.onboarding.step = 99
  const g = state.playerStation = createPlayerStationGame()
  g.active = g.discovered = g.station.built = true
  g.station.clockMs = g.crew.clockMs = g.security.clockMs = 90 * minute
  g.station.cells = (['power', 'life-support', 'service', 'research', 'training', 'refinery', 'manufacturing'] as const)
    .map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  g.development.expanded = true
  g.development.levels = { 0: 2, 1: 2 }
  for (const project of STATION_RESEARCH_CATALOG) {
    const progress = { progressMs: project.durationMs, completed: true }
    if (project.id === g.research.projectId) Object.assign(g.research, progress)
    else g.research.archives[project.id] = progress
  }
  for (const person of g.population.people.slice(0, 3)) Object.assign(person, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  g.training.qualifications[0] = 'engineer'
  g.training.qualifications[1] = 'researcher'
  g.training.qualifications[2] = 'engineer'
  for (const source of g.security.sources) source.cleared = true
  g.security.exposure = g.guardServiceMs = STATION_SECURITY_JOB_MS
  g.crew.sequence = 1
  g.history = { refiningPeak: 17, manufacturingPeak: 2, escortsReturned: 1, defensesWon: 0, crewGrowthPeak: 3 }
  return new PlayerStationGameRuntime(state, ctx)
}
const text = (id: string, params?: Record<string, string | number>) => id + (params ? JSON.stringify(params) : '')

function outerStation() {
  const rt = station(), { g } = rt
  const project = STATION_ADVANCED_RESEARCH.find(p => p.id === 'station-truss')!
  g.research.archives[project.id] = { completed: true, progressMs: project.durationMs }
  g.development.outer = true
  g.station.cells[4].kind = 'power'
  for (let cellIndex = 7; cellIndex < STATION_MAX_CELLS; cellIndex++) {
    g.station.cells.push({ cellIndex, kind: cellIndex < 9 ? 'power' : 'life-support', enabled: true })
  }
  for (const cell of g.station.cells) {
    if (cell.kind === 'power' || cell.kind === 'life-support') g.development.levels[cell.cellIndex] = 2
  }
  for (const person of g.population.people.slice(0, 180)) Object.assign(person, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  expect(rt.ready()).toBe(true)
  expect(stationProsperity(rt)).toMatchObject({ residents: 180, buildings: 50, stationLevel: 20, total: 250 })
  return rt
}

describe('交班纪事', () => {
  it('六人旧档停产后保留八项实绩，读档和主动确认都不能提前交班', () => {
    const { g, state } = station()
    for (const person of g.population.people.slice(3, 6)) Object.assign(person, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
    g.campaign.achieved = [...STATION_STAGE_GOALS]
    for (const cell of g.station.cells) if (cell.kind === 'manufacturing' || cell.kind === 'refinery') cell.enabled = false
    const old = JSON.parse(JSON.stringify(g))
    old.version = 1
    old.population.people.length = old.training.qualifications.length = 6
    delete old.frontier
    state.playerStation = cleanPlayerStationGame(old)!
    const rt = new PlayerStationGameRuntime(state, ctx)
    expect(rt.g.frontier.director.bases.every(base => base.cleared)).toBe(true)
    expect(stationProsperity(rt)).toMatchObject({ residents: 6, buildings: 12, stationLevel: 10, total: 28 })
    expect(stationChecklist(rt, text).items.every(item => item.done)).toBe(true)
    expect(rt.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
    expect(rt.g.campaign).toMatchObject({ achieved: [...STATION_STAGE_GOALS], independent: false })
    expect(rt.g.campaign.handover).toBeUndefined()
  })

  it('三人八项不能新交班，已交班旧档仍保留当时的布局和三人，回看不改账', () => {
    const rt = station(), { g, state } = rt
    g.development.layout = Array.from({ length: 16 }, (_, i) => 15 - i)
    expect(STATION_STAGE_GOALS.every(goal => stationGoalProved(g, goal))).toBe(true)
    expect(stationChecklist(rt, text).items.every(row => row.done)).toBe(true)
    const wallet = structuredClone(state.wallet), inventory = structuredClone(state.warehouse)
    expect(rt.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
    expect(g.campaign.handover).toBeUndefined()
    const old = structuredClone(g)
    old.campaign.independent = true
    old.campaign.handover = rt.campaignHost.chronicle!.snapshot()
    g.campaign = cleanPlayerStationGame(old)!.campaign
    const snap = g.campaign.handover!
    expect(snap).toMatchObject({ residents: 3, focus: 'research', defenses: 0, entries: 0, size: 16 })
    expect(snap.cells.find(cell => cell.kind === 'power')?.position).toBe(15)
    expect(snap.crew).toBeUndefined()
    expect(cleanPlayerStationGame(JSON.parse(JSON.stringify(g)))?.campaign).toEqual(g.campaign)
    const script = finaleScript(rt, text)
    expect(script[3].title).toContain('finale.safe')
    expect(script[4].note).toContain('"p1":3')
    expect(JSON.stringify(script)).not.toContain('17')
    const before = structuredClone(g)
    expect(rt.command('declare', {})).toEqual({ ok: false, reason: 'completed' })
    expect(g).toEqual(before)
    expect(state.wallet).toEqual(wallet)
    expect(state.warehouse).toEqual(inventory)
    g.station.cells[0].enabled = false
    g.development.layout.reverse()
    g.population.people[3].status = 'resident'
    g.history.defensesWon = 5
    g.campaign.chronicle = [{ kind: 'delivery', clockMs: snap.clockMs, line: 'refinery', itemId: 'min-tritanium', count: 900 }]
    expect(finaleScript(rt, text)).toEqual(script)
    expect(g.campaign.handover).toEqual(before.campaign.handover)
    validateStationChronicle(g)
  })
  it('外圈扩建后的旧交班沿用五列布局，额外研究计入回顾，八项目标数量固定', () => {
    const rt = outerStation(), { g } = rt
    g.development.layout = Array.from({ length: STATION_MAX_CELLS }, (_, i) => STATION_MAX_CELLS - 1 - i)
    expect(stationChecklist(rt, text).items).toHaveLength(8)
    expect(rt.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
    rt.g.campaign.independent = true
    rt.g.campaign.handover = rt.campaignHost.chronicle!.snapshot()
    const snap = g.campaign.handover!
    expect(snap).toMatchObject({ size: 25, research: 7, residents: 180 })
    expect(snap.cells.find(cell => cell.position === 24)).toMatchObject({ kind: 'power', level: 2 })
    expect(snap.cells.find(cell => cell.kind === 'refinery')?.position).toBe(19)
    expect(cleanPlayerStationGame(JSON.parse(JSON.stringify(g)))?.campaign.handover).toEqual(snap)
    const before = structuredClone(g)
    expect(rt.command('declare', {})).toEqual({ ok: false, reason: 'completed' })
    expect(g).toEqual(before)
  })
  it('旧自主不补发、不推算人口和交火，未达到防守时不落快照', () => {
    const rt = outerStation(), { g } = rt
    g.guardServiceMs--
    expect(rt.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
    expect(g.campaign.handover).toBeUndefined()
    g.guardServiceMs++
    g.campaign = cleanStationCampaign({ version: 1, independent: true, achieved: [...STATION_STAGE_GOALS] })
    const before = structuredClone(rt.state)
    expect(finaleScript(rt, text)[3].title).toContain('legacyWatch')
    expect(rt.command('declare', {})).toEqual({ ok: false, reason: 'completed' })
    expect(rt.state).toEqual(before)
  })
  it('旧交班的工业与击退用实绩，损坏和离线设施熄灯，拒绝快照造假', () => {
    const rt = outerStation(), { g } = rt
    g.station.cells[3].kind = 'refinery'
    g.station.cells[5].kind = 'service'
    rt.state.warehouse.items['ore-veldspar'] = 2000
    expect(rt.command('refining', { kind: 'assign', personIndex: 0, cellIndex: 3, itemId: 'ore-veldspar' })).toEqual({ ok: true })
    g.history.defensesWon = 1
    g.campaign.chronicle = [{ kind: 'delivery', clockMs: 15, line: 'manufacturing', itemId: 'part-circuit', count: 12 }]
    g.development.damaged = [5]
    g.station.cells[6].enabled = false
    expect(stationProsperity(rt).total).toBe(248)
    expect(rt.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
    for (const person of g.population.people.slice(180, 182)) Object.assign(person, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
    expect(stationProsperity(rt).total).toBe(250)
    expect(rt.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
    rt.g.campaign.independent = true
    rt.g.campaign.handover = rt.campaignHost.chronicle!.snapshot()
    const script = finaleScript(rt, text)
    expect(script[2].title).toContain('industry')
    expect(script[2].line).toContain('"p3":12')
    expect(script[3].title).toContain('win')
    expect(g.campaign.handover!.cells.filter(c => ['damaged', 'offline'].includes(c.status))).toHaveLength(2)
    const copy = cleanStationCampaign(g.campaign)
    copy.handover!.cells[1].position = copy.handover!.cells[0].position
    expect(() => cleanStationCampaign(copy)).toThrow()
    expect(() => cleanStationCampaign({ ...g.campaign, independent: false })).toThrow()
    expect(() => cleanStationCampaign({ ...g.campaign, chronicle: [...g.campaign.chronicle!, ...g.campaign.chronicle!] })).toThrow()
    g.campaign.handover!.residents++
    expect(() => validateStationChronicle(g)).toThrow()
  })
  it('逐次结算 12 条首次记录，批量接收中途重读、同刻双队返航、卸货即停和库存停机', () => {
    const rt = station(), { g } = rt
    const shipId = addShipToFleet(rt.state, 'whale-king')
    rt.state.fleet[shipId].customName = '<船>&'
    g.station.cells[0].enabled = false
    g.population.people.forEach(p => { p.status = 'dormant'; p.receiveMs = 0 })
    g.history.refiningPeak = g.history.manufacturingPeak = g.history.escortsReturned = 0
    g.security.sources[2].cleared = false
    const observer = () => new PlayerStationGameRuntime(rt.state, ctx).campaignHost.chronicle!
    let clock = observer()
    const tick = () => { g.station.clockMs++; clock.observe(); clock.observe() }
    const receive = (people: number[]) => {
      const active = people[0]
      g.population.people[active].status = 'receiving'
      g.population.trip = { phase: 'receiving', shipId, people, active, slots: people.length, progressMs: 0, positionMs: 0, protectedQueue: [], safety: false, cargo: {} }
      tick()
      g.population.people[active].status = 'resident'
      g.population.people[active].receiveMs = POPULATION_RECEIVE_MS
      if (people.length > 1) { g.population.trip.people = people.slice(1); delete g.population.trip.active }
      else delete g.population.trip
      tick()
    }
    g.station.cells[0].enabled = true
    tick()
    receive([0])
    receive([1, 2])
    expect(g.campaign.chronicle?.some(e => e.kind === 'batch')).toBe(false)
    g.campaign = cleanStationCampaign(g.campaign)
    clock = observer()
    receive([2])
    g.training.active = { personIndex: 0, course: 'engineer', paused: false, progressMs: 1 }
    g.mining.runs.push({ shipId, personIndex: 1, beltId: 'belt', phase: 'returning', cargo: { 'ore-veldspar': 33 }, tripsDone: 0,
      paused: false, stopping: true, durationMs: 1, progressMs: 0, cyclesDone: 1, rvLeft: 0, rng: { count: 0, seed: 1 } })
    g.manufacturing.runs.push({ cellIndex: 6, personIndex: 2, cycleMs: 5, paused: false, blueprintId: 'part-circuit',
      input: {}, output: { 'part-circuit': 5 }, batchesDone: 0, progressMs: 0, target: 5, targetItemId: 'part-circuit' })
    g.development.damaged = [5]
    g.development.projects.push({ cellIndex: 5, kind: 'repair', progressMs: 0, durationMs: 1, engineerIndices: [], paused: false, spent: {} })
    tick()
    g.training.qualifications[0] = 'engineer'
    delete g.training.active
    g.mining.runs.pop()!.tripsDone++
    g.manufacturing.runs[0].batchesDone = 1
    g.manufacturing.runs[0].targetReached = true
    g.history.manufacturingPeak = 1
    g.development.projects.pop()!.progressMs = 1
    g.development.damaged = []
    g.crew.teams.push({ name: '<甲>&', id: 'a', shipId } as typeof g.crew.teams[number])
    g.security.guard = { shipIds: [shipId], teamIds: ['a'], paused: false }
    tick()
    delete g.security.guard
    g.security.mission2 = { id: 42, kind: 'escort', phase: 'returning', completed: true, teamIds: ['a'], shipIds: [shipId],
      durationMs: 10, progressMs: 0, stopped: false, paused: false }
    tick()
    g.history.escortsReturned++
    delete g.security.mission2
    const report = { clockMs: 20, durationMs: 1, ammoUsed: {}, reward: {}, materialRisk: false, experience: 0 }
    g.security.reports.push({ ...report, kind: 'returned', missionId: 40, id: 1, teamIds: ['other'] },
      { ...report, kind: 'returned', missionId: 42, id: 2, teamIds: ['a'] })
    g.security.sequence = 2
    g.security.sources[2].cleared = true
    tick()
    const entries = g.campaign.chronicle!
    expect(entries.map(e => e.kind).sort()).toEqual([...STATION_CHRONICLE_KINDS].sort())
    expect(entries.find(e => e.kind === 'return')).toMatchObject({ team: '<甲>&', ship: '<船>&' })
    expect(entries.find(e => e.kind === 'batch')).toMatchObject({ count: 2 })
    expect(cleanStationCampaign(JSON.parse(JSON.stringify(g.campaign)))).toEqual(g.campaign)
    validateStationChronicle(g)
  })
  it('五幕边界按 8、20、34、48 秒切换', () => {
    expect([0, 7.99, 8, 20, 34, 48, 60].map(finaleAct)).toEqual([0, 0, 1, 2, 3, 4, 4])
  })
  it('交班列出副研究席的暂停工作，装备交货用名称，不把技术编号交给居民', () => {
    const rt = station()
    rt.g.research.parallel = { projectId: 'station-grid', paused: true, cellIndex: 3, personIndex: 1 }
    expect(stationChecklist(rt, text).problems).toContainEqual({
      target: { tab: 'research', projectId: 'station-grid', cellIndex: 3 },
      label: expect.stringContaining('ui.playerStationGame.science.name.station-grid'),
    })
    const [itemId, module] = Array.from(ctx.modules.entries())[0]
    const entry = { kind: 'delivery', clockMs: 50, count: 1, line: 'manufacturing', itemId } as const
    expect(entryText(rt, text, entry)).toContain(module.name)
  })
  it('旧交班纪事的默认队名随界面语言变化，自定义名和原始记录保持不变', () => {
    const rt = station()
    const record = Object.freeze({ kind: 'guard', clockMs: 50, team: '第 12 舰员队' } as const)
    for (const lang of ['zh', 'en'] as const) {
      const render = (id: string, params?: Record<string, string | number>) =>
        (L10N[id]?.[lang] ?? '{p1}').replace('{p1}', String(params?.p1))
      const expected = lang === 'en' ? 'Crew Team 12' : record.team
      expect(entryText(rt, render, record)).toContain(expected)
      expect(entryText(rt, render, { ...record, team: 'Crew Team 12' })).toContain(expected)
      expect(entryText(rt, render, { ...record, team: '第 12 舰员队 · 北星' })).toContain('第 12 舰员队 · 北星')
    }
  })
})
