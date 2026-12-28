/** 仅使用工具生成的十份旧合成档和本次内存起点，不扫描任何用户目录。 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { loadSaveFile, serializeSaveFile } from '../../packages/core/src/save'
import type { GameState } from '../../packages/core/src/state'
import { PlayerStationGameRuntime } from '../../packages/core/src/playerStation/gameRuntime'
import { PLAYER_FACILITIES } from '../../packages/core/src/playerStation/rules'
import { STATION_SOURCE_SIZE } from '../../packages/core/src/playerStation/stationLimits'
import { STATION_SECURITY_JOB_MS } from '../../packages/core/src/playerStation/security'
import { stationGrowthJourney } from './growthJourney'
import { ctx, H, hours, mismatch, snapshot } from './residentOrigins'

const root = 'tools/_ui-artifacts'
const folder = join(root, 'station-residents-checkpoints-20261223')
mkdirSync(folder, { recursive: true })
const minute = 60_000
const records: Record<string, unknown> = {}
const files: string[] = []
function check(key: string, run: () => unknown) {
  try {
    records[key] = run()
    console.log(key, '通过')
  } catch (err) {
    records[key] = { error: String(err).slice(0, 600), frame: err instanceof Error ? err.stack?.split('\n').slice(1, 4) : [] }
    console.log(key, String(err).slice(0, 260))
    process.exitCode = 1
  }
}
function capture(name: string, state: GameState) {
  const next = snapshot(state)
  new PlayerStationGameRuntime(next, ctx).validateContext()
  const file = 'station-residents-' + name + '.json'
  writeFileSync(join(folder, file), serializeSaveFile(next, 0))
  files.push(file)
  return new PlayerStationGameRuntime(next, ctx)
}
const known = ['crew-20261201','discovered-20261121','dispatch-20261223','growth-20261201','last-scan-20261223',
  'late-claim-20261223','morning-20261223','overnight-20261223','ready-20261121','unexplored-20261121']
for (const tag of known) check('old-' + tag, () => {
  const raw = readFileSync(join(root, 'player-station-game-saves', 'test-save-player-station-' + tag + '.json'), 'utf8')
  const old = JSON.parse(raw).state.playerStation
  const state = loadSaveFile(raw).state
  const current = state.playerStation
  if (old) {
    assert(current)
    assert.equal(current.population.people.length, STATION_SOURCE_SIZE)
    assert.deepEqual(current.population.people.slice(0, old.population.people.length), old.population.people)
    assert.deepEqual(current.training.qualifications.slice(0, old.training.qualifications.length), old.training.qualifications)
    assert.deepEqual(current.shipLocks, old.shipLocks)
    assert.deepEqual(current.population.trip, old.population.trip)
    assert(current.population.people.slice(old.population.people.length).every(p => p.status === 'dormant'))
  } else assert(!current)
  capture('read-' + tag, state)
  return { old: old?.version ?? null, next: current?.version ?? null, people: current?.population.people.length,
    residents: current?.population.people.filter(p => p.status === 'resident').length,
    goals: current?.campaign.achieved, pending: current?.crew.teams.some(t => !!t.pending) }
})
for (const key of ['allResearch','allEngineer','noCrew','ninePower'] as const) check(key, () => mismatch(key, s => capture(key, s)))

function steps(runtime: PlayerStationGameRuntime) {
  const g = runtime.g
  const command = (domain: string, data: object) => {
    const result = runtime.command(domain, data)
    assert(result.ok, JSON.stringify({ domain, data, result }))
  }
  const build = (facility: string, cellIndex: number) => command('station', { kind: 'build', facility, cellIndex })
  const until = (done: () => boolean) => {
    for (let i = 0; i < 500 && !done(); i++) runtime.advance(Math.max(1, Math.min(H, runtime.nextEventMs())))
    assert(done(), String(done))
  }
  const built = () => until(() => !g.station.projects.length)
  return { command, build, until, built, g }
}
function origin() {
  const { runtime, state } = stationGrowthJourney(0, 'power')
  const { build, built, command, until, g } = steps(runtime)
  const shipId = Object.keys(state.fleet).find(k => state.fleet[k].defId === 'whale-king')!
  build('life-support', 1); build('service', 2); built()
  command('population', { kind: 'start', count: 6, shipId })
  return { runtime, state, build, built, command, until, g }
}
check('powerLoss', () => {
  const { runtime, state, until, g, command } = origin()
  until(() => g.population.trip?.phase === 'receiving')
  runtime.advance(minute)
  command('station', { kind: 'toggle', cellIndex: 0 })
  assert.equal(g.population.trip?.phase, 'safety-return')
  const restored = capture('power-loss', state)
  restored.advance(2 * minute)
  assert.equal(restored.populationView().protected, 1)
  const again = capture('protected', restored.state)
  steps(again).command('station', { kind: 'toggle', cellIndex: 0 })
  again.advance(3 * H)
  assert.equal(again.populationView().residents, 6)
  assert.deepEqual(again.g.shipLocks, {})
  snapshot(again.state)
  return { receivedMs: g.population.people[0].receiveMs, final: again.populationView().residents }
})
function workshop() {
  const o = origin()
  o.command('training', { kind: 'enqueue', course: 'engineer' })
  o.until(() => o.runtime.populationView().residents === 6 && !o.g.training.active)
  o.build('refinery', 3); o.built()
  return o
}
check('twoDays', () => {
  const { runtime, state, command, build, until, g } = workshop()
  command('refining', { kind: 'assign', cellIndex: 3, personIndex: 0, itemId: 'ore-veldspar' })
  const cycle = g.refining.runs[0].cycleMs
  runtime.advance(Math.floor(cycle / 2))
  command('population', { kind: 'handover', mode: 'after', work: 'refining', slot: 0, cellIndex: 3 })
  until(() => g.refining.runs[0].personIndex === undefined)
  assert.equal(g.refining.runs[0].batchesDone, 1)
  build('research', 4)
  assert.equal(g.station.projects[0].engineerIndex, 0)
  runtime.advance(minute)
  command('station', { kind: 'pause', cellIndex: 4 })
  const large = capture('construction-paused', state)
  const small = new PlayerStationGameRuntime(snapshot(state), ctx)
  for (const rt of [large, small]) steps(rt).command('station', { kind: 'resume', cellIndex: 4 })
  large.advance(48 * H)
  for (let i = 0; i < 192; i++) small.advance(H / 4)
  snapshot(large.state); snapshot(small.state)
  assert.deepEqual(large.g, small.g)
  assert.deepEqual(large.state.warehouse, small.state.warehouse)
  assert(large.g.population.lastHandover?.returned)
  const line = large.g.refining.runs[0]
  assert.equal(line.personIndex, 0)
  assert(line.batchesDone > 1)
  return { batches: line.batchesDone, person: line.personIndex, hours: 48, progressMs: line.progressMs, inventoryMatched: true }
})
check('contention', () => {
  const { runtime, state, command, build, built } = workshop()
  for (const [id, n] of Object.entries(PLAYER_FACILITIES.refinery.bill)) state.warehouse.items[id] = (state.warehouse.items[id] ?? 0) + n
  build('refinery', 4); built()
  const itemId = 'ore-veldspar'
  const { cycleMs, batchUnits } = runtime.refiningHost.recipe(itemId)!
  state.warehouse.items[itemId] = batchUnits
  for (const cellIndex of [3, 4]) command('refining', { kind: 'assign', cellIndex, personIndex: cellIndex, itemId, batches: 1 })
  runtime.advance(cycleMs - 1)
  const restored = capture('last-batch', state)
  restored.advance(1)
  const lines = restored.refiningView().runs
  assert.equal(lines.filter(r => r.batchesDone === 1).length, 1)
  assert.equal(lines.filter(r => r.blocked === 'materials').length, 1)
  assert.equal(restored.state.warehouse.items[itemId] ?? 0, 0)
  snapshot(restored.state)
  return lines.map(({ cellIndex, blocked, batchesDone }) => ({ cellIndex, blocked, batchesDone }))
})
check('security', () => {
  const { runtime, state, command, build, built, until, g } = origin()
  const shipId = Object.keys(state.fleet).find(k => state.fleet[k].defId === 'sh-hammerhead')!
  command('training', { kind: 'enqueue', course: 'engineer' })
  command('training', { kind: 'enqueue', course: 'researcher' })
  until(() => runtime.populationView().residents === 6 && !g.training.active)
  build('research', 3); built()
  for (const [projectId, cellIndex] of [['station-training', 4], ['station-warning', 5]] as const) {
    command('research', { kind: 'assign', cellIndex: 3, personIndex: 1, projectId })
    until(() => g.research.completed)
    build(projectId.slice(8), cellIndex); built()
  }
  command('crew', { kind: 'create', name: '近域守备队', shipId, tier: 3, members: [3, 4, 5] })
  const team = g.crew.teams[0], teamId = team.id, teamIds = [teamId]
  until(() => team.activity === 'idle')
  command('crew', { kind: 'plan', teamId, course: 'fire-control' })
  until(() => team.growth > 0)
  command('crew', { kind: 'idle', teamId })
  const skillId = runtime.crewView().teams[0].learnable[0]
  if (skillId) command('crew', { kind: 'learn', teamId, skillId })
  for (const source of g.security.sources) {
    command('security', { kind: 'start', missionKind: 'clear', sourceId: source.id, teamIds })
    until(() => !g.security.mission)
    assert(source.cleared, source.id)
  }
  assert.equal(g.guardServiceMs + g.history.escortsReturned, 0)
  const clean = capture('clear-first', state)
  steps(clean).command('security', { kind: 'start', missionKind: 'escort', teamIds })
  steps(clean).until(() => clean.g.security.mission?.phase === 'returning')
  const returning = capture('escort-return', clean.state)
  steps(returning).until(() => !returning.g.security.mission)
  assert.equal(returning.g.history.escortsReturned, 1)
  steps(returning).command('security', { kind: 'guard', teamIds })
  returning.advance(STATION_SECURITY_JOB_MS)
  assert.equal(returning.g.guardServiceMs, STATION_SECURITY_JOB_MS)
  snapshot(returning.state)
  return { cleared: g.security.sources.filter(s => s.cleared).length, escorts: returning.g.history.escortsReturned,
    guardH: hours(returning.g.guardServiceMs) }
})
check('independent', () => {
  const { runtime, state } = stationGrowthJourney(0)
  steps(runtime).command('declare', {})
  const again = capture('independent', state)
  assert(again.g.campaign.independent)
  return { goals: again.g.campaign.achieved, dormant: again.populationView().dormant }
})
writeFileSync(join(folder, 'results.json'), JSON.stringify({ records, files }, null, 2) + '\n')
