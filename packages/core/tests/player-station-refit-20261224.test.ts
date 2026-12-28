import { describe, expect, it, vi } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState, type GameState } from '../src/state'
import { fitModule } from '../src/equipment'
import { addShipToFleet } from '../src/fleetBook'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { plugBlockReasonOf } from '../src/plugs'
import { SHIP_DAMAGE_DEFS, type ShipDamageKind } from '../src/shipDamage'
import { repairCostIsk } from '../src/shipyard'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { ALL_STATION_RESEARCH, researchCompleted, stationResearchCategory } from '../src/playerStation/research'
import { advanceDock, dockShips, dockNext, dockView, dockWorking, dockRequests, HULL_MS, cleanDock } from '../src/playerStation/dock'
import { REFIT_KIT, REFIT_MS } from '../src/playerStation/dockModel'
import { refitPreview, refitStock } from '../src/playerStation/dockRefit'

const ctx = buildSimContext()
const cellIndex = 5
const management = 'plug-pirate-damage-management'
const tech = 'station-refit'
const eta = Math.ceil(30 * 60_000 * 9 / 11)
const cancel = { kind: 'cancel', cellIndex }
function reload(state: GameState) {
  const runtime = new PlayerStationGameRuntime(loadSaveFile(serializeSaveFile(state, 0)).state, ctx)
  runtime.validateContext()
  return runtime
}

function world(damage: ShipDamageKind[] = ['shield', 'cargo', 'shield']) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const uid = addShipToFleet(state, 'sh-falconet')
  const twin = addShipToFleet(state, 'sh-falconet')
  const ship = state.fleet[uid]
  ship.damagePlugs = [...damage]
  state.fleet[twin].damagePlugs = [...damage]
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = g.development.expanded = true
  g.history.refiningPeak = 1
  for (const p of ALL_STATION_RESEARCH) {
    if (p.id === g.research.projectId) {
      g.research.completed = true
      g.research.progressMs = p.durationMs
    } else if (['station-warning', 'station-manufacturing', 'station-shipyard', 'station-berth', 'station-equipment',
      'station-dispatch', tech].includes(p.id)) g.research.archives[p.id] = { completed: true, progressMs: p.durationMs }
  }
  const cells = ['power', 'life-support', 'service', 'research', 'shipyard', 'berth', 'power', 'refinery', 'warning'] as const
  g.station.cells = cells.map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  for (let i = 0; i < 6; i++) g.population.people[i] = { status: 'resident', receiveMs: 120_000 }
  g.training.qualifications[0] = 'researcher'
  state.warehouse.items[REFIT_KIT] = 9
  const runtime = new PlayerStationGameRuntime(state, ctx)
  const command = (action: Record<string, unknown>) => runtime.command('dock', action)
  const order = (index: number) => ({ kind: 'refit', cellIndex, confirm: true, ...refitPreview(runtime, uid, index)!.target })
  return { state, g, runtime, uid, twin, ship, command, order }
}

describe('station-refit', () => {
  it('keeps legacy damage and gates the 180 min industrial research on both prerequisites', () => {
    const { state, g, runtime, command, order, uid } = world()
    delete g.research.archives[tech]
    const prior = reload(state)
    expect(prior.g.dock).toBeUndefined()
    expect(prior.state.fleet[uid].damagePlugs).toEqual(['shield', 'cargo', 'shield'])
    expect(dockView(prior).refit).toBe(false)
    expect(command(order(0)).ok).toBe(false)
    expect(stationResearchCategory(tech)).toBe('industry')
    expect(stationResearchCategory('station-berth')).toBe('engineering')
    expect(stationResearchCategory('station-joint')).toBe('defense')
    const assign = () => runtime.command('research', { kind: 'assign', cellIndex: 3, personIndex: 0, projectId: tech })
    for (const key of ['station-berth', 'station-equipment'] as const) {
      const saved = g.research.archives[key]
      delete g.research.archives[key]
      expect(assign()).toEqual({ ok: false, reason: 'project' })
      g.research.archives[key] = saved
    }
    const spy = vi.spyOn(runtime, 'factor')
    expect(assign().ok).toBe(true)
    expect(ALL_STATION_RESEARCH.find(p => p.id === tech)?.durationMs).toBe(180 * 60_000)
    const duration = runtime.researchView().remainingMs
    expect(spy).toHaveBeenCalledWith(3, 'research')
    expect(spy).not.toHaveBeenCalledWith(3, 'defenseResearch')
    runtime.advance(duration - 1)
    expect(researchCompleted(g.research, tech)).toBe(false)
    runtime.advance(1)
    expect(dockView(runtime).refit).toBe(true)
    expect(command(order(0)).ok).toBe(true)
  })

  it.each(SHIP_DAMAGE_DEFS.map(d => d.id))('previews and processes just the selected %s in a full HP ship', kind => {
    const other = kind === 'shield' ? 'hull' : 'shield'
    const { runtime, state, uid, ship, twin, command, order } = world([kind, other, kind])
    if (kind === 'range') expect(fitModule(state, 'mod-turret-kin-1', ctx, { shipId: uid }).ok).toBe(true)
    const initial = structuredClone(ship)
    const preview = refitPreview(runtime, uid, 2)!
    expect(ship).toEqual(initial)
    expect(preview.before.multiplier).toBeCloseTo(.9025)
    expect(preview.after.multiplier).toBeCloseTo(.95)
    expect(preview.after.value).toBeGreaterThan(preview.before.value)
    expect(preview.losesResist).toBe(false)
    const action = order(2)
    expect(command(action).ok).toBe(true)
    action.damageSnapshot[1] = kind
    runtime.advance(eta)
    expect(ship).toEqual({ ...initial, damagePlugs: [kind, other] })
    expect(state.fleet[twin].damagePlugs).toEqual([kind, other, kind])
    expect(refitPreview(runtime, uid, 0)!.before).toEqual(preview.after)
    expect(runtime.g.dock?.last).toEqual({ kind: 'refit', shipId: uid, cellIndex, damageIndex: 2, damageKind: kind })
    expect(command(action).ok).toBe(false)
    expect(state.warehouse.items[REFIT_KIT]).toBe(6)
  })

  it('preserves fitted equipment, ordinary plugs, cargo, crew and relative damage without issuing rewards', () => {
    const { runtime, state, g, uid, ship, command, order } = world(['shield', 'shield'])
    expect(fitModule(state, 'mod-turret-kin-1', ctx, { shipId: uid }).ok).toBe(true)
    g.station.cells[7].kind = 'training'
    expect(runtime.command('crew', { kind: 'create', shipId: uid }).ok).toBe(true)
    runtime.advance(30 * 60_000)
    expect(g.crew.teams[0]).toMatchObject({ shipId: uid, activity: 'idle' })
    ship.durability = .57
    ship.armorPct = .24
    ship.plugs = [management]
    ship.cargo[REFIT_KIT] = 2
    const before = structuredClone({ ship, crew: g.crew, warehouse: state.warehouse, wallet: state.wallet, bay: state.moduleBay })
    const p = refitPreview(runtime, uid, 1)!
    expect(p.before.multiplier).toBeCloseTo(.9801)
    expect(p.after.multiplier).toBeCloseTo(.99)
    expect(p.losesResist).toBe(true)
    for (const part of ['kinetic', 'plasma'] as const) expect(p.before[part] - p.after[part]).toBeCloseTo(.03)
    for (const i of [1, 0]) {
      expect(command(order(i)).ok).toBe(true)
      runtime.advance(eta)
    }
    before.crew.clockMs += 2 * eta
    delete before.ship.damagePlugs
    before.warehouse.items[REFIT_KIT] -= 6
    expect({ ship, crew: g.crew, warehouse: state.warehouse, wallet: state.wallet, bay: state.moduleBay }).toEqual(before)
    expect(plugBlockReasonOf(state, uid)?.textId).toBe('core.plug.007')
    expect(refitPreview(runtime, uid, 0)).toBeUndefined()
  })

  it('keeps all duplicates beyond the ten-piece resistance cap across a real save roundtrip', () => {
    const { state, command, ship, uid, order, runtime } = world(Array(24).fill('shield'))
    ship.plugs = [management]
    expect(refitPreview(runtime, uid, 13)!.losesResist).toBe(false)
    expect(command(order(13)).ok).toBe(true)
    runtime.advance(12345)
    const loaded = reload(state)
    expect(dockNext(loaded)).toBe(eta - 12345)
    loaded.advance(eta - 12346)
    expect(loaded.state.fleet[uid].damagePlugs).toHaveLength(24)
    loaded.advance(1)
    const after = reload(loaded.state)
    after.advance(64 * 3600_000)
    expect(after.state.fleet[uid].damagePlugs).toEqual(Array(23).fill('shield'))
    expect(after.state.warehouse.items[REFIT_KIT]).toBe(6)
    expect(after.g.dock?.runs).toEqual([])
    expect(after.g.shipLocks).toEqual({})
    expect(after.g.dock?.last?.damageIndex).toBe(13)
  })

  it('requires an explicit and current selection, idle auxiliary, worker, power and the right berth', () => {
    const { runtime, state, ship, uid, g, command, order } = world()
    const original = order(2)
    state.fleet[state.shipId].damagePlugs = [...original.damageSnapshot]
    for (const partial of [
      { confirm: false }, { confirm: undefined }, { damageSnapshot: ['shield'] }, { damageKind: 'cargo' },
      { damageIndex: 9 }, { damageIndex: .5 }, { damageIndex: -1 }, { damageIndex: 1 },
      { damageSnapshot: ['cargo', 'shield', 'shield'] }, { shipId: state.shipId }, { shipId: 'missing' },
      { people: [] }, { people: [3, 4] }, { people: [90] }, { cellIndex: 4 },
    ]) expect(command({ ...original, ...partial }).ok).toBe(false)
    for (const lock of ['mining', 'training', 'security', 'population', 'trade'] as const) {
      g.shipLocks[uid] = lock
      expect(dockView(runtime).ships.some(s => s.id === uid)).toBe(false)
      expect(command(original).ok).toBe(false)
    }
    delete g.shipLocks[uid]
    g.sourceShips = [uid]
    expect(command(original).ok).toBe(false)
    delete g.sourceShips
    g.station.cells[cellIndex].enabled = false
    expect(command(original)).toEqual({ ok: false, reason: 'power' })
    expect(ship.damagePlugs).toEqual(original.damageSnapshot)
    expect(g.dock).toBeUndefined()
    expect(state.warehouse.items[REFIT_KIT]).toBe(9)
  })

  it('takes only surplus warehouse kits, locks a worker and the ship, and refunds exactly once', () => {
    const { runtime, g, state, ship, uid, command, order } = world()
    const request = order(1)
    ship.cargo[REFIT_KIT] = 8
    for (const reserve of [-1, .5, Infinity, NaN, '1']) expect(command({ kind: 'reserve', cellIndex, reserve }).ok).toBe(false)
    expect(command({ kind: 'reserve', cellIndex, reserve: 7 }).ok).toBe(true)
    expect(refitStock(runtime)).toEqual({ stock: 9, reserve: 7, available: 2, missing: 1 })
    expect(command({ ...request, reserve: 0 })).toEqual({ ok: false, reason: 'materials' })
    expect(state.warehouse.items[REFIT_KIT]).toBe(9)
    expect(dockWorking(g)).toEqual([])
    expect(g.shipLocks).toEqual({})
    expect(command({ kind: 'reserve', cellIndex, reserve: 6 }).ok).toBe(true)
    expect(command({ ...request, people: [2] }).ok).toBe(true)
    expect(refitStock(runtime)).toEqual({ stock: 6, reserve: 6, available: 0, missing: 3 })
    expect(dockWorking(g)).toEqual([2])
    expect(g.shipLocks[uid]).toBe('dock')
    expect(dockShips(g)).toEqual([uid])
    expect(dockView(runtime).people).not.toContain(2)
    expect(dockView(runtime).ships.map(s => s.id)).not.toContain(uid)
    expect(command({ ...request, kind: 'hull' })).toEqual({ ok: false, reason: 'busy' })
    expect(command({ ...request, kind: 'restock' })).toEqual({ ok: false, reason: 'busy' })
    expect(command(request).ok).toBe(false)
    runtime.advance(12000)
    const loaded = reload(state)
    expect(loaded.g.dock?.militaryReserve).toBe(6)
    expect(loaded.command('dock', cancel).ok).toBe(true)
    expect(loaded.command('dock', cancel).ok).toBe(false)
    expect(loaded.state.fleet[uid]).toEqual(ship)
    expect(loaded.state.warehouse.items[REFIT_KIT]).toBe(9)
    expect(loaded.g.shipLocks).toEqual({})
    expect(dockWorking(loaded.g)).toEqual([])
    expect(reload(loaded.state).command('dock', cancel).ok).toBe(false)
  })

  it('uses hull adjacency and stalls without power or when paused, preserving fractional work', () => {
    const { runtime, g, state, ship, command, order } = world()
    expect(command(order(0)).ok).toBe(true)
    expect(dockNext(runtime)).toBe(eta)
    g.station.cells[4].enabled = false
    expect(dockNext(runtime)).toBe(Math.ceil(REFIT_MS * 10 / 11))
    g.station.cells[4].enabled = true
    runtime.advance(17)
    const progress = structuredClone(g.dock!.runs[0])
    g.station.cells[cellIndex].enabled = false
    expect(dockNext(runtime)).toBe(Infinity)
    runtime.advance(REFIT_MS)
    expect(g.dock?.runs[0]).toEqual(progress)
    g.station.cells[cellIndex].enabled = true
    expect(command({ kind: 'pause', cellIndex }).ok).toBe(true)
    expect(dockRequests(g)).toEqual([])
    runtime.advance(REFIT_MS)
    expect(g.dock?.runs[0]).toEqual({ ...progress, paused: true })
    expect(command({ kind: 'resume', cellIndex }).ok).toBe(true)
    expect(dockNext(runtime)).toBe(eta - 17)
    runtime.advance(eta - 17)
    expect(ship.damagePlugs).toEqual(['cargo', 'shield'])
    expect(state.warehouse.items[REFIT_KIT]).toBe(6)
  })

  it.each(['missing', 'reordered', 'lost lock', 'flagship'] as const)('quarantines %s on load and never redirects a job', issue => {
    const { state, g, uid, twin, ship, command, order } = world()
    expect(command(order(2)).ok).toBe(true)
    if (issue === 'missing') delete state.fleet[uid]
    if (issue === 'reordered') ship.damagePlugs = ['cargo', 'shield', 'shield']
    if (issue === 'lost lock') delete g.shipLocks[uid]
    if (issue === 'flagship') state.shipId = uid
    const loaded = reload(state)
    expect(loaded.g.dock?.runs[0]).toMatchObject({ paused: true, quarantined: true, kits: 3 })
    expect(loaded.g.shipLocks[uid]).toBeUndefined()
    expect(dockNext(loaded)).toBe(Infinity)
    expect(dockView(loaded).runs[0].blocked).toBe('conflict')
    loaded.advance(REFIT_MS)
    expect(loaded.state.fleet[uid]?.damagePlugs).toEqual(state.fleet[uid]?.damagePlugs)
    expect(loaded.state.fleet[twin].damagePlugs).toEqual(['shield', 'cargo', 'shield'])
    expect(loaded.state.warehouse.items[REFIT_KIT]).toBe(6)
    const again = reload(loaded.state)
    expect(again.command('dock', { kind: 'resume', cellIndex }).ok).toBe(false)
    expect(again.command('dock', cancel).ok).toBe(true)
    expect(again.command('dock', cancel).ok).toBe(false)
    expect(again.state.warehouse.items[REFIT_KIT]).toBe(9)
  })

  it('rechecks before settlement and preserves a lock subsequently held by another duty', () => {
    const { runtime, g, ship, command, order, uid } = world()
    expect(command(order(0)).ok).toBe(true)
    g.shipLocks[uid] = 'security'
    advanceDock(runtime, REFIT_MS)
    expect(ship.damagePlugs).toEqual(['shield', 'cargo', 'shield'])
    expect(g.dock?.runs[0]).toMatchObject({ paused: true, quarantined: true, progressMs: 0 })
    expect(command(cancel).ok).toBe(true)
    expect(g.shipLocks[uid]).toBe('security')
  })

  it('rejects corrupt receipts, selectors, duplicate occupancy and invalid reserve fields', () => {
    const { command, order, g } = world()
    expect(command(order(2)).ok).toBe(true)
    const original = g.dock!.runs[0]
    for (const patch of [
      { damageSnapshot: ['shield', 'unknown', 'shield'] }, { damageIndex: 4 }, { damageIndex: 1 }, { damageIndex: null },
      { damageKind: 'hull' }, { kits: 4 }, { kits: 2 }, { durationMs: REFIT_MS + 1 }, { paused: false, quarantined: true },
      { people: [1, 2] }, { progressMs: REFIT_MS }, { extra: true },
    ]) expect(() => cleanDock({ runs: [{ ...original, ...patch }] }, g)).toThrow()
    expect(() => cleanDock({ runs: [original, original] }, g)).toThrow()
    expect(() => cleanDock({ runs: [original], militaryReserve: -1 }, g)).toThrow()
  })

  it('keeps workers and prepayments separate across berths and never unlocks a replacement duty', () => {
    const { g, state, uid, twin, ship, runtime, command, order } = world()
    g.station.cells[7].kind = 'berth'
    expect(command({ ...order(0), people: [1] }).ok).toBe(true)
    expect(command({ ...order(2), cellIndex: 7 })).toEqual({ ok: false, reason: 'ship' })
    const second = { ...order(1), cellIndex: 7, shipId: twin }
    expect(command({ ...second, people: [1] })).toEqual({ ok: false, reason: 'person' })
    expect(command({ ...second, people: [2] }).ok).toBe(true)
    expect(state.warehouse.items[REFIT_KIT]).toBe(3)
    ship.damagePlugs = ['armor', 'cargo', 'shield']
    runtime.advance(1)
    expect(dockShips(g)).toEqual([twin])
    expect(command({ kind: 'cancel', cellIndex: 7 }).ok).toBe(true)
    expect(command({ ...order(0), cellIndex: 7 }).ok).toBe(true)
    expect(command(cancel).ok).toBe(true)
    expect(g.shipLocks[uid]).toBe('dock')
    runtime.advance(REFIT_MS)
    expect(ship.damagePlugs).toEqual(['cargo', 'shield'])
    expect(state.fleet[twin].damagePlugs).toEqual(['shield', 'cargo', 'shield'])
    expect(state.warehouse.items[REFIT_KIT]).toBe(6)
    expect(g.shipLocks).toEqual({})
  })

  it('ordinary hull repair and idle time leave all damage plugs untouched', () => {
    const { state, runtime, ship, uid, command } = world()
    ship.durability = .5
    ship.armorPct = .6
    state.wallet.isk = repairCostIsk(state, uid, ctx)
    expect(command({ kind: 'hull', shipId: uid, cellIndex }).ok).toBe(true)
    runtime.advance(HULL_MS + 8 * 3600_000)
    expect(ship).toMatchObject({ durability: 1, armorPct: 1, damagePlugs: ['shield', 'cargo', 'shield'] })
    expect(state.warehouse.items[REFIT_KIT]).toBe(9)
    expect(state.wallet.isk).toBe(0)
  })
})
