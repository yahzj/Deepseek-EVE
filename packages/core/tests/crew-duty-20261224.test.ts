import { describe, expect, it, vi } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { addModule, fitModule } from '../src/equipment'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { COMMAND_SKILLS, commandBudgetOf } from '../src/combat/command/rules'
import { CREW_QUALIFICATION_MS } from '../src/playerStation/crew'
import { crewTrainingTags } from '../src/playerStation/crewEquipment'
import { beginSelection } from '../src/playerStation/crewSelection'
import { cleanPlayerStationGame, createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { stationCrewShip, stationSecurityBudget } from '../src/playerStation/gameShips'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { SECURITY_TEMPLATES, STATION_SECURITY_ESCORT_BILL, STATION_SECURITY_JOB_MS, stationSecurityPreview } from '../src/playerStation/security'

const ctx = buildSimContext(), minute = 60_000
function setup(count = 1, seats = 1) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.standingsEarned = { dsi: 100 }
  for (const skill of COMMAND_SKILLS) state.skills.trained[skill.id] = 5
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = true
  g.station.cells = [{ cellIndex: 0, kind: 'power', enabled: true }, { cellIndex: 1, kind: 'life-support', enabled: true },
    { cellIndex: 2, kind: 'service', enabled: true }]
  for (let i = 0; i < seats; i++) g.station.cells.push({ cellIndex: 3 + i, kind: 'training', enabled: true })
  for (const p of ALL_STATION_RESEARCH) {
    if (['station-training', 'station-warning', 'station-simulation', 'station-observation', 'station-joint'].includes(p.id))
      g.research.archives[p.id] = { progressMs: p.durationMs, completed: true }
  }
  const rt = new PlayerStationGameRuntime(state, ctx)
  for (let i = 0; i < count; i++) {
    g.population.people[i] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
    const shipId = addShipToFleet(state, 'sh-falconet')
    addModule(state, 'mod-turret-kin-1')
    expect(fitModule(state, 'mod-turret-kin-1', ctx, { shipId }).ok).toBe(true)
    expect(rt.command('crew', { kind: 'create', shipId }).ok).toBe(true)
  }
  return rt
}

function training(count = 1, seats = 1) {
  const rt = setup(count, seats)
  rt.advance(CREW_QUALIFICATION_MS * count)
  for (const team of rt.g.crew.teams) {
    expect(rt.command('crew', { kind: 'plan', teamId: team.id, course: 'fire-control', target: 12, rotate: true }).ok).toBe(true)
  }
  rt.advance(3 * minute)
  expect(rt.g.crew.teams[0]).toMatchObject({ activity: 'training', progressMs: 3 * minute })
  return rt
}

function reload(rt: PlayerStationGameRuntime) {
  const back = loadSaveFile(serializeSaveFile(rt.state, 0)).state
  expect(back.playerStation).toEqual(rt.g)
  const restored = new PlayerStationGameRuntime(back, ctx)
  restored.validateContext()
  return restored
}

describe('空间站舰员受命出勤与归队', () => {
  it('预览和存模板不抢船，守备只让出选定席位，解职后接续原计划', () => {
    const rt = training(2, 2), g = rt.g
    const [a, b] = g.crew.teams, ids = [a!.id], uid = a!.shipId!
    const before = structuredClone(g)
    expect(stationSecurityPreview(g.security, rt.securityDutyHost(), ids).ok).toBe(true)
    expect(stationSecurityBudget(rt.state, ctx, [uid]).ok).toBe(false)
    expect(commandBudgetOf(rt.state, ctx, [uid]).ok).toBe(false)
    expect(g).toEqual(before)
    expect(rt.command('security', { kind: 'save-template', slot: SECURITY_TEMPLATES[0], teamIds: ids }).ok).toBe(true)
    expect(g.crew).toEqual(before.crew)
    expect(g.shipLocks).toEqual(before.shipLocks)
    expect(rt.command('security', { kind: 'guard', teamIds: ids, trainingShipIds: [uid] }).ok).toBe(true)
    expect(a).toMatchObject({ activity: 'guard', planned: true, paused: false, progressMs: 3 * minute })
    expect(a!.seat).toBeUndefined()
    expect(b).toEqual(before.crew.teams[1])
    expect(g.shipLocks).toEqual({ [uid]: 'security', [b!.shipId!]: 'training' })
    const back = reload(rt)
    expect(back.command('security', { kind: 'pause', target: 'guard' }).ok).toBe(true)
    back.advance(minute)
    expect(back.g.crew.teams[0]!.progressMs).toBe(3 * minute)
    expect(back.command('security', { kind: 'unguard' }).ok).toBe(true)
    expect(back.g.crew.teams[0]).toMatchObject({ activity: 'training', course: 'fire-control', career: { target: 12, rotate: true } })
    expect(back.g.shipLocks[uid]).toBe('training')
    back.advance(minute)
    expect(back.g.crew.teams[0]!.progressMs).toBe(4 * minute)
    reload(back)
  })

  it('任务撤回途中仍占船，跨读档到港遇满席候训，空出后续训', () => {
    const rt = training(2), [a, b] = rt.g.crew.teams, uid = a!.shipId!
    expect(rt.command('security', { kind: 'start', missionKind: 'patrol', teamIds: [a!.id], trainingShipIds: [uid] }).ok).toBe(true)
    expect(b!.activity).toBe('training')
    rt.advance(2 * minute)
    expect(rt.command('security', { kind: 'stop' }).ok).toBe(true)
    expect(rt.command('security', { kind: 'stop' }).ok).toBe(false)
    const back = reload(rt)
    back.advance(2 * minute - 1)
    expect(back.g.shipLocks[uid]).toBe('security')
    back.advance(1)
    expect(back.g.shipLocks[uid]).toBeUndefined()
    expect(back.g.crew.teams[0]).toMatchObject({ activity: 'idle', planned: true, progressMs: 3 * minute })
    expect(back.command('crew', { kind: 'idle', teamId: b!.id }).ok).toBe(true)
    expect(back.g.shipLocks[uid]).toBe('training')
    expect(back.g.crew.teams[0]!.progressMs).toBe(3 * minute)
    reload(back)
  })

  it('旧命令、非本队船、少报、多报和重复授权都不能解除培训占用', () => {
    const rt = training(2, 2), [a, b] = rt.g.crew.teams, before = structuredClone(rt.g)
    expect(rt.securityHost.team(a!.id)?.available).toBe(false)
    const guard = { kind: 'guard', teamIds: [a!.id] }
    expect(rt.command('security', guard).ok).toBe(false)
    for (const trainingShipIds of [[b!.shipId], [a!.shipId, b!.shipId], [a!.shipId, a!.shipId], true, null]) {
      expect(rt.command('security', { ...guard, trainingShipIds }).ok).toBe(false)
    }
    expect(rt.command('security', { ...guard, teamIds: [a!.id, b!.id], trainingShipIds: [a!.shipId] }).ok).toBe(false)
    expect(rt.g).toEqual(before)
  })

  it('旧版护航预检或扣料失败、重复选队、跨队重叠、编队声望不足都不改培训和船锁', () => {
    const rt = training(2, 2), g = rt.g, [a, b] = g.crew.teams
    const escort = { kind: 'start', missionKind: 'escort', teamIds: [a!.id], trainingShipIds: [a!.shipId] }
    const before = structuredClone(g)
    rt.securityHost.frontier = false
    const take = vi.fn(() => false)
    rt.securityHost.take = take
    rt.state.warehouse.items = {}
    expect(rt.command('security', escort)).toEqual({ ok: false, reason: 'supplies' })
    expect(take).not.toHaveBeenCalled()
    expect(g).toEqual(before)
    rt.state.warehouse.items = { ...STATION_SECURITY_ESCORT_BILL }
    expect(rt.command('security', escort)).toEqual({ ok: false, reason: 'supplies' })
    expect(take).toHaveBeenCalledTimes(1)
    expect(take).toHaveBeenCalledWith(STATION_SECURITY_ESCORT_BILL)
    expect(g).toEqual(before)
    rt.securityHost.frontier = true
    expect(rt.command('security', { kind: 'guard', teamIds: [a!.id, a!.id] }).ok).toBe(false)
    expect(rt.command('security', { kind: 'joint', teamIds: [a!.id], secondTeamIds: [a!.id], sourceId: g.security.sources[0]!.id }).ok).toBe(false)
    rt.state.standingsEarned = { dsi: 0 }
    expect(rt.command('security', { kind: 'guard', teamIds: [a!.id, b!.id] })).toEqual({ ok: false, reason: 'command-standing' })
    expect(g).toEqual(before)
    expect(rt.state.warehouse.items).toEqual(STATION_SECURITY_ESCORT_BILL)
  })

  it('旧版护航扣料抛错时回滚座位、仓库和原船锁，允许重试', () => {
    const rt = training(), t = rt.g.crew.teams[0]!
    rt.securityHost.frontier = false
    const order = { kind: 'start', missionKind: 'escort', teamIds: [t.id], trainingShipIds: [t.shipId] }
    rt.state.warehouse.items = { ...STATION_SECURITY_ESCORT_BILL }
    const before = structuredClone(rt.g), take = rt.securityHost.take
    rt.securityHost.take = bill => {
      expect(t.activity).toBe('idle')
      expect(t.seat).toBeUndefined()
      expect(rt.g.shipLocks[t.shipId!]).toBe('security')
      expect(take(bill)).toBe(true)
      throw new Error('扣料异常')
    }
    expect(() => rt.command('security', order)).toThrow('扣料异常')
    expect(rt.g).toEqual(before)
    expect(rt.state.warehouse.items).toEqual(STATION_SECURITY_ESCORT_BILL)
    rt.securityHost.take = take
    expect(rt.command('security', order).ok).toBe(true)
    for (const id of Object.keys(STATION_SECURITY_ESCORT_BILL)) expect(rt.state.warehouse.items[id] ?? 0).toBe(0)
    reload(rt)
  })

  it('自家护航无交火时不预扣物资、不发固定奖励，归队后按原计划复训，跨读档与整段推进一致', () => {
    const rt = training(), team = rt.g.crew.teams[0]!, uid = team.shipId!
    rt.state.warehouse.items = {}
    const start = { kind: 'start', missionKind: 'escort', teamIds: [team.id], trainingShipIds: [uid] }
    expect(rt.command('security', start).ok).toBe(true)
    expect(rt.state.warehouse.items).toEqual({})
    expect(rt.command('security', start).ok).toBe(false)
    expect(rt.command('security', { kind: 'guard', teamIds: [team.id] }).ok).toBe(false)
    expect(rt.command('crew', { kind: 'idle', teamId: team.id }).ok).toBe(false)
    const continuous = reload(rt)
    continuous.advance(STATION_SECURITY_JOB_MS + minute)
    rt.advance(STATION_SECURITY_JOB_MS - 1)
    expect(rt.g.shipLocks[uid]).toBe('security')
    expect(rt.g.crew.teams[0]!.progressMs).toBe(3 * minute)
    const back = reload(rt)
    back.advance(1 + minute)
    expect(back.g.crew).toEqual(continuous.g.crew)
    expect(back.g.crew.teams[0]).toMatchObject({ activity: 'training', course: 'fire-control', planned: true,
      career: { target: 12, rotate: true }, growth: 2, progressMs: 4 * minute })
    expect(back.g.history.escortsReturned).toBe(1)
    expect(back.g.security.reports.filter(r => r.kind === 'escort')).toEqual([
      expect.objectContaining({ outcome: 'victory', ammoUsed: {}, reward: {}, experience: 20 }),
    ])
    expect(back.state.warehouse.items).toEqual({})
    expect(continuous.state.warehouse.items).toEqual({})
    expect(back.g.shipLocks[uid]).toBe('training')
    expect(reload(back).g.crew).toEqual(back.g.crew)
  })

  it('联合出动保留手动暂停与计划，撤回后不会擅自复训', () => {
    const rt = training(2, 2), [a, b] = rt.g.crew.teams
    expect(rt.command('crew', { kind: 'pause', teamId: a!.id }).ok).toBe(true)
    expect(rt.command('security', { kind: 'joint', teamIds: [a!.id], secondTeamIds: [b!.id], trainingShipIds: [a!.shipId, b!.shipId], sourceId: rt.g.security.sources[0]!.id }).ok).toBe(true)
    expect(rt.g.crew.teams.map(t => t.activity)).toEqual(['mission', 'mission'])
    const back = reload(rt)
    back.advance(minute)
    expect(back.command('security', { kind: 'stop', target: 'mission2' }).ok).toBe(true)
    back.advance(6 * minute)
    expect(back.g.crew.teams[0]).toMatchObject({ activity: 'idle', planned: true, paused: true, progressMs: 3 * minute })
    expect(back.g.crew.teams[1]!.activity).toBe('training')
    expect(back.command('crew', { kind: 'resume', teamId: a!.id }).ok).toBe(true)
    expect(back.g.shipLocks[a!.shipId!]).toBe('training')
    reload(back)
  })

  it('资格期、选拔和其他岗位不能出勤，损坏的职责或船锁不能读回', () => {
    const rt = setup(), g = rt.g, team = g.crew.teams[0]!, ship = team.shipId!
    const guard = () => rt.command('security', { kind: 'guard', teamIds: [team.id] })
    expect(guard().ok).toBe(false)
    rt.advance(CREW_QUALIFICATION_MS)
    expect(beginSelection(team, { attribute: 'engineering', path: 'specialist', quality: 3 })).toBe(true)
    expect(guard().ok).toBe(false)
    const active = training(), t = active.g.crew.teams[0]!
    active.g.shipLocks[t.shipId!] = 'dock'
    expect(active.command('security', { kind: 'guard', teamIds: [t.id], trainingShipIds: [t.shipId] }).ok).toBe(false)
    expect(active.g.shipLocks[t.shipId!]).toBe('dock')
    active.g.shipLocks[t.shipId!] = 'training'
    expect(active.command('security', { kind: 'guard', teamIds: [t.id], trainingShipIds: [t.shipId] }).ok).toBe(true)
    const bad = structuredClone(active.g)
    bad.shipLocks[t.shipId!] = 'training'
    expect(() => cleanPlayerStationGame(bad)).toThrow()
    expect(g.shipLocks[ship]).toBeUndefined()
  })

  it('舰装标签按真实船实例取值，无船或空装不提供课程', () => {
    const rt = setup(), uid = rt.g.crew.teams[0]!.shipId!
    expect(crewTrainingTags(rt.state, ctx, 'missing')).toEqual([])
    expect(crewTrainingTags(rt.state, ctx, uid)).toEqual(['fire-control'])
    expect(stationCrewShip(rt.state, ctx, uid)?.trainingTags).toEqual(crewTrainingTags(rt.state, ctx, uid))
    rt.state.fleet[uid]!.fitted.high = []
    expect(crewTrainingTags(rt.state, ctx, uid)).toEqual([])
  })
})
