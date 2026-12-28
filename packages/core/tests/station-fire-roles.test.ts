import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { createBattleState } from '../src/combat/foes/state'
import { CrewTargeting } from '../src/combat/crewTargeting'
import { advanceMyCaptureWebs } from '../src/combat/captureWebs'
import { firePlayerPhase } from '../src/combat/playerFire'
import { buildDronePoolsFor } from '../src/combat/combatDrones'
import { stationEngagementPlan } from '../src/combat/stationFirePlan'
import type { UnitSpec, WeaponSpec } from '../src/combat/model'

const ctx = buildSimContext('zh'), bal = ctx.balance.battle
const gun: WeaponSpec = { label: '炮', kind: 'gun', src: 'turret', minRangeM: 0, maxRangeM: 4000,
  reloadMs: 2000, hitRate: .6, falloff: 1, count: 4, shotsByType: { kinetic: 200 } }
const laser: WeaponSpec = { label: '激光', kind: 'beam', src: 'laser', minRangeM: 0, maxRangeM: 8000,
  reloadMs: 2000, hitRate: 1, falloff: 1, shotDmg: 80 }

function scenario(skill = '', weapon = gun) {
  const state = createInitialState({ seed: 4, nowWallMs: 0 })
  const unit = (tag: string, side: UnitSpec['side'], weapons: WeaponSpec[]): UnitSpec => ({
    tag, side, name: tag, weapons, hp: { s: 0, a: 0, h: 1000 }, resists: {}, evasion: 0, hitBonus: 0,
    scanResMm: 10, signatureM: 20, speedMps: 100, agility: .5, foeTactic: null,
  })
  const me = unit('player', 'me', [{ ...weapon }]), ally = unit('ally-1', 'me', [{ ...laser }])
  const a = unit('a', 'foe', []), c = unit('c', 'foe', []), fleet = [me, ally], foes = [a, c]
  const b = createBattleState(me, foes, 0, 1000, [ally])
  b.lastTickGameMs = 5000
  b.distanceM = 1000
  b.myFleet = fleet.map(u => ({ tag: u.tag, shipId: u.tag }))
  b.ammo = { kin: 20, pla: 20, exp: 20 }
  b.crew = { source: 'station', autoRange: true, events: [], byTag: {} }
  for (const [i, u] of fleet.entries()) {
    b.units[u.tag].weapons.fill(0)
    const skills = !i && skill ? [skill] : []
    b.crew.byTag[u.tag] = { shipId: u.tag, teamId: 'crew-' + (i + 1), defensePct: 0, damagePct: 0,
      effects: {}, actions: skills, masteries: [...skills] }
  }
  const target = () => new CrewTargeting(b, fleet, foes)
  const fire = () => firePlayerPhase(state, b, fleet, foes, me, bal, 10, null, { me: false, foe: false }, u => u, false)
  const hitAlly = () => b.fx.push({ seq: b.fxSeq++, tag: c.tag, side: 'foe', to: ally.tag, atMs: 4900,
    hit: true, dmg: 5, type: 'kinetic' })
  return { state, b, me, ally, a, c, fleet, foes, target, fire, hitAlly, events: b.crew.events }
}

describe('空间站火力分工与指令优先级', () => {
  it.each(['分工', '普通玩家', '手动交距', '锁定', '没有弹药', '未到场', '原目标能收尾'])('激光协同动能，%s', reason => {
    const { b, me, ally, a, c, target } = scenario()
    c.evasion = .65
    b.units.a.hp.s = 400
    if (reason === '普通玩家') b.crew!.source = 'player'
    if (reason === '手动交距') delete b.crew!.autoRange
    if (reason === '锁定') me.lockTargetChance = ally.lockTargetChance = 1
    if (reason === '没有弹药') b.ammo.pla = b.ammo.kin = 0
    if (reason === '未到场') b.units.c.enteredAtMs = b.lastTickGameMs
    if (reason === '原目标能收尾') {
      b.units.a.hp = { s: 0, a: 0, h: 10 }
      b.units.c.hp.h = 10
    }
    const t = target()
    expect(t.choose(ally, 0, 'plasma', a, undefined, ally, bal, 1, 80)?.foe).toBe(reason === '分工' ? c : undefined)
    if (reason !== '未到场') expect(t.choose(me, 0, 'kinetic', c, undefined, me, bal, 1, 200)?.foe)
      .toBe(reason === '分工' ? a : undefined)
  })
  it('导弹优先打露甲目标，分工不记入任何一个队的进阶', () => {
    const { b, me, a, c, target, events } = scenario('', { ...gun, src: 'missile', shotsByType: { explosive: 200 } })
    a.evasion = .6
    b.units.c.hp.a = 300
    expect(target().choose(me, 0, 'explosive', a, undefined, me, bal, 1, 200)?.foe).toBe(c)
    expect(events).toEqual([])
  })
  it.each(['低把握', '友军集火', '刚被友军打中', '保留动能破盾', '受网', '冲锋', '直接收尾', '停用'])('目标判读尊重%s', reason => {
    const { b, me, ally, a, c, target } = scenario('target-reading')
    const t = target()
    b.units.c.hp.h = reason === '低把握' ? 180 : 80
    if (reason === '友军集火') t.record(ally, a, false)
    if (reason === '刚被友军打中') {
      b.units.a.hp.h -= 20
      b.fx.push({ seq: b.fxSeq++, side: 'me', tag: ally.tag, to: 'a', atMs: 4900, hit: true, dmg: 20, type: 'kinetic' })
    }
    if (reason === '保留动能破盾') b.units.a.hp.s = 300
    if (reason === '受网') b.foeWebDebuffs = { a: { byTag: ally.tag, atMs: 0, noThruster: true, noEvasion: true, slowMul: .5 } }
    if (reason === '冲锋') b.foeCharges = { a: { on: true } }
    if (reason === '停用') delete b.crew!.byTag.player.masteries
    expect(t.choose(me, 0, 'kinetic', a, undefined, me, bal, 1, 200)?.foe).toBe(reason === '直接收尾' ? c : undefined)
  })
  it('协同时序只支援一次真实破盾，不能借用旧目标', () => {
    const { b, me, ally, a, c, target } = scenario('shared-timing', { ...gun, src: 'missile', shotsByType: { explosive: 200 } })
    b.units.a.hp.s = 100
    b.units.c.hp.a = 200
    const t = target(), choose = () => t.choose(me, 0, 'explosive', a, undefined, me, bal, 1, 200)
    expect(choose()).toBeUndefined()
    t.record(ally, c, true)
    expect(choose()).toMatchObject({ foe: c, mastery: true, targetTag: ally.tag })
    expect(choose()).toBeUndefined()
  })
  it('信号判读射程不足时可由友舰反击真实施网舰', () => {
    const { b, me, ally, a, c, target } = scenario('signal-reading')
    me.weapons[0].maxRangeM = 500
    b.meWebDebuffs = { [ally.tag]: { byTag: 'c', atMs: 4900, rangeDownM: 200, noThruster: true, noEvasion: true, slowMul: .5 } }
    const t = target()
    expect(t.choose(ally, 0, 'plasma', a, undefined, ally, bal, 1, 80)).toMatchObject({ foe: c, mastery: true, sourceTag: me.tag })
    expect(t.choose(ally, 0, 'plasma', a, undefined, ally, bal, 1, 80)).toBeUndefined()
  })
  it.each(['支援', '过期', '免疫', '未学', '未进阶', '手动'])('捕获网仅改选能实际威胁友舰的目标，%s', reason => {
    const { state, b, me, c, fleet, foes, hitAlly, events } = scenario('intercept-posture')
    me.myCaptureWeb = { cycleMs: 2000, rangeM: 3800, breakM: 4500, slowMul: .5 }
    hitAlly()
    if (reason === '过期') b.fx[0].atMs -= 3000
    if (reason === '免疫') c.interceptorImmuneToWeb = true
    if (reason === '未学') delete b.crew!.byTag.player.actions
    if (reason === '未进阶') delete b.crew!.byTag.player.masteries
    if (reason === '手动') delete b.crew!.autoRange
    advanceMyCaptureWebs(state, b, fleet, foes)
    expect(b.myWebs?.player.targetTag).toBe(reason === '支援' ? 'c' : 'a')
    expect(events[0]?.masteryCount).toBe(reason === '支援' ? 1 : undefined)
  })
  it.each(['支援', '损毁', '无实修', '修复为零', '已失效', '无进阶'])('混编无人机按本队实际维修记录掩护，%s', reason => {
    const { b, me, ally, fire, hitAlly, events } = scenario('drone-coordination')
    me.weapons = [
      { ...laser, kind: 'fixed', src: 'drone', artId: 'drone-scout', fixedType: 'kinetic' },
      { ...laser, kind: 'fixed', src: 'drone', artId: 'drone-repair-mil', shotDmg: 0,
        repairDrone: { kitId: 'repairkit-mil', armor: 20, hull: 20 } },
    ]
    b.units.player.weapons = [0, 1000]
    b.units[ally.tag].weapons.fill(10000)
    buildDronePoolsFor(ctx, me, b.dronePools = {}, 1, 1)
    hitAlly()
    if (reason !== '无实修') b.fx.push({ seq: b.fxSeq++, side: 'me', tag: 'player', src: 'drone',
      atMs: reason === '已失效' ? 100 : 4900, type: 'kinetic', hit: true, to: ally.tag,
      repair: { droneIndex: 1, armor: reason === '修复为零' ? 0 : 5, hull: 0 } })
    if (reason === '损毁') b.dronePools!['player:1'].alive = false
    if (reason === '无进阶') delete b.crew!.byTag.player.masteries
    fire()
    expect(b.fx.at(-1)?.to).toBe(reason === '支援' ? 'c' : 'a')
    expect(events[0]?.masteryCount).toBe(reason === '支援' ? 1 : undefined)
    expect(b.stats.meShots).toBe(1)
    expect(stationEngagementPlan(b, [me], bal)).toBeDefined()
    b.dronePools!['player:0'].alive = false
    expect(stationEngagementPlan(b, [me], bal)).toBeUndefined()
  })
})
