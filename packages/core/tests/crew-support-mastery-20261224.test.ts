import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { adjustDroneLoad, fitModule } from '../src/equipment'
import { startFleetBattleFor } from '../src/combat/startFleet'
import { buildMyUnitSpecs } from '../src/combat/fleetSpecs'
import { createFoeSpecs } from '../src/combat/foes/catalog'
import { advanceBattleFor } from '../src/combat/advance'
import { cleanBattle } from '../src/combat/save/clean'
import { pulseRepairsFor } from '../src/combat/combatRepair'
import { pushBattleFx } from '../src/combat/combatFx'
import { releaseDroneLaunch, requeueDroneLaunch } from '../src/combat/droneLaunch'
import { firePlayerPhase } from '../src/combat/playerFire'
import type { CrewBattleProfile } from '../src/playerStation/crewBattle'

const ctx = buildSimContext(), card = 'ano-training', kit = 'repairkit-mil'
const surplus = 'surplus-routing', watch = 'bulkhead-watch', coordination = 'drone-coordination'

function fleet(skill: string, repairFirst = false, modules = skill === watch ? ['mod-hullrep-1', 'mod-hullrep-2'] : ['mod-hullrep-2']) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  const ids = Array.from({ length: 4 }, () => addShipToFleet(state, 'sh-hammerhead'))
  state.shipId = ids[0]
  state.resupplyFromWarehouse = true
  state.warehouse.items[kit] = 4
  if (skill === coordination) {
    const repair = 'drone-repair-mil', fighter = 'drone-scout'
    state.warehouse.items[repair] = 2
    state.warehouse.items[fighter] = 1
    for (const id of repairFirst ? [repair, fighter] : [fighter, repair])
      expect(adjustDroneLoad(state, ctx, id, 1, ids[0]).ok).toBe(true)
    expect(adjustDroneLoad(state, ctx, repair, 1, ids[1]).ok).toBe(true)
  } else {
    for (const id of modules) {
      state.moduleBay[id] = 1
      expect(fitModule(state, id, ctx, { shipId: ids[0] }).ok).toBe(true)
    }
  }
  const b = startFleetBattleFor(state, ctx, ids, card, 0)!
  const profile: CrewBattleProfile = { teamId: 'crew-1', shipId: ids[0], damagePct: 0, defensePct: 0,
    effects: skill === surplus ? { [surplus]: .5 } : {}, actions: [skill], masteries: [skill] }
  b.crew = { source: 'player', byTag: { player: profile }, events: [] }
  const specs = buildMyUnitSpecs(state, ctx, b, state.shipId, card)
  const units = specs.map(s => b.units[s.tag])
  const foes = createFoeSpecs(ctx.anomalies.get(card)!, ctx.balance.battle)
  return { state, ids, b, profile, specs, units, foes, events: b.crew.events }
}

function routing() {
  const w = fleet(surplus)
  const { state, b, specs, units, foes } = w
  b.lastTickGameMs = 5000
  const ledger = b.repairBy!.player
  const pulse = ledger.units[0]
  const repair = (budget = 16) => {
    units[0].hp.a = units[0].hpMax!.a - (pulse.armorPerPulse + pulse.hullPerPulse - budget * 2)
    pulseRepairsFor(state, ctx, b, specs[0], ledger)
  }
  for (const i of [1, 2]) {
    units[i].hpMax = { s: 0, a: 100, h: 100 }
    units[i].hp = { s: 0, a: i === 1 ? 70 : 74, h: 100 }
    pushBattleFx(b, { side: 'foe', tag: foes[0].tag, to: specs[i].tag, type: 'kinetic', atMs: 3000, hit: true, dmg: 5 })
  }
  return { ...w, ledger, repair, a: units[1].hp, c: units[2].hp }
}

describe('余量调配进阶', () => {
  it.each([true, false])('站战修满首舰后只分配剩余实额，进阶 %s', enabled => {
    const { b, a, c, profile, repair, events } = routing()
    b.crew!.source = 'station'
    b.crew!.autoRange = true
    b.fx.length = 0
    if (!enabled) delete profile.masteries
    a.a = 95
    c.a = 97
    repair(7)
    expect([a.a, c.a]).toEqual([100, enabled ? 99 : 97])
    expect(events.map(e => e.amount)).toEqual(enabled ? [5, 2] : [5])
    expect(events[0].masteryCount).toBe(enabled ? 1 : undefined)
  })

  it('同笔余量按两舰实际修复量分别入账，换目标和调换轻重伤都只计本次一次进阶', () => {
    const { ids, state, b, events, units, repair, a, c, ledger } = routing()
    units[3].hp.a -= 200
    repair()
    units[3].hp.a = units[3].hpMax!.a
    repair()
    expect([a.a, c.a, ledger.kitsUsed, state.warehouse.items[kit]]).toEqual([80, 80, 2, 2])
    expect(events.map(e => [e.targetShipId, e.amount, e.count, e.masteryCount ?? 0])).toEqual([
      [ids[3], 16, 1, 0], [ids[1], 10, 1, 1], [ids[2], 6, 1, 0],
    ])
    c.a -= 4
    repair()
    expect([a.a, c.a]).toEqual([86, 86])
    expect(events.map(e => [e.amount, e.count, e.masteryCount ?? 0])).toEqual([[16, 1, 0], [16, 2, 1], [16, 2, 1]])
    expect(cleanBattle(structuredClone(b))?.crew?.events).toEqual(events)
  })

  it('相差恰好十个百分点可以分修，临界余量优先补齐伤势差', () => {
    const { units, a, c, repair } = routing()
    units[1].hpMax = units[2].hpMax = { s: 0, a: 50, h: 50 }
    a.h = c.h = 50
    a.a = 21
    c.a = 31
    repair(12)
    expect([a.a, c.a]).toEqual([32, 32])
  })

  it('大小舰按上限配平，奇数余量不增发，修满后只记实际值', () => {
    const { a, c, units, repair, events } = routing()
    units[2].hpMax = { s: 0, a: 200, h: 200 }
    Object.assign(c, { a: 140, h: 200 })
    repair(15)
    expect([a.a, c.a]).toEqual([75, 150])
    a.a = 99
    c.a = 198
    repair()
    expect([a.a, c.a, ...events.map(e => e.amount)]).toEqual([100, 200, 6, 12])
  })

  it.each(['未进阶', '未学技能', '仅一舰受击', '过期', '未命中', '结构告急', '装甲告急', '伤势悬殊', '额不足', '沉船'])(
    '%s 时保持单舰维修，不报进阶', reason => {
      const { profile, b, units, a, c, repair, events } = routing()
      if (reason === '未进阶') delete profile.masteries
      if (reason === '未学技能') profile.actions = []
      if (reason === '仅一舰受击') b.fx.pop()
      if (reason === '过期') b.fx.at(-1)!.atMs--
      if (reason === '未命中') b.fx.at(-1)!.hit = false
      if (reason === '结构告急') c.h--
      if (reason === '装甲告急') { a.a = 40; c.a = 41 }
      if (reason === '伤势悬殊') {
        units[1].hpMax = units[2].hpMax = { s: 0, a: 50, h: 50 }
        a.h = c.h = 50
        a.a = 21
        c.a = 32
      }
      if (reason === '沉船') c.a = c.h = 0
      const before = [a.a, c.a]
      const budget = reason === '额不足' ? 4 : 16
      repair(budget)
      expect([a.a, c.a]).toEqual([before[0] + budget, before[1]])
      expect(events).toHaveLength(1)
      expect(events[0].masteryCount).toBeUndefined()
    })

  it.each(['无维修效果', '无组件', '免费装置'])('%s 不产生余量', reason => {
    const { state, profile, ledger, repair, a, c, events } = routing()
    if (reason === '无维修效果') profile.effects = {}
    if (reason === '无组件') state.warehouse.items[kit] = 0
    if (reason === '免费装置') ledger.units[0].free = true
    repair()
    expect([a.a, c.a, events.length]).toEqual([70, 74, 0])
  })
})

describe('舱段值守进阶', () => {
  it('自动站战受到持续攻击时不为等免费维修而延误', () => {
    const { b, state, units, specs, foes, events } = fleet(watch, false, ['mod-hullrep-2', 'mod-lair-armor-c'])
    b.crew!.source = 'station'
    b.crew!.autoRange = true
    const ledger = b.repairBy!.player
    const [paid, free] = ledger.units
    b.lastTickGameMs = paid.nextPulseAtMs!
    units[0].hp.a -= free.armorPerPulse + free.hullPerPulse + 1
    pushBattleFx(b, { side: 'foe', tag: foes[0].tag, to: 'player', type: 'kinetic', atMs: b.lastTickGameMs - 100, hit: true, dmg: 1 })
    pulseRepairsFor(state, ctx, b, specs[0], ledger, undefined, paid)
    expect([ledger.kitsUsed, units[0].hp.a, events.length]).toEqual([1, units[0].hpMax!.a, 0])
  })

  it.each([false, true])('实装军用和免费维修装置，轻伤两轮补满，进阶 %s', mastered => {
    const { b, profile, state, units, foes, events } = fleet(watch, false, ['mod-hullrep-2', 'mod-lair-armor-c'])
    if (!mastered) delete profile.masteries
    const ledger = b.repairBy!.player
    const [paid, free] = ledger.units
    const repair = free.armorPerPulse + free.hullPerPulse
    const full = units[0].hpMax!.a
    units[0].hp.a = full - repair - 1
    for (const rt of Object.values(b.units)) rt.weapons.fill(100000)
    pushBattleFx(b, { side: 'foe', tag: foes[0].tag, to: 'player', type: 'kinetic', atMs: 1, hit: true, dmg: repair + 1 })
    state.gameMs = paid.nextPulseAtMs!
    advanceBattleFor(state, ctx, b, state.shipId, card)
    expect(units[0].hp.a).toBe(mastered ? full - 1 : full)
    expect(ledger.kitsUsed).toBe(mastered ? 0 : 1)
    state.gameMs = paid.nextPulseAtMs!
    advanceBattleFor(state, ctx, b, state.shipId, card)
    expect([units[0].hp.a, state.warehouse.items[kit]]).toEqual([full, mastered ? 4 : 3])
    expect(events).toMatchObject(mastered ? [{ skillId: watch, count: 2, masteryCount: 1 }] : [])
  })

  it('脱离火力五秒后只缓一次，战斗读档后即使仍是轻伤也照常消耗组件', () => {
    const { b, state, units, specs, foes, events } = fleet(watch, false, ['mod-hullrep-2'])
    const ledger = b.repairBy!.player
    const paid = ledger.units[0]
    const full = units[0].hpMax!.a
    units[0].hp.a -= Math.floor((paid.armorPerPulse + paid.hullPerPulse) / 2)
    b.lastTickGameMs = paid.nextPulseAtMs!
    pushBattleFx(b, { side: 'foe', tag: foes[0].tag, to: 'player', type: 'kinetic', atMs: 0, hit: true, dmg: 5 })
    pulseRepairsFor(state, ctx, b, specs[0], ledger, undefined, paid)
    expect([ledger.kitsUsed, state.warehouse.items[kit]]).toEqual([0, 4])
    expect(units[0].hp.a).toBeLessThan(full)
    expect(events).toMatchObject([{ skillId: watch, count: 1, masteryCount: 1 }])
    const saved = cleanBattle(structuredClone(b))!
    const next = saved.repairBy!.player
    saved.lastTickGameMs += 5000
    next.units[0].nextPulseAtMs = saved.lastTickGameMs
    pulseRepairsFor(state, ctx, saved, specs[0], next, undefined, next.units[0])
    expect([saved.units.player.hp.a, next.kitsUsed, state.warehouse.items[kit]]).toEqual([full, 1, 3])
    expect(saved.crew!.events).toEqual(events)
  })

  it.each(['未进阶', '缺基础技能', '未满五秒', '刚受击', '结构损伤', '装甲不足八成', '过半有效', '余量可支援', '无组件'])(
    '%s 不缓修或虚报进阶', reason => {
      const { b, state, units, profile, specs, foes, events } = fleet(watch, false, ['mod-hullrep-2'])
      const ledger = b.repairBy!.player
      const paid = ledger.units[0]
      b.lastTickGameMs = reason === '未满五秒' ? 4999 : 5000
      units[0].hp.a -= 5
      if (reason === '未进阶') delete profile.masteries
      if (reason === '缺基础技能') profile.actions = []
      if (reason === '刚受击') pushBattleFx(b,
        { side: 'foe', tag: foes[0].tag, to: 'player', type: 'kinetic', atMs: 1, hit: true, dmg: 5 })
      if (reason === '结构损伤') units[0].hp.h--
      if (reason === '装甲不足八成') { units[0].hpMax!.a = 20; units[0].hp.a = 15 }
      if (reason === '过半有效') units[0].hp.a = units[0].hpMax!.a - Math.floor((paid.armorPerPulse + paid.hullPerPulse) / 2) - 1
      if (reason === '余量可支援') {
        profile.actions!.push(surplus)
        profile.effects[surplus] = .5
        units[1].hp.a--
      }
      if (reason === '无组件') state.warehouse.items[kit] = 0
      pulseRepairsFor(state, ctx, b, specs[0], ledger)
      expect(ledger.kitsUsed).toBe(reason === '无组件' ? 0 : 1)
      expect(events.map(e => e.skillId)).toEqual(reason === '余量可支援' ? [surplus] : [])
    })

  it.each([false, true])('实装两台军用维修装置，同刻逐件调度，进阶 %s', mastered => {
    const { state, b, units, profile, events } = fleet(watch)
    if (!mastered) delete profile.masteries
    const ledger = b.repairBy!.player
    const [small, large] = ledger.units
    const missing = small.armorPerPulse + small.hullPerPulse + 1
    expect(large.armorPerPulse + large.hullPerPulse).toBeGreaterThanOrEqual(missing)
    units[0].hp.a -= missing
    for (const rt of Object.values(b.units)) rt.weapons.fill(100000)
    state.gameMs = small.nextPulseAtMs!
    advanceBattleFor(state, ctx, b, state.shipId, card)
    expect(units[0].hp.a).toBe(units[0].hpMax!.a)
    expect(ledger.kitsUsedByType).toEqual({ [kit]: mastered ? 1 : 2 })
    expect(state.warehouse.items[kit]).toBe(mastered ? 3 : 2)
    expect(small.nextPulseAtMs).toBe(large.nextPulseAtMs)
    expect(events).toMatchObject(mastered ? [{ skillId: watch, count: 1, masteryCount: 1 }] : [])
  })

  it('完整保留下一次维修可转去抢救的余量', () => {
    const { state, b, specs, units, events, profile } = fleet(watch)
    profile.actions!.push(surplus)
    profile.effects[surplus] = .5
    const ledger = b.repairBy!.player
    const [small, large] = ledger.units
    units[0].hp.a -= small.armorPerPulse + small.hullPerPulse + 1
    units[1].hp.a = 0
    pulseRepairsFor(state, ctx, b, specs[0], ledger)
    expect([ledger.kitsUsed, units[1].hp.a]).toEqual([2, Math.floor((large.armorPerPulse + large.hullPerPulse - 1) / 2)])
    expect(events.map(e => e.skillId)).toEqual([surplus])
  })

  it('同一行累计一次免费接手和一次进阶，预装组件只消耗一件', () => {
    const { state, b, specs, units, events } = fleet(watch)
    const ledger = b.repairBy!.player
    const [small, large] = ledger.units
    ledger.kits[kit] = 2
    for (const free of [true, false]) {
      large.free = free
      units[0].hp.a -= small.armorPerPulse + small.hullPerPulse + 1
      pulseRepairsFor(state, ctx, b, specs[0], ledger)
    }
    expect(events).toMatchObject([{ skillId: watch, count: 2, masteryCount: 1 }])
    expect([ledger.kits[kit], ledger.kitsUsed, state.warehouse.items[kit]]).toEqual([1, 1, 4])
  })

  it.each(['未学技能', '错开脉冲', '后件停机', '组件不同', '后件不足', '伤及结构', '本件够用', '未带组件', '保留末件', '免费接手'])(
    '%s 不让进阶替代原决策', reason => {
      const { state, b, profile, specs, units, events } = fleet(watch)
      const ledger = b.repairBy!.player
      const [small, large] = ledger.units
      const output = small.armorPerPulse + small.hullPerPulse
      units[0].hp.a -= reason === '本件够用' ? output : output + 1
      if (reason === '未学技能') profile.actions = []
      if (reason === '错开脉冲') large.nextPulseAtMs = small.nextPulseAtMs! + 1
      if (reason === '后件停机') large.stopped = true
      if (reason === '组件不同') large.kitId = 'repairkit-civ'
      if (reason === '后件不足') large.hullPerPulse = 0
      if (reason === '伤及结构') units[0].hp.h--
      if (reason === '未带组件') state.warehouse.items[kit] = 0
      if (reason === '保留末件') { state.warehouse.items[kit] = 1; profile.actions!.push('supply-check') }
      if (reason === '免费接手') large.free = true
      pulseRepairsFor(state, ctx, b, specs[0], ledger, undefined, small)
      expect(ledger.kitsUsed).toBe(['未带组件', '保留末件', '免费接手'].includes(reason) ? 0 : 1)
      expect(events.map(e => e.skillId)).toEqual(reason === '保留末件' ? ['supply-check'] : reason === '免费接手' ? [watch] : [])
      expect(events.some(e => e.masteryCount)).toBe(false)
    })
})

function drones(repairFirst = false) {
  const w = fleet(coordination, repairFirst)
  const { state, b, units, specs, foes } = w
  const [me, ally] = specs
  const repair = me.weapons.findIndex(w => w.repairDrone)
  const fighter = me.weapons.findIndex(w => w.src === 'drone' && !w.repairDrone)
  const support = ally.weapons.findIndex(w => w.repairDrone)
  b.distanceM = 2000
  b.lastTickGameMs = 21000
  for (const rt of units) rt.weapons.fill(100000)
  units[0].weapons[repair] = units[0].weapons[fighter] = units[1].weapons[support] = 0
  expect(releaseDroneLaunch(b, ally, support)).toBe(true)
  units[2].hp.a -= 15
  const fire = (hold = false) => firePlayerPhase(state, b, specs, foes, me, ctx.balance.battle, 10, null,
    { me: hold, foe: false }, u => u, false)
  return { ...w, fire, support, q: b.droneLaunchBy!.player, allyPool: b.dronePools![`ally-1:${support}`],
    repairPool: b.dronePools![`player:${repair}`], fighterPool: b.dronePools![`player:${fighter}`] }
}

describe('机群协作进阶', () => {
  it.each([false, true])('从开战推进到两舰军用维修机同时首飞，友舰仅剩这一架且本轮可以出舱，进阶 %s', advanced => {
    const { b, profile, state, units, events } = fleet(coordination, true)
    if (!advanced) delete profile.masteries
    for (const rt of Object.values(b.units)) if (rt.side === 'foe') rt.weapons.fill(100000)
    units[2].hp.a -= 15
    state.gameMs = 20010
    advanceBattleFor(state, ctx, b, state.shipId, card)
    const owner = advanced ? 'ally-1' : 'player'
    expect(b.repairDroneBy).toEqual({ [owner]: { kitsUsed: 1, kitsUsedByType: { [kit]: 1 }, pulses: 1 } })
    expect(units[2].hp.a).toBe(units[2].hpMax!.a)
    expect(state.warehouse.items[kit]).toBe(3)
    expect(events).toMatchObject(advanced ? [{ skillId: coordination, count: 1, masteryCount: 1 }] : [])
  })

  it.each(['许可未到', '尚有队列', '本轮未就绪'])('友舰待飞机%s不算本轮支援', reason => {
    const { b, fire, support, units, allyPool, fighterPool, repairPool, events } = drones()
    allyPool.launched = false
    const book = b.droneLaunchBy!['ally-1']
    book.nextAtMs = b.lastTickGameMs
    book.q.push(`ally-1:${support}`)
    if (reason === '许可未到') book.nextAtMs++
    if (reason === '尚有队列') book.q.push('ally-1:99')
    if (reason === '本轮未就绪') units[1].weapons[support] = 10
    fire()
    expect([fighterPool.launched, repairPool.launched, events[0].masteryCount]).toEqual([false, true, undefined])
  })

  it.each([false, true])('同一伤舰已有友军接手，先放可接敌战斗机，原队首为维修机 %s', repairFirst => {
    const { b, state, fire, events, units, q, fighterPool, repairPool } = drones(repairFirst)
    fire()
    expect([fighterPool.launched, repairPool.launched, b.stats.meShots]).toEqual([true, false, 1])
    expect(q.nextAtMs).toBe(21000 + q.gapMs)
    expect(units[2].hp.a).toBe(units[2].hpMax!.a)
    expect(b.repairDroneBy).toMatchObject({ 'ally-1': { kitsUsed: 1 } })
    expect(b.repairDroneBy!.player).toBeUndefined()
    expect(events).toMatchObject([{ skillId: coordination, count: 1, masteryCount: 1 }])
    b.lastTickGameMs += q.gapMs
    fire()
    expect([repairPool.launched, state.warehouse.items[kit], q.q.length]).toEqual([true, 3, 0])
  })

  it('一轮内能赶到的友机被截断，要等下一轮出舱再补救', () => {
    const { b, state, fire, units, support, q, allyPool, repairPool, fighterPool, events } = drones()
    units[1].weapons[support] = q.gapMs
    fire()
    expect([fighterPool.launched, repairPool.launched, state.warehouse.items[kit]]).toEqual([true, false, 4])
    allyPool.alive = false
    b.lastTickGameMs += q.gapMs - 10
    fire()
    expect(repairPool.launched).toBe(false)
    b.lastTickGameMs += 10
    fire()
    expect(b.repairDroneBy!.player.kitsUsed).toBe(1)
    expect([state.warehouse.items[kit], events[0].masteryCount]).toEqual([3, 1])
  })

  it.each(['未进阶', '急救', '改靶', '未起飞', '被击落', '母舰沉没', '返库', '冷却过长', '缺组件', '友机保留末件',
    '战机超距', '跃迁禁火', '无敌舰'])('%s 时仍按基础技能先放维修机', reason => {
    const { state, ids, b, profile, units, support, q, fire, allyPool, repairPool, fighterPool, events } = drones()
    if (reason === '未进阶') delete profile.masteries
    if (reason === '急救') units[2].hp.h--
    if (reason === '改靶') units[0].hp.a -= 30
    if (reason === '未起飞') requeueDroneLaunch(b, `ally-1:${support}`)
    if (reason === '被击落') allyPool.alive = false
    if (reason === '母舰沉没') units[1].hp = { s: 0, a: 0, h: 0 }
    if (reason === '返库') allyPool.inHangar = true
    if (reason === '冷却过长') units[1].weapons[support] = q.gapMs + 1
    if (reason === '缺组件') {
      state.resupplyFromWarehouse = false
      state.fleet[ids[0]].cargo[kit] = 1
    }
    if (reason === '友机保留末件') {
      state.warehouse.items[kit] = 1
      b.crew!.byTag['ally-1'] = { ...profile, shipId: ids[1], teamId: 'crew-2', actions: ['supply-check'], masteries: [] }
    }
    if (reason === '战机超距') b.distanceM = 50000
    if (reason === '无敌舰') for (const rt of Object.values(b.units)) if (rt.side === 'foe') rt.hp = { s: 0, a: 0, h: 0 }
    fire(reason === '跃迁禁火')
    expect([fighterPool.launched, repairPool.launched, b.repairDroneBy?.player?.kitsUsed]).toEqual([false, true, 1])
    expect(events).toMatchObject([{ skillId: coordination, count: 1 }])
    expect(events[0].masteryCount).toBeUndefined()
    expect(b.crew!.byTag['ally-1']?.supplyHeld).toBeUndefined()
  })

  it.each(['未学技能', '本舰无组件', '返队优先', '战机未就绪'])('%s 不挪动队首维修机，不记进阶', reason => {
    const { profile, b, state, fire, fighterPool, repairPool, events, q, units } = drones(true)
    if (reason === '未学技能') profile.actions = []
    if (reason === '本舰无组件') state.warehouse.items[kit] = 0
    if (reason === '返队优先') requeueDroneLaunch(b, q.q[1])
    if (reason === '战机未就绪') units[0].weapons[Number(q.q[1].split(':')[1])] = 20
    fire()
    expect([fighterPool.launched, repairPool.launched, events.length]).toEqual([false, true, 0])
  })
})
