import type { GameState } from '../state'
import type { SimContext } from '../types'
import { createPlayerSpec } from '../combat/player/create'
import { cargoCapacityM3Of, countWare } from '../inventory'
import { plugEffectsOf } from '../plugs'
import { shipDamageEffects, type ShipDamageKind } from '../shipDamage'
import type { PlayerStationGameRuntime } from './gameRuntime'
import { stationShipAvailable } from './gameShips'
import { REFIT_KIT, REFIT_KITS, REFIT_MS, refitMatches, validRefitTarget, type RefitOrder, type RefitTarget } from './dockModel'

export function refitStock(runtime: PlayerStationGameRuntime) {
  const stock = countWare(runtime.state, REFIT_KIT)
  const reserve = runtime.g.dock?.militaryReserve ?? 0
  const available = Math.max(0, Math.min(stock - reserve, runtime.host.available(REFIT_KIT)))
  return { stock, reserve, available, missing: Math.max(0, REFIT_KITS - available) }
}

export function refitConflict(runtime: PlayerStationGameRuntime, run: RefitOrder) {
  const { g, state, ctx } = runtime
  return run.quarantined || run.kits !== REFIT_KITS || run.durationMs !== REFIT_MS
    || !validRefitTarget(run) || !refitMatches(run, state.fleet[run.shipId])
    || g.shipLocks[run.shipId] !== 'dock' || !stationShipAvailable(state, ctx, run.shipId, true)
    || g.sourceShips?.includes(run.shipId) || g.population.plan?.shipId === run.shipId
}

export function remainingDamage(target: RefitTarget) {
  const remaining = [...target.damageSnapshot]
  remaining.splice(target.damageIndex, 1)
  return remaining
}

function stats(state: GameState, ctx: SimContext, shipId: string, kind: ShipDamageKind) {
  const spec = createPlayerSpec(state, ctx, shipId)
  if (!spec) return
  const management = plugEffectsOf(state, ctx, shipId).find(p => p.damageManagement)?.damageManagement
  const multiplier = shipDamageEffects(state.fleet[shipId].damagePlugs, management)[kind]
  const value = kind === 'shield' ? spec.hp.s : kind === 'armor' ? spec.hp.a : kind === 'hull' ? spec.hp.h
    : kind === 'cargo' ? cargoCapacityM3Of(state, ctx, shipId) : kind === 'speed' ? spec.speedMps
    : spec.weapons.reduce((max, w) => w.disabled ? max : Math.max(max, w.maxRangeM), 0)
  return { value, multiplier, kinetic: spec.resists.hull?.kinetic ?? 0, plasma: spec.resists.hull?.plasma ?? 0 }
}

export function refitPreview(runtime: PlayerStationGameRuntime, shipId: string, damageIndex: number) {
  const { state, ctx } = runtime
  const ship = state.fleet[shipId]
  const damageSnapshot = [...(ship?.damagePlugs ?? [])]
  const target = { shipId, damageIndex, damageKind: damageSnapshot[damageIndex], damageSnapshot }
  if (!validRefitTarget(target)) return
  const fitted = { ...ship, damagePlugs: remainingDamage(target) }
  const simulated = { ...state, fleet: { ...state.fleet, [shipId]: fitted } }
  const before = stats(state, ctx, shipId, target.damageKind)
  const after = stats(simulated, ctx, shipId, target.damageKind)
  if (!before || !after) return
  return { target, before, after, losesResist: after.kinetic < before.kinetic || after.plasma < before.plasma }
}
