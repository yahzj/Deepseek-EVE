import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src'
import { createInitialState } from '../src/state'
import { createPlayerStationGame, cleanPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { stationEffects } from '../src/playerStation/adjacency'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import type { PlayerFacilityKind } from '../src/playerStation/types'

const ctx = buildSimContext()
const cell = (kind: PlayerFacilityKind, cellIndex: number) => ({ kind, cellIndex, enabled: true })

function fixture() {
  const state = createInitialState({ nowWallMs: 0, seed: 20261229 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const game = state.playerStation = createPlayerStationGame()
  game.active = game.discovered = game.station.built = true
  game.station.cells = [cell('power', 0), cell('life-support', 1), cell('service', 2), cell('refinery', 3)]
  for (const id of ctx.items.keys()) state.warehouse.items[id] = 50_000_000
  const runtime = new PlayerStationGameRuntime(state, ctx)
  return { state, game, runtime }
}

describe('空间站设施地块拆除', () => {
  it('停用后原子移除设施，并清理等级、电池、优先级和相邻效果', () => {
    const { state, game, runtime } = fixture()
    game.station.cells = [cell('power', 0), cell('refinery', 1), cell('life-support', 4), cell('service', 5)]
    game.development.levels['1'] = 2
    game.plan = { queue: [], priority: [1], paused: false }

    expect(runtime.command('station', { kind: 'toggle', cellIndex: 1 })).toMatchObject({ ok: true })
    expect(stationEffects(game, 1, new Set([0, 1, 4, 5]))[0]?.ids).toEqual([0])
    expect(runtime.command('station', { kind: 'remove', cellIndex: 1 })).toMatchObject({ ok: true })

    expect(game.station.cells.some(entry => entry.cellIndex === 1)).toBe(false)
    expect(game.development.levels['1']).toBeUndefined()
    expect(game.plan?.priority).toEqual([])
    expect(stationEffects(game, 1, new Set([0, 4, 5])).length).toBe(0)
    expect(cleanPlayerStationGame(game)).toEqual(game)
    expect(loadSaveFile(serializeSaveFile(state)).state.playerStation).toEqual(game)
  })

  it('有居民时保留接收能力，删除生命维持设施会被拒绝', () => {
    const { game, runtime } = fixture()
    game.population.people[0].status = 'resident'
    game.population.people[0].receiveMs = 120_000

    expect(runtime.command('station', { kind: 'toggle', cellIndex: 1 })).toMatchObject({ ok: true })
    expect(runtime.host.canRemove?.(1)).toBe(false)
    expect(runtime.command('station', { kind: 'remove', cellIndex: 1 })).toMatchObject({ ok: false, reason: 'busy' })
    expect(game.station.cells.some(entry => entry.cellIndex === 1)).toBe(true)
    expect(cleanPlayerStationGame(game)).toEqual(game)
  })

  it('有已安排的设施工作时不允许绕过岗位清理', () => {
    const { game, runtime } = fixture()
    game.population.people[0].status = 'resident'
    game.population.people[0].receiveMs = 120_000
    const item = runtime.refiningItems()[0]!
    expect(runtime.command('refining', { kind: 'assign', cellIndex: 3, personIndex: 0, itemId: item.id, batches: 1 })).toMatchObject({ ok: true })

    expect(runtime.command('station', { kind: 'toggle', cellIndex: 3 })).toMatchObject({ ok: true })
    expect(runtime.host.canRemove?.(3)).toBe(false)
    expect(runtime.command('station', { kind: 'remove', cellIndex: 3 })).toMatchObject({ ok: false, reason: 'busy' })
    expect(game.station.cells.some(entry => entry.cellIndex === 3)).toBe(true)
  })
})
