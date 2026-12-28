import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState, type BattleState } from '../src/state'
import { advanceMyCaptureWebs } from '../src/combat/captureWebs'
import type { UnitSpec, WeaponSpec } from '../src/combat/model'
import { unitSpeedMulOf } from '../src/combat/movement'
import { firePlayerPhase } from '../src/combat/playerFire'
import { foeRangeEwOf, rangeEwContestOf } from '../src/combat/rangeEw'

const bal = { ...buildSimContext().balance.battle, hitMin: 0, hitMax: 1 }
const net = { cycleMs: 2000, rangeM: 3800, breakM: 4500, slowMul: .5 }

function gun(damage = 20, extra: Partial<WeaponSpec> = {}): WeaponSpec {
  return { label: '炮', kind: 'gun', src: 'turret', shotsByType: { kinetic: damage },
    minRangeM: 0, maxRangeM: 3000, hitRate: 1, falloff: 1, reloadMs: 1000, ...extra }
}

function beam(damage = 20, extra: Partial<WeaponSpec> = {}): WeaponSpec {
  return { label: '光束', kind: 'beam', src: 'laser', shotDmg: damage, hitRate: 1,
    minRangeM: 0, maxRangeM: 3000, falloff: 1, reloadMs: 2000, ...extra }
}

function battle(seed = 4) {
  const state = createInitialState({ nowWallMs: 0, seed })
  const b: BattleState = {
    startedAtGameMs: 0, lastTickGameMs: 1000, myDesireM: 1000, distanceM: 1000, ended: null,
    ammo: { kin: 10, pla: 10, exp: 0 }, fx: [], fxSeq: 0, units: {}, myFleet: [],
    stats: { meShots: 0, meHits: 0, meDmg: 0, foeShots: 0, foeHits: 0 },
    crew: { byTag: {}, events: [], source: 'player' },
  }
  function build(tag: string, side: UnitSpec['side'], weapons: WeaponSpec[]): UnitSpec {
    const hp = { s: 0, a: 0, h: 1000 }
    b.units[tag] = { tag, side, name: tag, hp: { ...hp }, hpMax: hp, weapons: weapons.map(() => 0) }
    return { tag, name: tag, side, weapons, hp, resists: {}, evasion: 0, hitBonus: 0, scanResMm: 10,
      signatureM: 30, speedMps: 100, agility: .3, foeTactic: null }
  }
  const fleet: UnitSpec[] = [], foes = [build('a', 'foe', []), build('b', 'foe', [])]
  function add(weapons: WeaponSpec[], skill?: string, mode: 'basic' | 'active' | 'orphan' = 'active') {
    const tag = fleet.length ? 'ally-' + fleet.length : 'player'
    const unit = build(tag, 'me', weapons)
    fleet.push(unit)
    const shipId = 'ship-' + tag
    b.myFleet!.push({ tag, shipId })
    b.crew!.byTag[tag] = { teamId: 'crew-' + fleet.length, shipId, damagePct: 0, defensePct: 0, effects: {},
      actions: skill && mode !== 'orphan' ? [skill] : [], masteries: skill && mode !== 'basic' ? [skill] : [] }
    return unit
  }
  function web(tag = 'player', byTag = 'b') {
    b.meWebDebuffs = { [tag]: { byTag, atMs: 0, slowMul: .5, noThruster: true, noEvasion: true, rangeDownM: 200 } }
  }
  function jam() {
    foes[1].rangeEwStrength = 80
    b.rangeEwVersion = 1
    b.rangeEw = rangeEwContestOf([], foes.map(foeRangeEwOf))
  }
  function fire(hold?: 'wave' | 'blink') {
    const indices: number[] = []
    firePlayerPhase(state, b, fleet, foes, fleet[0], bal, 100, null, { me: hold === 'blink', foe: false }, u => u,
      hold === 'wave', { layer: 'h', distanceM: b.distanceM, onShot: s => indices.push(s.index) })
    return indices
  }
  const targets = () => b.fx.map(e => e.to)
  const mastered = () => b.crew!.events.filter(e => e.masteryCount)
  const cast = () => advanceMyCaptureWebs(state, b, fleet, foes)
  return { state, b, foes, add, build, web, jam, fire, targets, mastered, cast }
}

describe('目标判读进阶', () => {
  it.each(['激光', '动能炮', '导弹'])('%s 单组齐射可收尾超过一成耐久的受损舰，整组只记一次', family => {
    for (const mode of ['active', 'basic', 'orphan'] as const) {
      const { state, b, add, fire, targets, mastered } = battle()
      const weapon = family === '激光' ? beam(180, { count: 3 })
        : family === '导弹' ? gun(180, { src: 'missile', count: 3, shotsByType: { explosive: 180 } })
          : gun(180, { count: 3 })
      b.ammo = { kin: 3, pla: 3, exp: 3 }
      b.units.b.hp.h = 170
      add([weapon], 'target-reading', mode)
      expect(fire()).toEqual([0, 0, 0])
      expect(targets()).toEqual(mode === 'active' ? ['b', 'b', 'b'] : ['a', 'a', 'a'])
      expect(b.units.b.hp.h).toBe(mode === 'active' ? 0 : 170)
      expect(mastered()).toMatchObject(mode === 'active' ? [{ skillId: 'target-reading', count: 1, masteryCount: 1 }] : [])
      expect(b.units.player.weapons).toEqual([weapon.reloadMs])
      expect(b.ammo).toEqual({ kin: family === '动能炮' ? 0 : 3, pla: family === '激光' ? 0 : 3, exp: family === '导弹' ? 0 : 3 })
      expect(state.rng.count).toBe(family === '激光' ? 1 : 4)
    }
  })

  it('单组收尾不预读命中，失手照常扣弹，下轮按新目标重新判断', () => {
    const { b, add, fire, targets, mastered } = battle()
    b.units.b.hp.h = 150
    add([gun(180, { hitRate: 0, count: 2 })], 'target-reading')
    fire()
    expect(targets()).toEqual(['b', 'b'])
    expect([b.units.b.hp.h, b.stats.meHits, b.ammo.kin]).toEqual([150, 0, 8])
    expect(mastered()).toMatchObject([{ count: 1, masteryCount: 1 }])
    b.units.player.weapons[0] = 0
    b.units.b.hp.h = 200
    fire()
    expect(targets()).toEqual(['b', 'b', 'a', 'a'])
    expect(mastered()).toMatchObject([{ count: 1, masteryCount: 1 }])
  })

  it.each(['改靶', '原靶能收尾', '副伤害被抵抗'])('破片炮主副伤害分弹后合并取整再判断%s', reason => {
    const { b, foes, add, fire, targets, mastered } = battle()
    add([gun(101, { count: 2, shotsByType: { explosive: 101 }, secondaryDamageType: 'kinetic', secondaryDamagePct: .5 })],
      'target-reading')
    b.ammo.exp = 2
    b.units.b.hp.h = 152
    if (reason === '原靶能收尾') b.units.a.hp.h = 152
    if (reason === '副伤害被抵抗') foes[1].resists.hull = { kinetic: .5 }
    fire()
    expect(targets()).toEqual(reason === '改靶' ? ['b', 'b'] : ['a', 'a'])
    expect(mastered()).toHaveLength(reason === '改靶' ? 1 : 0)
    expect([b.stats.meDmg, b.ammo.exp, b.ammo.kin]).toEqual([152, 0, 10])
  })

  it.each(['原目标也可击沉', '原靶相同', '未受损', '盲区', '高抗', '激光衰减', '缺弹', '冷却中', '复生', '未入场',
    '全体攻击', '防空', '锁定', '反网', '优先拦截', '待入场', '跃迁'])('单组收尾不越过%s', reason => {
    const { b, foes, add, web, fire, targets, mastered } = battle(reason === '原靶相同' ? 1 : 4)
    const w = reason === '激光衰减' ? beam(180, { falloff: 0 }) : gun(180, { count: 2 })
    b.units.b.hp.h = 170
    const ship = add([w], 'target-reading')
    if (reason === '原目标也可击沉') b.units.a.hp.h = 170
    if (reason === '未受损') b.units.b.hpMax = { ...b.units.b.hp }
    if (reason === '盲区') w.minRangeM = 2000
    if (reason === '高抗') foes[1].resists.hull = { kinetic: .5 }
    if (reason === '缺弹') b.ammo.kin = 1
    if (reason === '冷却中') b.units.player.weapons[0] = 1
    if (reason === '复生') foes[1].foeRebirthProtocol = { repairMs: 1000, armorTotalPct: .1, hullTotalPct: .1 }
    if (reason === '未入场') b.units.b.enteredAtMs = b.lastTickGameMs
    if (reason === '全体攻击') w.allFoes = true
    if (reason === '防空') w.canHitDrones = true
    if (reason === '锁定') ship.lockedDmgBonus = .1
    if (reason === '反网') {
      b.crew!.byTag.player.actions!.push('signal-reading')
      web('player', 'a')
    }
    if (reason === '优先拦截') {
      b.crew!.byTag.player.actions!.push('watch-battery')
      b.foeCharges = { a: { on: true } }
    }
    fire(reason === '待入场' ? 'wave' : reason === '跃迁' ? 'blink' : undefined)
    expect(mastered()).toEqual([])
    if (['缺弹', '冷却中', '待入场', '跃迁'].includes(reason)) expect(targets()).toEqual([])
    else if (reason !== '全体攻击') expect(targets()[0]).toBe(reason === '原靶相同' ? 'b' : 'a')
  })

  it('后续友舰也准备轻炮收尾才让靶，保留两舰独立的装填和随机序列', () => {
    for (const mode of ['basic', 'active', 'orphan'] as const) {
      const { b, state, add, fire, targets, mastered } = battle()
      add([gun(100), gun()], 'target-reading', mode)
      add([gun(100), gun()], 'target-reading', 'basic')
      b.units.b.hp.h = 15
      const shots = fire()
      expect(shots).toEqual(mode === 'active' ? [1, 0, 1, 0] : mode === 'basic' ? [1, 0, 0, 1] : [0, 1, 1, 0])
      expect(targets()).toEqual(mode === 'basic' ? ['b', 'a', 'a', 'a'] : ['a', 'a', 'b', 'a'])
      expect(mastered()).toMatchObject(mode === 'active' ? [{ skillId: 'target-reading', count: 1, masteryCount: 1,
        shipId: 'ship-player', targetShipId: 'ship-ally-1' }] : [])
      expect([b.ammo.kin, state.rng.count, b.stats.meShots]).toEqual([6, 8, 4])
    }
  })

  it('同一远征库存须够两舰齐射，分数耗弹按原组结算，不预知友舰落空', () => {
    for (const stock of [3, 4]) {
      const { b, state, add, fire, targets, mastered } = battle()
      add([gun(100), gun(20, { count: 2, ammoPerShot: .5 })], 'target-reading')
      add([gun(100), gun(20, { hitRate: 0 })], 'target-reading', 'basic')
      b.units.b.hp.h = 15
      b.ammo.kin = stock
      b.expeditionAmmo = { idsByTag: { player: { kinetic: 'k' }, 'ally-1': { kinetic: 'k' } },
        stock: { k: stock }, loaded: { k: stock } }
      fire()
      expect(targets().slice(0, 2)).toEqual(stock === 4 ? ['a', 'a'] : ['b', 'b'])
      expect(mastered()).toHaveLength(stock === 4 ? 1 : 0)
      expect(b.units.b.hp.h).toBe(stock === 4 ? 15 : 0)
      expect([b.ammo.kin, b.expeditionAmmo.stock.k, b.expeditionAmmo.loaded.k]).toEqual([0, 0, stock])
      expect([b.stats.meShots, state.rng.count]).toEqual([stock + 1, 4 + b.stats.meShots])
    }
  })

  it('有另一艘可收尾目标时优先分火，友舰的弹药按独立弹种核对', () => {
    const { b, foes, build, add, fire, targets, mastered } = battle()
    foes.push(build('c', 'foe', []))
    b.units.b.hp.h = 10
    b.units.c.hp.h = 15
    add([gun(100), gun()], 'target-reading')
    add([gun(100), gun()], 'target-reading', 'basic')
    b.ammo.kin = 4
    b.expeditionAmmo = { idsByTag: { player: { kinetic: 'x' }, 'ally-1': { kinetic: 'y' } },
      stock: { x: 2, y: 2 }, loaded: { x: 2, y: 2 } }
    fire()
    expect(targets()).toEqual(['c', 'a', 'b', 'a'])
    expect(mastered()).toHaveLength(1)
    expect(b.expeditionAmmo.stock).toEqual({ x: 0, y: 0 })
  })

  it('本舰轻炮打空后重炮才决定补射，两次真实决定各计一次', () => {
    const { b, add, fire, targets, mastered } = battle()
    add([gun(100), gun(20, { hitRate: 0 })], 'target-reading')
    b.units.b.hp.h = 15
    expect(fire()).toEqual([1, 0])
    expect(targets()).toEqual(['b', 'b'])
    expect(b.fx.map(e => e.hit)).toEqual([false, true])
    expect(mastered()).toMatchObject([{ skillId: 'target-reading', count: 2, masteryCount: 1 }])
    expect([b.units.b.hp.h, b.ammo.kin]).toEqual([0, 8])
  })

  it('中途友舰要用掉最后一组弹药时保留自己的收尾', () => {
    const { b, add, fire, targets, mastered } = battle()
    b.ammo.kin = 4
    b.units.b.hp.h = 10
    add([gun(100), gun()], 'target-reading')
    add([gun()])
    add([gun(100), gun()], 'target-reading')
    fire()
    expect(targets()[0]).toBe('b')
    expect(b.ammo.kin).toBe(0)
    expect(mastered()).toEqual([])
  })

  it.each(['无技能', '未装好', '盲区', '阵亡', '普通单炮', '防空', '受网反击', '弹种不足'])('不把收尾交给%s的友舰', reason => {
    const { b, add, web, fire, targets, mastered } = battle()
    add([gun(100), gun()], 'target-reading')
    const light = beam()
    const ally = add(reason === '普通单炮' ? [light] : [gun(100), light], reason === '无技能' ? undefined : 'target-reading')
    if (reason === '未装好') b.units[ally.tag].weapons[1] = 100
    if (reason === '盲区') light.minRangeM = 2000
    if (reason === '阵亡') b.units[ally.tag].hp.h = 0
    if (reason === '防空') light.canHitDrones = true
    if (reason === '受网反击') { b.crew!.byTag[ally.tag].actions!.push('signal-reading'); web(ally.tag, 'a') }
    if (reason === '弹种不足') b.ammo.pla = 0
    b.units.b.hp.h = 15
    fire()
    expect(targets()[0]).toBe('b')
    expect(mastered()).toEqual([])
  })
})

describe('截击姿态进阶', () => {
  it('原先已经选中可冲锋舰不记功，失效但未轮到清理的友网不算掩护', () => {
    for (const broken of [false, true]) {
      const { b, foes, add, build, cast, mastered } = battle()
      add([], 'intercept-posture').myCaptureWeb = net
      const ally = add([])
      ally.myCaptureWeb = { ...net, breakM: broken ? 900 : 4500 }
      foes.push(build('c', 'foe', []))
      foes[broken ? 2 : 1].foeCanCharge = true
      b.myWebs = { [ally.tag]: { targetTag: 'a', cooldownUntilMs: 0 } }
      b.foeWebDebuffs = { a: { byTag: ally.tag, atMs: 0, slowMul: .5, noThruster: true, noEvasion: true } }
      cast()
      expect(b.myWebs.player.targetTag).toBe('b')
      expect(mastered()).toEqual([])
    }
  })

  it('友舰先施网，本舰避开已控目标并预拦另一艘可冲锋舰，网断后仍按原周期冷却', () => {
    const { b, foes, add, build, cast, targets, mastered } = battle()
    add([]).myCaptureWeb = net
    add([], 'intercept-posture').myCaptureWeb = net
    const charger = build('c', 'foe', [])
    charger.foeCanCharge = true
    foes.push(charger)
    cast()
    b.foeCharges = { c: { on: true } }
    cast()
    expect(targets()).toEqual(['a', 'c'])
    expect(foes.map(f => f.speedMps)).toEqual([50, 100, 50])
    expect(unitSpeedMulOf(charger, b, bal, 'foe')).toBe(1)
    expect(mastered()).toMatchObject([{ skillId: 'intercept-posture', shipId: 'ship-ally-1', count: 1, masteryCount: 1 }])
    b.distanceM = net.breakM + 1
    cast()
    expect(unitSpeedMulOf(charger, b, bal, 'foe')).toBe(bal.foeChargeMul)
    expect(b.myWebs!['ally-1']).toEqual({ cooldownUntilMs: 3000 })
    b.distanceM = 1000
    cast()
    expect(targets()).toEqual(['a', 'c'])
  })

  it.each(['basic', 'orphan', '无友网', '未入场', '免疫冲锋压制', '免疫网', '已有冲锋', '配对值守', '无设备'])('尊重%s', reason => {
    const { b, foes, add, build, cast, targets, mastered } = battle()
    if (reason !== '无友网') add([]).myCaptureWeb = net
    const carrier = add([], 'intercept-posture', reason === 'basic' || reason === 'orphan' ? reason : 'active')
    if (reason !== '无设备') carrier.myCaptureWeb = net
    const c = build('c', 'foe', [])
    c.foeCanCharge = true
    foes.push(c)
    if (reason === '未入场') b.units.c.enteredAtMs = b.lastTickGameMs
    if (reason === '免疫冲锋压制') c.foeChargeWebImmune = true
    if (reason === '免疫网') c.interceptorImmuneToWeb = true
    if (reason === '已有冲锋') b.foeCharges = { b: { on: true } }
    if (reason === '配对值守') {
      b.crew!.byTag[carrier.tag].habits = ['paired-post']
      b.fx.push({ seq: 1, atMs: 500, tag: 'b', to: 'player', side: 'foe', type: 'kinetic', hit: true })
    }
    cast()
    expect(targets().slice(-1)).toEqual([reason === '无友网' || reason === '无设备' ? 'a' : 'b'])
    expect(mastered()).toEqual([])
  })
})

describe('信号判读进阶', () => {
  it('有射程内武器时仍自行反击，下一轮再跨舰指引，共用一行普通计数', () => {
    const { b, add, jam, fire, targets, mastered } = battle()
    add([beam(20, { maxRangeM: 500 }), gun()], 'signal-reading')
    const receiver = add([beam()])
    jam()
    fire()
    expect(targets()).toEqual(['b', 'a'])
    expect(mastered()).toEqual([])
    b.units[receiver.tag].weapons[0] = 0
    b.lastTickGameMs += 100
    fire()
    expect(targets()).toEqual(['b', 'a', 'b'])
    expect(b.crew!.events).toMatchObject([{ skillId: 'signal-reading', shipId: 'ship-player', count: 2, masteryCount: 1 }])
  })

  it('射程不足时指引一艘有舰员的友舰打一组，后续组和其他舰照常选敌', () => {
    const { state, b, add, jam, fire, targets, mastered } = battle()
    add([beam(20, { maxRangeM: 500 })], 'signal-reading')
    add([gun(20, { count: 2 }), beam()])
    add([gun()])
    jam()
    expect(fire()).toEqual([0, 0, 1, 0])
    expect(targets()).toEqual(['b', 'b', 'a', 'a'])
    expect(mastered()).toMatchObject([{ skillId: 'signal-reading', shipId: 'ship-player', targetShipId: 'ship-ally-1',
      count: 1, masteryCount: 1 }])
    expect(b.units.player.weapons).toEqual([0])
    expect(b.units['ally-1'].weapons).toEqual([1000, 2000])
    expect([b.ammo.kin, b.ammo.pla, state.rng.count]).toEqual([7, 9, 6])
  })

  it.each(['basic', 'orphan', '仅总量', '模拟', '已抵消', '读数失效', '未入场', '无设备', '缺弹', '冷却中',
    '无舰员', '自身受网', '友舰锁定', '已选原靶', '等波', '跃迁', '无人机', '全体攻击'])('不越过%s的条件', reason => {
    const { b, add, web, jam, fire, targets, mastered } = battle(reason === '已选原靶' ? 1 : 4)
    add(reason === '无设备' ? [] : [beam(20, { maxRangeM: 500 })], 'signal-reading',
      reason === 'basic' || reason === 'orphan' ? reason : 'active')
    const ally = add([gun(20, { allFoes: reason === '全体攻击' })])
    jam()
    if (reason === '仅总量') b.rangeEw!.foe = []
    if (reason === '模拟') b.rangeEw!.simulationTotals = { foe: 100 }
    if (reason === '已抵消') b.rangeEw!.meCut = 0
    if (reason === '读数失效') b.rangeEw!.meStrength = 90
    if (reason === '未入场') b.units.b.enteredAtMs = b.lastTickGameMs
    if (reason === '无舰员') delete b.crew!.byTag[ally.tag]
    if (reason === '自身受网') web('player', 'a')
    if (reason === '缺弹') b.ammo.pla = 0
    if (reason === '冷却中') b.units.player.weapons[0] = 100
    if (reason === '友舰锁定') ally.lockedDmgBonus = .1
    if (reason === '无人机') {
      ally.weapons[0] = gun(20, { kind: 'fixed', src: 'drone', shotDmg: 20 })
      b.dronePools = { 'ally-1:0': { s: 0, a: 0, h: 10, alive: true, evasion: 0 } }
    }
    fire(reason === '等波' ? 'wave' : reason === '跃迁' ? 'blink' : undefined)
    expect(mastered()).toEqual([])
    if (reason === '全体攻击') expect(targets().sort()).toEqual(['a', 'b'])
    else if (reason === '等波' || reason === '跃迁') expect(targets()).toEqual([])
    else expect(targets()).toEqual([reason === '已选原靶' ? 'b' : 'a'])
  })

  it.each(['signal-reading', 'spectrum-watch', 'ghost-channel', 'shared-timing'])('友舰的 %s 自行选靶时不重复认领', skill => {
    const { b, add, jam, web, fire, targets, mastered } = battle()
    add([beam(20, { maxRangeM: 500 })], 'signal-reading')
    add([gun()], skill, 'basic')
    if (skill === 'shared-timing') { const trapped = add([]); web(trapped.tag) }
    jam()
    fire()
    expect(targets()).toEqual(['b'])
    expect(b.crew!.events).toMatchObject([{ skillId: skill, shipId: 'ship-ally-1', count: 1 }])
    expect(mastered()).toEqual([])
  })
})

describe('协同时序进阶', () => {
  it('混装防空组只在轮到解围之前阻止换序，保留原武器下标和冷却', () => {
    for (const early of [false, true]) {
      const { b, add, web, fire, mastered } = battle()
      add([])
      const pd = gun(10, { canHitDrones: true, reloadMs: 4000 })
      const ship = add(early ? [pd, gun(100), beam()] : [gun(100), beam(), pd], 'shared-timing')
      b.units.b.hp.h = 15
      web()
      expect(fire()).toEqual(early ? [0, 1, 2] : [1, 0, 2])
      expect(b.units[ship.tag].weapons).toEqual(early ? [4000, 1000, 2000] : [1000, 2000, 4000])
      expect(mastered()).toHaveLength(early ? 0 : 1)
    }
  })

  it('让能收尾的轻光束先解围，重炮照常选靶，另一个接应者不重复响应', () => {
    for (const mode of ['active', 'basic'] as const) {
      const { b, add, web, fire, targets, mastered } = battle()
      add([gun(20, { maxRangeM: 500 })])
      add([gun(100), beam(20, { count: 2 })], 'shared-timing', mode)
      add([gun()], 'shared-timing')
      b.units.b.hp.h = 15
      web()
      expect(fire()).toEqual(mode === 'active' ? [1, 1, 0, 0] : [0, 1, 1, 0])
      expect(targets()).toEqual(mode === 'active' ? ['b', 'b', 'a', 'a'] : ['b', 'a', 'a', 'a'])
      expect(b.units.a.hp.h).toBe(mode === 'active' ? 880 : 960)
      expect(b.units['ally-1'].weapons).toEqual([1000, 2000])
      expect([b.ammo.kin, b.ammo.pla]).toEqual([8, 8])
      expect(b.crew!.events).toMatchObject([{ skillId: 'shared-timing', targetShipId: 'ship-player', count: 1 }])
      expect(mastered()).toHaveLength(mode === 'active' ? 1 : 0)
    }
  })

  it('轻炮落空也已接应，一轮只改一组，原随机目标正好相同仍按实际换序记一次', () => {
    const { b, add, web, fire, targets, mastered } = battle(1)
    add([])
    add([beam(100), gun(20, { hitRate: 0 })], 'shared-timing')
    add([gun()], 'shared-timing')
    b.units.b.hp.h = 15
    web()
    expect(fire()).toEqual([1, 0, 0])
    expect(b.fx[0].hit).toBe(false)
    expect(targets()[0]).toBe('b')
    expect(mastered()).toMatchObject([{ skillId: 'shared-timing', count: 1, masteryCount: 1 }])
    expect([b.ammo.kin, b.ammo.pla]).toEqual([8, 9])
  })

  it.each(['orphan', '可自救', '已断网', '已阵亡', '未入场', '复生', '高抗', '盲区', '防空', '等威力', '只够重炮', '冷却中',
    '没有施网', '锁定', '已轻炮在前', '已由目标判读换序'])('不因%s虚报进阶', reason => {
    const { b, foes, add, web, fire, mastered } = battle()
    add(reason === '可自救' ? [gun()] : [])
    const light = gun(reason === '等威力' ? 100 : 20), heavy = gun(100)
    const ship = add(reason === '已轻炮在前' ? [light, heavy] : [heavy, light],
      'shared-timing', reason === 'orphan' ? 'orphan' : 'active')
    b.units.b.hp.h = 15
    if (reason !== '没有施网') web()
    if (reason === '已断网') { b.distanceM = 4501; light.maxRangeM = heavy.maxRangeM = 6000 }
    if (reason === '已阵亡') b.units.player.hp.h = 0
    if (reason === '未入场') b.units.b.enteredAtMs = b.lastTickGameMs
    if (reason === '复生') foes[1].foeRebirthProtocol = { repairMs: 1000, armorTotalPct: .1, hullTotalPct: .1 }
    if (reason === '高抗') foes[1].resists.hull = { kinetic: .5 }
    if (reason === '盲区') light.minRangeM = 2000
    if (reason === '防空') light.canHitDrones = true
    if (reason === '只够重炮') b.ammo.kin = 1
    if (reason === '冷却中') b.units[ship.tag].weapons[1] = 100
    if (reason === '锁定') ship.lockedDmgBonus = .2
    if (reason === '已由目标判读换序') b.crew!.byTag[ship.tag].actions!.push('target-reading')
    const order = fire()
    expect(order[0]).toBe(reason === '已由目标判读换序' ? 1 : 0)
    expect(mastered()).toEqual([])
  })
})
