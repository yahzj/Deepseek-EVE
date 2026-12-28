import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState, type BattleState, type GameState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { stationCrewCommand, type StationCrewHost, CREW_TICK_MS } from '../src/playerStation/crew'
import { stationBattleCrew, cleanCrewBattleEvents, recordCrewBattleEvents } from '../src/playerStation/crewBattle'
import { stationCrewShip, stationSecurityResolve } from '../src/playerStation/gameShips'
import { commandBudgetOf, COMMAND_SKILLS } from '../src/combat/command/rules'
import { makeCombatSortie } from '../src/combat/command/roster'
import { beginBattleAtMutable } from '../src/expedition/launch'
import { advanceBattleFor } from '../src/combat/advance'
import { startBattleFor } from '../src/combat/startSingle'
import { startFleetBattleFor } from '../src/combat/startFleet'
import { buildMyUnitSpecs } from '../src/combat/fleetSpecs'
import { createPlayerSpec } from '../src/combat/player/create'
import { applyPlayerUnitDamage, applyFoeShot } from '../src/combat/damage'
import { pulseRepairsFor, pulseRepairDroneFor } from '../src/combat/combatRepair'
import { firePlayerPhase } from '../src/combat/playerFire'
import { createFoeSpecs } from '../src/combat/foes/catalog'
import { cleanBattle } from '../src/combat/save/clean'
import { persistFleetHullDamage } from '../src/combat/losses'
import { captureBattleReport } from '../src/combat/combatReport'
import { setRangeEwSimulationTotals } from '../src/combat/rangeEw'
import { buildEvalState } from '../src/combat/winEstimate'

const ctx = buildSimContext(), card = 'ano-training'
function world(n = 3) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261223 })
  const ids = Array.from({ length: n }, () => addShipToFleet(state, 'sh-falconet'))
  state.shipId = ids[0]
  state.standingsEarned = { dsi: 60 }
  for (const skill of COMMAND_SKILLS) state.skills.trained[skill.id] = 5
  state.importantTasks['first-bounty'] = { done: true }
  const g = state.playerStation = createPlayerStationGame()
  g.active = true
  const host: StationCrewHost = {
    residents: () => ids.map((_, i) => i), personAvailable: () => true, ready: () => true, trainingReady: () => true,
    ship: id => stationCrewShip(state, ctx, id), claimShip: () => true, releaseShip: () => {}, teamAvailable: () => true,
  }
  function bind(index: number, ...skills: string[]) {
    expect(stationCrewCommand(g.crew, host, { kind: 'create', shipId: ids[index] })).toMatchObject({ ok: true })
    const team = g.crew.teams.at(-1)!
    team.activity = 'idle'
    team.skills = skills
    return team
  }
  return { state, ids, g, bind, host, start: () => startFleetBattleFor(state, ctx, ids, card)! }
}

function prepare(b: BattleState, tag: string, a: number, s = 0, h = 1000) {
  const u = b.units[tag]
  u.hp = { a, s, h }
  u.hpMax = { a: 1000, s: 1000, h: 1000 }
  return u
}

function hit(state: GameState, battle: BattleState, tag: string, raw: number) {
  const spec = buildMyUnitSpecs(state, ctx, battle, state.shipId, card).find(s => s.tag === tag)!
  spec.resists = {}
  return applyPlayerUnitDamage(state, battle, tag, spec, raw, 'plasma',
    (n, p) => applyFoeShot(battle.units[tag].hp, {}, spec.weapons[0], n, 'plasma', p))
}

describe('实船舰员与原战斗结算', () => {
  it('无队全程与无空间站基线一致，旧在途战斗读档不补套新队', () => {
    const { state, ids, bind } = world()
    const bare = structuredClone(state)
    delete bare.playerStation
    const run = (s: GameState) => {
      const b = startFleetBattleFor(s, ctx, ids, card)!
      s.gameMs = 610000
      advanceBattleFor(s, ctx, b, s.shipId, card)
      return { battle: b, rng: s.rng }
    }
    const result = run(state)
    expect(result).toEqual(run(bare))
    expect(result.battle.ended).toBeTruthy()
    bind(0, 'layered-armor')
    expect(cleanBattle(JSON.parse(JSON.stringify(result.battle)))!.crew).toBeUndefined()
  })
  it('真实远征按出发名单带旗舰及十一僚舰，换旗舰按 UID 重排，返航前锁定', () => {
    const { state, ids, g, bind, host } = world(13)
    const teams = ids.map((_, i) => bind(i, 'target-reading'))
    const squad = ids.slice(0, 12)
    expect(commandBudgetOf(state, ctx, squad).ok).toBe(true)
    expect(startFleetBattleFor(state, ctx, ids, card)).toBeNull()
    state.shipId = ids[11]
    const baseline = createPlayerSpec(state, ctx, ids[11])!
    state.expedition.sortie = makeCombatSortie(squad, state.shipId)
    state.expedition.active = true
    expect(beginBattleAtMutable(state, ctx, card, state.shipId, 0)).toBe(true)
    const b = state.expedition.battle!
    expect(Object.keys(b.crew!.byTag)).toHaveLength(12)
    expect(b.crew!.byTag.player.teamId).toBe(teams[11].id)
    expect(b.crew!.byTag['ally-11'].shipId).toBe(ids[10])
    const specs = buildMyUnitSpecs(state, ctx, b, state.shipId, card)
    expect(specs[0].weapons[0].shotDmg).toBeGreaterThan(baseline.weapons[0].shotDmg!)
    expect(stationCrewCommand(g.crew, host, { kind: 'disband', teamId: teams[3].id }).ok).toBe(false)
    b.lastTickGameMs = CREW_TICK_MS
    for (const id of squad) persistFleetHullDamage(state, ctx, id, b)
    captureBattleReport(state, b, { source: 'expedition', outcome: 'break', summary: '' })
    expect(teams.map(t => t.growth)).toEqual([...Array(12).fill(1), 0])
    expect(g.history.crewGrowthPeak).toBe(1)
    expect(cleanBattle(structuredClone(b))!.crew?.settled).toBe(true)
  })
  it('单舰战损按加成后的上限回写，队伍换绑、模拟及站内任务不领取玩家成长', () => {
    const { state, ids, bind, g } = world()
    const leader = bind(0, 'bulkhead-watch'), wing = bind(1, 'target-reading')
    const b = startBattleFor(state, ctx, ids[0], card)!
    const actual = b.units.player, cap = createPlayerSpec(state, ctx, ids[0])!.hp
    expect(actual.hpMax!.a).toBeGreaterThan(cap.a)
    actual.hp.a = actual.hpMax!.a / 2
    actual.hp.h = actual.hpMax!.h / 2
    persistFleetHullDamage(state, ctx, ids[0], b)
    expect(state.fleet[ids[0]]).toMatchObject({ armorPct: .5, durability: .5 })
    expect(startBattleFor(state, ctx, ids[1], card)!.crew).toBeUndefined()
    expect(startFleetBattleFor(state, ctx, ids, card, 0, null, { depth: 1, kind: 'boss', waves: 1 })!.crew).toBeUndefined()
    const { ev, uid } = buildEvalState(state, ids[0])!
    expect(startBattleFor(ev, ctx, uid, card)!.crew).toBeUndefined()
    b.lastTickGameMs = CREW_TICK_MS
    captureBattleReport(state, b, { source: 'ai', outcome: 'win', summary: '' })
    leader.shipId = ids[2]
    wing.shipId = ids[0]
    captureBattleReport(state, b, { source: 'expedition', outcome: 'win', summary: '' })
    expect(g.crew.teams.map(t => t.growth)).toEqual([0, 0])
    g.shipLocks[ids[0]] = 'training'
    expect(startBattleFor(state, ctx, ids[0], card)).toBeNull()
    expect(startFleetBattleFor(state, ctx, ids, card)).toBeNull()
  })
  it('玩家全灭后按原队结算一次，封存、培训和站务值守船不借出加成', () => {
    const { state, bind, ids, start } = world(4)
    const team = bind(0)
    bind(1).archived = true
    bind(2).activity = 'training'
    bind(3).activity = 'guard'
    const b = start()
    expect(Object.keys(b.crew!.byTag)).toEqual(['player'])
    prepare(b, 'player', 0, 0, 0)
    b.lastTickGameMs = 12751
    delete state.fleet[ids[0]]
    delete team.shipId
    for (let i = 0; i < 2; i++) captureBattleReport(state, b, { source: 'wormhole', outcome: 'lose', summary: '' })
    expect(team.progressMs).toBe(12751)
  })
  it('站内显式传入的实船快照只增益当班队，不套玩家旗舰，不重复叠加或发经验', () => {
    const { state, bind, ids } = world()
    bind(0, 'crisis-cover')
    const team = bind(1, 'layered-armor')
    team.activity = 'guard'
    const group = ids.slice(1), sim = { ...state, playerStation: undefined, shipId: group[0] }
    const selected = stationBattleCrew(state, group, { [ids[1]]: { damagePct: .1, defensePct: .1 } })
    const b = startFleetBattleFor(sim, ctx, group, card, 0, undefined, undefined, undefined, false, 1, undefined, selected)!
    expect(b.crew?.byTag.player.teamId).toBe(team.id)
    expect(b.units.player.hpMax!.a).toBe(Math.ceil(createPlayerSpec(sim, ctx, ids[1])!.hp.a * 1.1))
    prepare(b, 'player', 1000)
    expect(hit(sim, b, 'player', 100)).toBe(90)
    expect(b.crew?.events).toHaveLength(1)
    expect(selected?.events).toEqual([])
    const next = startFleetBattleFor(sim, ctx, group, card, 0, undefined, undefined, undefined, false, 1, undefined, selected)!
    expect(next.crew?.events).toEqual([])
    expect(startFleetBattleFor(sim, ctx, group.slice(1), card, 0, undefined, undefined, undefined, false, 1, undefined, selected)).toBeNull()
    b.lastTickGameMs = CREW_TICK_MS
    captureBattleReport(state, b, { source: 'expedition', outcome: 'win', summary: '' })
    expect(team.growth).toBe(0)
    const before = structuredClone(state)
    stationSecurityResolve(state, ctx, group, 'ano-harbor-escort')
    expect(state).toEqual(before)
  })
  it('两艘守备舰按同一随机种子实战，启用技能后确有护友和自保，移除技能恢复原战况', () => {
    const { state, ids, bind } = world()
    const team = bind(1)
    team.activity = 'guard'
    bind(2).activity = 'guard'
    const fight = () => stationSecurityResolve(state, ctx, ids.slice(1), 'ano-abandoned-platform')
    const baseline = fight()
    expect(baseline.crewEvents).toBeUndefined()
    team.skills = ['layered-armor', 'crisis-cover']
    const before = structuredClone(state)
    const protectedRun = fight()
    expect(state).toEqual(before)
    expect(protectedRun.durationMs).toBeGreaterThan(baseline.durationMs)
    for (const [skillId, targetShipId] of [['layered-armor', ids[1]], ['crisis-cover', ids[2]]]) {
      const row = protectedRun.crewEvents?.find(e => e.skillId === skillId)
      expect(row).toMatchObject({ teamId: team.id, shipId: ids[1], targetShipId })
      expect(row!.amount).toBeGreaterThan(0)
      expect(row!.atMs).toBeLessThan(protectedRun.durationMs)
    }
    team.skills = []
    expect(fight()).toEqual(baseline)
  })
})

describe('实战技能的触发与边界', () => {
  it.each([false, true])('普通维修先补齐本舰再转一次余量，技能 %s', enabled => {
    const { state, bind, start } = world(4)
    if (enabled) bind(0, 'surplus-routing', 'surplus-routing')
    const battle = start()
    const spec = buildMyUnitSpecs(state, ctx, battle, state.shipId, card)[0]
    const primary = prepare(battle, 'player', 990, 0, 980)
    const other = prepare(battle, 'ally-1', 990, 0, 990)
    const third = prepare(battle, 'ally-2', 995)
    prepare(battle, 'ally-3', 0, 0, 0)
    const unit = { kitId: 'repairkit-civ', moduleId: 'repair', armorPerPulse: 90, hullPerPulse: 10, stopped: false }
    const ledger = { pulses: 0, kitsUsed: 0, kits: { 'repairkit-civ': 2 }, units: [unit] }
    pulseRepairsFor(state, ctx, battle, spec, ledger)
    expect(primary.hp).toEqual({ a: 1000, s: 0, h: 1000 })
    expect(other.hp.a + other.hp.h).toBe(enabled ? 2000 : 1980)
    expect(third.hp.a).toBe(995)
    expect(battle.units['ally-3'].hp.h).toBe(0)
    pulseRepairsFor(state, ctx, battle, spec, ledger)
    expect(ledger.kitsUsed).toBe(1)
    expect(ledger.kits[unit.kitId as 'repairkit-civ']).toBe(1)
    expect(third.hp.a).toBe(995)
    if (enabled) expect(battle.crew!.events[0]).toMatchObject({ amount: 20, count: 1 })
  })
  it('层间转换只算一次，缺组件和免费脉冲均不转修，维修机仅按已扣组件转修', () => {
    const { state, bind, start } = world()
    bind(0, 'surplus-routing')
    const b = start(), specs = buildMyUnitSpecs(state, ctx, b, state.shipId, card)
    const owner = prepare(b, 'player', 990, 0, 980)
    const ally = prepare(b, 'ally-1', 850)
    const third = prepare(b, 'ally-2', 950)
    const unit = { kitId: 'repairkit-civ', moduleId: 'repair', armorPerPulse: 90, hullPerPulse: 10, stopped: false }
    const ledger = { pulses: 0, kitsUsed: 0, kits: {}, units: [unit] }
    state.resupplyFromWarehouse = true
    state.warehouse.items[unit.kitId] = 0
    pulseRepairsFor(state, ctx, b, specs[0], ledger)
    expect(owner.hp.a).toBe(990)
    pulseRepairsFor(state, ctx, b, specs[0], ledger, undefined, { ...unit, free: true })
    expect(owner.hp.a).toBe(1000)
    expect(ally.hp.a).toBe(850)
    owner.hp.a -= 10
    owner.hp.h -= 20
    state.warehouse.items[unit.kitId] = 2
    pulseRepairsFor(state, ctx, b, specs[0], ledger)
    expect(ally.hp.a).toBe(885)
    pulseRepairDroneFor(state, b, specs, specs[0], { kitId: unit.kitId, armor: 155, hull: 0 })
    expect(ally.hp.a).toBe(1000)
    expect(third.hp.a).toBe(970)
    expect(state.warehouse.items[unit.kitId] ?? 0).toBe(0)
    expect(b.crew!.events.map(e => e.amount)).toEqual([35, 20])
  })
  it('分层防护只减装甲，原生无盾和破盾余伤均适用，盾与结构不减', () => {
    const { state, bind, start } = world()
    bind(0, 'layered-armor', 'layered-armor')
    const b = start()
    const me = prepare(b, 'player', 1000, 225)
    expect(hit(state, b, 'player', 100)).toBe(125)
    expect(b.crew!.events).toHaveLength(0)
    expect(hit(state, b, 'player', 200)).toBe(190)
    expect(me.hp).toEqual({ a: 910, h: 1000, s: 0 })
    expect(hit(state, b, 'player', 100)).toBe(90)
    me.hp.a = 0
    expect(hit(state, b, 'player', 100)).toBe(100)
    expect(b.crew!.events[0]).toMatchObject({ amount: 20, count: 2 })
    prepare(b, 'ally-1', 1000)
    expect(hit(state, b, 'ally-1', 100)).toBe(100)
  })
  it('危机掩护在40%启动，仅取一个存活来源，乘算减伤，跨波、读档和来源战沉不重置', () => {
    const { state, bind, start, ids } = world()
    bind(0, 'crisis-cover')
    bind(1, 'layered-armor')
    bind(2, 'crisis-cover')
    const b = start()
    prepare(b, 'ally-1', 490)
    expect(hit(state, b, 'ally-1', 100)).toBe(90)
    expect(b.crew?.cover).toEqual({ sourceTag: 'player', targetTag: 'ally-1', atMs: 0 })
    expect(hit(state, b, 'ally-1', 100)).toBe(72)
    prepare(b, 'player', 0, 0, 0)
    b.waveIdx = 1
    b.lastTickGameMs = 9999
    const restored = cleanBattle(JSON.parse(JSON.stringify(b)))!
    expect(restored.crew).toEqual(b.crew)
    expect(hit(state, restored, 'ally-1', 100)).toBe(72)
    restored.lastTickGameMs++
    expect(hit(state, restored, 'ally-1', 100)).toBe(90)
    const report = captureBattleReport(state, restored, { source: 'expedition', outcome: 'win', summary: '' })
    expect(report.crewEvents?.find(e => e.skillId === 'crisis-cover')).toMatchObject({
      count: 1, shipId: ids[0], targetShipId: ids[1], amount: 40, atMs: 0,
    })
    expect(cleanBattle({ ...b, crew: { ...b.crew, byTag: { player: { ...b.crew!.byTag.player, shipId: ids[1] } } } })!.crew).toBeUndefined()
  })
  it('危机掩护不能自救或由沉船发起，装甲超过40%不触发', () => {
    const { state, bind, start } = world()
    bind(0, 'crisis-cover')
    const b = start()
    prepare(b, 'player', 400)
    prepare(b, 'ally-1', 501)
    expect(hit(state, b, 'player', 100)).toBe(100)
    expect(hit(state, b, 'ally-1', 100)).toBe(100)
    prepare(b, 'player', 0, 0, 0)
    expect(hit(state, b, 'ally-1', 100)).toBe(100)
    expect(b.crew!.cover).toBeUndefined()
  })
  it('强干扰时只减本舰净压制，零干扰不加射程，预览和重复重建不重记', () => {
    const { state, ids, bind } = world()
    bind(1, 'solution-calibration', 'solution-calibration')
    const local = { ...ctx }
    for (const foe of [1000, 0]) {
      setRangeEwSimulationTotals(local, { me: 100, foe })
      const b = startFleetBattleFor(state, local, ids, card)!
      const raw = createPlayerSpec(state, local, ids[0])!.weapons[0].maxRangeM
      const cut = b.rangeEw!.meCut
      const specs = buildMyUnitSpecs(state, local, b, state.shipId, card)
      expect(specs[0].weapons[0].maxRangeM).toBe(Math.round(raw * (1 - cut)))
      expect(specs[1].weapons[0].maxRangeM).toBe(Math.round(raw * (1 - cut * .8)))
      expect(specs[2].weapons[0].maxRangeM).toBe(specs[0].weapons[0].maxRangeM)
      expect(b.crew!.events.length).toBe(foe ? 1 : 0)
      if (foe) expect(b.crew!.events[0].amount).toBeCloseTo(cut * .2)
    }
  })
  it('无人机首发从有效开火计时，未出击、击落和射程外不启动，换靶复活后不重复叠加', () => {
    const { state, bind, start } = world()
    bind(1, 'stable-guidance', 'stable-guidance')
    const b = start(), unit = buildMyUnitSpecs(state, ctx, b, state.shipId, card)[1]
    const foes = createFoeSpecs(ctx.anomalies.get(card)!, ctx.balance.battle)
    const foe = foes[0]
    foe.resists = {}
    b.units[foe.tag].hp = { s: 0, a: 0, h: 10000 }
    unit.weapons = [{ ...unit.weapons[0], kind: 'fixed', src: 'drone', shotDmg: 100, maxRangeM: 5000, minRangeM: 0 }]
    const pool = { alive: true, s: 5, a: 0, h: 5, evasion: 0, launched: false }
    b.dronePools = { 'ally-1:0': pool }
    b.droneLaunchBy = { 'ally-1': { q: ['ally-1:0'], nextAtMs: 20000, gapMs: 500 } }
    const fire = (time: number) => {
      b.lastTickGameMs = time
      b.units[unit.tag].weapons = [0]
      const before = b.stats.meDmg
      firePlayerPhase(state, b, [unit], [foe], unit, { ...ctx.balance.battle, hitMin: 1, hitMax: 1 }, 0,
        null, { me: false, foe: false }, u => u, false)
      return b.stats.meDmg - before
    }
    b.distanceM = 100
    expect(fire(19000)).toBe(0)
    b.distanceM = 6000
    expect(fire(21000)).toBe(0)
    expect(b.crew!.byTag[unit.tag].firstDroneMs).toBeUndefined()
    b.distanceM = 100
    expect(fire(22000)).toBe(100)
    expect(fire(36999)).toBe(100)
    expect(fire(37000)).toBe(105)
    pool.alive = false
    expect(fire(40000)).toBe(0)
    pool.alive = true
    const old = foe.tag
    foe.tag = 'new-foe'
    b.units[foe.tag] = { ...b.units[old], tag: foe.tag }
    expect(fire(45000)).toBe(105)
    expect(cleanBattle(structuredClone(b))!.crew!.byTag[unit.tag].firstDroneMs).toBe(22000)
    expect(b.crew!.events[0]).toMatchObject({ amount: 10, atMs: 37000, count: 2 })
  })
  it('经历保留各技能初次触发和近期记录，丢弃非技能与无效金额', () => {
    const { g, bind } = world()
    const team = bind(0, 'layered-armor')
    const event = { skillId: 'layered-armor' as const, teamId: team.id, shipId: team.shipId!, targetShipId: team.shipId!, amount: 5, count: 1, atMs: 0 }
    expect(cleanCrewBattleEvents([event, { ...event, skillId: 'unknown' }, { ...event, amount: Infinity }])).toEqual([event])
    for (let atMs = 0; atMs < 40; atMs++) recordCrewBattleEvents(g.crew, [{ ...event, atMs }])
    expect(team.battleEvents?.length).toBe(13)
    expect(team.battleEvents?.[0].atMs).toBe(0)
    expect(team.battleEvents?.at(-1)?.atMs).toBe(39)
  })
})
