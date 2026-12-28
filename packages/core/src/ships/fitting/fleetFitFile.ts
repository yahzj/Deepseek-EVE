import type { GameState } from '../../state'
import type { CommandResult } from '../../engine'
import type { FittedModules, SimContext } from '../../types'
import { combatRosterOf } from '../../combat/command/roster'
import { COMBAT_MAX_SHIPS } from '../../combat/command/rules'
import { fleetDefOf } from '../../instances'
import { isRackModule, rackOf } from '../../labels'
import { ammoTiersOf } from '../../ammoTiers'
import { AMMO_TYPES } from './ammo'

export const FLEET_FIT_FILE_MAX_BYTES = 256 * 1024
export const FLEET_FIT_RACKS = ['high', 'mid', 'low'] as const

export interface FleetFitShip {
  defId: string
  fitted: FittedModules
  droneLoad: Record<string, number>
  plugs: string[]
  ammoPref: NonNullable<GameState['fleet'][string]['ammoPref']>
}

export interface FleetFitFile {
  format: 'whale-fleet-fit'
  version: 1
  ships: FleetFitShip[]
}

export type FleetFitFileResult = { ok: true; file: FleetFitFile } | (CommandResult & { ok: false })

export function fleetFitError(code: string, p1?: string | number): CommandResult & { ok: false } {
  return { ok: false, errorId: `core.fleetFit.${code}`, ...(p1 === undefined ? {} : { errorParams: { p1 } }) }
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function parseFleetFitFile(text: string, ctx: SimContext): FleetFitFileResult {
  if (text.length > FLEET_FIT_FILE_MAX_BYTES) return fleetFitError('001')
  let raw: unknown
  try { raw = JSON.parse(text) } catch { return fleetFitError('001') }
  if (!record(raw) || raw.format !== 'whale-fleet-fit' || raw.version !== 1 || !Array.isArray(raw.ships)
    || !raw.ships.length || raw.ships.length > COMBAT_MAX_SHIPS) return fleetFitError('001')
  const ships: FleetFitShip[] = []
  for (const row of raw.ships) {
    if (!record(row) || typeof row.defId !== 'string' || !ctx.ships.has(row.defId)
      || !record(row.fitted) || !record(row.droneLoad) || !record(row.ammoPref)
      || !Array.isArray(row.plugs) || row.plugs.length > 32) return fleetFitError('001')
    const fitted: FittedModules = { high: [], mid: [], low: [] }
    for (const rack of FLEET_FIT_RACKS) {
      const slots = row.fitted[rack]
      if (!Array.isArray(slots) || slots.length > 64) return fleetFitError('001')
      for (const id of slots) {
        const def = typeof id === 'string' ? ctx.modules.get(id) : undefined
        if (id !== null && (!def || !isRackModule(def) || rackOf(def) !== rack)) return fleetFitError('001')
        fitted[rack].push(id as string | null)
      }
      while (fitted[rack].at(-1) === null) fitted[rack].pop()
    }
    const plugs: string[] = []
    for (const id of row.plugs) {
      if (typeof id !== 'string' || ctx.modules.get(id)?.slot !== 'plug') return fleetFitError('001')
      plugs.push(id)
    }
    const droneLoad: Record<string, number> = {}
    if (Object.keys(row.droneLoad).length > 64) return fleetFitError('001')
    for (const [id, count] of Object.entries(row.droneLoad)) {
      if (ctx.items.get(id)?.kind !== 'drone' || typeof count !== 'number'
        || !Number.isSafeInteger(count) || count <= 0 || count > 100000) return fleetFitError('001')
      droneLoad[id] = count
    }
    const ammoPref: FleetFitShip['ammoPref'] = {}
    if (Object.keys(row.ammoPref).some(type => !AMMO_TYPES.includes(type as typeof AMMO_TYPES[number]))) return fleetFitError('001')
    for (const type of AMMO_TYPES) {
      const id = row.ammoPref[type]
      if (id === undefined) continue
      if (typeof id !== 'string' || !ammoTiersOf(ctx, type).some(item => item.id === id)) return fleetFitError('001')
      ammoPref[type] = id
    }
    ships.push({ defId: row.defId, fitted, droneLoad, plugs, ammoPref })
  }
  return { ok: true, file: { format: 'whale-fleet-fit', version: 1, ships } }
}

export function exportFleetFitFile(state: GameState, ctx: SimContext): FleetFitFileResult {
  const ships: FleetFitShip[] = []
  for (const id of combatRosterOf(state)) {
    const ship = state.fleet[id]
    const def = fleetDefOf(state, ctx, id)
    if (!ship || !def) return fleetFitError('001')
    ships.push({ defId: def.id, fitted: structuredClone(ship.fitted), droneLoad: { ...ship.droneLoad },
      plugs: [...(ship.plugs ?? [])], ammoPref: { ...ship.ammoPref } })
  }
  return parseFleetFitFile(JSON.stringify({ format: 'whale-fleet-fit', version: 1, ships }), ctx)
}
