import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { addModule, fitModule } from '../src/equipment'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { STATION_RESEARCH_CATALOG } from '../src/playerStation/research'
import { PLAYER_FACILITIES } from '../src/playerStation/rules'
import { stationGrowthJourney } from '../../../tools/player-station-game/growthJourney'
import { expandedJourney } from '../../../tools/player-station-game/expandedJourney'
import { stationProsperity } from '../src/playerStation/prosperity'
import { stationCampaignView } from '../src/playerStation/campaign'

describe('正式空间站连续经营流程', () => {
  it('从古站发现到八项成果齐备，仅繁荣达线不能交班，资产不变', () => {
    const { state, runtime, deliveries } = stationGrowthJourney()
    expect(deliveries).toBeGreaterThan(1)
    expect(stationProsperity(runtime)).toMatchObject({ total: 250, residents: 196, buildings: 44, stationLevel: 10 })
    expect(runtime.populationView().capacity).toBe(208)
    expect(runtime.campaignHost.prosperity?.()).toBe(250)
    expect(runtime.command('station', { kind: 'toggle', cellIndex: 11 })).toEqual({ ok: true })
    expect(stationCampaignView(runtime.g.campaign, runtime.campaignHost)).toMatchObject({ prosperity: 248, canDeclare: false })
    expect(runtime.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
    expect(runtime.g.campaign.handover).toBeUndefined()
    expect(runtime.command('station', { kind: 'toggle', cellIndex: 11 })).toEqual({ ok: true })
    const before = structuredClone(state)
    expect(runtime.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
    expect(state).toEqual(before)
    expect(loadSaveFile(serializeSaveFile(state, 0)).state.playerStation).toEqual(state.playerStation)
  }, 20_000)
  it('从六人继续扩建到外圈，跨过两道门槛后仍由玩家交班', () => {
    const seen: string[] = []
    const runtime = expandedJourney(0, (name, save) => {
      const { state } = loadSaveFile(save)
      expect(state.playerStation!.campaign.independent).toBe(false)
      seen.push(name)
    })
    expect(seen).toEqual(['residents-7', 'residents-10', 'outer', 'residents-11', 'residents-165',
      'residents-201', 'residents-220', 'outage-0', 'outage-1', 'home'])
    expect(stationProsperity(runtime)).toMatchObject({ total: 300, residents: 230, buildings: 50, stationLevel: 20 })
    expect(stationCampaignView(runtime.g.campaign, runtime.campaignHost).canDeclare).toBe(false)
    expect(runtime.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
    expect(loadSaveFile(serializeSaveFile(runtime.state, 0)).state.playerStation).toEqual(runtime.g)
  }, 30_000)
  it('真实仓库生产、六项科研、扩建升级、舰员护航与守备可以接续且随档不丢账', () => {
    const ctx = buildSimContext(), state = createInitialState({ nowWallMs: 0, seed: 20261121 })
    state.exploredGalaxies = [...ctx.galaxies.keys()]
    const uid = addShipToFleet(state, 'sh-falconet')
    addModule(state, 'mod-turret-kin-1', 1)
    expect(fitModule(state, 'mod-turret-kin-1', ctx, { shipId: uid }).ok).toBe(true)
    // 合成门槛只省去已覆盖的主体/首批人口筹备；后续全部通过正式命令。
    const game = createPlayerStationGame()
    game.active = game.discovered = true; game.station.built = true
    game.station.cells = [
      { cellIndex: 0, kind: 'power', enabled: true }, { cellIndex: 1, kind: 'life-support', enabled: true },
      { cellIndex: 2, kind: 'service', enabled: true }, { cellIndex: 3, kind: 'refinery', enabled: true },
      { cellIndex: 4, kind: 'research', enabled: true },
    ]
    game.population.people.slice(0,6).forEach(person => { person.status = 'resident'; person.receiveMs = 120_000 })
    game.training.qualifications.splice(0,3,'engineer','engineer','researcher')
    game.training.qualifications[3] = 'engineer'
    state.playerStation = game
    for (const id of ctx.items.keys()) state.warehouse.items[id] = 10_000_000
    const runtime = new PlayerStationGameRuntime(state, ctx)
    const command = (domain: string, action: unknown) => expect(runtime.command(domain, action)).toEqual({ ok: true })
    const advance = (minutes: number) => runtime.advance(minutes * 60_000)
    const roundtrip = () => expect(loadSaveFile(serializeSaveFile(state, 0)).state.playerStation).toEqual(game)

    command('refining', { kind: 'assign', cellIndex: 3, personIndex: 3, itemId: 'ore-veldspar' })
    advance(2); command('refining', { kind: 'stop', cellIndex: 3 })
    expect(game.history.refiningPeak).toBeGreaterThan(0)
    for (const project of STATION_RESEARCH_CATALOG) {
      command('research', { kind: 'assign', cellIndex: 4, personIndex: 2, projectId: project.id })
      runtime.advance(project.durationMs)
    }
    expect(runtime.researchView().catalog.every(project => project.completed)).toBe(true)
    roundtrip()

    command('development', { kind: 'expand' }); advance(240)
    command('development', { kind: 'power-upgrade', cellIndex: 0 }); advance(60)
    command('development', { kind: 'life-upgrade', cellIndex: 1 }); advance(90)
    expect(runtime.view()).toMatchObject({ cellCount: 16, power: { supply: 40, populationCapacity: 11 } })
    for (const [kind, cellIndex] of [['manufacturing', 9], ['training', 10], ['warning', 11]] as const) {
      command('station', { kind: 'build', facility: kind, cellIndex })
      runtime.advance(PLAYER_FACILITIES[kind].durationMs)
    }
    command('manufacturing', { kind: 'assign', cellIndex: 9, personIndex: 3, blueprintId: 'bp-part-circuit', batches: 1 })
    const before = state.warehouse.items['part-circuit']
    runtime.advance(game.manufacturing.runs[0].cycleMs)
    expect(state.warehouse.items['part-circuit']).toBeGreaterThan(before)
    expect(game.history.manufacturingPeak).toBe(1)
    expect(game.manufacturing.runs[0].personIndex).toBeUndefined(); roundtrip()

    expect(runtime.command('crew', { kind: 'create', shipId: uid, members: [3], name: '正式测试队' }).ok).toBe(true)
    advance(30)
    const team = game.crew.teams[0]
    expect(team.activity).toBe('idle')
    const idleLoad = runtime.view().power.runningDemand
    command('crew', { kind: 'plan', teamId: team.id, course: 'fire-control' }); advance(1)
    expect(runtime.view().power.runningDemand).toBe(idleLoad + 4)
    command('crew', { kind: 'pause', teamId: team.id }); advance(5)
    expect(runtime.view().power.runningDemand).toBe(idleLoad)
    expect(team.progressMs).toBe(60_000)
    expect(runtime.crewView().seatUsed).toBe(1)
    expect(game.shipLocks[uid]).toBe('training')
    roundtrip()
    command('crew', { kind: 'resume', teamId: team.id })
    expect(runtime.view().power.runningDemand).toBe(idleLoad + 4)
    advance(9)
    command('crew', { kind: 'idle', teamId: team.id }); roundtrip()
    command('security', { kind: 'start', missionKind: 'escort', teamIds: [team.id] })
    advance(5); expect(game.shipLocks[uid]).toBe('security'); roundtrip()
    advance(25)
    expect(game.history.escortsReturned).toBe(1); expect(game.shipLocks[uid]).toBeUndefined()
    command('security', { kind: 'guard', teamIds: [team.id] }); advance(30)
    expect(game.guardServiceMs).toBe(30 * 60_000)
    command('security', { kind: 'unguard' }); roundtrip()
    expect(game.campaign.achieved).toEqual(expect.arrayContaining(['settlement', 'industry', 'research', 'expansion', 'crew', 'logistics', 'defense']))
    expect(state.fleet[uid]).toBeDefined()
    expect(game.population.people.filter(person => person.status === 'resident')).toHaveLength(6)
  })
})
