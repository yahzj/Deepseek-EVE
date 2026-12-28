import { describe, expect, it } from 'vitest'
import { growStationForHandover, prepareClearFleet, stationGrowthJourney } from '../../../tools/player-station-game/growthJourney'
import { advanceGame } from '../src/engine'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { stationCampaignView, STATION_STAGE_GOALS, type StationStageGoal } from '../src/playerStation/campaign'
import { CREW_QUALIFICATION_MS, CREW_TICK_MS } from '../src/playerStation/crew'
import { STATION_COURSE_MS } from '../src/playerStation/training'
import { POPULATION_PORT_MS } from '../src/playerStation/population'
import { DEVELOPMENT_RULES } from '../src/playerStation/development'
import { STATION_RESEARCH_CATALOG } from '../src/playerStation/research'
import { PLAYER_FACILITIES } from '../src/playerStation/rules'
import {
  STATION_SECURITY_SOURCES,
  STATION_SECURITY_TRAVEL_MS, type StationSecurityAction,
} from '../src/playerStation/security'

const minute = 60_000
// 本路线未研究站内调度。按 110% 工效核对完工前后，再补足原有观察时长。
const workMs = (baseMs: number) => Math.ceil(baseMs * 10 / 11)
type Bill = Readonly<Record<string, number>>

function inventory(items: Bill) {
  return Object.fromEntries(Object.entries(items).filter(([, count]) => count !== 0))
}

function balance(before: Bill, cost: Bill, reward: Bill = {}) {
  const after = { ...before }
  for (const [id, n] of Object.entries(cost)) after[id] = (after[id] ?? 0) - n
  for (const [id, n] of Object.entries(reward)) after[id] = (after[id] ?? 0) + n
  return inventory(after)
}

class Journey {
  constructor(public runtime: PlayerStationGameRuntime) {}
  get state() { return this.runtime.state }
  get game() { return this.runtime.g }
  get stock() { return inventory(this.state.warehouse.items) }
  get goals() { return stationCampaignView(this.game.campaign, this.runtime.campaignHost) }
  get team() { return this.game.crew.teams[0] }

  ship(defId: string) {
    const id = Object.keys(this.state.fleet).find(id => id !== this.state.shipId && this.state.fleet[id].defId === defId)
    if (!id) throw new Error(`合成舰队缺少 ${defId}`)
    return id
  }

  command(domain: string, action: unknown) {
    expect(this.runtime.command(domain, action), `${domain} ${JSON.stringify(action)}`).toMatchObject({ ok: true })
  }

  security(action: StationSecurityAction) { this.command('security', action) }

  advance(ms: number) {
    advanceGame(this.state, ms, this.runtime.ctx, { nowWallMs: 0 })
  }

  until(done: () => boolean) {
    for (let step = 0; !done() && step < 60; step++) {
      const remaining = this.runtime.nextEventMs()
      expect(Number.isFinite(remaining), '在途流程没有下一事件').toBe(true)
      this.advance(Math.max(1, remaining))
    }
    expect(done()).toBe(true)
  }

  reload() {
    const goals = this.goals
    const restored = loadSaveFile(serializeSaveFile(this.state, 0)).state
    expect(restored.playerStation).toEqual(this.game)
    expect(inventory(restored.warehouse.items)).toEqual(this.stock)
    this.runtime = new PlayerStationGameRuntime(restored, this.runtime.ctx)
    expect(this.goals).toEqual(goals)
  }

  checkpoint(...earned: StationStageGoal[]) {
    const expected = STATION_STAGE_GOALS.filter(id => earned.includes(id))
    expect(this.game.campaign.achieved).toEqual(expected)
    expect(this.goals.goals).toMatchObject(STATION_STAGE_GOALS.map(id => ({
      id, achieved: earned.includes(id), current: earned.includes(id),
    })))
    expect(this.goals.independent).toBe(false)
    expect(this.goals.prosperity).toBeLessThan(250)
    expect(this.goals.canDeclare).toBe(false)
    this.reload()
    expect(this.runtime.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
    expect(this.game.campaign.independent).toBe(false)
    expect(this.game.campaign.handover).toBeUndefined()
  }

  rejectRepeatDeclaration() {
    const before = structuredClone(this.state)
    expect(this.runtime.command('declare', {})).toEqual({ ok: false, reason: 'completed' })
    expect(this.state).toEqual(before)
  }
}

function qualifyTeam() {
  const w = new Journey(stationGrowthJourney(0, 'power').runtime)
  const freight = w.ship('whale-king')
  const build = (facility: keyof typeof PLAYER_FACILITIES, cellIndex: number) =>
    w.command('station', { kind: 'build', facility, cellIndex })
  build('life-support', 1)
  build('service', 2)
  w.until(() => w.runtime.view().receptionReady)
  w.command('population', { kind: 'start', shipId: freight, count: 1 })
  w.advance(POPULATION_PORT_MS - 1)
  expect(w.game.population.trip?.phase).toBe('loading')
  expect(w.game.frontier.reports).toHaveLength(0)
  w.advance(1)
  expect(w.game.population.trip?.phase).toBe('outbound')
  expect(w.game.frontier.reports).toMatchObject([{ outcome: 'sighting', spent: {}, loot: {} }])
  expect(w.game.frontier.director.scoutAt).toBe(w.game.security.clockMs + 45 * minute)
  w.reload()
  w.until(() => w.runtime.populationView().residents === 1)
  w.checkpoint()
  const courses = ['engineer', 'engineer', 'researcher']
  for (const course of courses) w.command('training', { kind: 'enqueue', course })
  expect(w.runtime.trainingView().active?.remainingMs).toBe(workMs(STATION_COURSE_MS))
  w.command('population', { kind: 'start', shipId: freight, count: 5 })
  w.until(() => w.runtime.populationView().residents === 2)
  w.checkpoint()
  w.until(() => w.runtime.populationView().residents === 3)
  w.checkpoint('settlement')
  w.until(() => w.runtime.populationView().residents === 6 && w.runtime.trainingView().researchers === 1)
  expect(w.runtime.trainingView().engineers).toBe(2)
  w.advance(courses.length * (STATION_COURSE_MS - workMs(STATION_COURSE_MS)))
  expect(w.game.shipLocks[freight]).toBeUndefined()
  w.command('station', { kind: 'toggle', cellIndex: 0 })
  w.reload()
  expect(w.goals.goals.find(goal => goal.id === 'settlement')).toMatchObject({ current: false, achieved: true })
  w.command('station', { kind: 'toggle', cellIndex: 0 })

  build('refinery', 3)
  build('research', 4)
  w.until(() => !w.game.station.projects.length)
  w.command('refining', { kind: 'assign', cellIndex: 3, personIndex: 5, itemId: 'ore-veldspar' })
  const ore = w.stock['ore-veldspar']
  const refinery = w.game.refining.runs[0]
  w.advance(refinery.cycleMs)
  expect(w.stock['ore-veldspar']).toBe(ore - refinery.batchUnits)
  expect(w.game.history.refiningPeak).toBe(1)
  w.command('refining', { kind: 'stop', cellIndex: 3 })
  w.checkpoint('settlement')

  const [first, ...queue] = STATION_RESEARCH_CATALOG
  w.command('research', { kind: 'assign', cellIndex: 4, personIndex: 2, projectId: first.id })
  for (const project of queue) w.command('research', { kind: 'enqueue', projectId: project.id })
  expect(w.runtime.researchView().queue).toEqual(queue.map(project => project.id))
  w.reload()
  let researchSurplus = 0
  for (const [i, project] of STATION_RESEARCH_CATALOG.entries()) {
    expect(w.game.research.projectId).toBe(project.id)
    const elapsed = workMs(project.durationMs)
    expect(w.runtime.researchView().remainingMs).toBe(elapsed)
    researchSurplus += project.durationMs - elapsed
    w.advance(elapsed - 1)
    expect(w.runtime.researchView().catalog.filter(row => row.completed)).toHaveLength(i)
    expect(w.game.campaign.achieved).toEqual(['settlement'])
    w.advance(1)
    expect(w.runtime.researchView().catalog[i].completed).toBe(true)
    w.reload()
  }
  w.advance(researchSurplus)
  expect(w.game.research.assignment).toBeUndefined()
  w.checkpoint('settlement', 'research')

  w.command('development', { kind: 'expand' })
  w.advance(DEVELOPMENT_RULES.expand.durationMs)
  expect(w.runtime.view().cellCount).toBe(16)
  w.checkpoint('settlement', 'research')
  w.command('development', { kind: 'power-upgrade', cellIndex: 0 })
  w.command('development', { kind: 'life-upgrade', cellIndex: 1 })
  const powerMs = DEVELOPMENT_RULES['power-upgrade'].durationMs
  w.advance(powerMs)
  expect(w.game.development.levels).toEqual({ 0: 2 })
  w.checkpoint('settlement', 'research')
  w.advance(DEVELOPMENT_RULES['life-upgrade'].durationMs - powerMs)
  expect(w.game.development.levels).toEqual({ 0: 2, 1: 2 })
  w.checkpoint('settlement', 'research', 'expansion')

  build('manufacturing', 9)
  build('training', 10)
  w.until(() => !w.game.station.projects.length)
  w.command('manufacturing', { kind: 'assign', cellIndex: 9, personIndex: 3, blueprintId: 'bp-part-circuit', batches: 1 })
  const batch = w.game.manufacturing.runs[0]
  const before = { ...w.stock }
  w.advance(workMs(batch.cycleMs) - 1)
  expect(w.stock).toEqual(before)
  w.checkpoint('settlement', 'research', 'expansion')
  w.advance(1)
  expect(w.runtime.manufacturingView().runs[0].completed).toBe(true)
  w.advance(batch.cycleMs - workMs(batch.cycleMs))
  expect(w.stock).toEqual(balance(before, batch.input, batch.output))
  w.checkpoint('settlement', 'industry', 'research', 'expansion')

  w.command('crew', { kind: 'create', shipId: w.ship('sh-hammerhead'), members: [3, 4] })
  w.advance(CREW_QUALIFICATION_MS)
  w.command('crew', { kind: 'promote', teamId: w.team.id })
  w.advance(CREW_QUALIFICATION_MS)
  expect(w.team).toMatchObject({ tier: 3, growth: 0, activity: 'idle' })
  w.checkpoint('settlement', 'industry', 'research', 'expansion')
  return w
}

function checkDefense(w: Journey) {
  const teamIds = [w.team.id], shipId = w.team.shipId!
  const guard = { kind: 'guard', teamIds } as const
  w.security(guard)
  w.advance(12 * minute)
  w.security({ kind: 'pause', target: 'guard' })
  w.reload()
  w.advance(2 * minute)
  expect(w.game.guardServiceMs).toBe(12 * minute)
  expect(w.game.shipLocks[shipId]).toBe('security')
  expect(w.runtime.command('security', { kind: 'start', missionKind: 'escort', teamIds })).toEqual({ ok: false, reason: 'teams' })
  w.security({ kind: 'unguard' })
  w.reload()
  expect(w.game.shipLocks[shipId]).toBeUndefined()
  w.security(guard)
  w.command('station', { kind: 'toggle', cellIndex: 0 })
  w.advance(minute)
  expect(w.game.guardServiceMs).toBe(12 * minute)
  w.command('station', { kind: 'toggle', cellIndex: 0 })
  w.advance(18 * minute - 1)
  w.checkpoint('settlement', 'industry', 'research', 'expansion', 'crew')
  w.advance(1)
  expect(w.game.guardServiceMs).toBe(30 * minute)
  w.security({ kind: 'unguard' })
  w.checkpoint('settlement', 'industry', 'research', 'expansion', 'crew', 'defense')
}

function escort(w: Journey) {
  const shipId = w.team.shipId!
  const stock = { ...w.stock }
  const last = w.game.frontier.nextReport
  w.security({ kind: 'start', missionKind: 'escort', teamIds: [w.team.id] })
  expect(w.stock).toEqual(stock)
  w.until(() => w.game.security.mission?.phase !== 'outbound')
  w.reload()
  const mission = w.game.security.mission!
  expect(mission.phase).toBe('operation')
  w.until(() => w.game.security.mission?.phase === 'returning')
  expect(w.game.security.mission).toMatchObject({ phase: 'returning', completed: true })
  expect(w.game.security.reports.at(-1)).toMatchObject({ kind: 'escort', ammoUsed: {}, reward: {} })
  const settled = w.game.frontier.reports.filter(row => row.id > last)
    .reduce((items, row) => balance(items, row.spent, row.loot), stock)
  expect(w.stock).toEqual(settled)
  w.reload()
  w.advance(STATION_SECURITY_TRAVEL_MS - 1)
  expect(w.game.history.escortsReturned).toBe(0)
  expect(w.game.campaign.achieved).not.toContain('logistics')
  expect(w.game.shipLocks[shipId]).toBe('security')
  w.advance(1)
  w.reload()
  expect(w.game.shipLocks[shipId]).toBeUndefined()
  expect(w.game.history.escortsReturned).toBe(1)
  expect(w.stock).toEqual(settled)
}

function clearThreats(w: Journey) {
  const shipId = w.team.shipId!
  const teamIds = prepareClearFleet(w.runtime)
  w.reload()
  for (const [index, source] of STATION_SECURITY_SOURCES.entries()) {
    const dispatch = { kind: 'start', missionKind: 'clear', sourceId: source.id, teamIds } as const
    if (index === 0) {
      const growth = w.team.growth
      const stock = { ...w.stock }
      w.security(dispatch)
      w.until(() => w.game.security.mission?.phase !== 'outbound')
      const { id, result } = w.game.security.mission!
      const spent = balance(stock, result!.ammoUsed!)
      w.security({ kind: 'stop' })
      w.reload()
      expect(w.game.security.reports.at(-1)).toMatchObject({ missionId: id, reason: 'stopped', reward: {}, experience: 0 })
      expect(w.runtime.command('security', dispatch)).toEqual({ ok: false, reason: 'busy' })
      expect(w.game.shipLocks[shipId]).toBe('security')
      w.advance(STATION_SECURITY_TRAVEL_MS)
      expect(w.game.shipLocks[shipId]).toBeUndefined()
      expect(w.team.growth).toBe(growth)
      expect(w.stock).toEqual(spent)
      expect(w.game.security.sources[0].cleared).toBe(false)
    }
    const stock = { ...w.stock }
    w.security(dispatch)
    w.until(() => w.game.security.mission?.phase !== 'outbound')
    w.reload()
    const { id, result, durationMs } = w.game.security.mission!
    expect(result?.outcome).toBe('victory')
    expect(Object.keys(result!.ammoUsed!).length).toBeGreaterThan(0)
    expect(w.stock).toEqual(balance(stock, result!.ammoUsed!))
    w.advance(durationMs - 1)
    const remaining = { ...w.game.frontier.director.bases[index].stock }
    expect(w.game.security.sources.filter(row => row.cleared)).toHaveLength(index)
    expect(w.game.campaign.achieved).not.toContain('security')
    w.advance(1)
    expect(w.game.security.reports.at(-1)).toMatchObject({ missionId: id, outcome: 'victory', sourceId: source.id })
    expect(w.game.security.sources[index].cleared).toBe(true)
    expect(w.game.campaign.achieved.includes('security')).toBe(index === 2)
    expect(result!.reward).toEqual({})
    expect(w.game.frontier.director.bases[index].stock).toEqual({})
    expect(w.game.frontier.reports[0]).toMatchObject({ source: index, outcome: 'cleared', loot: remaining, spent: result!.ammoUsed })
    const settled = balance(stock, result!.ammoUsed!, remaining)
    const growth = w.team.growth
    w.reload()
    w.advance(STATION_SECURITY_TRAVEL_MS)
    expect(w.runtime.command('security', dispatch)).toEqual({ ok: false, reason: 'cleared' })
    expect(w.game.shipLocks[shipId]).toBeUndefined()
    expect(w.stock).toEqual(settled)
    expect(w.team.growth).toBe(growth)
    expect(w.game.security.reports.filter(row => row.kind === 'clear' && row.outcome === 'victory')).toHaveLength(index + 1)
    w.reload()
  }
}

describe('自主据点的八项成果与持续经营', () => {
  it('逐段读档，达标才记账。停守重派累计有效时间，清剿中止后可重派且每处只结算一次', () => {
    const w = qualifyTeam()
    const teamId = w.team.id
    w.command('crew', { kind: 'plan', teamId, course: 'fire-control' })
    w.advance(CREW_TICK_MS - 1)
    expect(w.game.shipLocks[w.team.shipId!]).toBe('training')
    w.checkpoint('settlement', 'industry', 'research', 'expansion')
    w.advance(1)
    expect(w.team.growth).toBe(1)
    w.command('crew', { kind: 'idle', teamId })
    w.checkpoint('settlement', 'industry', 'research', 'expansion', 'crew')
    checkDefense(w)
    escort(w)
    w.checkpoint('settlement', 'industry', 'research', 'expansion', 'crew', 'defense', 'logistics')
    clearThreats(w)
    w.checkpoint(...STATION_STAGE_GOALS)
    growStationForHandover(w.runtime, 198)
    expect(w.goals).toMatchObject({ prosperity: 252, canDeclare: false })
    w.command('station', { kind: 'toggle', cellIndex: 2 })
    w.reload()
    expect(w.goals.prosperity).toBe(250)
    expect(w.goals.goals.find(goal => goal.id === 'settlement')).toMatchObject({ current: false, achieved: true })
    expect(w.goals.canDeclare).toBe(false)
    w.command('station', { kind: 'toggle', cellIndex: 2 })
    expect(w.runtime.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
    w.reload()
    expect(w.goals).toMatchObject({ canDeclare: false, independent: false })
  }, 30_000)

  it('不排模拟训练也能通过护航成长，只有实战才扣补给和发放缴获', () => {
    const w = qualifyTeam()
    escort(w)
    expect(w.team.growth).toBeGreaterThan(0)
    expect(w.game.history.escortsReturned).toBe(1)
    w.checkpoint('settlement', 'industry', 'research', 'expansion', 'crew', 'logistics', 'defense')
  }, 30_000)

  it('没有新航次时不会定时刷入侵，守备接应矿船击退侦察后不足30分钟也记防守', () => {
    const w = qualifyTeam()
    w.advance(6 * 60 * minute)
    expect(w.game.history.defensesWon).toBe(0)
    expect(w.game.frontier.battle).toBeUndefined()
    const shipId = w.ship('sandcat'), belt = w.runtime.belts().find(b => w.runtime.miningHost.params(shipId, b.id))!
    w.security({ kind: 'guard', teamIds: [w.team.id] })
    w.command('mining', { kind: 'assign', shipId, personIndex: 0, beltId: belt.id })
    w.until(() => w.game.frontier.director.active?.phase === 'approach')
    w.advance(19_999)
    expect(w.game.frontier.battle).toBeUndefined()
    w.advance(1)
    w.reload()
    expect(w.game.history.defensesWon).toBe(0)
    const raid = w.game.frontier.battle!
    expect(raid.post).toBe('guard')
    expect(raid.result.outcome).toBe('victory')
    w.advance(raid.end - w.game.security.clockMs)
    expect(w.game.guardServiceMs).toBeLessThan(30 * minute)
    expect(w.game.history.defensesWon).toBe(1)
    expect(w.game.campaign.achieved).toContain('defense')
    w.security({ kind: 'unguard' })
    w.command('mining', { kind: 'stop', shipId })
    w.until(() => !w.game.shipLocks[shipId])
    escort(w)
    w.checkpoint('settlement', 'industry', 'research', 'expansion', 'crew', 'logistics', 'defense')
  }, 30_000)

  it('旧档带着在途矿船确认自主，重读后原船卸货、原仓制造，重复确认不重发成果或奖励', () => {
    const w = new Journey(stationGrowthJourney(0).runtime)
    const miner = w.ship('sandcat')
    const belt = w.runtime.belts().find(row => w.runtime.miningHost.params(miner, row.id))!
    w.command('mining', { kind: 'assign', shipId: miner, personIndex: 0, beltId: belt.id })
    w.until(() => w.game.mining.runs[0].cyclesDone > 0)
    const cargo = { ...w.game.mining.runs[0].cargo }
    expect(Object.keys(cargo).length).toBeGreaterThan(0)
    w.command('mining', { kind: 'stop', shipId: miner })
    const assets = () => ({
      fleet: w.state.fleet, items: w.stock, wallet: w.state.wallet, standings: w.state.standings,
      recipes: w.state.learnedRecipes, books: w.state.blueprintStock, locks: w.game.shipLocks,
    })
    const before = structuredClone(assets())
    const reports = structuredClone(w.game.security.reports)
    const rewarded = w.game.rewardedReportId
    const growth = w.team.growth
    expect(w.runtime.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
    w.runtime.g.campaign.independent = true
    w.runtime.g.campaign.handover = w.runtime.campaignHost.chronicle!.snapshot()
    expect(assets()).toEqual(before)
    w.reload()
    expect(w.game.shipLocks[miner]).toBe('mining')
    w.rejectRepeatDeclaration()
    w.until(() => !w.game.shipLocks[miner])
    expect(w.stock).toEqual(balance(before.items, {}, cargo))
    expect(w.state.fleet[miner].cargo).toEqual({})
    w.reload()

    const stock = { ...w.stock }
    w.command('manufacturing', { kind: 'assign', cellIndex: 9, personIndex: 0, blueprintId: 'bp-part-circuit', batches: 1 })
    const batch = w.game.manufacturing.runs[0]
    w.advance(workMs(batch.cycleMs) - 1)
    w.reload()
    expect(w.stock).toEqual(stock)
    w.advance(1)
    expect(w.runtime.manufacturingView().runs[0].completed).toBe(true)
    w.reload()
    w.advance(batch.cycleMs - workMs(batch.cycleMs))
    w.advance(batch.cycleMs)
    w.rejectRepeatDeclaration()
    expect(w.stock).toEqual(balance(stock, batch.input, batch.output))
    expect(w.game.shipLocks).toEqual({})
    expect(w.game.security.reports).toEqual(reports)
    expect(w.game.rewardedReportId).toBe(rewarded)
    expect(w.team.growth).toBe(growth)
    expect(w.game.history.escortsReturned).toBe(1)
    expect(w.game.campaign).toMatchObject({ independent: true, achieved: [...STATION_STAGE_GOALS] })
    w.reload()
  }, 30_000)
})
