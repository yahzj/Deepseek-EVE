import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { fitModule } from '../src/equipment'
import { startFleetBattleFor } from '../src/combat/startFleet'
import { advanceBattleFor } from '../src/combat/advance'
import type { BattleCrew } from '../src/playerStation/crewBattle'
import { stationSecurityBudget } from '../src/playerStation/gameShips'

const ctx = buildSimContext('zh')

function encounter(close: boolean, enabled: boolean) {
  const s = createInitialState({ seed: 17, nowWallMs: 0 })
  s.debugQuick = false
  s.modeChosen = true
  s.onboarding.step = 99
  s.standings.dsi = 100
  s.standingsEarned = { dsi: 100 }
  s.exploredGalaxies = [...ctx.galaxies.keys()]
  s.importantTasks['first-bounty'] = { done: true }
  s.skills.trained = Object.fromEntries([...ctx.skills.keys()].map(id => [id, 5]))
  s.resupplyFromWarehouse = true
  s.warehouse.items = { 'ammo-kinetic-l': 100000, 'ammo-explosive-l': 100000, 'ammo-plasma-l': 100000, 'repairkit-mil': 2000 }
  const crew: BattleCrew = { source: 'station', byTag: {}, events: [] }
  const ids = Array.from({ length: 5 }, (_, i) => {
    const shipId = addShipToFleet(s, i === 4 ? 'sh-wh-g-destroyer' : 'sh-hammerhead')
    const high = close
      ? i < 3 ? ['mod-lair-web-h'] : ['mod-wh-a-frag', 'mod-wh-a-frag', 'mod-wh-c-laser']
      : i < 3 ? ['mod-turret-kin-1'] : ['mod-missile-2', 'mod-missile-2']
    const mods = [...high, 'mod-prop-2', 'mod-shield-ext-2', 'mod-armor-plate-2']
    if (i === 1 || i === 4) mods.push('mod-hullrep-2', 'mod-lair-armor-c')
    for (const id of mods) {
      s.moduleBay[id] = (s.moduleBay[id] ?? 0) + 1
      expect(fitModule(s, id, ctx, { shipId }).ok).toBe(true)
    }
    const actions = close ? [i < 3 ? 'intercept-posture' : 'shared-timing'] : i === 0 ? ['signal-reading'] : []
    crew.byTag[i === 0 ? 'player' : 'ally-' + i] = { shipId, teamId: 'crew-' + (i + 1), effects: {},
      damagePct: 0, defensePct: 0, actions, masteries: enabled ? [...actions] : [] }
    return shipId
  })
  expect(stationSecurityBudget(s, ctx, ids).ok).toBe(true)
  s.shipId = ids[0]
  s.rng = { seed: 17, count: 0 }
  const range = close ? 1800 : 4200
  const b = startFleetBattleFor(s, ctx, ids, 'ink-main', 0, range, undefined, undefined, false, 1, undefined, crew)!
  while (!b.ended && s.gameMs < (close ? 35000 : 45000)) {
    s.gameMs += 500
    advanceBattleFor(s, ctx, b, s.shipId, 'ink-main')
  }
  expect(b.myDesireM).toBe(range)
  return b.crew!.events.filter(e => e.masteryCount).map(e => e.skillId)
}

describe('墨潮主力战原卡，普通与进阶使用相同装配和交距指令', () => {
  it('近距多网先后拦截，破片炮和激光接应无火力的网船', () => {
    expect(encounter(true, false)).toEqual([])
    expect(encounter(true, true)).toEqual(expect.arrayContaining(['intercept-posture', 'shared-timing']))
  })

  it('短射程动能炮与导弹舰配合反击实际干扰源', () => {
    expect(encounter(false, false)).toEqual([])
    expect(encounter(false, true)).toContain('signal-reading')
  })
})
