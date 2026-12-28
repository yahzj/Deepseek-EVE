/** 在仓库根目录运行 npx tsx tools/player-station-game/generate-transport.ts 合成建站备料档。加 --smoke 只读该档，在内存中试运。 */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { buildSimContext } from '../../packages/data/src/context'
import {
  CURRENT_STATE_VERSION, COMMAND_STANDING_REQUIRED, DSI_FACTION_ID, type GameState,
  acknowledgeScanView, addLog, addModule, addShipToFleet, addWare, advanceGame,
  cargoCapacityM3Of, cargoHoldForbidden, cargoUnitM3, cargoUsedM3Of, changeShip,
  combatRosterOf, commandBudgetOf, countWare, fitModule, freeCargoM3Of, loadSaveFile,
  loadWarehouseToCargo, mainActivityOf, migrateDeprecatedAmmo, notePreparationSquad,
  noteStandingEarned, repairDeprecatedModules, repairHoldForbiddenCargo, repairMisplacedWarehouseModules,
  serializeSaveFile, shipActuallyDocked, simulateOffline, standingOf, startScan, wormholeNormalizeLegacyTemp,
} from '../../packages/core/src/index'
import { combatEscortBlock } from '../../packages/core/src/combat/command/locks'
import { validateBodyFleetContext } from '../../packages/core/src/playerStation/bodyFleet'
import { stationMapComplete } from '../../packages/core/src/playerStation/discovery'
import { PlayerStationGameRuntime } from '../../packages/core/src/playerStation/gameRuntime'
import { PLAYER_STATION_GALAXY_ID } from '../../packages/core/src/playerStation/rules'
import { lastScanState } from './lastScan'

const output = resolve(__dirname, process.env.WHALE_STATION_FIXTURE_DIR || '../_ui-artifacts/station-transport-20261228')
const file = join(output, 'test-save-station-transport-20261228.json')
const ctx = { ...buildSimContext(), stationPreview: true }
const wing = 'sh-flyingfish'
const shipIds = ['sh-sailfish', 'sh-manatee']
// 选料单末项，让两种发船顺序都能区分僚舰自带与仓库补装。
const material = 'part-lens'
const carried = 10
const auxiliaries = { target: 'body', shipIds, repeat: true }
const fleet = { target: 'body', fleet: true, repeat: true }

function check(result: { ok: boolean }, action: string) {
  assert(result.ok, action + ' ' + JSON.stringify(result))
}

function generate(now: number) {
  const state = lastScanState(now)
  check(startScan(state, PLAYER_STATION_GALAXY_ID, ctx), '最后一次扫描')
  advanceGame(state, state.scanning.finishAtGameMs - state.gameMs, ctx, { nowWallMs: now })
  acknowledgeScanView(state)
  const rt = new PlayerStationGameRuntime(state, ctx)
  assert(stationMapComplete(state, ctx) && !rt.g.active)
  check(rt.command('activate', {}), '激活古站')
  check(rt.command('station', { kind: 'approve' }), '批准主体工程')

  addLog(state, 'system', '建站运输合成档 · 准备前。主体工程已批准，开始补齐指挥声望、舰船、装配和建材。')
  const leader = state.shipId
  noteStandingEarned(state, DSI_FACTION_ID, Math.max(0, COMMAND_STANDING_REQUIRED - standingOf(state, DSI_FACTION_ID)))
  for (const id of [wing, ...shipIds]) assert.equal(addShipToFleet(state, id), id)
  for (const [shipId, moduleId] of [[leader, 'mod-turret-kin-1'], [wing, 'mod-cargo-1']]) {
    addModule(state, moduleId)
    check(fitModule(state, moduleId, ctx, { shipId }), shipId + ' 装配')
  }
  const bill = rt.view().bill
  for (const { itemId, remaining } of bill) {
    const extra = itemId === material ? carried : 0
    const gap = remaining + extra - countWare(state, itemId)
    if (gap > 0) assert(addWare(state, itemId, gap))
  }
  check(changeShip(state, wing, ctx), '切入僚舰')
  assert(!cargoHoldForbidden(ctx, material))
  const volume = carried * cargoUnitM3(state, ctx.items.get(material))
  assert(volume > 0 && volume <= freeCargoM3Of(state, ctx, wing))
  assert.equal(loadWarehouseToCargo(state, material, carried, ctx), carried)
  check(changeShip(state, leader, ctx), '切回主控')
  assert(notePreparationSquad(state, 'combat', [leader, wing], ctx))
  addLog(state, 'system', '建站运输合成档 · 准备后。僚舰已装货，尚未派船。请分别派出副船和主控舰队，核对并行运料。')
  const text = serializeSaveFile(state, now)
  assert.deepEqual(inspect(loadSaveFile(text).state), inspect(state))
  return text
}

function inspect(state: GameState) {
  const rt = new PlayerStationGameRuntime(state, ctx)
  rt.validateContext()
  assert.equal(state.version, CURRENT_STATE_VERSION)
  assert(state.modeChosen && !state.ironman?.on && stationMapComplete(state, ctx))
  assert(rt.g.discovered && rt.g.active && rt.g.station.bodyApproved && !rt.g.station.bodyPaused)
  assert(!rt.g.station.project && !rt.g.station.built && !rt.g.delivery && !rt.g.bodyFlights?.length)
  assert(!state.stationSupply && !state.transit.active && !state.combatEscort && !state.departure)
  assert.equal(mainActivityOf(state), null)
  assert.deepEqual(rt.g.shipLocks, {})
  const bill = rt.view().bill
  assert(bill.some(row => row.itemId === material && row.remaining >= carried))
  assert.deepEqual(rt.supplyView().missing, [])
  for (const row of bill) {
    assert(row.delivered === 0 && row.need === row.remaining && row.remaining > 0)
    assert(countWare(state, row.itemId) >= row.remaining, row.itemId)
  }

  const roster = combatRosterOf(state)
  assert.deepEqual(roster, [state.shipId, wing])
  const budget = commandBudgetOf(state, ctx, roster)
  check(budget, '指挥预算')
  assert.equal(combatEscortBlock(state, roster), null)
  assert.deepEqual(state.fleet[wing].cargo, { [material]: carried })
  assert(state.fleet[state.shipId].fitted.high.includes('mod-turret-kin-1'))
  assert(state.fleet[wing].fitted.low.includes('mod-cargo-1') && rt.shipFree(wing))
  const ids = [...roster, ...shipIds]
  assert.equal(new Set(ids).size, ids.length)
  const candidates = rt.shipsView()
  const ships = ids.map(id => {
    const row = candidates.find(ship => ship.id === id)
    assert(row && row.location === 'home' && shipActuallyDocked(state, ctx, id), id)
    if (shipIds.includes(id)) assert(row.auxiliary && row.available, id)
    const capacity = cargoCapacityM3Of(state, ctx, id)
    const used = cargoUsedM3Of(state, ctx, id)
    const free = freeCargoM3Of(state, ctx, id)
    assert(free > 0 && row.freeM3 === free && capacity - used === free, id)
    return { id, name: row.name, capacity, used, free }
  })
  return { version: state.version, explored: state.exploredGalaxies.length, budget, ships,
    cargo: { ...state.fleet[wing].cargo }, stock: Object.fromEntries(bill.map(row => [row.itemId, countWare(state, row.itemId)])) }
}

function verify(text: string) {
  const { state, savedAtWallMs } = loadSaveFile(text)
  const notes = state.logs.filter(log => log.kind === 'system' && log.text.startsWith('建站运输合成档'))
  assert.equal(notes.length, 2, '建站运输合成档缺少准备前后日志，请重新生成')
  assert.match(notes[0].text, /准备前.*舰船.*建材/)
  assert.match(notes[1].text, /准备后.*尚未派船.*并行运料/)
  assert(notes[0].id < notes[1].id)
  const expected = inspect(state)
  const disabled = new PlayerStationGameRuntime(state, { ...ctx, stationPreview: false })
  for (const request of [auxiliaries, fleet]) {
    assert.deepEqual(disabled.command('delivery', request), { ok: false, reason: 'debug-only' })
  }
  repairDeprecatedModules(state, ctx)
  migrateDeprecatedAmmo(state)
  wormholeNormalizeLegacyTemp(state, ctx)
  repairMisplacedWarehouseModules(state, ctx)
  repairHoldForbiddenCargo(state, ctx)
  state.logs = []
  const later = savedAtWallMs + 8 * 3_600_000
  simulateOffline(state, savedAtWallMs, later, ctx)
  assert.deepEqual(inspect(state), expected)
  const web = loadSaveFile(serializeSaveFile({ ...state, logs: [] }, later)).state
  assert.deepEqual(web.logs, [])
  assert.deepEqual(inspect(web), expected)
  return expected
}

function smoke(text: string, fleetFirst: boolean) {
  const { state } = loadSaveFile(text)
  const rt = new PlayerStationGameRuntime(state, ctx)
  const before = inspect(state)
  for (const request of fleetFirst ? [fleet, auxiliaries] : [auxiliaries, fleet]) {
    check(rt.command('delivery', request), JSON.stringify(request))
  }
  rt.validateContext()
  const flights = rt.g.bodyFlights
  const transit = state.transit.delivery
  const run = transit?.construction
  assert(flights && state.transit.active && transit?.phase === 'to-site' && run?.repeat)
  assert.deepEqual(flights.map(f => f.shipId), shipIds)
  const { plans, incoming } = rt.supplyView()
  assert.deepEqual(plans.map(p => p.shipId), shipIds)
  assert(plans.every(p => p.status === 'running' && p.trips === 0))
  for (const f of flights) {
    assert(f.phase === 'outbound' && f.durationMs > 0 && Object.keys(f.cargo).length > 0)
    assert(rt.g.shipLocks[f.shipId] && !rt.shipFree(f.shipId))
  }
  assert.deepEqual(state.combatEscort?.shipIds, [state.shipId, wing])
  assert.deepEqual(run.loads.map(load => load.shipId), state.combatEscort?.shipIds)
  for (const load of run.loads) {
    assert.deepEqual(state.fleet[load.shipId].cargo, load.cargo)
    assert(Object.keys(load.loaded).length && cargoUsedM3Of(state, ctx, load.shipId) <= cargoCapacityM3Of(state, ctx, load.shipId))
  }
  const escort = run.loads.find(load => load.shipId === wing)!
  assert.equal(escort.cargo[material] - (escort.loaded[material] ?? 0), carried)
  for (const { itemId, remaining, delivered } of rt.view().bill) {
    const fromHold = itemId === material ? carried : 0
    const enRoute = incoming[itemId] ?? 0
    assert(delivered === 0 && enRoute <= remaining, itemId)
    assert.equal(before.stock[itemId] - countWare(state, itemId), enRoute - fromHold, itemId)
  }
  console.log(fleetFirst ? '主控先发' : '副船先发', {
    副船去程毫秒: flights.map(f => f.durationMs), 主控去程毫秒: state.transit.legMs, 在途: incoming,
  })
  return state
}

function checkInFlight(state: GameState) {
  const restored = loadSaveFile(serializeSaveFile({ ...state, logs: [] })).state
  const rt = new PlayerStationGameRuntime(restored, ctx)
  rt.validateContext()
  validateBodyFleetContext(restored, ctx)
  assert.deepEqual(restored.playerStation?.bodyFlights, state.playerStation?.bodyFlights)
  assert.deepEqual(rt.g.shipLocks, state.playerStation?.shipLocks)
  assert.deepEqual(restored.stationSupply, state.stationSupply)
  assert.deepEqual(restored.transit, state.transit)
  assert.deepEqual(restored.combatEscort, state.combatEscort)
  for (const { itemId } of rt.view().bill) assert.equal(countWare(restored, itemId), countWare(state, itemId), itemId)
  for (const id of combatRosterOf(state)) assert.deepEqual(restored.fleet[id].cargo, state.fleet[id].cargo)
}

function compareTransports(text: string) {
  // 固定航路、配装与库存，只在本次计时排除随机袭击，避免把战损差距当作运力差距。
  const timed = { ...ctx, balance: { ...ctx.balance, encounter: { ...ctx.balance.encounter, lowSecMax: -10 } } }
  const single = (id: string) => ({ ...auxiliaries, shipIds: [id] })
  const cases = {
    旗鱼: [single(shipIds[0])], 海牛: [single(shipIds[1])], 两艘副船: [auxiliaries],
    主控两舰: [fleet], 副船先发: [auxiliaries, fleet], 主控先发: [fleet, auxiliaries],
  }
  for (const [name, requests] of Object.entries(cases)) {
    function launch() {
      const { state, savedAtWallMs } = loadSaveFile(text)
      const rt = new PlayerStationGameRuntime(state, timed)
      const initial = inspect(state)
      const bill = rt.view().bill
      for (const request of requests) check(rt.command('delivery', request), name)
      return { rt, state, savedAtWallMs, initial, bill }
    }
    const { rt, state, savedAtWallMs, initial, bill } = launch()
    const start = state.gameMs
    let constructionMs = 0
    while (state.transit.active || rt.g.bodyFlights?.length) {
      const remaining = state.transit.active ? state.transit.finishAtGameMs - state.gameMs : Infinity
      const step = Math.max(1, Math.min(60_000, rt.nextEventMs(), remaining))
      advanceGame(state, step, timed, { nowWallMs: savedAtWallMs + state.gameMs - start + step })
      if (!constructionMs && rt.g.station.project) constructionMs = state.gameMs - start
      assert(state.gameMs - start < 24 * 3_600_000, name)
    }
    const elapsedMs = state.gameMs - start
    const end = savedAtWallMs + elapsedMs
    const restored = loadSaveFile(serializeSaveFile({ ...state, logs: [] }, end)).state
    assert(constructionMs > 0 && !restored.combatEscort && !restored.transit.active && !restored.playerStation?.bodyFlights)
    assert.deepEqual(restored.playerStation!.shipLocks, {})
    for (const { itemId, need } of bill) {
      const cargo = restored.fleet[wing].cargo[itemId] ?? 0
      assert.equal(countWare(restored, itemId) + cargo + need, initial.stock[itemId] + (initial.cargo[itemId] ?? 0), itemId)
    }
    const offline = launch().state
    simulateOffline(offline, savedAtWallMs, end, timed)
    assert.equal(offline.gameMs, state.gameMs)
    assert.deepEqual(offline.playerStation!.station, rt.g.station)
    assert.deepEqual(offline.playerStation!.shipLocks, rt.g.shipLocks)
    assert.deepEqual(offline.stationSupply, state.stationSupply)
    assert.deepEqual(offline.transit, state.transit)
    assert.deepEqual(offline.warehouse.items, state.warehouse.items)
    console.log(name, { 开工毫秒: constructionMs, 全部返港毫秒: elapsedMs })
  }
}

const smokeOnly = process.argv.length === 3 && process.argv[2] === '--smoke'
assert(smokeOnly || process.argv.length === 2, '用法：npx tsx tools/player-station-game/generate-transport.ts [--smoke]')
if (!smokeOnly) {
  const text = generate(Date.now())
  mkdirSync(output, { recursive: true })
  writeFileSync(file, text, 'utf8')
}
const text = readFileSync(file, 'utf8')
console.log(file, verify(text))
if (smokeOnly) {
  const dispatched = [smoke(text, false), smoke(text, true)]
  dispatched.forEach(checkInFlight)
  compareTransports(text)
  console.log('两种发船顺序的在途存读均通过，备料档未改写。')
}
