import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState, type BattleState } from '../src/state'
import type { DamageType } from '../src/types'
import type { UnitSpec, WeaponSpec } from '../src/combat/model'
import { firePlayerPhase } from '../src/combat/playerFire'
import { foeRangeEwOf, rangeEwContestOf } from '../src/combat/rangeEw'
import { WEB_BREAK_DIST_M } from '../src/combat/player/factors'

const bal = { ...buildSimContext().balance.battle, hitMin: 0, hitMax: 1 }

function gun(damage = 20, type: DamageType = 'kinetic', extra: Partial<WeaponSpec> = {}): WeaponSpec {
  return { kind: 'gun', label: type, src: 'turret', shotsByType: { [type]: damage },
    hitRate: 1, minRangeM: 0, maxRangeM: 6000, falloff: 1, reloadMs: 1000, ...extra }
}

function fight(seed = 4) {
  const state = createInitialState({ nowWallMs: 0, seed })
  const b: BattleState = {
    startedAtGameMs: 0, lastTickGameMs: 1000, distanceM: 1000, myDesireM: 1000,
    units: {}, ammo: { kin: 100, exp: 100, pla: 100 }, ended: null, fx: [], fxSeq: 0,
    stats: { meShots: 0, meHits: 0, meDmg: 0, foeShots: 0, foeHits: 0 },
    crew: { byTag: {}, events: [], source: 'player' },
  }
  function ship(tag: string, side: UnitSpec['side'], weapons: WeaponSpec[]): UnitSpec {
    const hp = { s: 0, a: 0, h: 1000 }
    b.units[tag] = { tag, name: tag, side, hp: { ...hp }, hpMax: hp, weapons: weapons.map(() => 0) }
    return { tag, name: tag, side, hp, resists: {}, evasion: 0, hitBonus: 0, signatureM: 30,
      scanResMm: 10, speedMps: 100, agility: .3, weapons, foeTactic: null }
  }
  const fleet: UnitSpec[] = [], foes = [ship('a', 'foe', []), ship('b', 'foe', [])]
  function add(actions: string[] = [], habits: string[] = [], weapons = [gun()]) {
    const tag = fleet.length ? 'ally-' + fleet.length : 'player'
    const u = ship(tag, 'me', weapons)
    fleet.push(u)
    const shipId = 'ship-' + tag
    b.myFleet ??= []
    b.myFleet.push({ tag, shipId })
    b.crew!.byTag[tag] = { teamId: 'crew-' + fleet.length, shipId, damagePct: 0, defensePct: 0, effects: {}, actions, habits }
    return u
  }
  function web(tag = 'player') {
    b.meWebDebuffs = { [tag]: { byTag: 'b', atMs: 0, slowMul: .5, noThruster: true, noEvasion: true, rangeDownM: 200 } }
  }
  function fire(awaitingWave = false) {
    const indices: number[] = []
    firePlayerPhase(state, b, fleet, foes, fleet[0], bal, 100, null, { me: false, foe: false }, u => u,
      awaitingWave, { layer: 'h', distanceM: b.distanceM, onShot: s => indices.push(s.index) })
    return indices
  }
  return { state, b, foes, add, web, fire, targets: () => b.fx.map(f => f.to) }
}

function expectReport(b: BattleState, id?: string, source = 'player', beneficiary = source, count = 1) {
  expect(b.crew?.events ?? []).toMatchObject(id ? [{
    skillId: id, shipId: 'ship-' + source, targetShipId: 'ship-' + beneficiary, count,
  }] : [])
}

describe('舰员本轮火控与原装填账', () => {
  it('轻炮先收尾、重炮再选，原顺序与耗弹、随机数、武器下标独立核对', () => {
    for (const learned of [false, true]) {
      const { b, add, fire, targets, state } = fight()
      add(learned ? ['target-reading'] : [], [], [gun(100, 'explosive', { reloadMs: 3000 }), gun()])
      b.units.b.hp.h = 15
      expect(fire()).toEqual(learned ? [1, 0] : [0, 1])
      expect(targets()).toEqual(learned ? ['b', 'a'] : ['a', 'a'])
      expect(b.units.player.weapons).toEqual([3000, 1000])
      expect(fire()).toEqual([])
      expect(b.units.player.weapons).toEqual([2900, 900])
      expect(b.ammo).toEqual({ kin: 99, exp: 99, pla: 100 })
      expect([b.stats.meShots, state.rng.count]).toEqual([2, 4])
      expectReport(b, learned ? 'target-reading' : undefined)
    }
  })

  it('不预读命中，轻炮打空仍扣弹，重炮可正常补射', () => {
    const { b, fire, add, targets } = fight(0)
    add(['target-reading'], [], [gun(100), gun(20, 'kinetic', { hitRate: 0 })])
    b.units.b.hp.h = 15
    expect(fire()).toEqual([1, 0])
    expect(targets()).toEqual(['b', 'b'])
    expect(b.fx.map(f => f.hit)).toEqual([false, true])
    expect([b.ammo.kin, b.units.b.hp.h]).toEqual([98, 0])
    expectReport(b, 'target-reading')
  })

  it('没有可用轻炮、装填未好、炮弹不足、盲区或高抗不足收尾时保留原序', () => {
    for (const reason of ['disabled', 'range', 'cooldown', 'ammo', 'blind', 'resist']) {
      const { b, fire, add, foes } = fight()
      const light = gun()
      add(['target-reading'], [], [gun(100), light])
      b.units.b.hp.h = 15
      if (reason === 'disabled') light.disabled = true
      if (reason === 'range') light.maxRangeM = 500
      if (reason === 'cooldown') b.units.player.weapons[1] = 100
      if (reason === 'ammo') b.ammo.kin = 1
      if (reason === 'blind') light.minRangeM = 2000
      if (reason === 'resist') foes[1].resists.hull = { kinetic: .5 }
      expect(fire()).toEqual(['blind', 'resist'].includes(reason) ? [0, 1] : [0])
      expect(b.ammo.kin).toBe(reason === 'ammo' ? 0 : 100 - b.stats.meShots)
      expectReport(b)
    }
  })

  it('齐射整组换序，不拆组、不重复扣远征库存，缺弹后停火', () => {
    const { b, fire, add } = fight()
    add(['target-reading'], [], [gun(100), gun(20, 'kinetic', { count: 2 })])
    b.units.b.hp.h = 15
    b.ammo.kin = 3
    b.expeditionAmmo = { idsByTag: { player: { kinetic: 'k' } }, stock: { k: 3 }, loaded: { k: 3 } }
    expect(fire()).toEqual([1, 1, 0])
    b.units.player.weapons = [0, 0]
    expect(fire()).toEqual([])
    expect([b.stats.meShots, b.ammo.kin, b.expeditionAmmo.stock.k]).toEqual([3, 0, 0])
    expectReport(b, 'target-reading')
  })

  it('连续六十秒两组武器循环，固定随机序列与分数耗弹按原武器结算', () => {
    const run = (actions: string[]) => {
      const { b, add, state, fire } = fight()
      add(actions, [], [gun(100, 'explosive', { reloadMs: 2900 }), gun(20, 'kinetic', { ammoPerShot: .5, reloadMs: 900 })])
      let reversed = 0
      for (let step = 0; step < 600; step++) {
        b.units.a.hp.h = 1000
        b.units.b.hp.h = 15
        const order = fire()
        if (order.length === 2 && order[0] === 1) reversed++
        b.lastTickGameMs += 100
      }
      expectReport(b, reversed ? 'target-reading' : undefined, 'player', 'player', reversed)
      return { reversed, shots: b.stats.meShots, rolls: state.rng.count, ammo: b.ammo, credit: b.ammoCreditByWeapon }
    }
    const baseline = run([]), trained = run(['target-reading'])
    expect(baseline).toEqual({ reversed: 0, shots: 80, rolls: 160, ammo: { kin: 70, exp: 80, pla: 100 }, credit: undefined })
    expect(trained).toEqual({ ...baseline, reversed: 20 })
  })

  it('混装舰非等波时才整理出舱，机群专用选靶不改舰炮目标或重复放飞', () => {
    const { b, add, fire, targets } = fight()
    const drone = { ...gun(), src: 'drone' as const, kind: 'fixed' as const, shotDmg: 10 }
    add(['drone-observation', 'drone-weave'], [], [gun(), { ...drone, maxRangeM: 500 }, drone])
    b.units.b.hp.h = 100
    const pool = { alive: true, s: 0, a: 0, h: 10, evasion: 0, launched: false }
    b.dronePools = { 'player:1': { ...pool }, 'player:2': { ...pool } }
    b.droneLaunchBy = { player: { q: ['player:1', 'player:2'], nextAtMs: 0, gapMs: 500 } }
    expect(fire(true)).toEqual([])
    expect(b.droneLaunchBy.player.q).toEqual(['player:1', 'player:2'])
    expect(fire()).toEqual([0, 2])
    expect(targets()).toEqual(['a', 'b'])
    expect(b.droneLaunchBy.player.q).toEqual(['player:1'])
    expect([b.ammo.kin, b.stats.meShots]).toEqual([99, 2])
    expect(b.crew!.events.filter(e => e.skillId === 'drone-observation')).toMatchObject([{ count: 1 }])
  })

  it('仅实破护盾后本舰适甲弹或翼舰接手，之前已无盾、无甲及不适甲均不触发', () => {
    for (const mode of ['own', 'wing', 'noShield', 'noArmor', 'kinetic', 'miss']) {
      const { b, fire, add, targets } = fight(14)
      const first = gun(10, 'kinetic', { hitRate: mode === 'miss' ? 0 : 1 })
      const second = gun(20, mode === 'kinetic' ? 'kinetic' : 'explosive')
      b.units.b.hp = { s: mode === 'noShield' ? 0 : 5, a: mode === 'noArmor' ? 0 : 200, h: 400 }
      if (mode === 'wing') {
        add([], [], [first])
        add(['wing-anchor'], [], [second])
      } else add(['firing-solution'], [], [first, second])
      fire()
      expect(targets()).toEqual(['b', ['own', 'wing'].includes(mode) ? 'b' : 'a'])
      expect(b.stats.meShots).toBe(2)
      if (mode === 'wing') expectReport(b, 'wing-anchor', 'ally-1')
      else expectReport(b, mode === 'own' ? 'firing-solution' : undefined)
    }
  })

  it('破盾和友舰集火不跨开火阶段，战斗快照无需保留本轮标记', () => {
    const { b, fire, add, targets } = fight(14)
    add()
    const ally = add(['wing-anchor'], ['crossfire'])
    b.units[ally.tag].weapons[0] = 100
    b.units.b.hp = { s: 5, a: 200, h: 400 }
    expect(fire()).toEqual([0])
    expect(b.units.b.hp.s).toBe(0)
    b.lastTickGameMs += 100
    expect(fire()).toEqual([0])
    expect(targets()).toEqual(['b', 'a'])
    expectReport(b)
  })
})

describe('战报只记录实际执行的换序或换靶', () => {
  it('只换序、只换靶和同时改变均记一次，顺序与原目标都相同不记', () => {
    for (const seed of [4, 14]) for (const heavyFirst of [false, true]) {
      const { b, add, fire, targets } = fight(seed)
      add(['target-reading'], [], heavyFirst ? [gun(100), gun()] : [gun(), gun(100)])
      b.units.b.hp.h = 15
      expect(fire()).toEqual(heavyFirst ? [1, 0] : [0, 1])
      expect(targets()).toEqual(['b', 'a'])
      expectReport(b, heavyFirst || seed === 4 ? 'target-reading' : undefined)
    }
  })

  it('虽已排好轻炮优先，前一组武器击沉末舰后未执行的换序不记', () => {
    const { b, add, fire } = fight()
    add(['target-reading'], [], [gun(20, 'kinetic', { canHitDrones: true }), gun(100), gun()])
    b.units.a.hp.h = 0
    b.units.b.hp.h = 10
    expect(fire()).toEqual([0])
    expect(b.ammo.kin).toBe(99)
    expectReport(b)
  })

  it('同一目标、缺弹、等波及不可射击不记，多个偏好只记实际采用的一项', () => {
    for (const mode of ['same', 'empty', 'wave', 'range', 'changed']) {
      const { b, add, fire, web } = fight(mode === 'same' ? 14 : 4)
      add(['signal-reading', 'watch-battery'], ['last-look'], [gun(90, 'kinetic', { count: 3 })])
      web()
      b.foeCharges = { b: { on: true } }
      if (mode === 'empty') b.ammo.kin = 2
      if (mode === 'range') b.distanceM = 7000
      fire(mode === 'wave')
      expect(b.stats.meShots).toBe(['same', 'changed'].includes(mode) ? 3 : 0)
      expectReport(b, mode === 'changed' ? 'signal-reading' : undefined)
    }
  })

  it('机群观测以开火前的首个合格目标为准，原靶、锁定、普通随机选靶不记', () => {
    for (const mode of ['first', 'locked', 'random', 'incoming', 'changed']) {
      const { b, add, fire, targets } = fight(14)
      const w = gun(20, 'kinetic', { src: 'drone', kind: 'fixed', shotDmg: 20 })
      const unit = add(['drone-observation'], [], [w])
      b.dronePools = { 'player:0': { alive: true, s: 0, a: 0, h: 10, evasion: 0 } }
      if (mode !== 'random') b.units[mode === 'first' ? 'a' : 'b'].hp.h = 10
      if (mode === 'locked') unit.lockedDmgBonus = .1
      if (mode === 'incoming') b.units.a.enteredAtMs = b.lastTickGameMs
      fire()
      expect(targets()).toEqual([['first', 'locked'].includes(mode) ? 'a' : 'b'])
      expectReport(b, mode === 'changed' ? 'drone-observation' : undefined)
    }
  })

  it('哨戒标记随实际防空齐射只记一次，缺弹或没有可替代敌机不记', () => {
    for (const mode of ['changed', 'empty', 'single']) {
      const { b, add, fire } = fight()
      add(['drone-picket'], [], [gun(20, 'kinetic', { canHitDrones: true, count: 2 }),
        gun(20, 'kinetic', { src: 'drone', kind: 'fixed', shotDmg: 20 })])
      add([], [], [])
      b.units.player.weapons[1] = 1000
      const pool = { alive: true, s: 0, a: 0, h: 100, evasion: 0, artId: 'drone-scout' }
      b.dronePools = { 'player:1': { ...pool, launched: true } }
      b.foeDronePools = { b: [{ ...pool }] }
      if (mode !== 'single') b.foeDronePools.a = [{ ...pool, artId: 'drone-sentry' }]
      if (mode === 'empty') b.ammo.kin = 1
      b.droneHitAt = { me: b.lastTickGameMs }
      b.fx.push({ seq: b.fxSeq++, atMs: b.lastTickGameMs, side: 'foe', tag: 'b', to: 'ally-1',
        src: 'drone', artId: 'drone-scout', type: 'kinetic', hit: true })
      fire()
      expect(b.stats.meShots).toBe(mode === 'empty' ? 0 : 2)
      expectReport(b, mode === 'changed' ? 'drone-picket' : undefined)
    }
  })
})

describe('舰员电子战、协同与选敌习惯', () => {
  it('只采信有效施网，断网距离、来源未进场及死亡均撤销', () => {
    for (const mode of ['signal', 'habit', 'far', 'incoming', 'dead', 'none']) {
      const { b, add, fire, web, targets } = fight()
      add(mode === 'habit' ? [] : ['signal-reading'], mode === 'habit' ? ['last-look'] : [])
      if (mode !== 'none') web()
      if (mode === 'far') b.distanceM = WEB_BREAK_DIST_M + 1
      if (mode === 'incoming') b.units.b.enteredAtMs = b.lastTickGameMs
      if (mode === 'dead') b.units.b.hp.h = 0
      fire()
      expect(targets()).toEqual([['signal', 'habit'].includes(mode) ? 'b' : 'a'])
      expectReport(b, mode === 'signal' ? 'signal-reading' : mode === 'habit' ? 'last-look' : undefined)
    }
  })

  it('频谱员共享自身所受网，失去来源或接收舰未入队即恢复原选择', () => {
    for (const mode of ['active', 'lost', 'bare', 'untrained']) {
      const { b, add, fire, web, targets } = fight()
      add(mode === 'untrained' ? [] : ['spectrum-watch'], [], [])
      const ally = add()
      if (mode === 'lost') b.units.player.hp.h = 0
      if (mode === 'bare') delete b.crew!.byTag[ally.tag]
      web()
      fire()
      expect(targets()).toEqual([mode === 'active' ? 'b' : 'a'])
      expectReport(b, mode === 'active' ? 'spectrum-watch' : undefined, 'player', 'ally-1')
    }
  })

  it('频谱员亲自反击友舰的施网源，受益方保留友舰身份', () => {
    const { b, add, fire, web, targets } = fight()
    add(['spectrum-watch'])
    const ally = add([], [], [])
    web(ally.tag)
    fire()
    expect(targets()).toEqual(['b'])
    expectReport(b, 'spectrum-watch', 'player', ally.tag)
  })

  it('按逐舰记录找干扰源和最强干扰，净压制为零、只有全局值或模拟总量不虚构来源', () => {
    for (const mode of ['signal', 'habit', 'strongest', 'share', 'global', 'zero', 'simulation']) {
      const { b, foes, add, fire, targets } = fight()
      if (mode === 'share') add(['spectrum-watch'], [], [])
      add(mode === 'strongest' ? ['ghost-channel'] : ['habit', 'share'].includes(mode) ? [] : ['signal-reading'],
        mode === 'habit' ? ['last-look'] : [])
      if (mode === 'strongest') foes[0].rangeEwStrength = 10
      foes[1].rangeEwStrength = 50
      b.rangeEwVersion = 1
      b.rangeEw = rangeEwContestOf([], foes.map(foeRangeEwOf), mode === 'simulation' ? { foe: 1000 } : undefined)
      if (mode === 'global') b.rangeEw.foe = []
      if (mode === 'zero') b.rangeEw.meCut = 0
      fire()
      expect(targets()).toEqual([['global', 'zero', 'simulation'].includes(mode) ? 'a' : 'b'])
      if (mode === 'share') expectReport(b, 'spectrum-watch', 'player', 'ally-1')
      else if (mode === 'strongest') expectReport(b, 'ghost-channel')
      else expectReport(b, mode === 'signal' ? 'signal-reading' : mode === 'habit' ? 'last-look' : undefined)
    }
  })

  it('同轮击沉干扰舰后重新核对剩余贡献，不沿用已被抵消的压制', () => {
    const { b, foes, add, fire, targets } = fight(14)
    foes[0].rangeEwStrength = 5
    foes[1].rangeEwStrength = 60
    b.rangeEwVersion = 1
    b.units.b.hp.h = 10
    const extra = { ...foes[0], tag: 'c', rangeEwStrength: 0 }
    foes.unshift(extra)
    b.units.c = { ...b.units.a, tag: 'c', hp: { ...b.units.a.hp } }
    b.rangeEw = rangeEwContestOf([{ ...foeRangeEwOf(extra), id: 'me', total: 30 }], foes.map(foeRangeEwOf))
    add(['ghost-channel'], [], [gun(), gun()])
    fire()
    expect(targets()).toEqual(['b', 'c'])
  })

  it('求援只给一艘能开火的接应舰一组攻击，能自救时不接管', () => {
    for (const mode of ['assist', 'self', 'out', 'empty']) {
      const { b, add, fire, web, targets } = fight()
      add([], [], [gun(20, 'kinetic', { maxRangeM: mode === 'self' ? 2000 : 500 })])
      add(['shared-timing'], [], [gun(20, 'explosive', { maxRangeM: mode === 'out' ? 500 : 2000 })])
      add(['shared-timing'], [], [gun(), gun()])
      if (mode === 'empty') b.ammo.exp = 0
      web()
      fire()
      expect(targets()).toEqual(mode === 'self' ? ['a', 'a', 'a', 'a'] : mode === 'assist' ? ['b', 'a', 'a'] : ['b', 'a'])
      expectReport(b, mode === 'self' ? undefined : 'shared-timing', mode === 'assist' ? 'ally-1' : 'ally-2', 'player')
    }
  })

  it('队形判读只接打存活友舰正在维持的网', () => {
    for (const active of [true, false]) {
      const { b, add, fire, targets } = fight()
      add([], [], []).myCaptureWeb = { cycleMs: 2000, slowMul: .5, rangeM: 2000, breakM: 3000 }
      add(['formation-reading'])
      b.foeWebDebuffs = { b: { byTag: 'player', atMs: 0, noThruster: true, noEvasion: true, slowMul: .5 } }
      b.myWebs = { player: { targetTag: 'b', cooldownUntilMs: 0 } }
      if (!active) b.units.player.hp.h = 0
      fire()
      expect(targets()).toEqual([active ? 'b' : 'a'])
      expectReport(b, active ? 'formation-reading' : undefined, 'ally-1')
    }
  })

  it('选敌习惯不因敌舰擦伤而集火，当前武器无法收尾或原目标也可击沉时保留原目标', () => {
    for (const [primary, rival] of [[1000,999], [1000,100], [15,10]]) {
      const { b, add, fire, targets } = fight(4)
      add([], ['soft-target'])
      b.units.a.hp.h = primary
      b.units.b.hp.h = rival
      fire()
      expect(targets()).toEqual(['a'])
      expect(b.crew!.events).toEqual([])
    }
  })

  it('即使大炮能一轮击沉对手，收尾习惯也只在对手总耐久剩余一成以内才接管', () => {
    for (const hp of [100,101]) {
      const { b, add, fire, targets } = fight(4)
      add([], ['soft-target'], [gun(200)])
      b.units.b.hp.h = hp
      fire()
      expect(targets()).toEqual([hp === 100 ? 'b' : 'a'])
      expectReport(b, hp === 100 ? 'soft-target' : undefined)
    }
  })

  it('提前量夹定只在换靶可提高至少十五个百分点命中率时改变决定', () => {
    for (const evasion of [.01, .149, .15, .2]) {
      const { b, foes, add, fire, targets } = fight(4)
      add(['lead-bracket'])
      foes[0].evasion = evasion
      fire()
      expect(targets()).toEqual([evasion >= .15 ? 'b' : 'a'])
      expectReport(b, evasion >= .15 ? 'lead-bracket' : undefined)
    }
  })

  it('判读命中、拦截冲锋、软目标收尾和本轮友舰集火各自改变自动目标', () => {
    for (const id of ['lead-bracket', 'watch-battery', 'soft-target', 'crossfire']) {
      const { b, foes, add, fire, targets } = fight(id === 'crossfire' ? 14 : 4)
      if (id === 'crossfire') add()
      const habit = ['soft-target', 'crossfire'].includes(id)
      add(habit ? [] : [id], habit ? [id] : [])
      if (id === 'lead-bracket') foes[0].evasion = .8
      if (id === 'watch-battery') b.foeCharges = { b: { on: true } }
      if (id === 'soft-target') b.units.b.hp.h = 15
      fire()
      expect(targets()).toEqual(id === 'crossfire' ? ['b', 'b'] : ['b'])
      expectReport(b, id, id === 'crossfire' ? 'ally-1' : 'player')
    }
  })

  it('无队、空档案和概率锁定均保持同种子原顺序和耗弹，防空先于反击', () => {
    for (const lock of [0, .5, 1]) {
      const run = (mode: string) => {
        const { b, add, fire, web, targets, state } = fight(14)
        const unit = add(['target-reading', 'signal-reading'], ['soft-target'], [gun(100), gun()])
        if (lock) { unit.lockedDmgBonus = .1; unit.lockTargetChance = lock }
        if (mode === 'bare') delete b.crew
        if (mode === 'empty') b.crew!.byTag.player.teamId = ''
        if (mode === 'noSkills') { delete b.crew!.byTag.player.actions; delete b.crew!.byTag.player.habits }
        web()
        b.units.b.hp.h = 15
        const shots = fire()
        expectReport(b)
        return [shots, targets(), b.ammo, b.stats, state.rng.count]
      }
      expect(run('empty')).toEqual(run('bare'))
      expect(run('noSkills')).toEqual(run('bare'))
      if (lock) expect(run('trained')).toEqual(run('bare'))
    }
    const { b, add, fire, web } = fight()
    add(['signal-reading'], [], [gun(20, 'kinetic', { canHitDrones: true })])
    web()
    b.droneHitAt = { me: 1000 }
    b.foeDronePools = { a: [{ alive: true, s: 0, a: 0, h: 100, evasion: 0 }] }
    fire()
    expect(b.fx).toMatchObject([{ to: 'a', pd: true }])
    expectReport(b)
  })
})
