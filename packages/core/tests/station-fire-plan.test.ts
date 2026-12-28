import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { fitModule } from '../src/equipment'
import { startFleetBattleFor } from '../src/combat/startFleet'
import { advanceBattleFor } from '../src/combat/advance'
import { buildMyUnitSpecs } from '../src/combat/fleetSpecs'
import { desiredRangeFor } from '../src/combat/foes/tactics'
import { stationEngagementPlan, autonomousStation } from '../src/combat/stationFirePlan'
import type { BattleCrew } from '../src/playerStation/crewBattle'

const ctx = buildSimContext('zh'), bal = ctx.balance.battle, card = 'ink-raid'

function mixed(leader = 'laser', mode: 'station' | 'player' | 'preset' | 'explicit' = 'station') {
  const s = createInitialState({ seed: 17, nowWallMs: 0 })
  s.importantTasks['first-bounty'] = { done: true }
  s.skills.trained = Object.fromEntries([...ctx.skills.keys()].map(id => [id, 5]))
  s.resupplyFromWarehouse = true
  s.warehouse.items = { 'ammo-kinetic-l': 50000, 'ammo-plasma-l': 50000 }
  const mods = ['laser', 'laser', 'turret-kin', 'turret-kin', 'turret-kin', 'turret-kin']
  if (leader !== 'laser') mods.reverse()
  const ids = mods.map(weapon => {
    const uid = addShipToFleet(s, 'sh-hammerhead')
    for (const m of [...Array<string>(5).fill('mod-' + weapon + '-2'), 'mod-prop-2', 'mod-armor-plate-2']) {
      s.moduleBay[m] = 1
      expect(fitModule(s, m, ctx, { shipId: uid }).ok).toBe(true)
    }
    return uid
  })
  s.shipId = ids[0]
  if (mode === 'preset') s.fleetRange = { shipIds: ids, desireM: 6500 }
  const template: BattleCrew = { source: 'station', autoRange: true, byTag: {}, events: [] }
  const b = startFleetBattleFor(s, ctx, ids, card, 0, mode === 'explicit' ? 6600 : undefined,
    undefined, undefined, false, 1, undefined, mode === 'player' ? undefined : mode === 'station' ? null : template)!
  const ships = buildMyUnitSpecs(s, ctx, b, s.shipId, card)
  const tick = (ms: number) => { s.gameMs += ms; advanceBattleFor(s, ctx, b, s.shipId, card) }
  return { b, ships, tick, template }
}

describe('空间站自动交距', () => {
  it('两激光四动能，两种领舰顺序都进入实射范围，双方消耗实际弹药', () => {
    const a = mixed(), c = mixed('turret')
    expect(a.b.myDesireM).toEqual(c.b.myDesireM)
    expect(a.b.myDesireM).toBe(desiredRangeFor(a.ships[2], 'mid', bal))
    for (const { b, tick, ships } of [a, c]) {
      expect(stationEngagementPlan(b, ships, bal)?.uncovered).toEqual([])
      expect(b.rangeMemory?.desireM).toBe(b.myDesireM)
      const before = { ...b.ammo }
      tick(30000)
      expect(b.ammo.kin).toBeLessThan(before.kin)
      expect(b.ammo.pla).toBeLessThan(before.pla)
      expect(b.crew?.events).toEqual([])
    }
  })
  it.each(['player', 'preset', 'explicit'] as const)('不接管 %s', mode => {
    const { b, ships, tick, template } = mixed('laser', mode)
    const expected = mode === 'player' ? desiredRangeFor(ships[0], 'mid', bal) : mode === 'preset' ? 6500 : 6600
    expect(autonomousStation(b)).toBe(false)
    expect(b.myDesireM).toBe(expected)
    tick(10000)
    expect(b.myDesireM).toBe(expected)
    expect(template.autoRange).toBe(true)
  })
  it('弹药耗尽后不让哑炮限制其余舰，保留途中改令', () => {
    const { b, ships, tick } = mixed()
    b.expeditionAmmo!.stock['ammo-kinetic-l'] = 0
    b.ammo.kin = 0
    tick(1200)
    expect(b.myDesireM).toBe(desiredRangeFor(ships[0], 'mid', bal))
    delete b.crew!.autoRange
    b.myDesireM = 1234
    tick(1500)
    expect(b.myDesireM).toBe(1234)
  })
  it('按受损或受干扰后的实际射程计算，失能和禁用武器不参与', () => {
    const { b, ships } = mixed()
    const short = ships[3]
    short.weapons[0].maxRangeM = 2600
    const within = stationEngagementPlan(b, ships, bal)!
    expect(within.desireM).toBeLessThanOrEqual(2600)
    short.weapons[0].disabled = true
    expect(stationEngagementPlan(b, ships, bal)!.desireM).toBeGreaterThan(2600)
    short.weapons[0].disabled = false
    b.units[short.tag].hp = { s: 0, a: 0, h: 0 }
    expect(stationEngagementPlan(b, ships, bal)!.desireM).toBeGreaterThan(2600)
  })
  it('无共同射程时保多数主炮，并报告无法覆盖的舰位', () => {
    const { b, ships } = mixed()
    for (const u of ships.slice(0, 2)) u.weapons[0].minRangeM = 7200
    const before = structuredClone(b)
    expect(stationEngagementPlan(b, ships, bal)?.uncovered).toEqual(['player', 'ally-1'])
    expect(b).toEqual(before)
  })
})
