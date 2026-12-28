import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import type { UnitSpec, WeaponSpec } from '../src/combat/model'
import { createBattleState } from '../src/combat/foes/state'
import { buildDronePoolsFor, pickFoeDroneTarget } from '../src/combat/combatDrones'
import { initDroneLaunch, releaseDroneLaunch, requeueDroneLaunch } from '../src/combat/droneLaunch'
import { advanceMyCaptureWebs, expireFoeWebs, fireFoeCaptureWeb } from '../src/combat/captureWebs'
import { crewDroneTarget, crewManeuverRange, prepareCrewDroneLaunch } from '../src/combat/crewManeuver'
import { firePlayerPhase } from '../src/combat/playerFire'
import { steerStep, unitSpeedMulOf } from '../src/combat/movement'
import { stepBattle } from '../src/combat/step'

const ctx = buildSimContext()
const bal = ctx.balance.battle
const kit = 'repairkit-mil'
const fighter: WeaponSpec = { label: '战斗机', kind: 'fixed', src: 'drone', artId: 'drone-scout',
  shotDmg: 5, minRangeM: 200, maxRangeM: 6000, hitRate: 1, falloff: 1, reloadMs: 5000 }
const repair: WeaponSpec = { ...fighter, label: '维修机', artId: 'drone-repair-mil', shotDmg: 0,
  minRangeM: 0, maxRangeM: 0, repairDrone: { kitId: kit, armor: 20, hull: 20 } }
const gun: WeaponSpec = { ...fighter, src: 'turret', canHitDrones: true, maxRangeM: 3000 }

function unit(tag: string, side: UnitSpec['side'], weapons: WeaponSpec[]): UnitSpec {
  return { tag, name: tag, side, weapons, foeTactic: null, hp: { s: 0, a: 100, h: 100 }, resists: {}, evasion: 0,
    hitBonus: 0, signatureM: 1, scanResMm: 1, speedMps: 300, agility: .5 }
}

function setup(actions: string[], habits: string[] = [], weapons = [fighter, fighter, repair]) {
  const state = createInitialState({ nowWallMs: 0, seed: 24 })
  state.warehouse.items[kit] = 2
  const me = unit('player', 'me', weapons)
  const ally = unit('ally-1', 'me', [])
  const first = unit('foe-1', 'foe', [gun]), second = unit('foe-2', 'foe', [gun])
  const ours = [me, ally], foes = [first, second]
  const b = createBattleState(me, foes, 0, 2000, [ally])
  b.distanceM = 2000
  b.crew = { source: 'player', byTag: { player: { teamId: 't', shipId: state.shipId, damagePct: 0,
    defensePct: 0, effects: {}, actions, habits } }, events: [] }
  b.units.player!.weapons.fill(0)
  buildDronePoolsFor(ctx, me, b.dronePools = {}, 1, 1)
  initDroneLaunch(b, ours)
  const prepare = () => prepareCrewDroneLaunch(state, b, ours, me, foes, false)
  const fire = (at: number) => {
    b.lastTickGameMs = at
    firePlayerPhase(state, b, ours, foes, me, bal, 10, null, { me: false, foe: false }, u => u, false)
  }
  const range = (max = 7000, meV = 300, foeV = 100) => crewManeuverRange(b, me, foes, bal, meV, foeV, 1000, .1, max)
  return { state, me, ally, first, second, ours, foes, b, prepare, fire, range }
}

describe('舰员机群调度', () => {
  it('伤后使用下一次出舱许可，整批 0、500、1000 毫秒，实际只扣一件组件', () => {
    const { b, state, fire } = setup(['drone-coordination'])
    fire(0)
    expect(b.droneLaunchBy!.player!.q).toEqual(['player:1', 'player:2'])
    b.units['ally-1']!.hp.a = 40
    fire(490)
    expect(b.dronePools!['player:2']!.launched).toBe(false)
    fire(500)
    expect(b.droneLaunchBy!.player!.q).toEqual(['player:1'])
    expect(b.units['ally-1']!.hp.a).toBe(60)
    expect(b.repairDroneBy!.player!.kitsUsed).toBe(1)
    fire(1000)
    expect(b.droneLaunchBy!.player!.q).toEqual([])
    expect(b.stats.meShots).toBe(2)
    expect(state.warehouse.items[kit]).toBe(1)
  })

  it.each(['无技能', '无伤情', '无组件', '已击落', '未就绪', '返队', '无队友', '保留末件'])('%s 不提前放飞', reason => {
    const { state, b, prepare } = setup(reason === '无技能' ? [] : ['drone-coordination', 'supply-check'], ['handoff-zone'])
    if (reason !== '无伤情') b.units['ally-1']!.hp.a = reason === '保留末件' ? 95 : 40
    if (reason === '无组件') state.resupplyFromWarehouse = false
    if (reason === '已击落') b.dronePools!['player:2']!.alive = false
    if (reason === '未就绪') b.units.player!.weapons[2] = 1
    if (reason === '返队') requeueDroneLaunch(b, 'player:2')
    if (reason === '无队友') b.units['ally-1']!.hp = { a: 0, h: 0, s: 0 }
    if (reason === '保留末件') state.warehouse.items[kit] = 1
    const before = structuredClone(b)
    prepare()
    expect(b).toEqual(before)
  })

  it('交接区在同样可出动时先补维修，混合航道按已出舱职能交替', () => {
    const handoff = setup(['drone-observation'], ['handoff-zone'])
    handoff.b.units['ally-1']!.hp.a = 50
    handoff.prepare()
    expect(handoff.b.droneLaunchBy!.player!.q[0]).toBe('player:2')
    const { b, me, prepare } = setup(['drone-weave'], ['drone-lanes'], [fighter, fighter, fighter, repair, repair])
    b.units['ally-1']!.hp.a = 30
    for (const wi of [0, 3, 1, 4, 2]) {
      prepare()
      expect(releaseDroneLaunch(b, me, wi)).toBe(true)
      b.lastTickGameMs += 500
    }
  })

  it('穿插仅让可接敌的战机越过射程不足的队首，保留复活边界', () => {
    const { b, prepare } = setup(['drone-weave'], [], [{ ...fighter, maxRangeM: 500 }, fighter, fighter])
    requeueDroneLaunch(b, 'player:2')
    prepare()
    expect(b.droneLaunchBy!.player!.q).toEqual(['player:1', 'player:0', 'player:2'])
  })

  it('远征补给不足不会挪用仓库，出舱后只从远征账本扣一次', () => {
    const { b, state, prepare, fire } = setup(['drone-coordination'])
    b.units['ally-1']!.hp.a = 30
    b.wormhole = { cardId: 'test', depth: 1, kind: 'node', waves: 1 }
    const supplies = { items: { [kit]: 0 }, carried: {}, consumed: {}, deployed: {}, recovered: {}, leftBehind: {}, found: {} }
    state.wormhole.run = { supplyVersion: 1, supplies, phase: 'inside', depth: 1, nodeIndex: 0, turnsLeft: 1,
      turnsTotal: 1, fleet: [state.shipId], totalMass: 1, bag: [], pendingNode: null, nodesPerLayer: 1 }
    prepare()
    expect(b.droneLaunchBy!.player!.q[0]).toBe('player:0')
    supplies.items[kit] = 1
    fire(0)
    expect(supplies.consumed).toEqual({ [kit]: 1 })
    expect(supplies.items).toEqual({})
    expect(state.warehouse.items[kit]).toBe(2)
  })

  it('观测只给战机选择已入场的残血舰，不覆盖锁定和炮击', () => {
    const { b, me, foes, second } = setup(['drone-observation'])
    b.units[second.tag]!.hp.a = 5
    expect(crewDroneTarget(b, me, fighter, foes)).toBe(second)
    expect(crewDroneTarget(b, me, gun, foes)).toBeUndefined()
    me.lockTargetChance = 1
    expect(crewDroneTarget(b, me, fighter, foes)).toBeUndefined()
    me.lockTargetChance = 0
    b.units[second.tag]!.enteredAtMs = 0
    expect(crewDroneTarget(b, me, fighter, foes)).toBeUndefined()
  })

  it('哨戒临时接防，不能重复响应或动用未出舱机体，威胁解除回原锁', () => {
    const { state, b, me, foes, first, second } = setup(['drone-picket'], [], [fighter, gun])
    const enemy = { s: 0, a: 5, h: 5, alive: true, evasion: 0 }
    b.foeDronePools = { [first.tag]: [{ ...enemy, artId: 'drone-sentry' }], [second.tag]: [{ ...enemy, artId: 'drone-scout' }] }
    b.droneHitAt = { me: 0 }
    b.fx.push({ seq: 1, atMs: 0, tag: second.tag, to: 'ally-1', side: 'foe', src: 'drone', artId: 'drone-scout', hit: true, type: 'kinetic' })
    const pick = () => pickFoeDroneTarget(state, b, foes, b.distanceM, gun, 1, me.tag)?.foeTag
    expect(pick()).toBe(first.tag)
    releaseDroneLaunch(b, me, 0)
    b.droneHitAt.me = b.lastTickGameMs = 10
    b.fx[0]!.atMs = 10
    expect(pick()).toBe(second.tag)
    expect(pick()).toBeUndefined()
    b.droneHitAt.me = b.lastTickGameMs = 6000
    expect(pick()).toBe(first.tag)
  })
})

describe('舰员截击和控距', () => {
  it('截击避开冲锋免疫，配对值守仅在同级威胁间优先拦截袭友者', () => {
    for (const paired of [false, true]) {
      const { state, b, me, ours, foes, first, second } = setup(['intercept-posture'], paired ? ['paired-post'] : [])
      me.myCaptureWeb = { cycleMs: 2000, rangeM: 3800, breakM: 4500, slowMul: .5 }
      b.foeCharges = { [first.tag]: { on: true }, [second.tag]: { on: true } }
      if (!paired) first.foeChargeWebImmune = true
      b.fx.push({ seq: 1, atMs: 0, tag: second.tag, to: 'ally-1', side: 'foe', type: 'kinetic', hit: true })
      advanceMyCaptureWebs(state, b, ours, foes)
      expect(b.myWebs!.player!.targetTag).toBe(second.tag)
      expect(unitSpeedMulOf(second, b, bal, 'foe')).toBe(1)
      expect(unitSpeedMulOf(first, b, bal, 'foe')).toBe(bal.foeChargeMul)
      b.distanceM = 4501
      advanceMyCaptureWebs(state, b, ours, foes)
      expect(unitSpeedMulOf(second, b, bal, 'foe')).toBe(bal.foeChargeMul)
      expect(b.myWebs!.player!.cooldownUntilMs).toBe(2000)
    }
  })

  it('无技能仍按原序施网且不改冲锋倍率', () => {
    const { state, b, me, ours, foes, first, second } = setup([], ['paired-post'])
    me.myCaptureWeb = { cycleMs: 2000, rangeM: 3800, breakM: 4500, slowMul: .5 }
    b.foeCharges = { [second.tag]: { on: true } }
    advanceMyCaptureWebs(state, b, ours, foes)
    expect(b.myWebs!.player!.targetTag).toBe(first.tag)
    b.foeCharges[first.tag] = { on: true }
    expect(unitSpeedMulOf(first, b, bal, 'foe')).toBe(bal.foeChargeMul)
  })

  it('脱网须有控距许可、足够战场和相对速度，跨过 4500 米后恢复计划', () => {
    const { state, b, me, first, foes, range } = setup(['evasive-routing'])
    first.foeCaptureWeb = { slowMul: .5, noThruster: true, noEvasion: true, rangeDownM: 200 }
    fireFoeCaptureWeb(state, b, first, me)
    b.distanceM = 4490
    expect(range()).toBe(2000)
    b.crew!.autoRange = true
    expect(range(4500)).toBe(2000)
    expect(range(7000, 80)).toBe(2000)
    b.distanceM += steerStep(b.distanceM, range(), 300, .1) - 10
    expect(b.distanceM).toBe(4501)
    expireFoeWebs(state, b, foes)
    expect(range()).toBe(2000)
    expect(b.myDesireM).toBe(2000)
  })

  it('退出加力只在真实推进段规避短炮，转向抵消敌方同一步逼近，不改航速', () => {
    const { b, me, range } = setup(['exit-burn'])
    b.crew!.autoRange = true
    expect(range()).toBe(2000)
    me.thrusterBoost = .5
    expect(range()).toBe(3011)
    b.lastTickGameMs = bal.thrusterBoostMs
    expect(range()).toBe(2000)
    b.crew!.byTag.player!.actions = ['skid-turn']
    expect(range()).toBe(2010)
    expect(b.myDesireM).toBe(2000)
    b.units.player!.hp = { a: 0, h: 0, s: 0 }
    expect(range()).toBe(2000)
  })

  it('实际步进中转向仅改变本步目标，手动控距与未学技能保持一致', () => {
    function step(actions: string[], auto: boolean) {
      const { state, b, ours, foes } = setup(actions)
      if (auto) b.crew!.autoRange = true
      for (const foe of foes) foe.speedMps = 100
      stepBattle(state, b, ours, foes, 1000, 7000, bal, 100)
      return { distance: b.distanceM, speed: b.meSpeedMps, plan: b.myDesireM }
    }
    const baseline = step([], true)
    expect(baseline.distance).toBeLessThan(2000)
    expect(step(['skid-turn'], false)).toEqual(baseline)
    expect(step(['skid-turn'], true)).toEqual({ ...baseline, distance: 2000 })
  })
})
