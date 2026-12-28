import { describe, expect, it, vi } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { createInitialState, type GameState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { addModule, fitModule } from '../src/equipment'
import { COMMAND_SKILLS } from '../src/combat/command/rules'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { applyCrewReport, CREW_QUALIFICATION_MS, crewTeamBonuses } from '../src/playerStation/crew'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import * as ships from '../src/playerStation/gameShips'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { report, STATION_SECURITY_RAID_MS as period, STATION_SECURITY_SOURCES } from '../src/playerStation/security'

const ctx = buildSimContext()
const ammo = 'ammo-kinetic-l', mil = 'repairkit-mil', civ = 'repairkit-civ'
const light = 'mod-turret-kin-1', heavy = 'mod-turret-kin-2'
const cruiser = [heavy, heavy, heavy, 'mod-shield-kin-1', 'mod-hullrep-1', 'mod-armor-plate-1']
const harbor = STATION_SECURITY_SOURCES[0].id, platform = STATION_SECURITY_SOURCES[2].id
const world = () => createInitialState({ nowWallMs: 0, seed: 20261224 })

function fitted(state: GameState, defId: string, modules: string[]) {
  const id = addShipToFleet(state, defId)
  for (const m of modules) {
    addModule(state, m, 1)
    expect(fitModule(state, m, ctx, { shipId: id }).ok, m).toBe(true)
  }
  return id
}

function defense(count: number) {
  const state = world(), g = state.playerStation = createPlayerStationGame()
  state.standingsEarned = { dsi: 100 }
  for (const skill of ctx.skills.values()) state.skills.trained[skill.id] = 5
  g.discovered = g.active = g.station.built = true
  g.station.cells = [{ cellIndex: 0, kind: 'power', enabled: true }, { cellIndex: 1, kind: 'life-support', enabled: true },
    { cellIndex: 2, kind: 'service', enabled: true }]
  const rt = new PlayerStationGameRuntime(state, ctx)
  const bind = (shipId: string, members: number[]) => {
    for (const i of members) g.population.people[i] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
    expect(rt.command('crew', { kind: 'create', shipId, members }).ok).toBe(true)
    const team = g.crew.teams.at(-1)!
    Object.assign(team, { qualificationMs: CREW_QUALIFICATION_MS, activity: 'idle' })
    return team.id
  }
  const ids = Array.from({ length: count }, () => fitted(state, 'sh-hammerhead', cruiser))
  const teamIds = ids.map((id, i) => bind(id, [2*i, 2*i+1]))
  const escortId = bind(fitted(state, 'sh-falconet', []), [2*count])
  state.warehouse.items = { [ammo]: 20_000, [mil]: 100, [civ]: 40 }
  expect(rt.command('security', { kind: 'guard', teamIds }).ok).toBe(true)
  const escort = () => expect(rt.command('security', { kind: 'start', missionKind: 'escort',
    teamIds: [escortId], route: 'local' }).ok).toBe(true)
  return { state, g, ids, rt, escort }
}

describe('守备按实装预载和出勤结算', () => {
  it('交距预演不扣弹、不变更图鉴和随机数，预设交距优先',()=>{
    const state=world()
    const id=fitted(state,'sh-falconet',[light])
    state.warehouse.items[ammo]=2000
    const before=structuredClone(state)
    expect(ships.stationRangePreview(state,ctx,[id],harbor)).toMatchObject({auto:true,uncovered:[]})
    expect(state).toEqual(before)
    state.fleetRange={shipIds:[id],desireM:2000}
    expect(ships.stationRangePreview(state,ctx,[id],harbor)).toMatchObject({auto:false,metres:2000})
    state.warehouse.items[ammo]=1
    expect(ships.stationRangePreview(state,ctx,[id],harbor)).toBeUndefined()
  })
  it('共仓逐舰分配，保留指定弹型与补给设置，混装缺一发不扣任何物资', () => {
    const state = world()
    state.standingsEarned = { dsi: 100 }
    for (const skill of COMMAND_SKILLS) state.skills.trained[skill.id] = 5
    const a = fitted(state, 'sh-hammerhead', [light, 'mod-laser-1', 'mod-missile-1'])
    const b = fitted(state, 'sh-falconet', [light])
    const premium = 'ammo-kinetic-2', exp = 'ammo-explosive-l', plasma = 'ammo-plasma-l'
    state.fleet[a]!.ammoPref = { kinetic: premium }
    state.fleet[b]!.ammoPref = { kinetic: premium }
    state.resupplyFromWarehouse = false
    state.fleet[a]!.cargo = { [exp]: 9999 }
    state.warehouse.items = {}
    const { need } = ships.stationGuardSupplies(state, ctx, [a])
    expect(Object.keys(need).sort()).toEqual([premium, exp, plasma].sort())
    state.warehouse.items = { ...need, [ammo]: 2000, [exp]: need[exp]! - 1 }
    const before = structuredClone(state)
    const plan = ships.stationGuardSupplies(state, ctx, [a, b])
    expect(plan.missing).toEqual({ [exp]: 1 })
    expect(plan.need[premium]).toBe(need[premium])
    expect(plan.need[ammo]).toBeGreaterThan(0)
    expect(ships.stationSecurityResolve(state, ctx, [a, b], platform)).toMatchObject({
      missing: { [exp]: 1 }, ammoUsed: {}, reward: {},
    })
    expect(state).toEqual(before)
    state.warehouse.items[exp] = need[exp]!
    const fight = ships.stationSecurityResolve(state, ctx, [a, b], platform)
    expect(fight.missing).toBeUndefined()
    for (const item of [ammo, premium, exp, plasma]) {
      expect(fight.ammoUsed![item]).toBeGreaterThan(0)
      expect(fight.ammoUsed![item]).toBeLessThanOrEqual(plan.need[item]!)
    }
    expect(state.fleet).toEqual(before.fleet)
    expect(state.resupplyFromWarehouse).toBe(false)
  })

  it('断弹按预载差额暂停，补一发不能恢复，足量后手动恢复且只扣实耗', () => {
    const { g, rt, state, ids, escort } = defense(1)
    escort()
    rt.advance(period)
    expect(g.frontier.reports.map(r=>r.outcome)).toEqual(['sighting'])
    escort()
    state.warehouse.items[ammo] = 0
    const need = rt.securityView().guardSupplies!.need[ammo]!
    expect(need).toBeGreaterThan(1)
    rt.advance(period)
    expect(g.security.guard?.paused).toBe(true)
    expect(g.frontier.reports.find(r => r.missing)).toMatchObject({
      missing: { [ammo]: need }, spent: {}, loot: {},
    })
    const resume = { kind: 'resume', target: 'guard' }
    state.warehouse.items[ammo] = 1
    expect(rt.securityView().guardSupplies?.missing).toEqual({ [ammo]: need - 1 })
    expect(rt.command('security', resume)).toMatchObject({ ok: false, reason: 'supplies' })
    expect(g.shipLocks[ids[0]!]).toBe('security')
    state.warehouse.items[ammo] = need + 60
    escort()
    expect(g.security.guard?.paused).toBe(true)
    expect(rt.command('security', resume).ok).toBe(true)
    rt.advance(period)
    const used = g.security.reports.find(r=>r.kind==='raid')!.ammoUsed[ammo]!
    expect(used).toBeGreaterThan(0)
    expect(used).toBeLessThan(need)
    expect(state.warehouse.items[ammo]).toBe(need + 60 - used)
  })

  it('先结成长再建下一次真实侦察的交战快照，读档不重发', () => {
    const { state, g, ids, rt, escort } = defense(1)
    const team = g.crew.teams[0]!, id = ids[0]!
    const initial = crewTeamBonuses(team)
    const resolve = vi.spyOn(ships, 'stationSecurityResolve')
    try {
      escort()
      rt.advance(period)
      expect(resolve).not.toHaveBeenCalled()
      escort()
      rt.advance(25000)
      expect(resolve.mock.calls[0]![4]![id]).toEqual(initial)
      const fight=g.frontier.battle!
      expect(fight.post).toBe('guard')
      const resume = new PlayerStationGameRuntime(loadSaveFile(serializeSaveFile(state,0)).state,ctx)
      resume.advance(fight.result.durationMs)
      rt.advance(fight.result.durationMs)
      expect(resume.g.frontier).toEqual(g.frontier)
      expect(resume.state.warehouse.items).toEqual(state.warehouse.items)
      expect(team.growth).toBeGreaterThan(0)
      expect(g.history.defensesWon).toBe(1)
      expect(crewTeamBonuses(team)).not.toEqual(initial)
      rt.advance(period)
      escort()
      rt.advance(25000)
      expect(resolve.mock.calls[1]![4]![id]).toEqual(crewTeamBonuses(team))
      const saved = loadSaveFile(serializeSaveFile(state, 0)).state
      const reloaded = new PlayerStationGameRuntime(saved, ctx)
      reloaded.advance(1)
      expect(reloaded.g.crew.teams[0]?.growth).toBe(team.growth)
      expect(reloaded.g.history.defensesWon).toBe(1)
      expect(resolve).toHaveBeenCalledTimes(2)
    } finally {
      resolve.mockRestore()
    }
  })

  it.each([
    { missionKind: 'escort', target: 'mission', tag: 'escort' },
    { missionKind: 'patrol', target: 'mission2', tag: 'mission' },
  ] as const)('$target 的 $missionKind 实际迎敌才记出勤，成长跳级当刻能存读且不重发', ({ missionKind, target, tag }) => {
    const { state, g, rt } = defense(2)
    const [team, reserve] = g.crew.teams
    expect(rt.command('security', { kind: 'unguard' }).ok).toBe(true)
    if (target === 'mission2') {
      for (const p of ALL_STATION_RESEARCH) {
        if (['station-training', 'station-warning', 'station-simulation', 'station-observation', 'station-joint'].includes(p.id))
          g.research.archives[p.id] = { progressMs: p.durationMs, completed: true }
      }
      expect(rt.command('security', { kind: 'guard', teamIds: [reserve!.id] }).ok).toBe(true)
    }
    const order = { kind: 'start', missionKind, target, teamIds: [team!.id],
      ...(missionKind === 'patrol' ? { sourceId: harbor } : { route: 'local' }) }
    expect(rt.command('security', order).ok).toBe(true)
    rt.advance(period)
    expect(team).toMatchObject({ growth: 2, career: { sorties: 1, battles: 0 } })
    expect(rt.command('security', order).ok).toBe(true)
    rt.advance(25_000)
    const fight = g.frontier.battle!
    expect(fight).toMatchObject({ post: target, result: { outcome: 'victory' } })
    rt.advance(fight.end - g.security.clockMs - 1)
    expect(g.history.crewGrowthPeak).toBe(2)
    expect(team!.growth).toBe(2)
    const midFight = new PlayerStationGameRuntime(loadSaveFile(serializeSaveFile(state, 0)).state, ctx)
    rt.advance(1)
    expect(team).toMatchObject({ activity: 'mission', growth: 3, career: { sorties: 2, battles: 1 } })
    expect(team!.recent?.slice(-2)).toEqual([{ tag: 'battle', ms: 0 }, { tag, ms: 600_000 }])
    expect(reserve!.growth).toBe(0)
    expect(g.history).toMatchObject({ crewGrowthPeak: 3, defensesWon: 1 })
    const back = new PlayerStationGameRuntime(loadSaveFile(serializeSaveFile(state, 0)).state, ctx)
    midFight.advance(1)
    expect(midFight.g.crew).toEqual(g.crew)
    expect(midFight.g.history).toEqual(g.history)
    expect(back.g.crew).toEqual(g.crew)
    expect(back.g.history).toEqual(g.history)
    back.advance(1)
    expect(back.g.crew.teams).toEqual(g.crew.teams)
    expect(back.g.history).toEqual(g.history)
  })

  it('外派队未经宿主确认、战报错船或只引用部分编队时不记交火和出勤', () => {
    const { g, rt, ids } = defense(2)
    const teamIds = [...g.security.guard!.teamIds]
    expect(rt.command('security', { kind: 'unguard' }).ok).toBe(true)
    expect(rt.command('security', { kind: 'start', missionKind: 'escort', teamIds }).ok).toBe(true)
    const before = structuredClone(g.crew)
    const raid = { kind: 'raid' as const, teamIds, shipIds: ids, sourceId: harbor, outcome: 'victory' as const,
      durationMs: 1000, battleMs: 1000, experience: 10, ammoUsed: {}, reward: {}, materialRisk: false }
    const entry = { ...raid, id: 1, clockMs: g.security.clockMs }
    applyCrewReport(g.crew, entry, rt.crewHost)
    applyCrewReport(g.crew, entry, undefined, 'escort')
    applyCrewReport(g.crew, { ...entry, battleMs: 0 }, rt.crewHost, 'escort')
    applyCrewReport(g.crew, { ...entry, shipIds: [ids[0]!, 'missing'] }, rt.crewHost, 'escort')
    applyCrewReport(g.crew, { ...entry, shipIds: undefined }, rt.crewHost, 'escort')
    expect(g.crew).toEqual(before)
    report(g.security, { ...raid, teamIds: teamIds.slice(0, 1), shipIds: ids.slice(0, 1) })
    rt.advance(0)
    expect(g.rewardedReportId).toBe(g.security.sequence)
    expect(g.crew).toEqual(before)
    const stale = structuredClone(g.crew)
    expect(rt.command('security', { kind: 'stop' }).ok).toBe(true)
    rt.advance(period)
    expect(g.security.mission).toBeUndefined()
    applyCrewReport(stale, entry, rt.crewHost, 'escort')
    expect(stale).toEqual(before)
  })

  it('带伤双巡连续十轮共 64 小时，各次真实来袭不为同一旧伤支付军修', () => {
    const { state, g, rt, ids, escort } = defense(2)
    for (const id of ids) Object.assign(state.fleet[id]!, { armorPct: 0.2, durability: 0.6 })
    const before = structuredClone(state.fleet)
    expect(rt.securityView().guardSupplies?.damaged).toEqual(ids)
    for (let i = 0; i < 10; i++) {
      escort()
      rt.advance(period)
    }
    rt.advance(4 * 3_600_000)
    const raids = g.security.reports.filter(r => r.kind === 'raid')
    expect(raids).toHaveLength(9)
    expect(g.history.defensesWon).toBe(9)
    expect(raids.every(r => r.ammoUsed[ammo]! > 0 && !r.ammoUsed[mil])).toBe(true)
    expect(state.warehouse.items[mil]).toBe(100)
    expect(state.warehouse.items[ammo]).toBe(20_000 - raids.reduce((sum, r) => sum + r.ammoUsed[ammo]!, 0))
    for(let i=0;i<30;i++){
      const fight=ships.stationSecurityResolve(state,ctx,ids,STATION_SECURITY_SOURCES[i%3].id,{},
        {owned:'guard',reinforced:false,supplyCut:false})
      expect(fight.outcome).toBe('victory')
      expect(fight.ammoUsed?.[mil]??0).toBe(0)
    }
    expect(state.fleet).toEqual(before)
  }, 30_000)

  it('同舰带旧伤遇轻敌不扣军修，遇强敌仍为新增损伤耗材', () => {
    const state = world(), id = fitted(state, 'sh-falconet', [light, 'mod-hullrep-1'])
    Object.assign(state.fleet[id]!, { durability: 0.5, armorPct: 0.5 })
    state.warehouse.items = { [ammo]: 2000, [mil]: 100 }
    expect(ships.stationSecurityResolve(state, ctx, [id], harbor).ammoUsed![mil]).toBeUndefined()
    expect(ships.stationSecurityResolve(state, ctx, [id], platform).ammoUsed![mil]).toBeGreaterThan(0)
  })
})
