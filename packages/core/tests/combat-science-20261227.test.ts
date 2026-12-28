import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { HOUR } from '../src/playerStation/masteryRate'
import { finishWorkBoostStep } from '../src/workBoost'
import { firePlayerPhase } from '../src/combat/playerFire'
import { fireEnemyPhase } from '../src/combat/enemyFire'
import { buildEvalState } from '../src/combat/winEstimate'
import { combatRates } from '../src/combat/fireControl'
import { createBountyWinTask } from '../../../apps/desktop/src/renderer/src/features/combat/estimate/bountyWinTask'
import { createBattleState } from '../src/combat/foes/state'
import type { UnitSpec, WeaponSpec } from '../src/combat/model'
import { startExpedition } from '../src/expedition'
import { advanceGame } from '../src/engine'
import { finishDeparture } from './helpers/departure-ready'
import { anomaly, makeTestCtx, ship } from './helpers'
import type { FoeShipDef } from '../src/types'

const bal = { ...buildSimContext().balance.battle, hitMin: 1, hitMax: 1 }
const drone = { s: 0, a: 0, h: 100000, alive: true, evasion: 0 }
const basic: WeaponSpec = { kind: 'fixed', src: 'base', label: 'test', shotDmg: 1000,
  hitRate: 1, minRangeM: 0, maxRangeM: 6000, falloff: 1, reloadMs: 1000 }
const gun: WeaponSpec = { ...basic, kind: 'gun', src: 'turret', shotsByType: { kinetic: 1000 } }

function unit(tag: string, side: UnitSpec['side'], weapons: WeaponSpec[]): UnitSpec {
  return { tag, name: tag, side, hp: { s: 0, a: 0, h: 100000 }, resists: {}, evasion: 0,
    hitBonus: 0, signatureM: 30, scanResMm: 10, speedMps: 100, agility: .3, weapons, foeTactic: null }
}

function scene(weapon: WeaponSpec, ally = false) {
  const state = createInitialState({ nowWallMs: 0, seed: 17 })
  const station = state.playerStation = createPlayerStationGame()
  station.active = true
  station.research.archives['mastery-fire'] = { completed: true, progressMs: 3000 * HOUR }
  const me = unit('player', 'me', ally ? [] : [weapon])
  const friends = ally ? [unit('ally-1', 'me', [weapon])] : []
  const foes = [unit('a', 'foe', [basic]), unit('b', 'foe', [])]
  const battle = createBattleState(me, foes, 0, 1000, friends)
  battle.distanceM = 1000
  battle.ammo = { kin: 100, exp: 100, pla: 100 }
  const tag = ally ? 'ally-1' : me.tag
  battle.dronePools = { [tag + ':0']: { ...drone, owner: tag } }
  const fire = () => {
    battle.units[tag].weapons[0] = 0
    const before = battle.stats.meDmg
    firePlayerPhase(state, battle, [me, ...friends], foes, me, bal, 10, null, { me: false, foe: false }, u => u, false)
    return battle.stats.meDmg - before
  }
  const take = () => {
    battle.units.a.weapons[0] = 0
    const before = battle.units.player.hp.h
    fireEnemyPhase(state, battle, [me], [foes[0]], me, bal, 10, null, false, 'random', 1)
    return before - battle.units.player.hp.h
  }
  return { state, battle, fire, take }
}

describe('舰队对舰火控和出击用药', () => {
  const weapons: WeaponSpec[] = [basic, gun, { ...gun, src: 'missile' },
    { ...basic, kind: 'beam', src: 'laser' }, { ...basic, src: 'drone' }]
  it.each(weapons)('$src 对舰只乘一次精研与药，药效到期后只剩精研', weapon => {
    for (const ally of [false, true]) {
      const { state, fire, battle } = scene(weapon, ally)
      state.workBoost = { active: { key: 'fire', remainingMs: 10 } }
      expect(fire()).toBe(1294)
      finishWorkBoostStep(state, 10)
      expect(fire()).toBe(1155)
      expect(battle.stats.meShots).toBe(2)
    }
  })

  it('多段、溅射和派生弹头从强化后齐射拆分，攻击无人机不增伤', () => {
    const multi = scene({ ...gun, gunCount: 4, secondaryDamagePct: .5, allFoes: true })
    expect(multi.fire()).toBe(2 * (1155 + 578))
    const pd = scene({ ...basic, kind: 'beam', src: 'laser', canHitDrones: true })
    pd.battle.droneHitAt = { me: 0 }
    pd.battle.foeDronePools = { a: [{ ...drone }] }
    pd.state.workBoost = { active: { key: 'fire', remainingMs: 10 } }
    expect(pd.fire()).toBe(1000)
    expect(pd.battle.foeDronePools.a[0].h).toBe(99000)
  })

  it('减伤只作用在玩家实际承伤，不改变舰体，站内自主编队排除两种药', () => {
    const { state, battle, fire, take } = scene(gun)
    state.workBoost = { active: { key: 'guard', remainingMs: 10 } }
    expect(take()).toBe(900)
    expect(battle.units.player.hpMax?.h).toBe(100000)
    finishWorkBoostStep(state, 10)
    expect(take()).toBe(1000)
    battle.crew = { byTag: {}, events: [], source: 'station' }
    state.workBoost = { active: { key: 'guard', remainingMs: 10 } }
    expect(take()).toBe(1000)
    state.workBoost.active!.key = 'fire'
    expect(fire()).toBe(1155)
  })

  it('后台胜率预估跨线程只带永久火控，不复制空间站和药剂', () => {
    const { state, battle } = scene(gun)
    state.workBoost = { active: { key: 'fire', remainingMs: HOUR } }
    const snapshot = structuredClone(buildEvalState(state, state.shipId)!)
    expect(snapshot.ev.playerStation).toBeUndefined()
    expect(snapshot.ev.workBoost).toBeUndefined()
    createBountyWinTask(() => buildSimContext(), () => 0)({ kind: 'init', locale: 'zh', generation: 1, snapshot })
    expect(combatRates(snapshot.ev, battle)).toEqual({ fire: 1.155, guard: 1 })
  })

  it('出击长步推进跨越药效到期点，结果与到期时分段一致', () => {
    const enemy: FoeShipDef = { id: 'practice', name: '靶舰', family: 'A', hullClassTier: 1,
      hp: 1e9, split: { s: 0, a: 0, h: 1 }, speedRatio: 0, tactic: 'orbit',
      shotDmg: 100, rangeMinM: 0, rangeMaxM: 100000, reloadMs: 1000, hitRate: 1,
      falloff: 1, dmgMix: { plasma: 1 } }
    const card = { ...anomaly('science', 'galaxy-hub', { threat: 1 }), ships: [{ ship: enemy, count: 1 }] }
    const ctx = { ...makeTestCtx({ quietEvents: true, anomalies: [card], ships: [ship('sandcat', {
      shieldHp: 0, armorHp: 0, hullHp: 100000, maxSpeedMps: 0, evasion: 0 })] }), stationPreview: true }
    const start = createInitialState({ nowWallMs: 0, seed: 17 })
    expect(startExpedition(start, card.id, ctx).ok).toBe(true)
    finishDeparture(start, ctx)
    advanceGame(start, 1000, ctx)
    expect(start.expedition.phase).toBe('battle')
    start.expedition.battle!.distanceM = 1000
    const run = (duration: number, ...steps: number[]) => {
      const state = structuredClone(start)
      const b = state.expedition.battle!
      if (duration) state.workBoost = { active: { key: 'guard', remainingMs: duration } }
      for (const step of steps) advanceGame(state, step, ctx)
      expect(b.stats.foeHits).toBeGreaterThan(1)
      const { s, a, h } = b.units.player.hp
      return s + a + h
    }
    const middle = run(4000, 10000)
    expect(middle).toEqual(run(4000, 4000, 6000))
    expect(middle).toBeGreaterThan(run(0, 10000))
    expect(middle).toBeLessThan(run(10000, 10000))
  })
})
