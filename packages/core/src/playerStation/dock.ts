import type { PlayerStationGameRuntime } from './gameRuntime'
import type { DockOrder, DockResult, DockRun } from './dockModel'
import { dockSite, dockSlots, dockWorkerSlot, dockWorking, quarantineRefit, refitMatches, validRefitTarget, REFIT_KIT, REFIT_KITS, REFIT_MS } from './dockModel'
import { refitConflict, refitStock, remainingDamage } from './dockRefit'
import { dockBlueprint, dockLoad, dockRoom, dockSupply, hullOffer, shipDuration, shipOffer, stageShip, validShipOrder, HULL_MS, RESTOCK_MS } from './dockRecipes'
import { advanceWork, workRemaining } from './adjacency'
import { researchCompleted } from './research'
import { addShipToFleet } from '../fleetBook'
import { shipDisplayName } from '../instances'
import { addItem, cargoUnitM3, countWare, freeCargoM3Of, removeWare } from '../inventory'
import { bumpFirst } from '../firstTasks'
import { refundMaterialsToWarehouse } from '../state'
import { repairCostIsk } from '../shipyard'
import { stationShipAvailable } from './gameShips'
import { damageHeld } from './siegeDamageModel'
import { canPowerWork } from './runtime'
import { kitCommand, kitView, scheduleKits } from './dockKit'
import { workRate } from '../workRate'

export { cleanDock, dockCells, dockRequests, dockShips, dockWorking, type DockRun, type StationDock } from './dockModel'
export { dockLoad, HULL_MS, RESTOCK_MS } from './dockRecipes'

export function shipFactor(runtime: PlayerStationGameRuntime, cellIndex: number, heavy: boolean) {
  const base = runtime.factor?.(cellIndex, heavy ? 'heavyShip' : 'ship') ?? 1
  return base / workRate(runtime.state, 'make')
}

function factor(runtime: PlayerStationGameRuntime, run: DockRun) {
  if (run.kind === 'ship') return shipFactor(runtime, run.cellIndex, run.heavy)
  return runtime.factor?.(run.cellIndex, run.kind === 'refit' ? 'hull' : run.kind) ?? 1
}

function nextSlot(runtime: PlayerStationGameRuntime, cell: number, kind: DockRun['kind']) {
  const { g } = runtime
  const slots = dockSlots(g, cell, kind)
  const open = Array.from({ length: slots }, (_, i) => i)
    .filter(slot => !g.dock?.runs.some(r => r.cellIndex === cell && (r.slot ?? 0) === slot))
  const slot = open.find(i => !damageHeld(g, cell, i)) ?? open[0]
  return { slot, slots, busy: !open.length }
}

function canPower(runtime: PlayerStationGameRuntime, cell: number, slot: number) {
  const { g, host } = runtime
  return !damageHeld(g, cell, slot) && runtime.ready() && canPowerWork(g.station, host, cell)
}

function blocked(runtime: PlayerStationGameRuntime, run: DockRun) {
  if (run.kind === 'refit' && refitConflict(runtime, run)) return 'conflict'
  if (run.paused) return 'paused'
  if (runtime.g.frontier.disruption?.service === 'berth' || damageHeld(runtime.g, run.cellIndex, run.slot) || !runtime.ready() || !runtime.operational(run.cellIndex)) return 'power'
  if (run.people.some(i => !runtime.personFree(i, 'dock'))) return 'person'
  return undefined
}

function availablePeople(runtime: PlayerStationGameRuntime) {
  const busy = new Set(dockWorking(runtime.g))
  return runtime.g.population.people.flatMap((person, i) => person.status === 'resident'
    && !busy.has(i) && runtime.personFree(i, 'dock') ? [i] : [])
    .sort((a, b) => Number(!!runtime.g.training.qualifications[a]) - Number(!!runtime.g.training.qualifications[b]))
}

function availableShip(runtime: PlayerStationGameRuntime, id: string) {
  return Object.hasOwn(runtime.state.fleet, id) && id !== runtime.state.shipId && !runtime.g.sourceShips?.includes(id)
    && runtime.g.population.plan?.shipId !== id && runtime.shipFree(id)
}

export function dockView(runtime: PlayerStationGameRuntime, selectedBlueprint?: string) {
  const { g, state, ctx } = runtime
  const runs = (g.dock?.runs ?? []).map(run => ({
    ...structuredClone(run), factor: factor(runtime, run), blocked: blocked(runtime, run),
    remainingMs: workRemaining(run, run.durationMs, factor(runtime, run)),
    name: run.kind === 'ship' ? ctx.ships.get(run.defId)?.name : shipDisplayName(state, ctx, run.shipId),
  }))
  const cells = g.station.cells.flatMap(({ kind, cellIndex }) => {
    if (kind !== 'shipyard' && kind !== 'berth') return []
    const job = kind === 'shipyard' ? 'ship' : 'hull'
    const free = nextSlot(runtime, cellIndex, job)
    const enabled = dockSite(g, cellIndex, job)
    const expandable = enabled && free.slots === 1 && !g.development.projects.some(p => p.cellIndex === cellIndex)
      && researchCompleted(g.research, kind === 'berth' ? 'station-double-berth' : 'station-twin-yard')
    return [{ kind, cellIndex, ...free, enabled, expandable, online: enabled && !free.busy && canPower(runtime, cellIndex, free.slot) }]
  })
  const blueprints = [...ctx.shipBlueprints.values()].filter(bp => dockBlueprint(ctx, bp.id))
    .map(bp => shipOffer(runtime, bp)).sort((a, b) => Number(b.permit) - Number(a.permit) || a.tier - b.tier)
  const id = blueprints.find(row => row.id === selectedBlueprint)?.id ?? blueprints[0]?.id
  const durationMs = id ? shipDuration(state, ctx, ctx.shipBlueprints.get(id)!) : undefined
  const ships = Object.keys(state.fleet).filter(uid => availableShip(runtime, uid)).map(uid => ({
    damagePlugs: [...(state.fleet[uid].damagePlugs ?? [])],
    id: uid, name: shipDisplayName(state, ctx, uid), freeM3: freeCargoM3Of(state, ctx, uid), ...hullOffer(runtime, uid),
  }))
  const supplies = [...ctx.items.values()].filter(item => dockSupply(ctx, item.id) && cargoUnitM3(state, item) > 0)
    .map(item => ({ id: item.id, name: item.name, stock: countWare(state, item.id) })).sort((a, b) => b.stock - a.stock)
  return { cells, kit: kitView(runtime), people: availablePeople(runtime), runs, blueprints, ships, supplies, blueprintId: id,
    refit: researchCompleted(g.research, 'station-refit'), refitStock: refitStock(runtime),
    durationMs, last: g.dock?.last && { ...g.dock.last },
    shipyard: researchCompleted(g.research, 'station-shipyard'), berth: researchCompleted(g.research, 'station-berth') }
}

function cancel(runtime: PlayerStationGameRuntime, run: DockRun) {
  const { g, state } = runtime
  if (run.kind === 'ship') {
    refundMaterialsToWarehouse(state, run.materials)
    if (run.bookSpent) {
      state.blueprintStock[run.blueprintId] = (state.blueprintStock[run.blueprintId] ?? 0) + 1
      const concurrent = g.dock!.runs.some(other => other !== run && other.kind === 'ship' && other.blueprintId === run.blueprintId)
        || state.manufacturingRuns.some(other => other.active && other.blueprintId === run.blueprintId)
      if (!concurrent) state.spentOneTimeRecipes = state.spentOneTimeRecipes?.filter(id => id !== run.blueprintId)
    }
  } else {
    if (run.kind === 'refit') refundMaterialsToWarehouse(state, [{ itemId: REFIT_KIT, count: run.kits }])
    else if (run.kind === 'hull') state.wallet.isk += run.cost
    else {
      refundMaterialsToWarehouse(state, [{ itemId: run.itemId, count: run.count }])
      for (const kit of g.dock?.kits ?? []) {
        const index = kit.shipIds.indexOf(run.shipId)
        if (index >= 0 && kit.itemId === run.itemId) kit.remaining[index] = 0
      }
    }
    if ((run.kind !== 'refit' || !run.quarantined) && g.shipLocks[run.shipId] === 'dock') delete g.shipLocks[run.shipId]
  }
  g.dock!.runs.splice(g.dock!.runs.indexOf(run), 1)
}

const fail = (reason: string): DockResult => ({ ok: false, reason })

export function dockCommand(runtime: PlayerStationGameRuntime, action: Record<string, unknown>): DockResult {
  const { g, state, ctx } = runtime
  const { kind, cellIndex, shipId, blueprintId, itemId, limit, target } = action
  if (!g.active || !g.station.built) return fail('inactive')
  if (kind === 'kit' || kind === 'kit-stop') return kitCommand(runtime, action)
  if (typeof cellIndex !== 'number' || !Number.isSafeInteger(cellIndex)) return fail('invalid-cell')
  if (kind === 'pause' || kind === 'resume' || kind === 'cancel') {
    const current = g.dock?.runs.find(run => run.cellIndex === cellIndex && (run.slot ?? 0) === (action.slot === undefined ? 0 : action.slot))
    if (!current) return fail('no-run')
    if (current.kind === 'refit') {
      if (current.kits !== REFIT_KITS) return fail('invalid-action')
      if (kind !== 'cancel' && refitConflict(runtime, current)) return fail('ship')
    }
    if (kind === 'cancel') cancel(runtime, current)
    else current.paused = kind === 'pause'
    return { ok: true }
  }
  if (kind === 'reserve') {
    if (!dockSite(g, cellIndex, 'refit')) return fail('facility')
    const { reserve } = action
    if (typeof reserve !== 'number' || !Number.isSafeInteger(reserve) || reserve < 0) return fail('invalid-count')
    g.dock ??= { runs: [] }
    g.dock.militaryReserve = reserve
    return { ok: true }
  }
  if (kind !== 'ship' && kind !== 'hull' && kind !== 'restock' && kind !== 'refit') return fail('invalid-action')
  if (kind === 'refit' && !researchCompleted(g.research, 'station-refit')) return fail('research')
  if (!dockSite(g, cellIndex, kind)) return fail('facility')
  const open = nextSlot(runtime, cellIndex, kind)
  const slot = action.slot === undefined ? open.slot : action.slot
  if (open.busy) return fail('busy')
  if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot >= open.slots) return fail('facility')
  if (g.dock?.runs.some(r => r.cellIndex === cellIndex && (r.slot ?? 0) === slot)) return fail('busy')
  if (!canPower(runtime, cellIndex, slot)) return fail('power')
  const candidates = availablePeople(runtime), required = kind === 'ship' ? 2 : 1
  const people = action.people ?? candidates.slice(0, required)
  if (!Array.isArray(people) || people.length !== required || new Set(people).size !== required
    || !Array.from(people).every(i => candidates.includes(i))) return fail('person')
  const common: DockOrder = { cellIndex, ...(slot ? { slot } : {}), people: [...people], progressMs: 0, paused: false, durationMs: 0 }
  let order: DockRun
  if (kind === 'ship') {
    const bp = typeof blueprintId === 'string' ? dockBlueprint(ctx, blueprintId) : undefined
    if (!bp) return fail('recipe')
    const offer = shipOffer(runtime, bp)
    if (offer.blocked) return fail(offer.blocked)
    const staged = stageShip(state, ctx, bp)
    if (!staged) return fail('materials')
    order = { ...common, kind, durationMs: staged.durationMs, blueprintId: bp.id, defId: bp.shipId, heavy: offer.heavy,
      materials: staged.materials, bookSpent: staged.bookSpent }
    state.warehouse.items = staged.sim.warehouse.items
    if (staged.bookSpent) {
      state.blueprintStock = staged.sim.blueprintStock
      state.spentOneTimeRecipes = staged.sim.spentOneTimeRecipes
    }
  } else {
    if (typeof shipId !== 'string' || !availableShip(runtime, shipId)) return fail('ship')
    if (kind === 'refit') {
      if (action.confirm !== true || !validRefitTarget(action) || !refitMatches(action, state.fleet[shipId])) return fail('invalid-action')
      if (refitStock(runtime).missing || !removeWare(state, REFIT_KIT, REFIT_KITS)) return fail('materials')
      order = { ...common, kind, durationMs: REFIT_MS, shipId, kits: REFIT_KITS,
        damageIndex: action.damageIndex, damageKind: action.damageKind, damageSnapshot: [...action.damageSnapshot] }
    } else if (kind === 'hull') {
      const offer = hullOffer(runtime, shipId)
      if (offer.blocked) return fail(offer.blocked)
      order = { ...common, kind, durationMs: HULL_MS, shipId, cost: offer.cost }
      state.wallet.isk -= offer.cost
    } else {
      if (typeof itemId !== 'string' || typeof target !== 'number' || typeof limit !== 'number') return fail('invalid-action')
      const load = dockLoad(runtime, shipId, itemId, target, limit)
      if (!load) return fail('invalid-count')
      if (load.blocked) return fail(load.blocked)
      order = { ...common, kind, durationMs: RESTOCK_MS, shipId, itemId, count: load.count, target, limit }
      if (!removeWare(state, itemId, load.count)) return fail('materials')
    }
    g.shipLocks[shipId] = 'dock'
  }
  g.dock ??= { runs: [] }
  g.dock.runs.push(order)
  return { ok: true }
}

export function reconcileDock(runtime: PlayerStationGameRuntime) {
  scheduleKits(runtime, (shipId, kit, limit) => {
    for (const { kind, cellIndex } of runtime.g.station.cells) {
      if (kind !== 'berth' || nextSlot(runtime, cellIndex, 'restock').busy) continue
      if (dockCommand(runtime, { kind: 'restock', cellIndex, shipId, itemId: kit.itemId, target: kit.target, limit }).ok) return limit
    }
    return 0
  })
}

export function dockBuilding(runtime: PlayerStationGameRuntime) {
  return runtime.g.dock?.runs.some(run => run.kind === 'ship' && !blocked(runtime, run)) ?? false
}

export function dockNext(runtime: PlayerStationGameRuntime): number {
  let next = Infinity
  for (const run of runtime.g.dock?.runs ?? []) {
    if (!blocked(runtime, run)) next = Math.min(next, workRemaining(run, run.durationMs, factor(runtime, run)))
  }
  return next
}

function finish(runtime: PlayerStationGameRuntime, run: DockRun) {
  const { state, ctx, g } = runtime
  const dock = g.dock!
  const { cellIndex, kind } = run
  if (run.kind === 'ship') {
    const shipId = addShipToFleet(state, run.defId)
    state.firstShipBuilt = true
    bumpFirst(state, 'ships')
    dock.last = { kind, cellIndex, shipId }
  } else {
    const shipId = run.shipId, ship = state.fleet[shipId]
    if (!ship || g.shipLocks[shipId] !== 'dock') throw new Error('Missing dock ship')
    if (run.kind === 'refit') {
      const remaining = remainingDamage(run)
      if (remaining.length) ship.damagePlugs = remaining
      else delete ship.damagePlugs
      dock.last = { kind, cellIndex, shipId, damageKind: run.damageKind, damageIndex: run.damageIndex }
    } else if (run.kind === 'hull') {
      ship.armorPct = 1
      ship.durability = 1
      bumpFirst(state, 'repairs')
      dock.last = { kind, cellIndex, shipId }
    } else {
      const load = Math.min(run.count, Math.max(0, run.target - (ship.cargo[run.itemId] ?? 0)),
        dockRoom(state, ctx, shipId, run.itemId))
      if (load > 0) addItem(state, run.itemId, load, shipId)
      if (load < run.count) refundMaterialsToWarehouse(state, [{ itemId: run.itemId, count: run.count - load }])
      dock.last = { kind, cellIndex, shipId, itemId: run.itemId, count: load }
    }
    delete g.shipLocks[shipId]
  }
  dock.runs.splice(dock.runs.indexOf(run), 1)
}

export function advanceDock(runtime: PlayerStationGameRuntime, step: number): void {
  if (!Number.isSafeInteger(step) || step < 0) throw new Error('Invalid dock elapsed time')
  if (!runtime.g.dock?.runs.length || !step) return
  const active = runtime.g.dock.runs.filter(run => {
    const reason = blocked(runtime, run)
    if (reason === 'conflict' && run.kind === 'refit') quarantineRefit(runtime.g, run)
    return !reason
  })
  for (const run of active) {
    const f = factor(runtime, run)
    advanceWork(run, Math.min(step, workRemaining(run, run.durationMs, f)), f)
    if (run.progressMs >= run.durationMs) finish(runtime, run)
  }
}

export function validateDock(runtime: PlayerStationGameRuntime): void {
  const { g, state, ctx } = runtime
  for (const kit of g.dock?.kits ?? []) {
    if (!dockSupply(ctx, kit.itemId) || !(cargoUnitM3(state, ctx.items.get(kit.itemId)) > 0))
      throw new Error('Invalid station kit supply')
  }
  for (const run of g.dock?.runs ?? []) {
    const absent = (id: number, slot: number) => g.population.people[id]?.status === 'resident'
      && g.siege?.rescue.batch?.workers.some(w => w.id === id && w.work === 'dock' && w.cell === run.cellIndex && w.slot === dockWorkerSlot(run, slot))
    if (!dockSite(g, run.cellIndex, run.kind) || (run.slot ?? 0) >= dockSlots(g, run.cellIndex, run.kind)
      || run.people.some((id, slot) => !runtime.personFree(id, 'dock') && !absent(id, slot))) {
      throw new Error('Invalid dock assignment')
    }
    if (run.kind === 'ship') {
      if (!validShipOrder(runtime, run)) throw new Error('Invalid dock ship order')
      continue
    }
    if (run.kind === 'refit') {
      if (run.kits !== REFIT_KITS || run.durationMs !== REFIT_MS || !validRefitTarget(run)) throw new Error('Invalid berth refit')
      if (refitConflict(runtime, run)) quarantineRefit(g, run)
      continue
    }
    if (g.shipLocks[run.shipId] !== 'dock' || !stationShipAvailable(state, ctx, run.shipId, true)) throw new Error('Invalid berth ship')
    if (run.kind === 'hull') {
      const fullCost = repairCostIsk({ ...state, skills: { ...state.skills, trained: { ...state.skills.trained,
        'repair-engineering': 0, 'station-protocol': 0 } } }, run.shipId, ctx)
      if (run.durationMs !== HULL_MS || !fullCost || !run.cost || run.cost > fullCost) throw new Error('Invalid berth repair')
    } else {
      const item = dockSupply(ctx, run.itemId)
      if (!item || run.durationMs !== RESTOCK_MS || !(cargoUnitM3(state, item) > 0)
        || (state.fleet[run.shipId].cargo[run.itemId] ?? 0) + run.count > run.target
        || run.count > dockRoom(state, ctx, run.shipId, run.itemId)) throw new Error('Invalid berth cargo')
    }
  }
}
