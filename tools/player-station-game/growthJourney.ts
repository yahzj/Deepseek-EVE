import assert from 'node:assert/strict'
import { buildSimContext } from '../../packages/data/src/context'
import { createInitialState } from '../../packages/core/src/state'
import { advanceGame } from '../../packages/core/src/engine'
import { addShipToFleet } from '../../packages/core/src/fleetBook'
import { COMMAND_SKILLS } from '../../packages/core/src/combat/command/rules'
import { addModule, adjustDroneLoad, fitModule } from '../../packages/core/src/equipment'
import { loadSaveFile, serializeSaveFile } from '../../packages/core/src/save'
import { PlayerStationGameRuntime } from '../../packages/core/src/playerStation/gameRuntime'
import { STATION_STAGE_GOALS } from '../../packages/core/src/playerStation/campaign'
import { PLAYER_FACILITIES, PLAYER_STATION_BODY_BILL } from '../../packages/core/src/playerStation/rules'
import { POPULATION_REVIVAL_BILL, POPULATION_SOURCE_COUNT } from '../../packages/core/src/playerStation/population'
import { STATION_RESEARCH_CATALOG } from '../../packages/core/src/playerStation/research'
import { DEVELOPMENT_RULES, developmentBill, stationSlots } from '../../packages/core/src/playerStation/development'
import { stationProsperity } from '../../packages/core/src/playerStation/prosperity'
import { CREW_QUALIFICATION_MS, crewTickMs } from '../../packages/core/src/playerStation/crew'

const minute = 60_000
const cruiser = [...Array<string>(5).fill('mod-turret-kin-2'), 'mod-shield-kin-2', 'mod-shield-ext-3', 'mod-shieldchg-3', 'mod-hullrep-2', 'mod-armor-plate-3']

function fit(runtime: PlayerStationGameRuntime, shipId: string, modules: readonly string[]) {
  for (const id of modules) {
    addModule(runtime.state, id, 1)
    assert.equal(fitModule(runtime.state, id, runtime.ctx, { shipId }).ok, true, id)
  }
}

function untilEvent(runtime: PlayerStationGameRuntime, now: number, done: () => boolean, label: string) {
  for (let i = 0; i < 1000 && !done(); i++) {
    const step = runtime.nextEventMs()
    assert(Number.isFinite(step), label)
    advanceGame(runtime.state, Math.max(1, step), runtime.ctx, { nowWallMs: now })
  }
  assert(done(), label)
}

function journeyStep(runtime: PlayerStationGameRuntime, now: number) {
  return (domain: string, action: object, done: () => boolean) => {
    const result = runtime.command(domain, action)
    assert(result.ok, JSON.stringify({ domain, action, result }))
    untilEvent(runtime, now, done, JSON.stringify({ domain, action }))
  }
}

function receiveResidents(runtime: PlayerStationGameRuntime, target: number, now: number) {
  const shipId = Object.keys(runtime.state.fleet).find(id => runtime.state.fleet[id].defId === 'whale-king')
  assert(shipId)
  const count = target - runtime.trainingHost.residents().length
  runtime.host.give(Object.fromEntries(Object.entries(POPULATION_REVIVAL_BILL).map(([id, n]) => [id, n * count])))
  const run = journeyStep(runtime, now)
  run('population', { kind: 'start', count, shipId }, () => !runtime.g.population.trip && !runtime.g.population.plan)
  assert.equal(runtime.trainingHost.residents().length, target)
}

export function stationGrowthJourney(now = 0, checkpoint: 'power' | 'six' | 'goals' = 'goals') {
  const ctx = buildSimContext()
  let state = createInitialState({ nowWallMs: now, seed: 20261121 })
  state.modeChosen = true
  state.onboarding.step = 99
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.standingsEarned = { dsi: 100 }
  for (const { id } of COMMAND_SKILLS) state.skills.trained[id] = 5
  const freight = addShipToFleet(state, 'whale-king')
  const miner = addShipToFleet(state, 'sandcat')
  const patrol = addShipToFleet(state, 'sh-hammerhead')
  let runtime = new PlayerStationGameRuntime(state, ctx)
  fit(runtime, miner, ['mod-miner-1'])
  fit(runtime, patrol, cruiser)
  state.warehouse.items['drone-scout'] = 1
  assert.equal(adjustDroneLoad(state, ctx, 'drone-scout', 1, patrol).ok, true)
  const provision = runtime.host.give
  provision(PLAYER_STATION_BODY_BILL)
  for (const facility of Object.values(PLAYER_FACILITIES)) provision(facility.bill)
  for (const project of Object.values(DEVELOPMENT_RULES)) provision(project.bill)
  provision(Object.fromEntries(Object.entries(POPULATION_REVIVAL_BILL).map(([id, n]) => [id, n * POPULATION_SOURCE_COUNT])))
  provision({ 'ammo-kinetic-l': 20_000, 'repairkit-mil': 200, 'ore-veldspar': 2000, 'min-tritanium': 100, 'min-pyerite': 100, 'min-mexallon': 100 })

  const g = () => runtime.g
  const command = (domain: string, action: unknown) => {
    const result = runtime.command(domain, action)
    assert(result.ok, `${domain} ${JSON.stringify(action)}: ${JSON.stringify(result)}`)
  }
  const advance = (delta: number) => advanceGame(state, delta, ctx, { nowWallMs: now })
  const reload = () => {
    const restored = loadSaveFile(serializeSaveFile(state, now)).state
    assert.deepEqual(restored.playerStation, state.playerStation)
    state = restored
    runtime = new PlayerStationGameRuntime(state, ctx)
  }
  const until = (done: () => boolean, label: string) => untilEvent(runtime, now, done, label)
  const build = (facility: keyof typeof PLAYER_FACILITIES, cellIndex: number) => command('station', { kind: 'build', facility, cellIndex })
  assert.equal(state.playerStation, undefined)
  advance(1)
  runtime = new PlayerStationGameRuntime(state, ctx)
  assert.equal(g().discovered, true)
  command('activate', {})
  assert.deepEqual(runtime.command('declare', {}), { ok: false, reason: 'requirements' })
  command('station', { kind: 'approve' })
  let deliveries = 0
  while (!g().station.project) {
    assert(++deliveries < 100)
    command('delivery', { shipId: freight, target: 'body' })
    if (deliveries === 1) reload()
    until(() => !g().bodyFlights, '主体运输未返港')
    assert.equal(g().shipLocks[freight], undefined)
  }
  advance(g().station.project!.durationMs)
  assert(g().station.built)
  build('power', 0)
  advance(PLAYER_FACILITIES.power.durationMs)
  if (checkpoint === 'power') return { state, ctx, runtime, deliveries, elapsedMs: g().station.clockMs }
  build('life-support', 1)
  build('service', 2)
  until(() => runtime.view().receptionReady, '基础保障未就绪')
  command('population', { kind: 'start', shipId: freight, count: 1 })
  until(() => runtime.populationView().residents === 1, '首名居民未接收')
  command('training', { kind: 'enqueue', course: 'engineer' })
  command('population', { kind: 'start', shipId: freight, count: POPULATION_SOURCE_COUNT - 1 })
  command('training', { kind: 'enqueue', course: 'engineer' })
  command('training', { kind: 'enqueue', course: 'researcher' })
  until(() => runtime.populationView().residents === POPULATION_SOURCE_COUNT && runtime.trainingView().researchers === 1, '人口或基础资格未完成')
  assert.equal(runtime.trainingView().engineers, 2)
  const engineer = runtime.refiningHost.residents()[0]
  assert(engineer !== undefined, '空间站没有可用工程居民')
  reload()
  build('refinery', 3)
  build('research', 4)
  until(() => g().station.projects.length === 0, '生产与科研设施未完工')

  const belt = runtime.belts().find(row => runtime.miningHost.params(miner, row.id))
  assert(belt, '正式星系没有可采矿带')
  command('mining', { kind: 'assign', shipId: miner, personIndex: 5, beltId: belt.id })
  until(() => Object.keys(g().mining.runs[0].cargo).length > 0, '实采未入船舱')
  const miningCargo = { ...g().mining.runs[0].cargo }, priorMining = { ...state.warehouse.items }
  command('mining', { kind: 'stop', shipId: miner })
  until(() => !g().shipLocks[miner], '矿船未到港')
  for (const [id, n] of Object.entries(miningCargo)) assert.equal(state.warehouse.items[id], (priorMining[id] ?? 0) + n)
  command('refining', { kind: 'assign', cellIndex: 3, personIndex: engineer, itemId: 'ore-veldspar' })
  until(() => g().history.refiningPeak > 0, '精炼未产出')
  command('refining', { kind: 'stop', cellIndex: 3 })
  for (const project of STATION_RESEARCH_CATALOG) {
    command('research', { kind: 'assign', cellIndex: 4, personIndex: 2, projectId: project.id })
    advance(project.durationMs)
  }
  assert(runtime.researchView().catalog.every(project => project.completed))
  command('development', { kind: 'expand' })
  advance(DEVELOPMENT_RULES.expand.durationMs)
  command('development', { kind: 'power-upgrade', cellIndex: 0 })
  command('development', { kind: 'life-upgrade', cellIndex: 1 })
  until(() => g().development.projects.length === 0, '保障升级未完工')
  assert.equal(runtime.view().cellCount, 16)
  build('manufacturing', 9)
  build('training', 10)
  until(() => g().station.projects.length === 0, '制造或培养设施未完工')
  build('warning', 11)
  advance(PLAYER_FACILITIES.warning.durationMs)
  assert(runtime.warningView().online)
  command('manufacturing', { kind: 'assign', cellIndex: 9, personIndex: engineer, blueprintId: 'bp-part-circuit', batches: 1 })
  until(() => g().history.manufacturingPeak > 0, '制造未产出')
  command('crew', { kind: 'create', shipId: patrol, members: [3, 4], name: '近域守备队' })
  advance(CREW_QUALIFICATION_MS)
  const teamId = g().crew.teams[0].id
  advance(CREW_QUALIFICATION_MS)
  assert.equal(g().crew.teams[0].tier, 2)
  command('crew', { kind: 'plan', teamId, course: 'fire-control' })
  for (let i = 0; i < g().crew.teams[0].potential && !runtime.crewView().teams[0].learnable.length; i++) advance(crewTickMs(g().crew.teams[0].growth))
  const skillId = runtime.crewView().teams[0].learnable[0]
  assert(skillId, '真实培养未得到可学习技能')
  command('crew', { kind: 'learn', teamId, skillId })
  command('crew', { kind: 'idle', teamId })
  reload()

  command('security', { kind: 'guard', teamIds: [teamId] })
  advance(30 * minute)
  command('security', { kind: 'unguard' })
  const run = (missionKind: 'escort' | 'clear', sourceId?: string) => {
    command('security', { kind: 'start', missionKind, teamIds: g().crew.teams.map(team => team.id), ...(sourceId ? { sourceId } : {}) })
    until(() => g().security.mission?.phase !== 'outbound', '外派队未到达')
    assert.equal(g().security.mission?.phase, 'operation', JSON.stringify(g().security.reports.at(-1)))
    reload()
    until(() => g().security.mission?.phase === 'returning', `外派未完成：${sourceId ?? missionKind}`)
    assert.equal(g().security.mission?.stopped, false, JSON.stringify(g().security.reports.at(-1)))
    assert.equal(g().shipLocks[patrol], 'security')
    until(() => !g().security.mission, '外派队未返航')
    assert.equal(g().shipLocks[patrol], undefined)
  }
  run('escort')
  if (checkpoint === 'six') return { state, ctx, runtime, deliveries, elapsedMs: g().station.clockMs }
  prepareClearFleet(runtime, now)
  for (const source of g().security.sources) run('clear', source.id)
  assert.deepEqual(g().campaign.achieved, [...STATION_STAGE_GOALS])
  assert.equal(g().campaign.independent, false)
  reload()
  assert.deepEqual(runtime.command('declare', {}), { ok: false, reason: 'requirements' })
  assert.equal(g().campaign.handover, undefined)
  growStationForHandover(runtime, 196, now)
  reload()
  assert.equal(stationProsperity(runtime).total, 250)
  return { state, ctx, runtime, deliveries, elapsedMs: g().station.clockMs }
}

export function prepareClearFleet(runtime: PlayerStationGameRuntime, now = 0) {
  const { state, g } = runtime
  const run = journeyStep(runtime, now)
  if (!g.station.cells.some(cell => cell.cellIndex === 7)) {
    runtime.host.give(PLAYER_FACILITIES['life-support'].bill)
    run('station', { kind: 'build', cellIndex: 7, facility: 'life-support' }, () => !g.station.projects.length)
  }
  receiveResidents(runtime, 16, now)
  for (let i = 1; i < 6; i++) {
    const shipId = addShipToFleet(state, 'sh-hammerhead')
    fit(runtime, shipId, cruiser)
    run('crew', { kind: 'create', shipId }, () => g.crew.teams[i].activity === 'idle')
  }
  return g.crew.teams.map(team => team.id)
}

/** 合成旅程只补物资。用两座三级电源和八座三级生命维持在 4×4 站体交班。 */
export function growStationForHandover(runtime: PlayerStationGameRuntime, target: number, now = 0) {
  const { g } = runtime
  const run = journeyStep(runtime, now)
  for (const projectId of ['station-grid', 'station-habitat']) {
    run('research', { kind: 'assign', cellIndex: 4, personIndex: 2, projectId }, () => !g.research.assignment)
  }
  for (const [facility, indices] of [['power', [0, 5]], ['life-support', [1, 6, 7, 8, 12, 13, 14, 15]], ['warning', [11]]] as const) {
    for (const cellIndex of indices) {
      if (!g.station.cells.some(cell => cell.cellIndex === cellIndex)) {
        runtime.host.give(PLAYER_FACILITIES[facility].bill)
        run('station', { kind: 'build', facility, cellIndex }, () => !g.station.projects.length)
      }
      if (facility === 'warning') continue
      const kind = facility === 'power' ? 'power-upgrade' : 'life-upgrade'
      while (stationSlots(g.development, cellIndex) < 3) {
        runtime.host.give(developmentBill(kind, cellIndex, runtime.developmentHost)!)
        run('development', { kind, cellIndex }, () => !g.development.projects.length)
      }
    }
  }
  receiveResidents(runtime, 195, now)
  assert.equal(stationProsperity(runtime).total, 249)
  assert.deepEqual(runtime.command('declare', {}), { ok: false, reason: 'requirements' })
  assert.equal(g.campaign.handover, undefined)
  receiveResidents(runtime, target, now)
}
