import { describe, expect, it, vi } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { playerStationPower } from '../src/playerStation/runtime'
import { addShipToFleet } from '../src/fleetBook'
import { addModule, fitModule } from '../src/equipment'

function world() {
  const state = createInitialState({ nowWallMs: 0, seed: 20261202 })
  const game = createPlayerStationGame()
  state.playerStation = game
  game.discovered = true
  game.active = true
  game.station.built = true
  game.station.cells = [
    { kind: 'power', cellIndex: 0, enabled: true },
    { kind: 'life-support', cellIndex: 1, enabled: true },
    { kind: 'service', cellIndex: 2, enabled: true },
    { kind: 'refinery', cellIndex: 3, enabled: true },
    { kind: 'training', cellIndex: 4, enabled: true },
  ]
  game.population.people[0] = { status: 'resident', receiveMs: 120000 }
  game.training.qualifications[0] = 'engineer'
  state.warehouse.items['ore-veldspar'] = 10000
  const ctx = buildSimContext()
  return { state, game, ctx, runtime: new PlayerStationGameRuntime(state, ctx) }
}

describe('空间站结算供电计算', () => {
  it.each(['normal', 'damaged', 'disabled', 'upgraded', 'working'] as const)('%s 的运行供电与界面一致', mode => {
    const { game, runtime } = world()
    if (mode === 'damaged') game.development.damaged = [0]
    if (mode === 'disabled') game.station.cells[2].enabled = false
    if (mode === 'upgraded') game.development.levels = { '0': 2, '1': 2 }
    if (mode === 'working') expect(runtime.command('refining', { kind: 'assign', cellIndex: 3, personIndex: 0, itemId: 'ore-veldspar' }).ok).toBe(true)
    const view = runtime.view()
    const { powered, onlineCells, receptionReady, capacityByCell, ...power } = playerStationPower(game.station, game.station.projects, runtime.host)
    expect(power).toEqual(view.power)
    expect(capacityByCell).toEqual(Object.fromEntries(view.cells
      .filter(cell => cell.kind === 'life-support' && cell.operational).map(cell => [cell.cellIndex, cell.populationCapacity])))
    expect(view.cells.find(cell => cell.kind === 'life-support')!.populationCapacity).toBe(mode === 'damaged' ? 0 : mode === 'upgraded' ? 11 : 7)
    expect(receptionReady).toBe(view.receptionReady)
    expect([...powered]).toHaveLength(view.projects.filter(project => !project.blocked && !project.paused).length)
    expect([...onlineCells].sort()).toEqual(view.cells.filter(cell => cell.operational).map(cell => cell.cellIndex).sort())
    if (mode === 'damaged' || mode === 'disabled') expect(receptionReady).toBe(false)
    else expect(receptionReady).toBe(true)
  })

  it('推进和生产不生成材料表或施工选项，产出与逐秒推进一致', () => {
    const { state, game, runtime } = world()
    expect(runtime.command('refining', { kind: 'assign', cellIndex: 3, personIndex: 0, itemId: 'ore-veldspar' }).ok).toBe(true)
    const other = structuredClone(state)
    const stepped = new PlayerStationGameRuntime(other, buildSimContext())
    const view = vi.spyOn(runtime, 'view').mockImplementation(() => { throw new Error('结算不应生成展示数据') })
    const names = vi.spyOn(runtime.host, 'itemName').mockImplementation(() => { throw new Error('结算不应生成材料表') })
    runtime.advance(600000)
    for (let n = 0; n < 600; n++) stepped.advance(1000)
    expect(game).toEqual(other.playerStation)
    expect(state.warehouse.items).toEqual(other.warehouse.items)
    expect(game.refining.runs[0].batchesDone).toBeGreaterThan(0)
    expect(view).not.toHaveBeenCalled()
    expect(names).not.toHaveBeenCalled()
  })

  it('矿船返港后续步骤失败时恢复货舱、库存和船锁，不替换无关舰船', () => {
    const { state, game, ctx, runtime } = world()
    const id = addShipToFleet(state, 'sandcat')
    addModule(state, 'mod-miner-1', 1)
    expect(fitModule(state, 'mod-miner-1', ctx, { shipId: id }).ok).toBe(true)
    expect(runtime.command('mining', { kind: 'assign', shipId: id, personIndex: 0, beltId: runtime.belts()[0].id }).ok).toBe(true)
    const run = game.mining.runs[0]
    Object.assign(run, { phase: 'returning', progressMs: 0, durationMs: 1000, stopping: true, cargo: { 'ore-veldspar': 21 } })
    const before = structuredClone({ game, items: state.warehouse.items, fleet: state.fleet })
    const fleet = state.fleet, pilot = fleet[state.shipId]
    const release = runtime.miningHost.releaseShip
    vi.spyOn(runtime.miningHost, 'releaseShip').mockImplementation((shipId, cargo) => {
      release(shipId, cargo)
      throw new Error('返港后续失败')
    })
    expect(() => runtime.advance(1000)).toThrow('返港后续失败')
    expect({ game, items: state.warehouse.items, fleet: state.fleet }).toEqual(before)
    expect(state.fleet).toBe(fleet)
    expect(state.fleet[state.shipId]).toBe(pilot)
  })
})
