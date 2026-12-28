import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { addModule, fitModule } from '../src/equipment'
import { enumerateShipUnits } from '../src/combat/foeCard'
import { startFleetBattleFor } from '../src/combat/startFleet'
import { isFoeEngageable } from '../src/combat/combatDrones'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { stationCrewShip, stationSecurityResolve } from '../src/playerStation/gameShips'
import { advanceStationCrew, CREW_QUALIFICATION_MS, markCrewDuty, stationCrewCommand } from '../src/playerStation/crew'
import { STATION_SECURITY_SOURCES } from '../src/playerStation/securityModel'
import { resultOf } from '../src/playerStation/securitySave'
import { PIRATE_SCALE, PIRATE_WAVES, SHIPS } from '../src/playerStation/pirateDirectorFleet'
import { pirateBattle, pirateBattleResult, pirateStepMs, settlePirateTarget } from '../src/playerStation/pirateBattle'

const ctx = buildSimContext()
const [harbor, post, platform] = STATION_SECURITY_SOURCES.map(s => s.id)
const options = { owned: 'guard', reinforced: false, supplyCut: false } as const
const raid = (action: number, wave = 0) => ({ ...options, pirate: { action, wave } })
const clear = { ...options, stronghold: true }
const ammo = 'ammo-kinetic-l'

function guard(count = 1, guns = 5) {
  const s = createInitialState({ seed: 20261224, nowWallMs: 0 })
  const g = s.playerStation = createPlayerStationGame()
  g.active = true
  s.standingsEarned = { dsi: 100 }
  for (const skill of ctx.skills.values()) s.skills.trained[skill.id] = 5
  const yes = () => true
  const host = { ready: yes, personAvailable: yes, teamAvailable: yes, trainingReady: yes,
    residents: () => Array.from({ length: 48 }, (_, i) => i),
    ship: (id: string) => stationCrewShip(s, ctx, id), claimShip: yes, releaseShip() {} }
  const roster = Array.from({ length: count }, () => {
    const shipId = addShipToFleet(s, 'sh-hammerhead')
    for (const id of [...Array(guns).fill('mod-turret-kin-2'), 'mod-prop-2', 'mod-shield-ext-2', 'mod-armor-plate-2']) {
      addModule(s, id, 1)
      expect(fitModule(s, id, ctx, { shipId }).ok).toBe(true)
    }
    expect(stationCrewCommand(g.crew, host, { kind: 'create', shipId }).ok).toBe(true)
    advanceStationCrew(g.crew, host, CREW_QUALIFICATION_MS)
    expect(markCrewDuty(g.crew, g.crew.teams.at(-1)!.id, 'guard')).toBe(true)
    g.shipLocks[shipId] = 'security'
    return shipId
  })
  g.security.guard = { shipIds: roster, teamIds: g.crew.teams.map(t => t.id), paused: false }
  s.warehouse.items = { [ammo]: 10_000 }
  s.rng = { seed: 20261224, count: 0 }
  const fight = (action: number, wave = 0) => stationSecurityResolve(s, ctx, roster, post, {}, raid(action, wave))
  return { s, g, roster, fight }
}

describe('空间站海盗战斗', () => {
  it('十六项行动按指定波次单独入场，原异常和舰表保持不变', () => {
    const { s } = guard()
    const original = ctx.anomalies.get(post)!
    const before = structuredClone(original)
    expect(PIRATE_WAVES).toHaveLength(16)
    for (const [action, waves] of PIRATE_WAVES.entries()) for (const [wave, size] of waves.entries()) {
      const e = pirateBattle(s, ctx, post, raid(action, wave))
      const units = enumerateShipUnits(e.card, 0)
      expect(e.ctx.anomalies.get(post)).toBe(e.card)
      expect(e.card.waves).toEqual([{ units: size, hpShare: 1 }])
      expect(new Set(units.map(u => u.tag)).size).toBe(size)
      expect(units.filter(u => !u.escort).map(u => u.tag)).toEqual([e.target!.tag])
      expect(units[0].slot.ship.id).toBe('foe-pirate-' + e.target!.hull)
      for (const { slot } of units) {
        expect(slot.ship).toBe(ctx.foeShips!.get(slot.ship.id))
        expect(slot).toMatchObject({ hpMul: PIRATE_SCALE[action], dmgMul: PIRATE_SCALE[action] })
      }
    }
    expect(ctx.anomalies.get(post)).toBe(original)
    expect(original).toEqual(before)
    for (const invalid of [raid(-1), raid(16), raid(1.5), raid(13, -1), raid(13, 2), { ...raid(0), stronghold: true }]) {
      expect(() => pirateBattle(s, ctx, post, invalid)).toThrow()
    }
  })

  it('同型护卫不能替代接力艇，三十秒到点撤走，剩余护卫不重生', () => {
    const { s, roster } = guard()
    const e = pirateBattle(s, ctx, post, raid(1))
    const state = { ...s, playerStation: undefined, shipId: roster[0] }
    const battle = startFleetBattleFor(state, e.ctx, roster, post, 0)!
    const [main, escort] = enumerateShipUnits(e.card, 0)
    expect(main.slot.ship).toBe(escort.slot.ship)
    const screen = battle.units[escort.tag]
    screen.hp = { s: 0, a: 0, h: 0 }
    expect(pirateBattleResult(battle, e)).toEqual({ objective: false, destroyed: 1 })
    battle.lastTickGameMs = 29_990
    expect(pirateStepMs(battle, e)).toBe(10)
    settlePirateTarget(battle, e)
    expect(battle.units[main.tag]).toBeDefined()
    battle.lastTickGameMs += 10
    settlePirateTarget(battle, e)
    expect(battle.units[main.tag]).toBeUndefined()
    expect(enumerateShipUnits(e.card, 0).map(u => u.tag)).toEqual([escort.tag])
    expect(battle.units[escort.tag]).toBe(screen)
    expect(battle.ended).toBe('me')
    expect(pirateBattleResult(battle, e)).toEqual({ objective: false, destroyed: 1 })
  })

  it('自动指挥先锁任务舰，破盾后重新选择目标，手动交距仍按原选靶规则', () => {
    const { s, roster } = guard()
    const e = pirateBattle(s, ctx, post, raid(8))
    for (const manual of [false, true]) {
      const state = { ...structuredClone(s), playerStation: undefined, shipId: roster[0] }
      if (manual) state.fleetRange = { shipIds: roster, desireM: 2000 }
      const battle = startFleetBattleFor(state, e.ctx, roster, post, 0, undefined, undefined, undefined, false, 1, undefined, null)!
      pirateStepMs(battle, e)
      const targets = enumerateShipUnits(e.card, 0).filter(u => isFoeEngageable(battle, u.tag))
      if (manual) {
        expect(battle.myDesireM).toBe(2000)
        expect(targets).toHaveLength(8)
      } else {
        expect(targets.map(t => t.tag)).toEqual([e.target!.tag])
        battle.units[e.target!.tag].hp.s = 0
        battle.lastTickGameMs = 1000
        pirateStepMs(battle, e)
        expect(enumerateShipUnits(e.card, 0).every(u => isFoeEngageable(battle, u.tag))).toBe(true)
      }
    }
  })

  it('实战守住警戒但干扰舰带走情报，战果、耗材、存档与隔离上下文独立', () => {
    const { s, fight } = guard(2)
    const before = structuredClone(s), original = ctx.anomalies.get(post)
    const result = fight(8)
    expect(result).toMatchObject({ outcome: 'victory', objective: false, destroyed: 7, reward: {} })
    expect(result.durationMs).toBeGreaterThan(30_000)
    expect(result.ammoUsed![ammo]).toBeGreaterThan(0)
    expect(resultOf(structuredClone(result))).toEqual(result)
    expect(fight(8)).toEqual(result)
    expect(s).toEqual(before)
    expect(ctx.anomalies.get(post)).toBe(original)
  })

  it('实战击沉登陆艇之后失守，保留截获与实际消耗', () => {
    const { s, fight } = guard()
    s.rng = { seed: 1, count: 0 }
    const result = fight(9)
    expect(result).toMatchObject({ outcome: 'defeat', objective: true, reward: {} })
    expect(result.destroyed).toBeGreaterThan(0)
    expect(result.destroyed).toBeLessThan(10)
    expect(result.ammoUsed![ammo]).toBeGreaterThan(0)
  })

  it('单艇完成观察直接脱离，不产生残骸或物资', () => {
    const { fight } = guard(1, 0)
    expect(fight(0)).toMatchObject({ outcome: 'defeat', durationMs: 30_000, destroyed: 0, objective: false,
      ammoUsed: {}, reward: {} })
  })

  it.each([[9, 0], [10, 0], [14, 1]])('行动 %s 第 %s 波的登陆或破坏需要在场满一分钟', (action, wave) => {
    const { s, roster } = guard()
    const e = pirateBattle(s, ctx, platform, raid(action, wave))
    const b = startFleetBattleFor({ ...s, playerStation: undefined, shipId: roster[0] }, e.ctx, roster, platform, 0)!
    b.lastTickGameMs = 59_990
    settlePirateTarget(b, e)
    expect(b.units[e.target!.tag]).toBeDefined()
    expect(pirateStepMs(b, e)).toBe(10)
    b.lastTickGameMs += 10
    settlePirateTarget(b, e)
    expect(b.units[e.target!.tag]).toBeUndefined()
    expect(b.ended).toBeNull()
    expect(pirateBattleResult(b, e)).toEqual({ objective: false, destroyed: 0 })
  })

  it('反扑在第三波击退头目时提前结束，前两波的重舰仍按普通目标接战', () => {
    const { s, fight } = guard(4)
    expect(fight(15)).toMatchObject({ outcome: 'victory', objective: true, destroyed: 8 })
    s.rng = { seed: 2, count: 0 }
    const result = fight(15, 2)
    expect(result).toMatchObject({ outcome: 'victory', objective: true, reward: {} })
    expect(result.destroyed).toBeGreaterThan(0)
    expect(result.destroyed).toBeLessThan(10)
  })

  it('击退探针艇即结束，不把未追击的护卫记作击沉，缺弹不产生战果', () => {
    const { s, fight } = guard(2)
    const result = fight(3)
    expect(result).toMatchObject({ outcome: 'victory', objective: true, reward: {} })
    expect(result.destroyed).toBeLessThan(4)
    expect(result.durationMs).toBeLessThan(30_000)
    s.warehouse.items = {}
    expect(fight(3)).toMatchObject({ outcome: 'defeat', objective: false, destroyed: 0, reward: {}, ammoUsed: {} })
  })

  it('清源不复制已离港兵力，空仓驻地无需交火，原入口仍按旧卡结算', () => {
    const { s, g, roster } = guard()
    const resolve = () => stationSecurityResolve(s, ctx, roster, harbor, {}, clear)
    for (const [i, source] of [harbor, post, platform].entries()) {
      const e = pirateBattle(s, ctx, source, clear)
      expect(e.card.waves!.reduce((n, w) => n + w.units, 0)).toBe(SHIPS[i])
      expect(e.target).toBeUndefined()
    }
    expect(resolve()).toMatchObject({ outcome: 'victory', destroyed: 6, reward: {} })
    g.frontier.director.bases[0].ships = 2
    expect(resolve()).toMatchObject({ outcome: 'victory', destroyed: 2, reward: {} })
    g.frontier.director.bases[0].ships = 0
    expect(resolve()).toEqual({ outcome: 'victory', durationMs: 1, destroyed: 0, ammoUsed: {}, reward: {} })
    const old = stationSecurityResolve(s, ctx, roster, harbor, {}, options)
    expect(old).toMatchObject({ outcome: 'victory', reward: { 'part-circuit': 20 } })
    expect(old).not.toHaveProperty('objective')
    expect(old).not.toHaveProperty('destroyed')
  })

  it('联合清剿按实船分两场，断援只打外围，主攻接手尚存驻军', () => {
    const { s, g, roster } = guard(6)
    delete g.security.guard
    for (const team of g.crew.teams) team.activity = 'mission'
    const base = g.frontier.director.bases[2]
    const mission = (id: number, offset: number) => ({ id, sourceId: platform, kind: 'clear' as const, jointId: 1,
      phase: 'outbound' as const, progressMs: 0, durationMs: 300_000, paused: false, stopped: false, completed: false,
      shipIds: roster.slice(offset, offset + 3), teamIds: g.crew.teams.slice(offset, offset + 3).map(t => t.id) })
    g.security.mission = { ...mission(1, 0), stage: 'cutoff' }
    g.security.mission2 = { ...mission(2, 3), stage: 'assault' }
    const first = stationSecurityResolve(s, ctx, g.security.mission.shipIds, platform, {}, { ...clear, owned: 'mission' })
    expect(first).toMatchObject({ outcome: 'victory', destroyed: 8, reward: {} })
    base.ships -= first.destroyed!
    base.destroyed += first.destroyed!
    s.warehouse.items[ammo] -= first.ammoUsed![ammo]
    const second = stationSecurityResolve(s, ctx, g.security.mission2.shipIds, platform, {},
      { ...clear, owned: 'mission2', supplyCut: true })
    expect(second).toMatchObject({ outcome: 'victory', destroyed: 10, reward: {} })
    expect(first.destroyed! + second.destroyed!).toBe(SHIPS[2])
    expect(second.ammoUsed![ammo]).toBeGreaterThan(0)
  })
})
