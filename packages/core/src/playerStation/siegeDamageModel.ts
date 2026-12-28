import { essentialFacility, facilityRepair, maxLevel, stationSlots } from './development'
import type { PlayerStationGame } from './gameTypes'
import type { PlayerFacilityKind, PlayerStationBill } from './types'

export const DAMAGE_CONTROL_MS = 10 * 60_000
export interface StationDamage {
  light: { cellIndex: number; slot: number; until: number; installation?: true }[]
  reserve?: Record<string, number>
  last?: { at: number; light: number; heavy: boolean }
}
export function newDamage(): StationDamage { return { light: [] } }

export function damageHeld(g: PlayerStationGame, cell: number, slot = 0) {
  return g.development.damaged.includes(cell)
    || !!g.siege?.damage.light.some(d => d.cellIndex === cell && d.slot === slot && !d.installation)
}

export function damageMaterials(kinds: PlayerFacilityKind[]) {
  const bill: Record<string, number> = {}
  for (const kind of new Set(kinds)) {
    for (const [id, count] of Object.entries(facilityRepair(kind).bill)) bill[id] = Math.max(count, bill[id] ?? 0)
  }
  return bill
}

function exactReserve(bill: PlayerStationBill) {
  const types: PlayerFacilityKind[] = ['power', 'life-support', 'service', 'berth']
  for (let mask = 1; mask < 16; mask++) {
    const allowed = damageMaterials(types.filter((_, i) => mask & (1 << i)))
    if (Object.keys(allowed).length === Object.keys(bill).length && Object.entries(allowed).every(([k, n]) => bill[k] === n)) return true
  }
  return false
}
function fields(value: unknown, allowed: string) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => allowed.split(' ').includes(key))
}
export function cleanDamage(raw: unknown, g: PlayerStationGame): StationDamage {
  if (raw === undefined) return newDamage()
  const d = raw as StationDamage, now = g.security.clockMs
  const invalid = (): never => { throw new Error('Invalid station damage snapshot') }
  if (!fields(raw, 'light reserve last') || !Array.isArray(d.light) || d.light.length > 2) return invalid()
  const seen = new Set<number>()
  for (const row of d.light) {
    if (!fields(row, 'cellIndex slot until installation') || !Number.isSafeInteger(row.until)
      || row.until <= now || row.until > now + DAMAGE_CONTROL_MS || !Number.isInteger(row.cellIndex)
      || !Number.isInteger(row.slot) || row.slot < 0 || row.slot >= stationSlots(g.development, row.cellIndex)
      || row.installation !== undefined && (row.installation !== true || row.slot !== 0)
      || seen.has(row.cellIndex) || g.development.damaged.includes(row.cellIndex)
      || !g.station.cells.some(c => c.cellIndex === row.cellIndex && !essentialFacility(c.kind)
        && (!row.installation || stationSlots(g.development, row.cellIndex) < maxLevel(c.kind, g.development)))
      || g.station.projects.some(p => p.cellIndex === row.cellIndex)) return invalid()
    seen.add(row.cellIndex)
  }
  if (d.reserve !== undefined && (!g.station.built || !d.reserve || typeof d.reserve !== 'object'
    || Array.isArray(d.reserve) || !exactReserve(d.reserve))) return invalid()
  const last = d.last
  if (last !== undefined && (!fields(last, 'at light heavy') || !Number.isSafeInteger(last.at) || last.at < 0 || last.at > now
    || typeof last.heavy !== 'boolean' || !Number.isInteger(last.light) || last.light < 0
    || last.light + Number(last.heavy) < 1 || last.light + Number(last.heavy) > 2)) return invalid()
  if (d.light.length && (!last || last.light !== d.light.length || d.light.some(r => r.until !== last.at + DAMAGE_CONTROL_MS))) return invalid()
  if (!d.light.length && last && last.light && last.at + DAMAGE_CONTROL_MS > now) return invalid()
  return structuredClone(d)
}
