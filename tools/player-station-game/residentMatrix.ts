/** 在仓库根目录执行 node node_modules/tsx/dist/cli.mjs tools/player-station-game/residentMatrix.ts。只读代码和内存合成档。 */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { offlineCapMsOf, offlineSplit, simulateOffline } from '../../packages/core/src/simulation'
import { advanceGame } from '../../packages/core/src/engine'
import { PlayerStationGameRuntime } from '../../packages/core/src/playerStation/gameRuntime'
import { STATION_STAGE_GOALS } from '../../packages/core/src/playerStation/campaign'
import { DEVELOPMENT_RULES } from '../../packages/core/src/playerStation/development'
import { researchCompleted, STATION_RESEARCH_CATALOG } from '../../packages/core/src/playerStation/research'
import { STATION_SECURITY_JOB_MS } from '../../packages/core/src/playerStation/security'
import { stationGrowthJourney } from './growthJourney'
import { budget, common, ctx, first, H, hours, mismatch, natural, needs, origins, prepare, seed, starter, snapshot, type Origin } from './residentOrigins'

const routes = {
  '工业优先': ['station-manufacturing', 'station-power-2', 'station-expansion-1', 'station-life-2', 'station-training', 'station-warning'],
  '科研扩建优先': ['station-expansion-1', 'station-power-2', 'station-life-2', 'station-manufacturing', 'station-training', 'station-warning'],
  '舰员安全优先': ['station-training', 'station-warning', 'station-expansion-1', 'station-power-2', 'station-life-2', 'station-manufacturing'],
}
type Route = keyof typeof routes
const routeNames = Object.keys(routes) as Route[]
const timings = [H / 4, 8 * H, 12 * H]
const marks = ['bodyStarted', 'built', 'services', 'resident', 'delivery', 'manufactured', 'expansion', 'team',
  'qualified', 'guard', 'escort', 'goals', 'independent'] as const
type Mark = typeof marks[number]
type Reached = { gameH: number; wallH: number; seenWallH: number; residents: number; refined: number; manufactured: number }
type Measurements = Partial<Record<Mark, Reached>>
type Visit = { wallH: number; gameH: number; commands: string[] }
interface Opening {
  supply: ReturnType<ReturnType<typeof prepare>['checkpoint']>
  times: Measurements
  events: Visit[]
  blocked: Record<string, number>
  wall: number
  waits: number
  inactive: number
  operationsMs: number
  checkpoints: number
}
// 第一位居民安置前没有任何路线专属操作。同起点、同回访周期共用这里的只读副本。
const openings = new Map<string, Opening>()
const ready = (runtime: PlayerStationGameRuntime) => {
  const g = runtime.g
  return {
    bodyStarted: !!g.station.project || g.station.built, built: g.station.built,
    services: g.station.cells.some(c => c.kind === 'service') && runtime.view().receptionReady,
    resident: g.population.people.some(p => p.status === 'resident'),
    delivery: g.history.refiningPeak > 0 || g.history.manufacturingPeak > 0,
    manufactured: g.history.manufacturingPeak > 0, expansion: g.development.expanded,
    team: g.crew.teams.length > 0, qualified: g.crew.teams.some(t => t.activity !== 'qualifying'),
    guard: g.guardServiceMs >= STATION_SECURITY_JOB_MS, escort: g.history.escortsReturned > 0,
    goals: g.campaign.achieved.length === STATION_STAGE_GOALS.length, independent: g.campaign.independent,
  }
}

function run(origin: Origin, route: Route, cadence: number, single = false) {
  const key = origin + '/' + cadence
  const opening = single ? undefined : openings.get(key)
  const start = prepare(origin, single, opening?.supply)
  const { state, freight, miner, patrol } = start
  const runtime = new PlayerStationGameRuntime(state, ctx), g = runtime.g
  const times: Measurements = structuredClone(opening?.times ?? {})
  const events: Visit[] = structuredClone(opening?.events ?? [])
  const blocked: Record<string, number> = { ...opening?.blocked }
  const crewFirst = route === '舰员安全优先', scienceFirst = route === '科研扩建优先'
  let wall = opening?.wall ?? 0, waits = opening?.waits ?? 0, inactive = opening?.inactive ?? 0, commands: string[] = []
  let operationsMs = opening?.operationsMs ?? 0, checkpoints = opening?.checkpoints ?? 0
  let launched = !!opening, enrolled = false, startedScience = false, mined = false
  const cap = offlineCapMsOf(state)
  const blockedVisit = new Set<string>()
  const note = (event: string) => commands.push(event)
  const command = (domain: string, action: { kind?: string; [key: string]: unknown }, required = true) => {
    const r = runtime.command(domain, action)
    const key = [domain, action.kind, action.facility, action.projectId, action.missionKind, action.sourceId].filter(Boolean).join('.')
    if (!r.ok) {
      if (required) throw new Error(JSON.stringify({ key, action, r, at: hours(wall) }))
      blockedVisit.add(key + '.' + r.reason)
    } else note(key)
    return r.ok
  }
  const has = (kind: string) => g.station.cells.some(c => c.kind === kind)
  const building = (kind: string) => has(kind) || g.station.projects.some(p => p.kind === kind)
  const build = (facility: string, cellIndex: number) => {
    if (!building(facility)) command('station', { kind: 'build', facility, cellIndex }, false)
  }
  const studied = (id: string) => researchCompleted(g.research, 'station-' + id)
  const develop = (kind: string, cellIndex?: number) => {
    if (!g.development.projects.some(p => p.kind === kind)) command('development', { kind, cellIndex }, false)
  }
  const expand = () => {
    if (!studied('expansion-1')) return
    if (!g.development.expanded) { develop('expand'); return }
    if (studied('power-2') && !g.development.levels[0]) develop('power-upgrade', 0)
    if (studied('life-2') && !g.development.levels[1]) develop('life-upgrade', 1)
  }
  const industry = () => {
    build('refinery', 3)
    if (studied('manufacturing')) build('manufacturing', 5)
    const free = () => runtime.trainingHost.residents().find(i => runtime.populationHost.personFree!(i)
      && (!crewFirst || i < 3) && (!scienceFirst || i >= 3 || g.development.expanded))
    if (!mined && !crewFirst && runtime.populationView().residents >= 6 && runtime.populationHost.personFree!(5)) {
      const belt = runtime.belts().find(b => runtime.miningHost.params(miner, b.id))
      assert(belt)
      command('mining', { kind: 'assign', shipId: miner, personIndex: 5, beltId: belt.id })
      command('mining', { kind: 'finish-trip', shipId: miner })
      mined = true
    }
    if (g.mining.runs[0]?.phase === 'mining' && Object.keys(g.mining.runs[0].cargo).length) command('mining', { kind: 'stop', shipId: miner })
    if (has('refinery') && !g.refining.runs.length && free() !== undefined) {
      command('refining', { kind: 'assign', cellIndex: 3, personIndex: free(), itemId: 'ore-veldspar', batches: 1 })
    }
    if (has('manufacturing') && !g.manufacturing.runs.length && free() !== undefined) {
      const recipe = runtime.manufacturingHost.recipe('bp-part-circuit')
      assert(recipe, '电路基板配方不可用')
      const reserve = !g.development.expanded && Object.hasOwn(recipe.input, 'min-tritanium')
        ? { 'min-tritanium': DEVELOPMENT_RULES.expand.bill['min-tritanium'] } : undefined
      command('manufacturing', { kind: 'assign', cellIndex: 5, personIndex: free(), blueprintId: 'bp-part-circuit', batches: 1, reserve })
    }
  }
  const security = () => {
    if (studied('training')) build('training', 6)
    if (studied('warning')) build('warning', 7)
    if (!has('training')) return
    if (!g.crew.teams.length && [3, 4, 5].every(i => runtime.populationHost.personFree!(i))) {
      command('crew', { kind: 'create', members: [3, 4, 5], tier: 3, shipId: patrol, name: '近域守备队' })
    }
    const team = g.crew.teams[0]
    if (!team || team.activity === 'qualifying' || g.security.mission || g.security.raid) return
    const teamId = team.id, teamIds = [teamId]
    if (team.pending) command('crew', { kind: 'reply', teamId, choice: 0 })
    if (!team.growth) {
      if (!team.planned) command('crew', { kind: 'plan', teamId, course: 'fire-control' })
      return
    }
    if (team.activity === 'training' || team.planned) command('crew', { kind: 'idle', teamId })
    const skillId = runtime.crewView().teams[0].learnable[0]
    if (skillId && !team.skills.length) command('crew', { kind: 'learn', teamId, skillId }, false)
    if (!has('warning')) return
    if (g.guardServiceMs < STATION_SECURITY_JOB_MS) {
      if (!g.security.guard) command('security', { kind: 'guard', teamIds })
      return
    }
    if (g.security.guard) command('security', { kind: 'unguard' })
    const source = g.security.sources.find(s => !s.cleared)
    if (!g.history.escortsReturned) command('security', { kind: 'start', missionKind: 'escort', teamIds }, false)
    else if (source) command('security', { kind: 'start', missionKind: 'clear', teamIds, sourceId: source.id }, false)
  }
  const schedule = () => {
    start.prepareVisit(note)
    if (!g.active) {
      command('activate', {})
      command('station', { kind: 'approve' })
      for (const [cellIndex, facility] of starter.entries()) command('plan', { kind: 'add', cellIndex, facility })
    }
    if (!g.station.built && !g.station.project && !g.bodyFlights) command('delivery', { target: 'body', shipId: freight, repeat: true }, false)
    if (!runtime.view().receptionReady) return
    if (!launched) {
      command('population', { kind: 'start', shipId: freight, count: single ? 1 : 6 })
      launched = true
    }
    if (single || !runtime.populationView().residents) return
    if (!enrolled) {
      const courses = !crewFirst && !scienceFirst ? ['engineer', 'engineer', 'researcher'] : ['engineer', 'researcher', 'engineer']
      for (const course of courses) command('training', { kind: 'enqueue', course })
      enrolled = true
    }
    const lab = () => {
      build('research', 4)
      const personIndex = runtime.researchHost.researchers().find(i => runtime.researchHost.personAvailable(i))
      if (startedScience || !has('research') || personIndex === undefined) return
      const order = routes[route]
      assert.deepEqual([...order].sort(), STATION_RESEARCH_CATALOG.map(p => p.id).sort())
      command('research', { kind: 'assign', cellIndex: 4, personIndex, projectId: order[0] })
      for (const projectId of order.slice(1)) command('research', { kind: 'enqueue', projectId })
      startedScience = true
    }
    if (scienceFirst) { lab(); expand(); if (g.development.expanded) industry(); if (g.development.expanded) security() }
    else if (crewFirst) { lab(); security(); if (building('warning')) { expand(); industry() } }
    else { industry(); lab(); if (building('manufacturing')) { expand(); security() } }
    if (g.campaign.achieved.length === STATION_STAGE_GOALS.length && g.guardServiceMs >= STATION_SECURITY_JOB_MS) command('declare', {})
  }
  const observe = (rt: PlayerStationGameRuntime, gameMs: number, wallMs: number, seen: number, allow?: Set<Mark>) => {
    const reached = ready(rt)
    for (const mark of marks) if (reached[mark] && !times[mark] && (!allow || allow.has(mark))) {
      times[mark] = { gameH: hours(gameMs), wallH: hours(wallMs), seenWallH: hours(seen),
        residents: rt.trainingHost.residents().length, refined: rt.g.history.refiningPeak, manufactured: rt.g.history.manufacturingPeak }
    }
  }
  const advance = () => {
    const before = state.gameMs
    const { deltaMs } = offlineSplit(cadence, cap)
    const copy = structuredClone(state)
    simulateOffline(state, wall, wall + cadence, ctx)
    assert.equal(state.gameMs, before + deltaMs)
    const reached = ready(runtime)
    const changed = new Set(marks.filter(k => reached[k] && !times[k]))
    if (changed.size) {
      const timeline = new PlayerStationGameRuntime(copy, ctx)
      let elapsed = 0
      while (elapsed < deltaMs && [...changed].some(k => !times[k])) {
        timeline.advance(0)
        const step = Math.min(deltaMs - elapsed, Math.max(1, timeline.nextEventMs()),
          ...copy.manufacturingRuns.filter(r => r.active).map(r => Math.max(1, Math.ceil(r.finishAtGameMs - copy.gameMs))))
        if (copy.manufacturingRuns.some(r => r.active)) advanceGame(copy, step, ctx)
        else { timeline.advance(step); copy.gameMs += step }
        elapsed += step
        observe(timeline, before + elapsed, wall + elapsed, wall + cadence, changed)
      }
      for (const k of changed) assert(times[k], '无法从分段副本定位 ' + k)
      snapshot(state); checkpoints++
    }
    wall += cadence
  }
  const report = (reason: string) => ({ origin, route, status: reason, cadenceH: hours(cadence), capH: hours(cap), times,
    elapsedH: hours(wall), gameH: hours(state.gameMs), overflowH: hours(wall - state.gameMs), visits: wall / cadence,
    activeVisits: events.filter(e => e.wallH).length, waits, commands: events.reduce((n, e) => n + e.commands.length, 0),
    schedulerCpuMs: +operationsMs.toFixed(2), humanOperationMs: null, checkpoints, blocked, costs: start.costs(),
    lastSupplyPlanTrips: state.stationSupply?.trips, goals: g.campaign.achieved, missing: STATION_STAGE_GOALS.filter(goal => !g.campaign.achieved.includes(goal)),
    cells: g.station.cells.map(c => c.kind), population: runtime.populationView().residents, history: g.history,
    production: { refined: runtime.refiningView().runs.map(r => ({ output: r.output, batches: r.batchesDone, blocked: r.blocked })),
      manufactured: runtime.manufacturingView().runs.map(r => ({ output: r.output, batches: r.batchesDone, blocked: r.blocked })) },
    security: g.security.reports.slice(-5).map(r => ({ kind: r.kind, reason: r.reason, outcome: r.outcome, source: r.sourceId })),
    events })
  try {
    for (let i = wall / cadence; wall <= 90 * 24 * H; i++) {
      if (!single && !openings.has(key) && times.resident && !enrolled) {
        assert(launched && runtime.populationView().residents)
        openings.set(key, { supply: start.checkpoint(), times: structuredClone(times), events: structuredClone(events),
          blocked: { ...blocked }, wall, waits, inactive, operationsMs, checkpoints })
      }
      commands = []; blockedVisit.clear()
      const begin = performance.now()
      schedule()
      operationsMs += performance.now() - begin
      observe(runtime, state.gameMs, wall, wall)
      if (commands.length) { events.push({ wallH: hours(wall), gameH: hours(state.gameMs), commands }); inactive = 0 }
      for (const k of blockedVisit) blocked[k] = (blocked[k] ?? 0) + 1
      if (single ? !!times.resident : !!times.independent) {
        snapshot(state); checkpoints++
        return report('完成')
      }
      if (!commands.length && i) { waits++; inactive++ }
      if (inactive * Math.min(cap, cadence) > 48 * H || g.security.reports.filter(r => r.kind === 'clear' && r.outcome === 'defeat').length >= 4)
        return report('受阻')
      advance()
    }
    return report('到达观察上限')
  } catch (error) {
    return report(String(error).slice(0, 600) + ' ' + (error instanceof Error ? error.stack?.split('\n').find(line => line.includes('    at ')) : ''))
  }
}

const sample = process.argv.includes('--sample')
const output = resolve('tools/_ui-artifacts/station-residents-' + (sample ? 'sample' : 'matrix') + '-20261223.json')
const guard = <T>(fn: () => T) => {
  try { return fn() } catch (error) { return { error: String(error).slice(0, 500) } }
}
const results: ReturnType<typeof run>[] = []
const saved: typeof results = process.argv.includes('--retry') ? JSON.parse(readFileSync(output, 'utf8')).results : []
// 续运中断后再派船会重置计数。早期记录的 bodyTrips 也仅代表末次续运指令。
for (const r of saved) if ('bodyTrips' in r && typeof r.bodyTrips === 'number') {
  r.lastSupplyPlanTrips = r.bodyTrips
  delete r.bodyTrips
}
const data = {
  seed, budget, first, needs, common, method: '预排三座保障，鲸王续运。按真实离线结算下令，分段副本定位事件。同起点同周期从首人可见时的相同内存副本分支。游戏小时、自然小时、下次看到的自然小时分列。操作时间仅记调度程序开销。',
  supply: timings.map(t => guard(() => run('满料', '工业优先', t, true))),
  natural: guard(natural),
  mismatch: (['allResearch', 'allEngineer', 'noCrew', 'ninePower'] as const).map(k => guard(() => mismatch(k))),
  journey: guard(() => {
    const j = stationGrowthJourney(0)
    return { gameH: hours(j.elapsedMs), goals: j.runtime.g.campaign.achieved }
  }),
  results,
}
const save = () => writeFileSync(output, JSON.stringify(data, null, 2) + '\n', 'utf8')
if (!saved.length) save()
for (const origin of origins) for (const route of routeNames) for (const cadence of (sample ? [8 * H] : timings)) {
  if (sample && origin !== '满料' && route !== '工业优先') continue
  const result = saved.find(row => row.origin === origin && row.route === route && row.cadenceH === hours(cadence) && row.status === '完成')
    ?? run(origin, route, cadence)
  results.push(result)
  if (!saved.length) save()
  console.log(origin, route, hours(cadence), result.status.slice(0, 120), result.gameH, result.missing.join(','))
  if (route === routeNames.at(-1)) openings.delete(origin + '/' + cadence)
}
save()
if (results.some(r => r.status !== '完成') || data.supply.some(r => !('status' in r) || r.status !== '完成')
  || data.mismatch.some(r => 'error' in r) || 'error' in data.journey || 'error' in data.natural) process.exitCode = 1
console.log(output)
