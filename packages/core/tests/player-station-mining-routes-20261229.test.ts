import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { CREW_QUALIFICATION_MS } from '../src/playerStation/crew'
import {
  STATION_MINING_ROUTE_PROTECTION_MS, advanceStationMiningRoutes, clearStationMiningRoute, cleanStationMiningRoutes, createStationMiningRoutes,
  configureStationMiningRoutePatrol, ensureStationMiningRoutes, stationMiningRouteOpen, stationMiningRoutePatrolled, stationMiningRoutesView,
} from '../src/playerStation/miningRoutes'
import { advanceStationMining, createStationMining, stationMiningCommand, type StationMiningHost } from '../src/playerStation/mining'
import {
  SECURITY_WORK_MS, STATION_SECURITY_TRAVEL_MS, advanceStationSecurity, createStationSecurity, stationSecurityCommand, type StationSecurityHost,
} from '../src/playerStation/security'

const ctx = buildSimContext()
const routeContext = { belts: ctx.belts, galaxies: ctx.galaxies, galaxyEdges: ctx.galaxyEdges }

describe('空间站采矿航路', () => {
  it('建立本地和一跳邻近矿带，清剿后保护 24 小时并在到期时复占', () => {
    const state = ensureStationMiningRoutes(createStationMiningRoutes(), routeContext)
    expect(state.routes.map(route => route.galaxyId)).toEqual(['galaxy-vault', 'galaxy-grave', 'galaxy-maw', 'galaxy-voidedge'])
    expect(state.routes.filter(route => route.status === 'locked')).toHaveLength(3)
    expect(stationMiningRouteOpen(state, routeContext, 'belt-gas-aurora', 0)).toBe(true)
    expect(stationMiningRouteOpen(state, routeContext, 'belt-gas-phosphor', 0)).toBe(false)
    expect(clearStationMiningRoute(state, 'galaxy-grave', 0)).toBe(true)
    expect(stationMiningRouteOpen(state, routeContext, 'belt-gas-phosphor', 1)).toBe(true)
    expect(stationMiningRoutesView(state, routeContext, 1).find(route => route.galaxyId === 'galaxy-grave')).toMatchObject({ status: 'protected', clearCount: 1 })
    expect(cleanStationMiningRoutes({ version: 1, routes: [{ galaxyId: 'galaxy-grave', status: 'protected', protectedUntilMs: STATION_MINING_ROUTE_PROTECTION_MS, clearCount: 1 }] }).routes[0]?.status).toBe('protected')
    advanceStationMiningRoutes(state, STATION_MINING_ROUTE_PROTECTION_MS)
    expect(state.routes.find(route => route.galaxyId === 'galaxy-grave')?.status).toBe('contested')
    expect(stationMiningRouteOpen(state, routeContext, 'belt-gas-phosphor', STATION_MINING_ROUTE_PROTECTION_MS)).toBe(false)
  })

  it('航路到期会让在途采矿安全返航，货物在到港后才交接', () => {
    const state = createStationMining()
    let open = true
    let unloaded = 0
    const host: StationMiningHost = {
      routeOpen: () => open,
      residents: () => [0], personAvailable: () => true, ready: () => true,
      ship: () => ({ available: true, auxiliary: true, home: true }),
      params: () => ({ cycleMs: 100, unitsPerCycle: 1, capacityM3: 100, departureMs: 0 }),
      claimShip: () => ({}), releaseShip: (_id, cargo) => { unloaded += cargo.ore ?? 0 },
      cycle: () => ({ cargo: { ore: 3 }, rvLeft: 0, rng: { seed: 1, count: 1 }, returning: false }),
      returnMs: () => 10, unload: cargo => { unloaded += cargo.ore ?? 0 },
    }
    expect(stationMiningCommand(state, host, { kind: 'assign', shipId: 'ship-1', personIndex: 0, beltId: 'belt-gas-aurora' })).toEqual({ ok: true })
    state.runs[0]!.phase = 'mining'; state.runs[0]!.cargo = { ore: 3 }
    open = false
    advanceStationMining(state, host, 1)
    expect(state.runs[0]).toMatchObject({ phase: 'returning', stopping: true, cargo: { ore: 3 } })
    advanceStationMining(state, host, 10)
    expect(state.runs).toHaveLength(0)
    expect(unloaded).toBe(3)
  })

  it('巡逻配置随航路保存，成功后续期并保留下一轮最低库存', () => {
    const state = ensureStationMiningRoutes(createStationMiningRoutes(), routeContext)
    clearStationMiningRoute(state, 'galaxy-grave', 0)
    advanceStationMiningRoutes(state, STATION_MINING_ROUTE_PROTECTION_MS)
    expect(configureStationMiningRoutePatrol(state, 'galaxy-grave', ['crew-1'], { 'ammo-kinetic-l': 12, 'repairkit-civ': 2 }, 2)).toBe(true)
    expect(cleanStationMiningRoutes(state)).toEqual(state)
    expect(stationMiningRoutePatrolled(state, 'galaxy-grave', 100)).toBe(true)
    expect(state.routes.find(route => route.galaxyId === 'galaxy-grave')).toMatchObject({
      status: 'protected', protectedUntilMs: 100 + STATION_MINING_ROUTE_PROTECTION_MS,
      patrol: { patrolCount: 1, minimumStock: { 'ammo-kinetic-l': 12, 'repairkit-civ': 2 }, reserveBatches: 2 },
    })
  })
})

describe('采矿航路清剿任务', () => {
  it('复用空间站守备任务的船员占用和离线推进', () => {
    const state = createStationSecurity(), cleared: string[] = []
    let locked = false
    const host: StationSecurityHost = {
      frontier: true, ready: () => true, warningOnline: () => true,
      team: id => ({ available: !locked, shipId: `ship-${id}`, memberIds: [0] }),
      claimTeams: () => { if (locked) return false; locked = true; return true }, releaseTeams: () => { locked = false },
      routeClearAvailable: id => id === 'galaxy-grave' && !cleared.includes(id), routeCleared: id => cleared.push(id),
      available: () => 999, take: () => true, settle: () => {},
      resolve: () => ({ outcome: 'victory', durationMs: 10, ammoUsed: {}, reward: {} }),
    }
    expect(stationSecurityCommand(state, host, { kind: 'start', missionKind: 'clear', routeGalaxyId: 'galaxy-grave', teamIds: ['crew-1'] })).toEqual({ ok: true })
    expect(state.mission).toMatchObject({ kind: 'clear', routeGalaxyId: 'galaxy-grave', phase: 'outbound' })
    advanceStationSecurity(state, host, STATION_SECURITY_TRAVEL_MS + 10 + STATION_SECURITY_TRAVEL_MS)
    expect(cleared).toEqual(['galaxy-grave'])
    expect(state.mission).toBeUndefined()
    expect(locked).toBe(false)
  })

  it('巡逻沿用真实舰船补给，战斗结算后回调航路续期，缺料时暂停', () => {
    const state = createStationSecurity(), stock: Record<string, number> = { ammo: 12, repair: 2 }
    let renewed = 0, failed = ''
    const host: StationSecurityHost = {
      frontier: true, ready: () => true, warningOnline: () => true,
      team: id => ({ available: true, shipId: `ship-${id}`, memberIds: [0] }),
      claimTeams: () => true, releaseTeams: () => {},
      routePatrolAvailable: () => (stock.ammo ?? 0) >= 3 && (stock.repair ?? 0) >= 1,
      routePatrolled: () => { renewed++ }, routePatrolFailed: (_id, reason) => { failed = reason },
      available: id => stock[id] ?? 0,
      take: bill => {
        if (Object.entries(bill).some(([id, amount]) => (stock[id] ?? 0) < amount)) return false
        for (const [id, amount] of Object.entries(bill)) stock[id] = (stock[id] ?? 0) - amount
        return true
      }, settle: () => {},
      resolve: () => ({ outcome: 'victory', durationMs: 10, ammoUsed: { ammo: 3, repair: 1 }, reward: {} }),
    }
    expect(stationSecurityCommand(state, host, { kind: 'start', missionKind: 'patrol', routeGalaxyId: 'galaxy-grave', teamIds: ['crew-1'] })).toEqual({ ok: true })
    advanceStationSecurity(state, host, STATION_SECURITY_TRAVEL_MS + 10 + SECURITY_WORK_MS + STATION_SECURITY_TRAVEL_MS)
    expect(renewed).toBe(1)
    expect(stock).toEqual({ ammo: 9, repair: 1 })
    expect(state.mission).toBeUndefined()
    expect(failed).toBe('')
    expect(host.routePatrolAvailable?.('galaxy-grave', ['ship-crew-1'])).toBe(true)
  })

  it('运行时启用自动巡逻会占用实体编队，离线暂停后可恢复原任务', () => {
    const game = createInitialState({ seed: 20261229, nowWallMs: 0 })
    const g = game.playerStation = createPlayerStationGame()
    g.discovered = g.active = g.station.built = true
    g.station.cells = [{ cellIndex: 0, kind: 'power', enabled: true }, { cellIndex: 1, kind: 'life-support', enabled: true },
      { cellIndex: 2, kind: 'service', enabled: true }]
    g.population.people[0] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
    const shipId = addShipToFleet(game, 'sh-falconet')
    game.warehouse.items = { 'ammo-kinetic-l': 1000, 'repairkit-civ': 100 }
    const runtime = new PlayerStationGameRuntime(game, ctx)
    expect(runtime.command('crew', { kind: 'create', shipId }).ok).toBe(true)
    Object.assign(g.crew.teams[0], { activity: 'idle', qualificationMs: CREW_QUALIFICATION_MS })
    const route = g.miningRoutes!.routes.find(entry => entry.galaxyId === 'galaxy-grave')!
    route.status = 'contested'; route.clearCount = 1
    const teamId = g.crew.teams[0]!.id
    expect(runtime.command('security', { kind: 'route-patrol', action: 'enable', galaxyId: route.galaxyId, teamIds: [teamId], reserveBatches: 1 })).toEqual({ ok: true })
    expect(g.security.mission).toMatchObject({ kind: 'patrol', routeGalaxyId: route.galaxyId })
    expect(g.crew.teams[0]!.activity).toBe('mission')
    new PlayerStationGameRuntime(game, ctx, { offline: true }).advance(1)
    expect(g.security.mission).toMatchObject({ kind: 'patrol', paused: true, reason: 'paused' })
    expect(route.patrol?.pausedReason).toBe('offline')
    expect(new PlayerStationGameRuntime(game, ctx).command('security', { kind: 'route-patrol', action: 'resume', galaxyId: route.galaxyId })).toEqual({ ok: true })
    expect(g.security.mission).toMatchObject({ kind: 'patrol', paused: false })
    expect(route.patrol?.pausedReason).toBeUndefined()
    expect(new PlayerStationGameRuntime(game, ctx).command('security', { kind: 'stop', target: 'mission' })).toEqual({ ok: true })
    expect(route.patrol?.pausedReason).toBe('stopped')
  })
})
