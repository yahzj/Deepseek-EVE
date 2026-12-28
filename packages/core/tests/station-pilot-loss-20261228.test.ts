import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState, DEFAULT_START_SHIP_ID, HOME_GALAXY_ID } from '../src/state'
import { loseShip } from '../src/shipyard'
import { prepareCommandPilotAfterLoss } from '../src/combat/command/settlement'
import { addShipToFleet } from '../src/fleetBook'
import { advanceGame } from '../src/engine'
import { spawnIndustrialEncounter } from '../src/encounters/industrial'
import { settleEncounterBattle } from '../src/encounters/outcome'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { PLAYER_STATION_BODY_BILL } from '../src/playerStation/rules'
import { loadSaveFile, serializeSaveFile } from '../src/save'

const ctx = { ...buildSimContext(), stationPreview: true }
const galaxyId = [...ctx.anomalies.values()].find(row => !row.hidden && row.region !== 'inv'
  && (ctx.galaxies.get(row.galaxyId)?.security ?? 1) < 0)!.galaxyId

describe('副船运料期间普通单舰遭遇战沉', () => {
  it.each([
    [1, 'busy-first'], [2, 'busy-first'], [2, 'idle-first'], [1, 'no-spare'], [2, 'no-spare'],
  ] as const)('%i 艘在途，%s，接任不夺用运输船并可重读', (count, order) => {
    const state = createInitialState({ nowWallMs: 0, seed: 20261228 })
    state.exploredGalaxies = [...ctx.galaxies.keys()]
    state.fleet = {}
    const lost = state.shipId = addShipToFleet(state, 'sh-shrike')
    let spare = order === 'idle-first' ? addShipToFleet(state, 'sh-flyingfish') : undefined
    const busy = Array.from({ length: count }, () => addShipToFleet(state, 'sh-falconet'))
    if (order === 'busy-first') spare = addShipToFleet(state, 'sh-flyingfish')
    state.warehouse.items = { ...PLAYER_STATION_BODY_BILL }
    const rt = new PlayerStationGameRuntime(state, ctx)
    expect(rt.command('activate', {}).ok).toBe(true)
    expect(rt.command('station', { kind: 'approve' }).ok).toBe(true)
    expect(rt.command('delivery', { target: 'body', repeat: true,
      ...(count === 1 ? { shipId: busy[0] } : { shipIds: busy }) })).toEqual({ ok: true })
    const flights = structuredClone(rt.g.bodyFlights!)
    expect(flights.map(f => f.shipId)).toEqual(busy)
    const plans = structuredClone(state.stationSupply)
    const stock = structuredClone(state.warehouse.items)
    state.awayGalaxy = galaxyId
    expect(spawnIndustrialEncounter(state, ctx, { galaxyId, shipId: lost, kind: '停留' })).toBe(true)
    const battle = state.encounter.battle!
    expect(battle.myFleet).toBeUndefined()
    battle.units.player.hp = { s: 0, a: 0, h: 0 }
    battle.ended = 'foe'
    settleEncounterBattle(state, ctx, state.encounter)

    expect(state.fleet[lost]).toBeUndefined()
    expect(busy).not.toContain(state.shipId)
    if (spare) expect(state.shipId).toBe(spare)
    else expect(state.fleet[state.shipId].defId).toBe(DEFAULT_START_SHIP_ID)
    expect(Object.keys(state.fleet)).toHaveLength(count + 1)
    expect(state.logs.filter(log => log.textId === 'core.shipyard.055')).toHaveLength(spare ? 0 : 1)
    rt.validateContext()
    const saved = loadSaveFile(serializeSaveFile(state, 0)).state
    expect(saved.shipId).toBe(state.shipId)
    expect(saved.playerStation!.bodyFlights).toEqual(flights)
    expect(saved.playerStation!.shipLocks).toEqual(Object.fromEntries(busy.map(id => [id, 'population'])))
    expect(saved.stationSupply).toEqual(plans)
    expect(saved.warehouse.items).toEqual(stock)
    const restored = new PlayerStationGameRuntime(saved, ctx)
    expect(restored.command('delivery-stop', {}).ok).toBe(true)
    advanceGame(saved, flights[0].durationMs * 2, ctx)
    expect(restored.g.shipLocks).toEqual({})
    expect(restored.g.bodyFlights).toBeUndefined()
    expect(saved.shipId).toBe(state.shipId)
    const delivered = restored.g.station.bodyMaterials
    for (const [id, n] of Object.entries(PLAYER_STATION_BODY_BILL)) {
      expect((saved.warehouse.items[id] ?? 0) + (delivered[id] ?? 0)).toBe(n)
    }
    expect(loadSaveFile(serializeSaveFile(saved, 0)).state.playerStation!.shipLocks).toEqual({})
  })
})

it.each([true, false])('普通战沉不占用返航舰和 AI 执勤舰，有空闲舰 %s', hasSpare => {
  const state = createInitialState({ nowWallMs: 0, seed: 20261228 })
  state.fleet = {}
  state.shipId = addShipToFleet(state, 'sh-shrike')
  const returning = addShipToFleet(state, 'sh-falconet')
  const ai = addShipToFleet(state, 'sh-falconet')
  const spare = hasSpare ? addShipToFleet(state, 'sh-flyingfish') : undefined
  state.shipReturns[returning] = { beltId: null, legMs: 10_000, phaseAccMs: 0, reason: 'expedition' }
  state.aiAssignments[ai] = { coreType: 'basic', startedAtGameMs: 0,
    task: { kind: 'standby', galaxyId: HOME_GALAXY_ID, phase: 'stand', finishAtGameMs: 0, outMs: 1 } }
  const returns = structuredClone(state.shipReturns)
  const assignments = structuredClone(state.aiAssignments)
  loseShip(state, state.shipId, ctx, '遭遇战战沉')
  expect(state.shipId).toBe(spare ?? DEFAULT_START_SHIP_ID)
  expect(Object.keys(state.fleet)).toHaveLength(3)
  expect(state.shipReturns).toEqual(returns)
  expect(state.aiAssignments).toEqual(assignments)
})

it.each([true, false])('指挥编队全灭时先排除待结算的战沉舰，另有返航舰 %s', hasReturn => {
  const state = createInitialState({ nowWallMs: 0, seed: 20261228 })
  state.fleet = {}
  const leader = state.shipId = addShipToFleet(state, 'sh-shrike')
  const wing = addShipToFleet(state, 'sh-flyingfish')
  if (hasReturn) {
    const returning = addShipToFleet(state, 'sh-falconet')
    state.shipReturns[returning] = { beltId: null, legMs: 10_000, phaseAccMs: 0, reason: 'expedition' }
  }
  prepareCommandPilotAfterLoss(state, ctx, [leader, wing], null)
  expect(state.shipId).toBe(DEFAULT_START_SHIP_ID)
  expect(state.logs.at(-1)?.textId).toBe(hasReturn ? 'core.shipyard.055' : 'core.shipyard.024')
  for (const id of [leader, wing]) loseShip(state, id, ctx, '指挥作战战沉')
  expect(state.shipId).toBe(DEFAULT_START_SHIP_ID)
  expect(Object.keys(state.fleet)).toHaveLength(hasReturn ? 2 : 1)
})
