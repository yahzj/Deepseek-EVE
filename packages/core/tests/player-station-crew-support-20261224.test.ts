import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState, type BattleRepairLedger, type BattleRepairUnit } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { startFleetBattleFor } from '../src/combat/startFleet'
import { buildMyUnitSpecs } from '../src/combat/fleetSpecs'
import { cleanBattle } from '../src/combat/save/clean'
import { pulseRepairDroneFor, pulseRepairsFor, pulseShieldFieldFor } from '../src/combat/combatRepair'
import { compareSupportTie, holdLastKit } from '../src/combat/crewSupport'
import type { CrewBattleProfile } from '../src/playerStation/crewBattle'

const ctx = buildSimContext(), kit = 'repairkit-mil'
const drone = { armor: 60, hull: 40, kitId: kit }

function world(actions: string[] = [], habits: string[] = []) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  const ids = Array.from({ length: 4 }, () => addShipToFleet(state, 'sh-falconet'))
  state.shipId = ids[0]
  state.resupplyFromWarehouse = true
  state.warehouse.items[kit] = 3
  const battle = startFleetBattleFor(state, ctx, ids, 'ano-training')!
  const specs = buildMyUnitSpecs(state, ctx, battle, ids[0], 'ano-training')
  const byTag = new Map(specs.map(spec => [spec.tag, spec]))
  const profile: CrewBattleProfile = { shipId: ids[0], teamId: 'crew-1', damagePct: 0, defensePct: 0, effects: {}, actions, habits }
  battle.crew = { source: 'player', byTag: { player: profile }, events: [] }
  const units = specs.map(spec => {
    const rt = battle.units[spec.tag]
    rt.hpMax = { a: 1000, h: 1000, s: 1000 }
    rt.hp = { ...rt.hpMax }
    spec.repairCapacityMul = { a: 1, h: 1 }
    return rt
  })
  const hp = units.map(rt => rt.hp)
  const paid: BattleRepairUnit = { moduleId: 'mod-hullrep-1', kitId: kit, armorPerPulse: 80, hullPerPulse: 20, stopped: false }
  const ledger: BattleRepairLedger = { units: [paid], pulses: 0, kitsUsed: 0, kits: {} }
  function repair(only?: BattleRepairUnit) {
    pulseRepairsFor(state, ctx, battle, specs[0], ledger, byTag, only)
  }
  function fly() { pulseRepairDroneFor(state, battle, specs, specs[0], drone, { index: 0 }) }
  function shield() { pulseShieldFieldFor(battle, specs, { pct: .1 }, specs[0]) }
  function reports() {
    return battle.crew!.events.map(e => [e.skillId, ids.indexOf(e.targetShipId), e.count])
  }
  return { state, battle, specs, profile, units, hp, paid, ledger, repair, fly, shield, reports }
}

describe('舰员损管和后勤的预算', () => {
  it.each([false, true])('舱段值守只让同刻能补齐的免费装置接手，逐件调度 %s', single => {
    const w = world(['bulkhead-watch'])
    w.hp[0].a = 990
    w.paid.nextPulseAtMs = 5000
    const free = { ...w.paid, free: true, armorPerPulse: 10, hullPerPulse: 0 }
    w.ledger.units.push(free)
    if (single) {
      w.repair(w.paid)
      expect(w.hp[0].a).toBe(990)
      w.repair(free)
    } else w.repair()
    expect([w.hp[0].a, w.ledger.kitsUsed, w.state.warehouse.items[kit]]).toEqual([1000, 0, 3])
    free.nextPulseAtMs = 5001
    w.hp[0].a = 990
    w.repair(w.paid)
    expect([w.hp[0].a, w.ledger.kitsUsed]).toEqual([1000, 1])
    free.nextPulseAtMs = 5000
    w.hp[0].a = 989
    w.repair(w.paid)
    expect([w.hp[0].a, w.ledger.kitsUsed]).toEqual([1000, 2])
    expect(w.reports()).toEqual([['bulkhead-watch', 0, 1]])
  })

  it.each([false, true])('损管分流先补结构，工程专精倍率只用一次，免费 %s', free => {
    const w = world(['damage-routing'])
    w.profile.talent = { attribute: 'engineering', path: 'specialist', quality: 3, growth: 72 }
    w.paid.free = free
    Object.assign(w.hp[0], { a: 0, h: 880 })
    w.repair()
    expect([w.hp[0].a, w.hp[0].h, w.ledger.kitsUsed]).toEqual([15, 1000, free ? 0 : 1])
    w.profile.actions = []
    Object.assign(w.hp[0], { a: 0, h: 880 })
    w.repair()
    expect([w.hp[0].a, w.hp[0].h]).toEqual([108, 907])
    expect(w.reports()).toEqual([['damage-routing', 0, 1]])
  })

  it.each(['warehouse', 'cargo', 'preload'])('补给核对只让出最后一件一次，来源 %s', source => {
    const w = world(['supply-check'])
    w.hp[0].a = 950
    w.state.resupplyFromWarehouse = source !== 'cargo'
    const items = source === 'preload' ? w.ledger.kits : source === 'cargo'
      ? w.state.fleet[w.state.shipId].cargo : w.state.warehouse.items
    items[kit] = 1
    w.repair()
    expect([items[kit], w.hp[0].a, w.ledger.kitsUsed, w.paid.stopped]).toEqual([1, 950, 0, false])
    w.repair()
    expect([items[kit] ?? 0, w.hp[0].a, w.ledger.kitsUsed]).toEqual([0, 1000, 1])
    expect(w.reports()).toEqual([['supply-check', 0, 1]])
    if (source !== 'warehouse') expect(w.state.warehouse.items[kit]).toBe(3)
  })

  it('补给核对跨读档不重复延后，无技能或非法标记均清除', () => {
    const w = world(['supply-check'])
    w.state.warehouse.items[kit] = 1
    w.hp[0].a = 999
    w.repair()
    const saved = structuredClone(w.battle)
    const loaded = cleanBattle(saved)!
    expect(loaded.crew?.byTag.player.supplyHeld).toBe(true)
    pulseRepairsFor(w.state, ctx, loaded, w.specs[0], w.ledger)
    expect([loaded.units.player.hp.a, w.ledger.kitsUsed]).toEqual([1000, 1])
    expect(loaded.crew?.events).toMatchObject([{ skillId: 'supply-check', count: 1 }])
    expect(cleanBattle({ ...saved, crew: { ...saved.crew, byTag: { player: { ...w.profile, supplyHeld: 1 } } } })
      ?.crew?.byTag.player.supplyHeld).toBeUndefined()
    saved.crew!.byTag.player.actions = []
    expect(cleanBattle(saved)?.crew?.byTag.player.supplyHeld).toBeUndefined()
  })

  it('维修机与装置不锁共享库存，结构受损立即可用，耗尽不补发', () => {
    const w = world(['supply-check'])
    w.state.warehouse.items[kit] = 1
    w.hp[1].a = 980
    w.fly()
    expect(w.battle.repairDroneBy).toBeUndefined()
    expect(w.reports()).toEqual([['supply-check', 0, 1]])
    w.hp[0].h = 999
    w.repair()
    w.fly()
    expect([w.hp[0].h, w.hp[1].a, w.ledger.kitsUsed, w.state.warehouse.items[kit] ?? 0]).toEqual([1000, 980, 1, 0])
    const urgent = world(['supply-check'])
    urgent.state.warehouse.items[kit] = 1
    urgent.hp[1].h = 999
    urgent.fly()
    expect(urgent.battle.repairDroneBy?.player.kitsUsed).toBe(1)
    expect(urgent.reports()).toEqual([])
  })

  it('余量可救急时不保留组件，主修和转移合计不超过实付预算', () => {
    const w = world(['supply-check', 'bulkhead-watch', 'damage-routing'])
    w.profile.effects['surplus-routing'] = .5
    w.ledger.units.push({ ...w.paid, free: true })
    w.state.warehouse.items[kit] = 1
    w.hp[0].a = 990
    w.hp[1].a = 100
    w.repair()
    expect([w.hp[0].a, w.hp[1].a, w.ledger.kitsUsed]).toEqual([1000, 145, 1])
    expect(w.battle.crew?.events).toMatchObject([{ amount: 45, count: 1 }])
  })

  it('值班接力在主目标跨层用完预算才转移，维修记录与实际一致', () => {
    const w = world(['watch-relay'])
    w.profile.effects['surplus-routing'] = .5
    w.hp[1].h = 920
    w.hp[2].a = 975
    w.fly()
    expect([w.hp[1].h, w.hp[2].a, w.state.warehouse.items[kit]]).toEqual([1000, 985, 2])
    expect(w.battle.fx.at(-1)?.repair).toMatchObject({ armor: 0, hull: 80 })
    expect(w.battle.repairDroneBy?.player.kitsUsedByType[kit]).toBe(1)
    expect(w.battle.crew?.events).toMatchObject([{ skillId: 'watch-relay', count: 1 },
      { skillId: 'surplus-routing', amount: 10, count: 1 }])
    w.hp[1].a = 800
    w.fly()
    expect(w.hp[1].a).toBe(900)
    expect(w.reports()).toEqual([['watch-relay', 1, 2], ['surplus-routing', 2, 1]])
  })

  it('泵组轮换只转移第二目标实际溢出，不创造空席预算', () => {
    const w = world(['pump-relay'])
    w.hp[1].s = 0
    w.hp[2].s = 980
    w.hp[3].s = 990
    w.shield()
    expect(w.hp.map(h => h.s)).toEqual([900, 180, 1000, 990])
    w.hp[3].s = 1000
    w.shield()
    expect(w.hp.map(h => h.s)).toEqual([800, 280, 1000, 1000])
    expect(w.reports()).toEqual([['pump-relay', 1, 1]])
  })

  it('隔舱断火低盾不做普通支援，仍援救告急舰且不得透支', () => {
    const w = world(['firebreak', 'pump-relay'], ['tail-guard'])
    w.hp[0].s = 200
    w.hp[1].s = w.hp[2].s = w.hp[3].s = 0
    w.shield()
    expect(w.hp.map(h => h.s)).toEqual([200, 0, 0, 0])
    expect(w.reports()).toEqual([['firebreak', 0, 1]])
    w.hp[1].a = 400
    w.shield()
    expect(w.hp.map(h => h.s)).toEqual([100, 100, 0, 0])
    w.hp[0].s = 99
    w.shield()
    expect(w.hp.map(h => h.s)).toEqual([99, 100, 0, 0])
    expect(w.reports()).toEqual([['firebreak', 0, 2]])
  })
})

describe('援护只改变同伤势取舍', () => {
  for (const habit of ['protect-new', 'tail-guard', 'second-voice']) {
    it.each(['drone', 'surplus', 'shield'])('%s 的 ' + habit + ' 不改真实队序', channel => {
      const w = world([], [habit])
      const before = structuredClone(w.battle.myFleet)
      for (let i = 1; i <= 3; i++) Object.assign(w.hp[i], { a: 500, s: 0 })
      if (habit === 'protect-new') {
        w.units[3].hpMax = { a: 500, h: 500, s: 1000 }
        Object.assign(w.hp[3], { a: 250, h: 500 })
      }
      if (habit === 'second-voice') {
        w.specs[3].weapons = [{ ...w.specs[3].weapons[0], src: 'drone', repairDrone: drone }]
        w.battle.dronePools = { 'ally-3:0': { alive: true, s: 0, a: 0, h: 1, evasion: 0 } }
      }
      const armor = w.hp[3].a
      if (channel === 'shield') {
        w.shield()
        expect(w.hp[3].s).toBe(100)
        expect(w.hp[1].s + w.hp[2].s).toBe(100)
      } else {
        if (channel === 'drone') w.fly()
        else {
          w.hp[0].a = 980
          w.profile.effects['surplus-routing'] = .5
          w.repair()
        }
        expect(w.hp[3].a - armor).toBe(channel === 'drone' ? 60 : 40)
        expect([w.hp[1].a, w.hp[2].a]).toEqual([500, 500])
      }
      expect(w.battle.myFleet).toEqual(before)
      expect(w.reports()).toEqual(channel === 'surplus'
        ? [['surplus-routing', 3, 1], [habit, 3, 1]] : [[habit, 3, 1]])
    })
  }

  it('抢救优先于队尾偏好，阵亡者不参与，未入队保持原序', () => {
    const w = world([], ['tail-guard'])
    w.hp[1].a = 100
    w.hp[2].a = w.hp[3].a = 500
    w.fly()
    expect(w.hp[1].a).toBe(160)
    expect(w.reports()).toEqual([])
    w.hp[1].a = 500
    Object.assign(w.hp[3], { s: 0, a: 0, h: 0 })
    w.fly()
    expect(w.hp[2].a).toBe(560)
    delete w.battle.crew
    w.hp[2].a = 500
    w.fly()
    expect(w.hp.map(h => h.a)).toEqual([1000, 560, 500, 0])
  })

  it('同盾量先抢救结构受损或低甲者，再考虑援护习惯', () => {
    const w = world([], ['tail-guard'])
    w.hp[1].s = w.hp[2].s = w.hp[3].s = 0
    w.hp[1].h = 950
    w.hp[2].a = 350
    w.shield()
    expect(w.hp.map(h => h.s)).toEqual([900, 100, 100, 0])
    expect(w.reports()).toEqual([])
  })

  it('击落的维修机不授予后勤优先权', () => {
    const w = world([], ['second-voice'])
    w.hp[1].a = w.hp[2].a = 500
    w.specs[2].weapons = [{ ...w.specs[2].weapons[0], src: 'drone', repairDrone: drone }]
    w.battle.dronePools = { 'ally-2:0': { alive: false, s: 0, a: 0, h: 0, evasion: 0 } }
    w.fly()
    expect([w.hp[1].a, w.hp[2].a]).toEqual([560, 500])
    expect(w.reports()).toEqual([])
  })
})

describe('支援战报只记实际改变的决定', () => {
  it('排序和机群试算使用共享事件数组，也不写战报', () => {
    const w = world(['supply-check'], ['tail-guard'])
    w.hp[1].a = w.hp[2].a = 980
    const crew = w.battle.crew!
    const preview = { ...w.battle, crew: { ...crew, byTag: { player: { ...w.profile } } } }
    expect(compareSupportTie(w.battle, 'player', 'ally-2', 'ally-1', w.specs)).toBeLessThan(0)
    expect(holdLastKit(preview, 'player', w.units[2], w.units[2].hpMax!, 1, 80)).toBe(true)
    expect(w.profile.supplyHeld).toBeUndefined()
    expect(w.reports()).toEqual([])
  })

  it('没有可付组件，不记接力、改派、分流或舱段值守', () => {
    const w = world(['bulkhead-watch', 'damage-routing', 'watch-relay', 'supply-check'], ['tail-guard'])
    w.state.warehouse.items[kit] = 0
    w.hp[1].a = w.hp[2].a = 500
    w.fly()
    Object.assign(w.hp[0], { a: 300, h: 500 })
    w.repair()
    Object.assign(w.hp[0], { a: 999, h: 1000 })
    w.ledger.units.push({ ...w.paid, free: true })
    w.repair()
    expect(w.hp[0].a).toBe(1000)
    expect(w.reports()).toEqual([])
  })

  it('甲壳分配与默认结果相同、护盾溢出没有去处，均不记技能', () => {
    const w = world(['damage-routing', 'watch-relay', 'pump-relay'])
    w.hp[0].h = 500
    w.repair()
    Object.assign(w.hp[1], { a: 800, h: 800, s: 990 })
    w.hp[2].s = 980
    w.fly()
    w.shield()
    expect([w.hp[0].h, w.hp[1].a, w.hp[1].h, w.hp[1].s, w.hp[2].s]).toEqual([600, 860, 840, 1000, 1000])
    expect(w.reports()).toEqual([])
  })

  it('后列习惯只调换两个受援席位的顺序，隔舱断火未挡掉原名单，均不记', () => {
    const w = world(['firebreak'], ['tail-guard'])
    w.hp[0].s = 200
    w.hp[1].a = w.hp[2].a = 200
    w.hp[1].s = w.hp[2].s = 0
    w.hp[3].s = 500
    w.shield()
    expect(w.hp.map(h => h.s)).toEqual([100, 100, 100, 500])
    expect(w.reports()).toEqual([])
  })

  it('临时平局后出现更重伤的目标，维修机与余量都不记习惯', () => {
    const w = world([], ['tail-guard'])
    w.hp[1].a = w.hp[2].a = 500
    w.hp[3].a = 100
    w.fly()
    w.profile.effects['surplus-routing'] = .5
    w.hp[0].a = 980
    w.repair()
    expect(w.hp[3].a).toBe(200)
    expect(w.reports()).toEqual([['surplus-routing', 3, 1]])
  })

  it('同剩余比例下抢救伤及结构的船，优先级本身不归功于习惯', () => {
    const w = world([], ['tail-guard'])
    w.hp[1].a = 500
    Object.assign(w.hp[2], { a: 600, h: 900 })
    w.fly()
    expect(w.hp[2].a).toBe(660)
    expect(w.reports()).toEqual([])
  })
})
