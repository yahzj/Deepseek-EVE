import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState, type GameState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { CREW_QUALIFICATION_MS, stationCrewCommand, type StationCrewHost } from '../src/playerStation/crew'
import { crewTalentOptions } from '../src/playerStation/crewTraining'
import { stationCrewShip } from '../src/playerStation/gameShips'
import { makeCombatSortie } from '../src/combat/command/roster'
import { battleDeviceCyclesOf } from '../src/combat/battleDeviceView'
import { beginBattleAtMutable } from '../src/expedition/launch'
import { advanceBattleFor } from '../src/combat/advance'
import type { BattleCrew, CrewBattleProfile } from '../src/playerStation/crewBattle'
import { applyCrewSpec } from '../src/combat/crewEffects'
import { crewRepairIntervalMs, crewSpeedMulOf, crewTalentFactors } from '../src/combat/crewTalent'
import { createPlayerSpec } from '../src/combat/player/create'
import { buildMyUnitSpecs } from '../src/combat/fleetSpecs'
import { createBattleState } from '../src/combat/foes/state'
import { buildDronePoolsFor } from '../src/combat/combatDrones'
import { initDroneLaunch } from '../src/combat/droneLaunch'
import { meBurstReloadOf } from '../src/combat/blink'
import { stepBattle } from '../src/combat/step'
import { preloadRepairFor, pulseRepairDroneFor, pulseRepairsFor } from '../src/combat/combatRepair'
import { cleanBattle } from '../src/combat/save/clean'

const ctx = buildSimContext()
const bal = ctx.balance.battle
type Talent = NonNullable<CrewBattleProfile['talent']>

function crew(shipId: string, attribute?: Talent['attribute'], path: Talent['path'] = 'specialist'): BattleCrew {
  return { source: 'station', events: [], byTag: { player: {
    teamId: 'crew-1', shipId, effects: {}, damagePct: 0, defensePct: 0,
    ...(attribute ? { talent: { attribute, path, quality: 3, growth: 72 } } : {}),
  } } }
}

function ship(high: string[] = [], mid: string[] = [], drones = false) {
  const state = createInitialState({ nowWallMs: 0, seed: 17 })
  const id = state.shipId = addShipToFleet(state, 'sh-nautilus')
  state.fleet[id].fitted = { high, mid, low: [] }
  state.fleet[id].droneLoad = drones ? { 'drone-scout': 1, 'drone-repair-mil': 1 } : {}
  const spec = createPlayerSpec(state, ctx, id)!
  const battle = createBattleState(spec, [], 0, 1000)
  const rebuild = () => buildMyUnitSpecs(state, ctx, battle, id, null)[0]!
  return { state, id, spec, battle, rebuild }
}

function repairSortie(fleet: boolean) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  const ids = Array.from({ length: fleet ? 2 : 1 }, () => addShipToFleet(state, 'sh-nautilus'))
  state.shipId = ids[0]
  state.importantTasks['first-bounty'] = { done: true }
  const g = state.playerStation = createPlayerStationGame()
  g.active = g.discovered = g.station.built = true
  g.history.crewGrowthPeak = 72
  const residents = g.population.people.slice(0, ids.length * 3).map((person, index) => {
    person.status = 'resident'
    person.receiveMs = 120000
    return index
  })
  const host: StationCrewHost = {
    residents: () => residents, personAvailable: () => true, ready: () => true, trainingReady: () => true,
    ship: id => stationCrewShip(state, ctx, id), claimShip: () => true, releaseShip: () => {}, teamAvailable: () => true,
  }
  for (const id of ids) {
    const attribute = id === ids.at(-1) ? 'engineering' : 'fireControl'
    const hull = state.fleet[id]
    hull.fitted = { high: [], mid: ['mod-hullrep-1'], low: [] }
    if (attribute === 'engineering') {
      hull.armorPct = .2
      hull.droneLoad = { 'drone-repair-mil': 1 }
    }
    const candidate = () => crewTalentOptions(`crew-${g.crew.sequence + 1}`)
      .find(t => t.attribute === attribute && t.path === 'specialist' && t.quality === 3)
    while (!candidate() && g.crew.sequence < 10000) g.crew.sequence++
    const talent = candidate()
    expect(talent).toBeDefined()
    expect(stationCrewCommand(g.crew, host, { kind: 'create', tier: 3, shipId: id }).ok).toBe(true)
    const team = g.crew.teams.at(-1)!
    Object.assign(team, { activity: 'idle', qualificationMs: CREW_QUALIFICATION_MS, talent, growth: 72, earnedPoints: 18 })
    team.attributes[attribute] = 72
  }
  state.warehouse.items['repairkit-mil'] = 10
  state.gameMs = 1230
  state.expedition.active = true
  state.expedition.anomalyId = 'ano-shard-bandits'
  state.expedition.sortie = makeCombatSortie(ids, state.shipId)
  expect(beginBattleAtMutable(state, ctx, state.expedition.anomalyId, state.shipId, state.gameMs, 1000)).toBe(true)
  return state
}

describe('团队天赋只结算本舰的主职责', () => {
  it('各档潜力和普通成长的持续增幅一致，兼修保留节奏', () => {
    expect(crewTalentFactors(undefined)).toEqual({ amount: 1, period: 1 })
    for (const attribute of ['fireControl', 'engineering', 'command', 'piloting'] as const)
      for (const path of ['specialist', 'versatile'] as const)
        for (const quality of [0, 1, 2, 3] as const) for (let growth = 0; growth <= 72; growth++) {
          const { amount, period } = crewTalentFactors({ attribute, path, quality, growth })
          expect(amount / period).toBeCloseTo(1 + [0, .1, .2, .25][quality] * growth / 72, 12)
          if (path === 'versatile') expect(period).toBe(1)
        }
  })

  it('无团队、无天赋、错船和缺少相应装备均保留原规格，常驻增伤另算', () => {
    const { id, spec } = ship()
    const base = structuredClone(spec)
    for (const profile of [undefined, crew(id), crew('other', 'fireControl'), crew(id, 'command'), crew(id, 'engineering')]) {
      applyCrewSpec(profile, spec, id)
      expect(spec).toEqual(base)
    }
    for (const [path, damage, reload] of [['versatile', 1437.5, 5000], ['specialist', 1552.5, 5400]] as const) {
      const c = crew(id, 'fireControl', path)
      c.byTag.player.damagePct = .15
      Object.assign(spec.weapons[0], { shotDmg: 1000, reloadMs: 5000 })
      applyCrewSpec(c, spec, id)
      expect(spec.weapons[0]).toMatchObject({ src: 'base', shotDmg: damage, reloadMs: reload })
    }
  })

  it('炮台、导弹和激光只乘一次，在线反复重建不叠加，未命中照扣弹与装填', () => {
    const { state, id, battle, rebuild } = ship(['mod-turret-kin-1', 'mod-missile-1', 'mod-laser-1'])
    const before = rebuild()
    battle.crew = crew(id, 'fireControl')
    const spec = rebuild()
    expect(rebuild()).toEqual(spec)
    expect(spec.weapons.map(w => w.src)).toEqual(['turret', 'missile', 'laser'])
    const damage = (w: typeof spec.weapons[number]) => w.shotDmg ?? Object.values(w.shotsByType!)[0]
    spec.weapons.forEach((w, i) => {
      expect(damage(w)).toBeCloseTo(damage(before.weapons[i]) * 1.35)
      expect(w.reloadMs).toBe(Math.round(before.weapons[i].reloadMs * 1.08))
    })
    spec.weapons = spec.weapons.slice(0, 1)
    const foe = { ...spec, side: 'foe' as const, tag: 'foe-0' }
    const b = createBattleState(spec, [foe], 0, 1000)
    b.units[foe.tag].weapons[0] = 5000
    b.units.player.weapons[0] = 0
    b.ammo.kin = 1
    b.distanceM = 1000
    stepBattle(state, b, [spec], [foe], 1000, 1000, bal, 10, { meMul: 0, foeMul: 1 })
    expect(b.stats).toMatchObject({ meShots: 1, meHits: 0 })
    expect(b.ammo.kin).toBe(0)
    expect(b.units.player.weapons[0]).toBe(spec.weapons[0].reloadMs)
  })

  it('三连射按整轮延长，叠速同步改变步长和下限，无法延长时退到兼修', () => {
    const { id, battle, rebuild } = ship(['mod-lair-beam-r', 'mod-lair-laser-r'])
    const base = rebuild()
    battle.crew = crew(id, 'fireControl')
    const spec = rebuild()
    const reload = (i: number) => meBurstReloadOf(spec, 'player', i, battle, 10, spec.weapons[i].reloadMs)
    expect([reload(0), reload(0)]).toEqual([90, 90])
    expect(reload(0) + 200).toBe(Math.round((base.weapons[0].reloadMs + 200) * 1.08))
    const drive = base.weapons[1].overlayDrive!
    expect(reload(1)).toBeCloseTo((base.weapons[1].reloadMs - drive.stepMs) * 1.08, 0)
    for (let i = 0; i < 30; i++) reload(1)
    expect(reload(1)).toBe(Math.round(drive.floorMs * 1.08))
    const w = base.weapons[1]
    const reloadMs = w.reloadMs
    w.overlayDrive = { stepMs: 1, floorMs: 1 }
    w.shotDmg = 100
    applyCrewSpec(battle.crew, base, id)
    expect(w.shotDmg).toBe(125)
    expect(w.reloadMs).toBe(reloadMs)
  })

  it('指挥只改出舱后战斗机的单击和周期，工程只改维修机周期，机库与补机不变', () => {
    const { state, id, spec, battle, rebuild } = ship([], [], true)
    const i = spec.weapons.findIndex(w => w.src === 'drone' && !w.repairDrone)
    const j = spec.weapons.findIndex(w => w.repairDrone)
    expect(i).toBeGreaterThan(0)
    expect(j).toBeGreaterThan(0)
    battle.crew = crew(id, 'command')
    const initial = structuredClone(spec)
    applyCrewSpec(battle.crew, initial, id, true)
    expect(initial.weapons[i].reloadMs).toBe(spec.weapons[i].reloadMs)
    const active = rebuild()
    expect(active.weapons[i].shotDmg).toBeCloseTo(spec.weapons[i].shotDmg! * .95)
    expect(active.weapons[i].reloadMs).toBe(Math.round(spec.weapons[i].reloadMs * .76))
    expect(active.weapons[j]).toEqual(spec.weapons[j])
    expect(active.droneLaunchGapMs).toBe(spec.droneLaunchGapMs)
    expect(active.droneReviveGapMs).toBe(spec.droneReviveGapMs)
    const foe = { ...spec, tag: 'foe-0', side: 'foe' as const, weapons: [spec.weapons[0]] }
    const launch = createBattleState(initial, [foe], 0, 1000)
    launch.crew = battle.crew
    launch.distanceM = 1000
    launch.dronePools = {}
    buildDronePoolsFor(ctx, initial, launch.dronePools, 1, 1)
    initDroneLaunch(launch, [initial])
    launch.units[foe.tag].weapons[0] = 5000
    launch.units.player.weapons[i] = 10
    stepBattle(state, launch, [active], [foe], 1000, 1000, bal, 10)
    expect(launch.stats.meShots).toBe(0)
    launch.lastTickGameMs += 10
    stepBattle(state, launch, [active], [foe], 1000, 1000, bal, 10)
    expect(launch.stats.meShots).toBe(1)
    expect(launch.units.player.weapons[i]).toBe(active.weapons[i].reloadMs)
    battle.crew = crew(id, 'engineering')
    expect(rebuild().weapons[i]).toEqual(spec.weapons[i])
    expect(rebuild().weapons[j].reloadMs).toBe(Math.round(spec.weapons[j].reloadMs * 1.08))
    battle.crew = crew(id, 'fireControl')
    expect(rebuild().weapons.slice(1)).toEqual(spec.weapons.slice(1))
  })

  it('工程脉冲按原始账本计量，读回后不重复增益或多扣组件', () => {
    const { state, id, spec, battle } = ship([], ['mod-hullrep-1'])
    battle.crew = crew(id, 'engineering')
    const ledger = preloadRepairFor(state, ctx, id, bal.maxBattleMs)!
    Object.assign(ledger.units[0], { armorPerPulse: 400, hullPerPulse: 0 })
    ledger.kits = { 'repairkit-mil': 2 }
    ledger.nextPulseAtMs = crewRepairIntervalMs(battle, 'player', 5000)
    expect(ledger.nextPulseAtMs).toBe(5400)
    const rt = battle.units.player
    rt.hpMax!.a = 2000
    rt.hp.a = 0
    pulseRepairsFor(state, ctx, battle, spec, ledger)
    expect(rt.hp.a).toBe(540)
    battle.distanceM = 1000
    battle.repair = ledger
    const back = cleanBattle(JSON.parse(JSON.stringify(battle)))!
    expect(back.crew?.byTag.player.talent).toEqual(battle.crew.byTag.player.talent)
    expect(back.repair!.nextPulseAtMs).toBe(10800)
    pulseRepairsFor(state, ctx, back, spec, back.repair!)
    expect(back.units.player.hp.a).toBe(1080)
    expect(back.repair).toMatchObject({ nextPulseAtMs: 16200, kitsUsed: 2, units: [{ armorPerPulse: 400 }] })
    expect(crewRepairIntervalMs(battle, 'ally-1', 5000)).toBe(5000)
  })

  it.each([false, true])('远征实调度，编队=%s，工程首跳与续跳跨读档保持单次倍率', fleet => {
    const live = repairSortie(fleet)
    const tag = fleet ? 'ally-1' : 'player'
    const start = live.expedition.battle!
    const at = start.startedAtGameMs
    const armor = start.units[tag].hp.a
    expect(start.crew!.byTag[tag].talent).toMatchObject({ attribute: 'engineering', growth: 72 })
    expect(start.units[tag].weapons).toEqual([3500, 21600])
    if (fleet) expect(start.units.player.weapons).toEqual([3780])
    const check = (s: GameState, elapsed: number) => {
      const b = s.expedition.battle!
      s.gameMs = at + elapsed
      advanceBattleFor(s, ctx, b, s.shipId, s.expedition.anomalyId)
      expect(b.lastTickGameMs).toBe(s.gameMs)
      const ledger = fleet ? b.repairBy![tag] : b.repair!
      const pulses = Math.floor(elapsed / 5400)
      const nextPulseAtMs = at + (pulses + 1) * 5400
      expect(ledger).toMatchObject({ pulses, kitsUsed: pulses, nextPulseAtMs,
        units: [{ nextPulseAtMs, armorPerPulse: 10, hullPerPulse: 10 }] })
      expect(b.units[tag].hp.a).toBe(armor + pulses * 28)
      expect(s.warehouse.items['repairkit-mil']).toBe(10 - pulses)
      if (fleet) expect(b.repairBy!.player.units[0].nextPulseAtMs).toBe(at + (Math.floor(elapsed / 5000) + 1) * 5000)
      const specs = buildMyUnitSpecs(s, ctx, b, s.shipId, s.expedition.anomalyId)
      const cycles = battleDeviceCyclesOf(s, ctx, b, specs.map(spec => ({ spec, shipId: spec.shipId ?? s.shipId, name: spec.tag })),
        () => ({ boosting: false, remainMs: 0, cycleMs: 0, posMs: 0 }))
      expect(cycles.find(c => c.id === tag + ':repair:0')?.cycleMs).toBe(5400)
      expect(specs.at(-1)!.weapons.map(w => w.reloadMs)).toEqual([3500, 21600])
      if (fleet) expect(specs[0].weapons[0].reloadMs).toBe(3780)
      expect(b.units[tag].weapons[1]).toBe(elapsed <= 21600 ? 21600 - elapsed : 21600)
      return { crew: b.crew, shots: b.stats.meShots, weapons: specs.map(u => b.units[u.tag].weapons),
        kits: ledger.kitsUsedByType, free: !!ledger.units[0].free, stopped: ledger.units[0].stopped }
    }
    check(live, 0)
    check(live, 3510)
    expect(start.units[tag].weapons[0]).toBe(3500)
    if (fleet) {
      check(live, 3790)
      expect(start.units.player.weapons[0]).toBe(3780)
    }
    check(live, 5390)
    const reload = (s: GameState) => loadSaveFile(serializeSaveFile(s, 0)).state
    let resumed = reload(live)
    for (const elapsed of [5400, 7800, 10790, 10800, 16190, 16200, 21590, 21600, 21610]) {
      expect(check(resumed, elapsed)).toEqual(check(live, elapsed))
      if (elapsed === 7800 || elapsed === 21600) resumed = reload(resumed)
    }
  })

  it('维修机只算施放方工程，余量按原比例交给第二目标', () => {
    const { state, id, spec } = ship()
    const a = { ...spec, tag: 'ally-1', shipId: 'a', repairCapacityMul: { a: 1, h: 1 } }
    const b = { ...a, tag: 'ally-2', shipId: 'b' }
    const battle = createBattleState(spec, [], 0, 1000, [a, b])
    const fleet = [spec, a, b]
    battle.myFleet = fleet.map(u => ({ tag: u.tag, shipId: u.shipId! }))
    battle.crew = crew(id, 'engineering')
    battle.crew.byTag.player.effects['surplus-routing'] = .5
    battle.crew.byTag[a.tag] = { ...crew('a', 'engineering').byTag.player, teamId: 'crew-2' }
    state.warehouse.items['repairkit-mil'] = 2
    const repair = { armor: 400, hull: 0, kitId: 'repairkit-mil' }
    const target = battle.units[a.tag], other = battle.units[b.tag]
    target.hpMax!.a = other.hpMax!.a = 2000
    target.hp.a = 0
    other.hp.a = 1800
    pulseRepairDroneFor(state, battle, fleet, spec, repair)
    expect(target.hp.a).toBe(540)
    target.hp.a = 1700
    pulseRepairDroneFor(state, battle, fleet, spec, repair)
    expect(target.hp.a).toBe(2000)
    expect(other.hp.a).toBe(1920)
    expect(battle.repairDroneBy!.player.kitsUsed).toBe(2)
  })

  it('操舰专精按实际推进与恢复段移动，编队仅平均存活舰，禁推时改用稳定增益', () => {
    const { state, id, spec } = ship()
    Object.assign(spec, { speedMps: 400, agility: .5, thrusterBoost: .5, thrusterBoostMs: 5000, thrusterCooldownMs: 5000 })
    spec.weapons[0].maxRangeM = 20000
    const ally = { ...spec, tag: 'ally-1', shipId: 'ally', thrusterBoost: 0 }
    const foe = { ...spec, tag: 'foe-0', side: 'foe' as const }
    const battle = createBattleState(spec, [foe], 0, 1000, [ally])
    battle.crew = crew(id, 'piloting')
    battle.distanceM = 11000
    battle.units[foe.tag].weapons[0] = 30000
    const movement = { ...bal, speedFactor: 1 }
    const advance = (ms: number) => {
      for (let i = 0; i < ms; i += 10) {
        stepBattle(state, battle, [spec, ally], [foe], battle.distanceM, 20000, movement, 10)
        battle.lastTickGameMs += 10
      }
    }
    advance(10)
    expect(battle.meSpeedMps).toBe(635)
    battle.units[ally.tag].hp = { s: 0, a: 0, h: 0 }
    battle.distanceM = 11000
    battle.startedAtGameMs = battle.lastTickGameMs
    advance(5000)
    expect(battle.meSpeedMps).toBe(870)
    expect(battle.distanceM).toBeCloseTo(6650)
    advance(5000)
    expect(battle.meSpeedMps).toBe(380)
    expect(battle.distanceM).toBeCloseTo(4750)
    expect(crewSpeedMulOf({ ...spec, thrusterBoost: 0 }, battle, bal)).toBe(1.25)
    expect(crewSpeedMulOf({ ...spec, thrusterCooldownMs: 0 }, battle, bal)).toBe(1.875)
    battle.crew = crew(id, 'piloting', 'versatile')
    expect(crewSpeedMulOf(spec, battle, bal)).toBe(1.875)
    battle.crew = undefined
    expect(crewSpeedMulOf(spec, battle, bal)).toBe(1.5)
  })
})
