import { describe, expect, it } from 'vitest'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { stationMilestones } from '../../../apps/desktop/src/renderer/src/features/stations/stationMilestones'

describe('空间站教学分区按进度开放', () => {
  it('新档只显示建站入口，不提前显示人口、生产、科研、船员和安全分区', () => {
    const gates = stationMilestones(createPlayerStationGame())

    expect(gates.allows('construction', 'deck')).toBe(true)
    expect(gates.allows('construction', 'logistics')).toBe(true)
    expect(gates.allows('construction', 'plan')).toBe(true)
    for (const tab of ['population', 'production', 'research', 'crew', 'security'] as const) {
      expect(gates.allows(tab)).toBe(false)
    }
  })

  it('主体建成并接收居民后开放人口与采矿，设施继续决定后续页面', () => {
    const game = createPlayerStationGame()
    game.active = game.discovered = true
    game.station.built = true
    game.population.people[0].status = 'resident'
    let gates = stationMilestones(game)

    expect(gates.allows('population')).toBe(true)
    expect(gates.allows('population', 'reception')).toBe(true)
    expect(gates.allows('production', 'mining')).toBe(true)
    expect(gates.allows('research')).toBe(false)
    expect(gates.allows('crew')).toBe(false)

    game.station.cells.push({ kind: 'research', cellIndex: 1, enabled: true })
    game.station.cells.push({ kind: 'training', cellIndex: 2, enabled: true })
    gates = stationMilestones(game)
    expect(gates.allows('research', 'lab')).toBe(true)
    expect(gates.allows('crew', 'create')).toBe(true)
    expect(gates.allows('crew', 'roster')).toBe(false)
  })

  it('完成扩建或独立阶段后，完整分区可以直接访问', () => {
    const game = createPlayerStationGame()
    game.station.built = true
    game.development.expanded = true
    const gates = stationMilestones(game)

    for (const tab of ['construction', 'population', 'production', 'research', 'crew', 'security'] as const) {
      expect(gates.allows(tab)).toBe(true)
    }
    expect(gates.resolve('research', 'assistance')).toEqual({ tab: 'research', section: 'assistance' })
  })
})
