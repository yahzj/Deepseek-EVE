import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { addModule, fitModule } from '../src/equipment'
import { COMMAND_SKILLS, commandBudgetOf, shipCommandCostOf } from '../src/combat/command/rules'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { stationCrewCommand, CREW_QUALIFICATION_MS, type StationCrewHost } from '../src/playerStation/crew'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { stationCrewShip, stationSecurityBudget, stationSecurityResolve, validateStationSecurityFleets } from '../src/playerStation/gameShips'
import {
  advanceStationSecurity, cleanStationSecurity, createStationSecurity, stationSecurityCommand, stationSecurityPreview,
  stationSecurityView, STATION_SECURITY_JOB_MS as JOB, STATION_SECURITY_RAID_MS as RAID, STATION_SECURITY_TRAVEL_MS as TRAVEL,
  STATION_SECURITY_MIN_ESCORT_MS, STATION_SECURITY_SOURCES, type StationSecurityAction, type StationSecurityHost,
  type SecurityBattleOptions, type StationSecuritySourceId,
} from '../src/playerStation/security'

const ctx = buildSimContext()
const [harbor, post, base] = STATION_SECURITY_SOURCES.map(s => s.id)
const ammo = 'ammo-kinetic-l', kit = 'repairkit-civ', prize = 'part-circuit'
const battle = 10_000
const world = () => createInitialState({ seed: 20261223, nowWallMs: 0 })
function setup() {
  const state = createStationSecurity(), locked = new Set<string>()
  const stock: Record<string, number> = { [ammo]: 400, [kit]: 12 }
  const calls: { ids: readonly string[]; id: StationSecuritySourceId; options: SecurityBattleOptions }[] = []
  const settings = { factor: 1, ready: true, joint: true, warning: true, lose: false, expense: 3 }
  const host: StationSecurityHost = {
    ready: () => settings.ready, jointReady: () => settings.joint, warningOnline: () => settings.warning, warningCell: () => 0,
    factor: (cell, work) => {
      expect(cell).toBe(0)
      expect(['patrol', 'escort']).toContain(work)
      return settings.factor
    },
    team: id => ({ shipId: 'ship-' + id, memberIds: [Number(id.split('-')[1])], available: !locked.has(id) }),
    claimTeams: ids => {
      if (ids.some(id => locked.has(id))) return false
      ids.forEach(id => locked.add(id))
      return true
    },
    releaseTeams: ids => ids.forEach(id => locked.delete(id)),
    available: id => stock[id] ?? 0,
    take: cost => {
      if (Object.entries(cost).some(([id,n]) => !(stock[id] >= n))) return false
      for (const [id,n] of Object.entries(cost)) stock[id] -= n
      return true
    },
    settle: ({ reward }) => { for (const [id,n] of Object.entries(reward)) stock[id] = (stock[id] ?? 0) + n },
    resolve: (ids,id,options): ReturnType<StationSecurityHost['resolve']> => {
      calls.push({ ids, id, options })
      return { outcome: settings.lose ? 'defeat' : 'victory', durationMs: battle, ammoUsed: { [ammo]: settings.expense },
        reward: settings.lose ? {} : { [prize]: 20 }, crewEvents: [{ teamId: ids[0], skillId: 'crisis-cover',
          shipId: 'ship-' + ids[0], targetShipId: 'ship-' + ids.at(-1), atMs: 1000, amount: 78, count: 2 }] }
    },
  }
  const command = (a: StationSecurityAction) => stationSecurityCommand(state, host, a)
  const advance = (n: number) => advanceStationSecurity(state, host, n)
  const reload = () => {
    const restored = cleanStationSecurity(JSON.parse(JSON.stringify(state)),host)
    expect(restored).toEqual(state)
    Object.assign(state, restored)
  }
  return { state, host, stock, locked, calls, settings, command, advance, reload }
}
const a = ['crew-1'], b = ['crew-2'], c = ['crew-3']
const joint = { kind: 'joint', teamIds: a, secondTeamIds: b, sourceId: base } as const
const escort = { kind: 'start', missionKind: 'escort', teamIds: a, route: 'harbor' } as const
const clear = (sourceId: string) => ({ kind: 'start', missionKind: 'clear', sourceId, teamIds: a } as const)

describe('同一指挥账与实体占用', () => {
  it('旗舰可在港配员，换舰后随真实占用重算，其他岗位锁不得借用', () => {
    const game = world(), first = game.shipId, next = addShipToFleet(game, 'sh-shrike')
    expect(stationCrewShip(game,ctx,first)).toMatchObject({ home: true, crewAvailable: true, flagship: true, available: false })
    expect(stationSecurityBudget(game,ctx,[first]).ok).toBe(false)
    game.shipId = next
    expect(stationSecurityBudget(game,ctx,[next]).ok).toBe(false)
    expect(stationSecurityBudget(game,ctx,[first]).ok).toBe(true)
    game.playerStation = createPlayerStationGame()
    game.playerStation.shipLocks[first] = 'mining'
    expect(stationSecurityBudget(game,ctx,[first],'guard').ok).toBe(false)
    expect(() => stationSecurityResolve(game,ctx,[first],post)).toThrow()
  })

  it('真实船型逐艘枚举，满指挥 125 / 126，低声望单舰、十二与十三艘', () => {
    const game = world(), f = setup()
    for (const skill of COMMAND_SKILLS) game.skills.trained[skill.id] = 5
    const ships = [...ctx.ships.values()]
    let groups = new Map<number,string[]>([[0,[]]])
    for (let i = 0; i < 12; i++) {
      const next = new Map<number,string[]>()
      for (const [sum, ids] of groups) for (const ship of ships) {
        const cost = sum + shipCommandCostOf(ship)
        if (cost <= 126 && !next.has(cost)) next.set(cost,[...ids,ship.id])
      }
      groups = next
    }
    const ids = groups.get(125)!.map(id => addShipToFleet(game,id))
    const over = groups.get(126)!.map(id => addShipToFleet(game,id))
    const roster = [...ids,...over], names = roster.map((_,i) => 'crew-' + (i + 1))
    f.host.team = id => ({ shipId: roster[names.indexOf(id)], available: !f.locked.has(id) })
    f.host.budget = (ships, owned) => stationSecurityBudget(game,ctx,ships,owned)
    game.standingsEarned = { dsi: 0 }
    expect(stationSecurityBudget(game,ctx,[addShipToFleet(game,ships.reduce((a,b) => shipCommandCostOf(a) > shipCommandCostOf(b) ? a : b).id)]).ok).toBe(true)
    expect(f.command({ kind: 'guard', teamIds: names.slice(0,2) })).toEqual({ ok: false, reason: 'command-standing' })
    game.standingsEarned.dsi = 60
    expect(stationSecurityBudget(game,ctx,ids)).toEqual(commandBudgetOf(game,ctx,ids))
    expect(stationSecurityBudget(game,ctx,ids)).toMatchObject({ ok: true, cost: 125 })
    expect(stationSecurityResolve(game,ctx,ids,post).durationMs).toBeGreaterThan(0)
    expect(stationSecurityBudget(game,ctx,over)).toMatchObject({ ok: false, cost: 126 })
    expect(() => stationSecurityResolve(game,ctx,over,post)).toThrow()
    expect(f.command({ ...escort, teamIds: names.slice(12) })).toEqual({ ok: false, reason: 'command-points' })
    expect(f.command({ ...escort, teamIds: names.slice(0,13) })).toEqual({ ok: false, reason: 'command-limit' })
    expect(f.command({ kind: 'guard', teamIds: names.slice(0,12) }).ok).toBe(true)
    expect(f.locked.size).toBe(12)
    f.reload()
  })

  it('守备与外派模板不占人，双外派独立停运，重复成员和返航借船均被拒', () => {
    const f = setup()
    expect(f.command({ kind: 'save-template', slot: 1, teamIds: a }).ok).toBe(true)
    expect(f.locked.size).toBe(0)
    expect(f.command({ kind: 'guard', teamIds: c }).ok).toBe(true)
    expect(f.command(escort).ok).toBe(true)
    expect(f.command({ ...escort, target: 'mission2', teamIds: ['copy-1'] }).ok).toBe(false)
    expect(f.command({ ...escort, target: 'mission2', teamIds: c }).ok).toBe(false)
    expect(f.command({ ...escort, target: 'mission2', teamIds: b }).ok).toBe(true)
    f.advance(TRAVEL + battle)
    expect(f.calls).toHaveLength(2)
    expect(f.command({ kind: 'stop', target: 'mission2' }).ok).toBe(true)
    f.reload()
    expect(f.command({ kind: 'stop', target: 'mission2' }).ok).toBe(false)
    expect(stationSecurityPreview(f.state,f.host,b).ok).toBe(false)
    f.advance(TRAVEL)
    expect([...f.locked]).toEqual([...c,...a])
    f.advance(JOB)
    expect(f.stock[prize]).toBe(20)
    expect(f.state.exposure).toBe(JOB + 2 * TRAVEL + battle)
    f.reload()
    expect(f.command({ kind: 'delete-template', slot: 1 }).ok).toBe(true)
    expect(f.state.templates).toBeUndefined()
  })
})
describe('分段联合与来源压力', () => {
  it.each([true,false])('第一段胜利 %s，重读与离线连续推进同账', win => {
    const run = (save: boolean) => {
      const f = setup()
      f.settings.lose = !win
      expect(f.command({ ...joint, secondTeamIds: a }).ok).toBe(false)
      expect(f.locked.size).toBe(0)
      expect(f.command(joint).ok).toBe(true)
      if (save) {
        f.advance(TRAVEL + 1)
        expect(f.state.mission2?.progressMs).toBe(0)
        f.reload()
        f.advance(battle - 1)
        f.reload()
      } else f.advance(TRAVEL + battle)
      expect(f.state.sources[2].cleared).toBe(false)
      expect(f.stock[prize]).toBeUndefined()
      f.settings.lose = false
      if (save) { f.advance(TRAVEL); f.reload(); f.advance(JOB - TRAVEL) }
      else f.advance(JOB)
      expect(f.calls.map(row => row.options.supplyCut)).toEqual([false,win])
      expect(f.state.sources[2].cleared).toBe(true)
      expect(f.stock[prize]).toBe(20)
      expect(f.stock[ammo]).toBe(394)
      expect(f.locked.size).toBe(0)
      expect(f.command(clear(base)).ok).toBe(false)
      f.reload()
      return f.state
    }
    expect(run(true)).toEqual(run(false))
  })
  it('中断第一段、第二队撤单与演练均无来源奖励', () => {
    const f = setup()
    f.settings.joint = false
    expect(f.command(joint).ok).toBe(false)
    f.settings.joint = true
    f.command(joint); f.advance(TRAVEL)
    f.command({ kind: 'stop', target: 'mission2' })
    f.reload()
    f.advance(JOB)
    expect(f.locked.size).toBe(0)
    f.state.sources.forEach(s => { s.cleared = true })
    expect(f.command(joint).ok).toBe(true)
    f.advance(JOB)
    f.reload()
    expect(f.stock[prize]).toBeUndefined()
    expect(f.state.reports.every(r => !r.experience)).toBe(true)
  })
  it('断补给缺弹后停点能复原；前哨被拔后不再中止近港运输', () => {
    const f = setup()
    f.settings.expense = 500
    f.command(joint); f.advance(TRAVEL)
    expect(f.state.mission?.reason).toBe('supplies')
    expect(f.state.reports[0].missing).toEqual({ [ammo]: 100 })
    expect(f.stock[ammo]).toBe(400)
    f.reload(); f.advance(TRAVEL)
    f.settings.expense = 3
    f.command(clear(post)); f.advance(JOB)
    f.advance(RAID - f.state.clockMs - 1)
    f.command({ ...escort, route: 'local' }); f.advance(1)
    expect(f.state.mission?.paused).toBe(false)
    expect(f.state.sources.map(s => s.raids)).toEqual([1,0,1])
    f.reload()
  })
  it('据点清除后援军撤走、航线清除后有效护航无交战，清完仍能值守', () => {
    const f = setup()
    f.command(escort); f.advance(JOB)
    expect(f.calls[0]).toMatchObject({ id: harbor, options: { reinforced: true } })
    expect(f.state.reports[0]).toMatchObject({ battleMs: battle, ammoUsed: { [ammo]: 63, [kit]: 4 } })
    f.command(clear(base)); f.advance(JOB)
    f.command(clear(harbor)); f.advance(JOB)
    expect(f.calls.at(-1)?.options.reinforced).toBe(false)
    f.command(clear(post)); f.advance(JOB)
    expect(f.command({ kind: 'guard', teamIds: c }).ok).toBe(true)
    f.command(escort); f.advance(RAID)
    expect(f.calls).toHaveLength(4)
    expect(f.state.reports.at(-2)?.battleMs).toBeUndefined()
    expect(f.state.reports.at(-1)?.kind).toBe('returned')
    expect(f.locked.has(c[0])).toBe(true)
    expect(f.stock[prize]).toBe(100)
    f.reload()
  })
  it('真实交战期间不减时，作业半途换速与暂停保留整数余数', () => {
    const f = setup()
    f.settings.factor = 0.8
    f.command(escort); f.advance(TRAVEL + battle - 1)
    expect(f.state.mission?.progressMs).toBe(battle - 1)
    f.advance(2); f.reload()
    expect(f.state.mission?.remainder).toBeGreaterThan(0)
    const work = JOB - 2 * TRAVEL - battle
    f.advance(work * 0.4 - 1)
    f.command({ kind: 'pause' }); f.advance(59)
    f.settings.factor = 0.9
    f.command({ kind: 'resume' }); f.advance(work * 0.45 - 1)
    expect(f.state.mission?.phase).toBe('operation')
    f.advance(1)
    expect(f.state.reports[0].durationMs).toBe(battle + work * 0.85)
    expect(f.state.reports[0].crewEvents?.[0].amount).toBe(78)
    f.advance(TRAVEL - 1); f.reload()
    expect(f.locked.size).toBe(1)
    f.advance(1)
    expect(f.locked.size).toBe(0)
  })
  it('安全护航的全速下界与巡逻情报，战败不算成功护航', () => {
    const f = setup()
    f.settings.factor = 6 / 11 // 四边邻接后剩六成工时，警戒工效为 110%
    const work = JOB - 2 * TRAVEL
    expect(STATION_SECURITY_MIN_ESCORT_MS).toBe(2 * TRAVEL + Math.ceil(work * 6 / 11))
    f.command({ ...escort, route: 'local' }); f.advance(STATION_SECURITY_MIN_ESCORT_MS - 1)
    expect(f.state.mission?.phase).toBe('returning')
    f.advance(1)
    expect(f.state.mission).toBeUndefined()
    f.advance(2 * TRAVEL + work * 0.6 - STATION_SECURITY_MIN_ESCORT_MS)
    f.command({ ...clear(post), missionKind: 'patrol' }); f.advance(JOB)
    f.settings.warning = false
    const view = stationSecurityView(f.state,f.host)
    expect(view.sources[1].remainingMs).toBe(RAID - f.state.clockMs)
    expect(view.sources[0].remainingMs).toBeUndefined()
    f.settings.lose = true
    f.command(escort); f.advance(TRAVEL + battle)
    expect(f.state.mission).toMatchObject({ phase: 'returning', completed: false, reason: 'defeat' })
    f.reload()
    expect(f.stock[prize]).toBe(24)
  })
  it('读旧任务不重扣，拒绝伪造锁、超限、跳段与跨队技能战报', () => {
    const f = setup()
    f.command({ ...escort, route: 'local' }); f.advance(TRAVEL)
    delete f.state.mission!.route; delete f.state.mission!.cellIndex
    f.reload(); f.advance(JOB)
    expect(f.stock[ammo]).toBe(340)
    f.command(joint); f.advance(TRAVEL)
    const copy = () => structuredClone(f.state)
    const overlap = copy(), fake = copy(), skip = copy(), oversized = copy()
    overlap.mission2!.shipIds = [...overlap.mission!.shipIds]
    fake.mission!.result!.crewEvents![0].teamId = b[0]
    skip.mission2!.supplyCut = true
    oversized.mission!.teamIds = Array.from({length:13},(_,i) => 'crew-' + (i + 1))
    for (const bad of [overlap, fake, skip, oversized]) expect(() => cleanStationSecurity(bad)).toThrow()
  })
})

it('实战模拟只消费副本，自有锁精确匹配，缺弹停点，再补弹出击', () => {
  const game = world(), uid = addShipToFleet(game,'sh-hammerhead')
  const g = game.playerStation = createPlayerStationGame()
  for (const skill of ctx.skills.values()) game.skills.trained[skill.id] = 5
  addModule(game,'mod-turret-kin-1',1)
  expect(fitModule(game,'mod-turret-kin-1',ctx,{ shipId: uid }).ok).toBe(true)
  const host: StationCrewHost = { residents: () => [0,1,2], personAvailable: () => true, ship: id => stationCrewShip(game,ctx,id),
    claimShip: () => true, releaseShip: () => {}, ready: () => true, trainingReady: () => true, teamAvailable: () => true }
  expect(stationCrewCommand(g.crew,host,{ kind: 'create', shipId: uid }).ok).toBe(true)
  const team = g.crew.teams[0]
  team.activity = 'guard'
  g.security.guard = { teamIds: [team.id], shipIds: [uid], paused: false }
  g.shipLocks[uid] = 'security'
  const options = { owned: 'guard', reinforced: false, supplyCut: false } as const
  validateStationSecurityFleets(game,ctx)
  expect(stationSecurityBudget(game,ctx,[uid],'mission').ok).toBe(false)
  expect(stationSecurityBudget(game,ctx,[uid]).ok).toBe(false)
  game.warehouse.items = {}
  expect(stationSecurityResolve(game,ctx,[uid],harbor,{},options).missing).toBeDefined()
  game.warehouse.items[ammo] = 1000
  const before = structuredClone(game)
  const result = stationSecurityResolve(game,ctx,[uid],harbor,{},options)
  expect(result.ammoUsed![ammo]).toBeGreaterThan(0)
  const reinforced = stationSecurityResolve(game,ctx,[uid],harbor,{}, { ...options, reinforced: true })
  const cut = stationSecurityResolve(game,ctx,[uid],harbor,{}, { ...options, supplyCut: true })
  expect(reinforced).not.toEqual(cut)
  expect(game).toEqual(before)
  game.shipId = uid
  expect(() => validateStationSecurityFleets(game,ctx)).toThrow()
})

it('正式运行时双队护航与守备同在，跨返航读档保留两次实际护航，不消耗固定物资或凭空发货', () => {
  const game = world(), g = game.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = true
  g.station.cells = [{ cellIndex: 0, kind: 'power', enabled: true }, { cellIndex: 1, kind: 'life-support', enabled: true },
    { cellIndex: 2, kind: 'service', enabled: true }]
  for (const p of ALL_STATION_RESEARCH) if (['station-training','station-warning','station-simulation','station-observation','station-joint'].includes(p.id)) {
    g.research.archives[p.id] = { progressMs: p.durationMs, completed: true }
  }
  const runtime = new PlayerStationGameRuntime(game,ctx)
  const ships = [0,1,2].map(i => {
    const shipId = addShipToFleet(game,'sh-falconet')
    g.population.people[i] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
    expect(runtime.command('crew',{ kind: 'create', shipId }).ok).toBe(true)
    Object.assign(g.crew.teams[i],{ activity: 'idle', qualificationMs: CREW_QUALIFICATION_MS })
    return shipId
  })
  game.warehouse.items = { [ammo]: 120, [kit]: 8 }
  expect(runtime.command('security',{ kind: 'guard', teamIds: c }).ok).toBe(true)
  expect(runtime.command('security',{ ...escort, route: 'local' }).ok).toBe(true)
  expect(runtime.command('security',{ ...escort, route: 'local', target: 'mission2', teamIds: b }).ok).toBe(true)
  runtime.advance(JOB-1)
  expect(g.history.escortsReturned).toBe(0)
  expect(ships.map(uid => g.shipLocks[uid])).toEqual(['security','security','security'])
  expect(g.crew.teams.map(t => t.growth)).toEqual([2,2,0])
  const restored = loadSaveFile(serializeSaveFile(game,0)).state
  const rt = new PlayerStationGameRuntime(restored,ctx)
  rt.advance(1)
  expect(rt.g.history.escortsReturned).toBe(2)
  expect(rt.g.shipLocks).toEqual({ [ships[2]]: 'security' })
  expect(restored.warehouse.items).toEqual({ [ammo]:120, [kit]:8 })
  expect(rt.g.crew.teams.map(t => t.growth)).toEqual([2,2,0])
  const again = loadSaveFile(serializeSaveFile(restored,0)).state
  new PlayerStationGameRuntime(again,ctx).advance(1)
  expect(again.playerStation!.history.escortsReturned).toBe(2)
  expect(again.warehouse.items).toEqual({ [ammo]:120, [kit]:8 })
})

// 按正式存档的各本账构造旧编制，旧版部署没有指挥点门槛。只在内存往返。
function inheritedGame(phase: 'guard' | 'raid' | 'outbound' | 'operation' | 'returning' | 'escort', version = 1) {
  const game = world(), g = game.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = true
  g.station.cells = [{ cellIndex: 0, kind: 'power', enabled: true }, { cellIndex: 1, kind: 'life-support', enabled: true },
    { cellIndex: 2, kind: 'service', enabled: true }]
  game.standingsEarned = { dsi: 20 }
  game.warehouse.items = { [ammo]: 17, [kit]: 2 }
  const rt = new PlayerStationGameRuntime(game, ctx)
  for (let i = 0; i < 4; i++) g.population.people[i] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
  const shipIds = [0, 1].map(i => {
    const shipId = addShipToFleet(game,'sh-hammerhead')
    expect(rt.command('crew', { kind: 'create', shipId }).ok).toBe(true)
    Object.assign(g.crew.teams[i], { activity: 'idle', qualificationMs: CREW_QUALIFICATION_MS })
    return shipId
  })
  const s = g.security, guard = phase === 'guard' || phase === 'raid'
  const roster = { teamIds: g.crew.teams.map(t => t.id), shipIds, paused: false }
  for (const ship of shipIds) g.shipLocks[ship] = 'security'
  for (const team of g.crew.teams) team.activity = guard ? 'guard' : 'mission'
  g.station.clockMs = g.crew.clockMs = s.clockMs = phase === 'raid' ? RAID + 1000 : TRAVEL + 1000
  s.exposure = TRAVEL + 1000
  const result = { outcome: 'victory' as const, durationMs: battle, ammoUsed: { [ammo]: 3 }, reward: { [prize]: 20 } }
  if (guard) {
    s.guard = roster
    if (phase === 'raid') {
      s.sources[0].raids = 1; s.sources[0].nextRaidMs = 2 * RAID
      s.raid = { sourceId: harbor, progressMs: 1000, result }
    }
  } else {
    const id = g.rewardedReportId = s.sequence = 1
    s.mission = { ...roster, id, phase: phase === 'escort' ? 'operation' : phase, progressMs: 1000,
      stopped: phase === 'returning', completed: false,
      ...(phase === 'operation' ? { kind: 'clear', sourceId: harbor, result, durationMs: battle }
        : { kind: 'escort', durationMs: phase === 'escort' ? JOB - 2 * TRAVEL : TRAVEL }) }
  }
  if (version === 1) {
    Object.assign(g, { version: 1 })
    g.population.people.length = g.training.qualifications.length = 6
  }
  return game
}
function roundTrip(game: ReturnType<typeof world>) {
  return new PlayerStationGameRuntime(loadSaveFile(serializeSaveFile(game, 0)).state, ctx)
}

describe('旧版超额编制的受限迁移', () => {
  it('超点外派原地保留航程和已用物资，只能原路返航，抵达前持续锁船锁人', () => {
    const rt = roundTrip(inheritedGame('outbound'))
    const m = rt.g.security.mission!
    expect(rt.g.version).toBe(2)
    expect(stationSecurityBudget(rt.state, ctx, m.shipIds, 'mission').errorId).toBe('core.command.005')
    rt.advance(TRAVEL)
    expect(m).toMatchObject({ phase: 'outbound', progressMs: 1000, paused: true })
    expect(rt.command('security', { kind: 'resume' })).toMatchObject({ ok: false, reason: 'command-points' })
    expect(() => stationSecurityResolve(rt.state, ctx, m.shipIds, harbor, {},
      { owned: 'mission', supplyCut: false, reinforced: false })).toThrow()
    const next = roundTrip(rt.state)
    expect(next.command('security', { kind: 'stop' }).ok).toBe(true)
    expect(next.g.security.reports[0]).toMatchObject({ reason: 'stopped', ammoUsed: { [ammo]: 60, [kit]: 4 } })
    next.advance(999)
    expect(m.shipIds.map(id => next.g.shipLocks[id])).toEqual(['security','security'])
    expect(next.g.crew.teams.map(t => t.activity)).toEqual(['mission','mission'])
    const end = roundTrip(next.state)
    end.advance(1)
    expect(end.g.security.mission).toBeUndefined()
    expect(end.g.shipLocks).toEqual({})
    expect(end.g.crew.teams.map(t => t.activity)).toEqual(['idle','idle'])
    expect(end.state.warehouse.items).toEqual({ [ammo]: 17, [kit]: 2 })
    expect(end.command('security', { kind: 'guard', teamIds: m.teamIds })).toMatchObject({ ok: false, reason: 'command-points' })
  })

  it('旧外派实战结果继续结算一次，暂停、重读和中止均不能抹去已扣弹药的战果', () => {
    const game = inheritedGame('operation')
    game.playerStation!.security.mission!.paused = true
    const rt = roundTrip(game)
    expect(rt.command('security', { kind: 'stop' })).toMatchObject({ ok: false, reason: 'busy' })
    expect(rt.command('security', { kind: 'resume' }).ok).toBe(true)
    rt.advance(battle - 1001)
    expect(rt.g.security.mission?.result?.ammoUsed).toEqual({ [ammo]: 3 })
    const next = roundTrip(rt.state)
    next.advance(1)
    expect(next.g.security.mission?.phase).toBe('returning')
    expect(next.g.security.sources[0].cleared).toBe(true)
    expect(next.g.security.reports).toMatchObject([{ kind: 'clear', outcome: 'victory', battleMs: battle, ammoUsed: { [ammo]: 3 } }])
    const end = roundTrip(next.state)
    end.advance(TRAVEL)
    expect(end.state.warehouse.items).toEqual({ [ammo]: 17, [kit]: 2, [prize]: 20 })
    expect(end.g.security.reports.map(r => r.kind)).toEqual(['clear','returned'])
    expect(end.g.shipLocks).toEqual({})
  })

  it('旧护航已扣料的作业和在返航的旧队均从原进度完成', () => {
    const rt = roundTrip(inheritedGame('escort'))
    rt.advance(JOB - TRAVEL - 1000)
    expect(rt.g.history.escortsReturned).toBe(1)
    expect(rt.state.warehouse.items).toEqual({ [ammo]: 17, [kit]: 2, [prize]: 20 })
    const returning = roundTrip(inheritedGame('returning'))
    returning.advance(TRAVEL - 1001)
    expect(Object.keys(returning.g.shipLocks)).toHaveLength(2)
    returning.advance(1)
    expect(returning.g.shipLocks).toEqual({})
    expect(returning.state.warehouse.items[prize]).toBeUndefined()
  })

  it('旧战败跨越指挥达标也不能被中止覆盖，不给胜利奖励或清除来源', () => {
    const game = inheritedGame('operation')
    const result = game.playerStation!.security.mission!.result!
    result.outcome = 'defeat'
    result.reward = {}
    const rt = roundTrip(game)
    rt.advance(100)
    for (const skill of COMMAND_SKILLS) rt.state.skills.trained[skill.id] = 5
    expect(rt.command('security', { kind: 'stop' })).toMatchObject({ ok: false, reason: 'busy' })
    const next = roundTrip(rt.state)
    next.advance(battle - 1100)
    expect(next.g.security.sources[0].cleared).toBe(false)
    expect(next.g.security.reports).toMatchObject([{ outcome: 'defeat', experience: 5, ammoUsed: { [ammo]: 3 }, reward: {} }])
    expect(next.g.security.mission).toMatchObject({ phase: 'returning', completed: false, reason: 'defeat' })
    const end = roundTrip(next.state)
    end.advance(TRAVEL)
    expect(end.g.shipLocks).toEqual({})
    expect(end.state.warehouse.items).toEqual({ [ammo]: 17, [kit]: 2 })
  })

  it('原航程在达标后按玩家指令继续，自动解除旧编制限制，护航不二次扣料', () => {
    const rt = roundTrip(inheritedGame('outbound'))
    rt.advance(1)
    for (const skill of COMMAND_SKILLS) rt.state.skills.trained[skill.id] = 5
    rt.advance(60_000)
    expect(rt.g.security.mission).toMatchObject({ paused: true, progressMs: 1000 })
    expect(rt.g.security.mission?.legacyHold).toBeUndefined()
    expect(rt.command('security', { kind: 'resume' }).ok).toBe(true)
    rt.advance(TRAVEL - 1001)
    expect(rt.g.security.mission?.phase).toBe('outbound')
    const end = roundTrip(rt.state)
    end.advance(JOB - TRAVEL + 1)
    expect(end.state.warehouse.items).toEqual({ [ammo]: 17, [kit]: 2, [prize]: 20 })
    expect(end.g.security.reports.map(r => r.kind)).toEqual(['escort','returned'])
    expect(end.g.history.escortsReturned).toBe(1)
    expect(end.g.shipLocks).toEqual({})
  })

  it('已有守备战收尾一次，后续来袭不开战，守备可解除', () => {
    const rt = roundTrip(inheritedGame('raid'))
    expect(rt.command('security', { kind: 'unguard' })).toMatchObject({ ok: false, reason: 'busy' })
    rt.advance(battle - 1001)
    const next = roundTrip(rt.state)
    next.advance(1)
    expect(next.g.security.raid).toBeUndefined()
    expect(next.g.history.defensesWon).toBe(1)
    expect(next.g.security.guard?.paused).toBe(true)
    expect(next.g.security.reports.map(r => r.kind)).toEqual(['raid'])
    const end = roundTrip(next.state)
    end.advance(RAID)
    expect(end.g.guardServiceMs).toBe(next.g.guardServiceMs)
    expect(end.g.history.defensesWon).toBe(1)
    expect(end.state.warehouse.items[ammo]).toBe(17)
    expect(end.command('security', { kind: 'unguard' }).ok).toBe(true)
    expect(end.g.shipLocks).toEqual({})
  })

  it('低声望旧守备不再出战，满足条件可恢复，原已达标编制不被误暂停', () => {
    const game = inheritedGame('guard')
    game.standingsEarned = { dsi: 0 }
    for (const skill of COMMAND_SKILLS) game.skills.trained[skill.id] = 5
    const rt = roundTrip(game)
    rt.advance(1)
    expect(rt.securityView().guardBlocked).toBe('command-standing')
    expect(rt.command('security', { kind: 'resume', target: 'guard' })).toMatchObject({ ok: false, reason: 'command-standing' })
    rt.state.standingsEarned = { dsi: 20 }
    expect(rt.command('security', { kind: 'resume', target: 'guard' }).ok).toBe(true)
    expect(rt.g.security.guard?.legacyHold).toBeUndefined()
    expect(rt.g.security.guard?.paused).toBe(false)
    game.standingsEarned = { dsi: 20 }
    const eligible = roundTrip(roundTrip(game).state)
    eligible.advance(1)
    expect(eligible.g.security.guard?.paused).toBe(false)
    expect(eligible.g.guardServiceMs).toBe(1)
    game.playerStation!.security.guard!.paused = true
    const paused = roundTrip(game)
    paused.advance(1)
    expect(paused.g.security.guard?.paused).toBe(true)
  })

  it('新档超预算即使暂停或返航也拒绝，迁移不能借用他队、伪造标记或忽略物理冲突', () => {
    for (const phase of ['guard', 'outbound', 'operation', 'returning'] as const) {
      const game = inheritedGame(phase,2)
      if (phase === 'guard') game.playerStation!.security.guard!.paused = true
      expect(() => roundTrip(game).advance(0)).toThrow(/budget/)
    }
    const original = inheritedGame('outbound')
    const migrated = roundTrip(original)
    const m = migrated.g.security.mission!
    const wrong = structuredClone(migrated.state)
    wrong.playerStation!.security.mission!.legacyHold!.shipIds.reverse()
    expect(() => roundTrip(wrong)).toThrow()
    const changedPhase = structuredClone(migrated.state)
    Object.assign(changedPhase.playerStation!.security.mission!, { phase: 'operation', durationMs: JOB - 2 * TRAVEL })
    expect(() => roundTrip(changedPhase)).toThrow()
    const switched = structuredClone(migrated.state)
    switched.playerStation!.security.mission2 = switched.playerStation!.security.mission
    delete switched.playerStation!.security.mission
    expect(() => roundTrip(switched)).toThrow()
    const unlocked = structuredClone(migrated.state)
    delete unlocked.playerStation!.shipLocks[m.shipIds[0]]
    expect(() => roundTrip(unlocked)).toThrow()
    m.paused = false
    expect(() => roundTrip(migrated.state)).toThrow()
    expect(() => migrated.advance(0)).toThrow()
    const fake = inheritedGame('guard', 2)
    Object.assign(fake.playerStation!.security.guard!, { legacyHold: true })
    expect(() => roundTrip(fake)).toThrow()
    const unavailable = roundTrip(original)
    unavailable.state.shipId = m.shipIds[0]
    expect(() => unavailable.advance(0)).toThrow()
    const damaged = roundTrip(original)
    damaged.state.fleet[m.shipIds[0]].durability = 0
    expect(() => damaged.advance(0)).toThrow()
    const moved = roundTrip(original)
    moved.g.crew.teams[0].members[0] = 6
    moved.g.population.people[6] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
    expect(() => roundTrip(moved.state)).toThrow(/security/)
    expect(() => moved.advance(0)).toThrow()
    const five = createStationSecurity()
    five.guard = { paused: true, shipIds: ['s1','s2','s3','s4','s5'], teamIds: ['a','b','c','d','e'] }
    expect(() => cleanStationSecurity(five, undefined, 1)).toThrow()
  })
})
