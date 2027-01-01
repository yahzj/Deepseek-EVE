import { buildSimContext, ANNOUNCEMENTS } from '../../packages/data/src/index'
import { addLog, createInitialState } from '../../packages/core/src/state'
import { addShipToFleet } from '../../packages/core/src/fleetBook'
import { addModule, fitModule } from '../../packages/core/src/equipment'
import { loadSaveFile, serializeSaveFile } from '../../packages/core/src/save'
import { bodyLegRemainingMs } from '../../packages/core/src/playerStation/supply'
import { createPlayerStationGame } from '../../packages/core/src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../../packages/core/src/playerStation/gameRuntime'
import { CREW_QUALIFICATION_MS, crewTickMs } from '../../packages/core/src/playerStation/crew'
import { PLAYER_FACILITIES, PLAYER_STATION_BODY_BILL } from '../../packages/core/src/playerStation/rules'
import { POPULATION_RECEIVE_MS, POPULATION_REVIVAL_BILL } from '../../packages/core/src/playerStation/population'
import { advanceGame } from '../../packages/core/src/engine'
import assert from 'node:assert/strict'
import { lastScanState } from './lastScan'
import { ALL_STATION_RESEARCH } from '../../packages/core/src/playerStation/research'
import { stationGrowthJourney } from './growthJourney'
import { prepareHandover } from './handoverFixture'

/** 独立生成，不读个人档；物资仅存在于明确标注的验收夹具。 */
export function gameFixture(mode: 'unexplored' | 'discovered' | 'ready' | 'source' | 'crew' | 'growth' | 'handover' | 'wheel' | 'last-scan' | 'late-claim') {
  if (mode === 'last-scan' || mode === 'late-claim') {
    const state = lastScanState(Date.now(), mode === 'late-claim')
    addShipToFleet(state, 'whale-king')
    for (const bill of [PLAYER_STATION_BODY_BILL, PLAYER_FACILITIES.power.bill, PLAYER_FACILITIES['life-support'].bill,
      PLAYER_FACILITIES.service.bill, POPULATION_REVIVAL_BILL]) {
      for (const [id, n] of Object.entries(bill)) state.warehouse.items[id] = (state.warehouse.items[id] ?? 0) + n
    }
    return checkpoint(state)
  }
  if (mode === 'growth' || mode === 'handover' || mode === 'wheel') {
    const now = Date.now()
    const { runtime, deliveries } = stationGrowthJourney(now, mode === 'wheel' ? 'power' : 'goals')
    if (mode === 'growth') addLog(runtime.state, 'system', '交班合成档 · 条件不足。成长纪事已满，生产、协会往来和驻防尚未就绪，用于验证不能提前交班。')
    if (mode === 'handover') prepareHandover(runtime, now)
    return { ...checkpoint(runtime.state), deliveries, elapsedMs: runtime.g.station.clockMs }
  }
  const ctx = buildSimContext()
  const state = createInitialState({ nowWallMs: Date.now(), seed: 20261121 })
  state.modeChosen = true
  state.onboarding = { ...state.onboarding, step: 99 }
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  if (mode === 'unexplored') state.exploredGalaxies = state.exploredGalaxies.filter(id => id !== 'galaxy-vault')
  const shipId = addShipToFleet(state, 'sh-falconet')
  const minerId = addShipToFleet(state, 'sandcat')
  addModule(state, 'mod-miner-1', 1)
  if (!fitModule(state, 'mod-miner-1', ctx, { shipId: minerId }).ok) throw new Error('合成矿船装配失败')
  Object.assign(state.warehouse.items, PLAYER_STATION_BODY_BILL)
  if (mode === 'ready' || mode === 'source' || mode === 'crew') {
    const game = createPlayerStationGame()
    game.discovered = true; game.active = true; game.station.built = true
    game.station.cells = [
      { cellIndex: 0, kind: 'power', enabled: true },
      { cellIndex: 1, kind: 'life-support', enabled: true },
      { cellIndex: 2, kind: 'service', enabled: true },
      { cellIndex: 3, kind: 'refinery', enabled: true },
      { cellIndex: 4, kind: 'research', enabled: true },
      { cellIndex: 5, kind: 'manufacturing', enabled: true },
      { cellIndex: 6, kind: 'training', enabled: true },
      { cellIndex: 7, kind: 'warning', enabled: true },
      { cellIndex: 8, kind: 'power', enabled: true },
    ]
    game.population.people.slice(0,6).forEach(p=>{p.status='resident';p.receiveMs=120_000})
    // 正式站点夹具按现行职责模型分配人员，首人负责科研，其余人员负责工程。
    game.training.qualifications[0] = 'researcher'
    for (let index = 1; index < 6; index++) game.training.qualifications[index] = 'engineer'
    for (const project of ALL_STATION_RESEARCH.filter(project => ['station-manufacturing', 'station-training', 'station-warning', 'station-simulation'].includes(project.id))) {
      game.research.archives[project.id] = { progressMs: project.durationMs, completed: true }
    }
    if (mode === 'source') {
      game.population.people[0] = { status: 'protected', receiveMs: 0 }
      game.training.qualifications[0] = null
      game.sourceShips = [shipId]
      game.shipLocks[shipId] = 'population'
      game.population.plan = { shipId, remaining: 1, stopped: false }
      // 保护返送的设施等待态，避免正常时钟在点击前自动续运。
      game.station.cells.find(cell => cell.kind === 'life-support')!.enabled = false
    }
    state.playerStation = game
    if (mode === 'crew') {
      addModule(state, 'mod-turret-kin-1', 1)
      if (!fitModule(state, 'mod-turret-kin-1', ctx, { shipId }).ok) throw new Error('合成训练船装配失败')
      const runtime = new PlayerStationGameRuntime(state, ctx)
      const command = (action: unknown) => {
        const result = runtime.command('crew', action)
        if (!result.ok) throw new Error(`合成舰员操作失败：${JSON.stringify(result)}`)
      }
      command({ kind: 'create', shipId, members: [0], name: '巡航一队' })
      runtime.advance(CREW_QUALIFICATION_MS)
      const team = game.crew.teams[0]
      team.rng = 0
      command({ kind: 'plan', teamId: team.id, course: 'fire-control' })
      for (let tick = 0; tick < team.potential && !team.pending; tick++) runtime.advance(crewTickMs(team.growth))
      if (!team.pending) throw new Error('合成舰员训练未产生待回复通讯')
      command({ kind: 'idle', teamId: team.id })
    }
  }
  const save = serializeSaveFile(state, Date.now())
  loadSaveFile(save)
  return { state, shipId, minerId, save, announcement: ANNOUNCEMENTS[0]?.id ?? '' }
}

function checkpoint(state: ReturnType<typeof createInitialState>) {
  const save = serializeSaveFile(state, Date.now())
  const restored = loadSaveFile(save).state
  assert.deepEqual(restored.playerStation, state.playerStation)
  assert.deepEqual(restored.stationSupply, state.stationSupply)
  return { state: restored, save, announcement: ANNOUNCEMENTS[0]?.id ?? '' }
}

// 仅用于上一步普通页面保存的合成档。长等待交给正式引擎，末段在新页面走真实时钟。
export const ARRIVAL_WAIT_MS = 5000
export function beforeArrival(save: string, event: 'delivery' | 'resident') {
  const state = loadSaveFile(save).state
  const ctx = { ...buildSimContext(), stationPreview: true }
  const runtime = new PlayerStationGameRuntime(state, ctx)
  const game = runtime.g
  const advance = (ms: number) => advanceGame(state, ms, ctx, { nowWallMs: Date.now() })
  if (event === 'delivery') {
    const leg = game.bodyFlights?.[0]
    assert(leg && leg.shipId === state.stationSupply?.shipId)
    const remaining = bodyLegRemainingMs(leg) + (leg.phase === 'outbound' ? leg.durationMs : 0)
    assert(remaining > ARRIVAL_WAIT_MS)
    advance(remaining - ARRIVAL_WAIT_MS)
    assert.equal(leg.phase, 'return')
    assert.equal(leg.progressMs, leg.durationMs - ARRIVAL_WAIT_MS)
    return checkpoint(state)
  }
  assert.equal(state.stationSupply?.status, 'stopped')
  assert(!game.bodyFlights)
  const shipId = Object.keys(state.fleet).find(id => state.fleet[id].defId === 'whale-king')
  assert(shipId)
  const command = (domain: string, action: unknown) => {
    const result = runtime.command(domain, action)
    assert(result.ok, domain + ' ' + JSON.stringify(result))
  }
  const until = (done: () => boolean, label: string) => {
    for (let i = 0; !done() && i < 300; i++) {
      const ms = runtime.nextEventMs()
      assert(Number.isFinite(ms), label)
      advance(Math.max(1, ms))
    }
    assert(done(), label)
  }
  command('delivery', { shipId, target: 'body', repeat: true })
  until(() => game.station.built, '主体未建成')
  command('station', { kind: 'build', facility: 'power', cellIndex: 0 })
  until(() => game.station.projects.length === 0, '电源未建成')
  command('station', { kind: 'build', facility: 'life-support', cellIndex: 1 })
  command('station', { kind: 'build', facility: 'service', cellIndex: 2 })
  until(() => runtime.view().receptionReady, '接收设施未就绪')
  command('population', { kind: 'start', shipId, count: 1 })
  until(() => game.population.trip?.phase === 'receiving', '未开始接收')
  advance(POPULATION_RECEIVE_MS - game.population.trip!.progressMs - ARRIVAL_WAIT_MS)
  assert.equal(runtime.populationView().residents, 0)
  return checkpoint(state)
}
