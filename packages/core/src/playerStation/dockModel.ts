import { SHIP_DAMAGE_DEFS, type ShipDamageKind } from '../shipDamage'
import type { PlayerStationGame } from './gameTypes'
import type { TimedStationWork } from './adjacency'
import { validRemainder } from './adjacency'
import { STATION_MAX_CELLS, STATION_MAX_PEOPLE } from './stationLimits'
import { researchCompleted } from './research'
import { damageHeld } from './siegeDamageModel'
import { stationSlots } from './development'
import type { SecurityTemplate } from './securityModel'

export interface DockOrder extends TimedStationWork {
  cellIndex: number
  slot?: number
  people: number[]
  durationMs: number
  paused: boolean
}
export interface ShipOrder extends DockOrder {
  kind: 'ship'
  blueprintId: string
  defId: string
  heavy: boolean
  materials: { itemId: string; count: number }[]
  bookSpent: boolean
}
export interface HullOrder extends DockOrder {
  kind: 'hull'
  shipId: string
  cost: number
}
export interface RestockOrder extends DockOrder {
  kind: 'restock'
  shipId: string
  itemId: string
  target: number
  limit: number
  count: number
}
export const REFIT_MS = 30 * 60_000
export const REFIT_KIT = 'repairkit-mil'
export const REFIT_KITS = 3
export interface RefitTarget {
  damageSnapshot: ShipDamageKind[]
  damageIndex: number
  damageKind: ShipDamageKind
}
export interface RefitOrder extends DockOrder, RefitTarget {
  kind: 'refit'
  shipId: string
  kits: number
  quarantined?: true
}
export type DockRun = ShipOrder | HullOrder | RestockOrder | RefitOrder
export type DockResult = { ok: true } | { ok: false; reason: string }
export interface DockKit extends SecurityTemplate {
  itemId: string
  target: number
  limit: number
  remaining: number[]
}
export interface StationDock {
  runs: DockRun[]
  kits?: DockKit[]
  militaryReserve?: number
  last?: { kind: DockRun['kind']; shipId: string; cellIndex: number; itemId?: string; count?: number
    damageKind?: ShipDamageKind; damageIndex?: number }
}

export function dockWorking(g: PlayerStationGame): number[] { return g.dock?.runs.flatMap(run => run.people) ?? [] }
export function dockCells(g: PlayerStationGame): number[] { return g.dock?.runs.map(run => run.cellIndex) ?? [] }
export function dockWorkerSlot(run: DockRun, person: number) {
  return (run.slot ?? 0) * run.people.length + person
}
export function dockSlots(g: PlayerStationGame, cell: number, kind: DockRun['kind']) {
  const technology = kind === 'ship' ? 'station-twin-yard' : 'station-double-berth'
  return stationSlots(g.development, cell) >= 2 && researchCompleted(g.research, technology) ? 2 : 1
}
export function dockRequests(g: PlayerStationGame): number[] {
  return g.dock?.runs.filter(run => !run.paused && !damageHeld(g, run.cellIndex, run.slot)
    && !g.siege?.rescue?.batch?.workers.some(w => run.people.includes(w.id)))
    .map(run => run.cellIndex) ?? []
}
export function dockShips(g: PlayerStationGame): string[] {
  return g.dock?.runs.flatMap(run => run.kind === 'ship' || run.kind === 'refit' && run.quarantined ? [] : [run.shipId]) ?? []
}
export function dockSite(g: PlayerStationGame, cell: number, kind: DockRun['kind']): boolean {
  const site = kind === 'ship' ? 'shipyard' : 'berth'
  return g.active && g.station.built && (kind !== 'refit' || researchCompleted(g.research, 'station-refit'))
    && researchCompleted(g.research, `station-${site}`)
    && g.station.cells.some(c => c.cellIndex === cell && c.kind === site)
    && !g.station.projects.some(p => p.cellIndex === cell)
}

function isDamage(value: unknown): value is ShipDamageKind {
  return SHIP_DAMAGE_DEFS.some(d => d.id === value)
}
export function validRefitTarget(value: { damageIndex?: unknown; damageKind?: unknown; damageSnapshot?: unknown }): value is RefitTarget {
  const { damageSnapshot, damageKind, damageIndex } = value
  return typeof damageIndex === 'number' && Number.isSafeInteger(damageIndex) && damageIndex >= 0
    && isDamage(damageKind) && Array.isArray(damageSnapshot) && damageIndex < damageSnapshot.length
    && damageSnapshot[damageIndex] === damageKind && Array.from(damageSnapshot).every(isDamage)
}

export function refitMatches(target: RefitTarget, ship: unknown): boolean {
  const actual = (ship as { damagePlugs?: unknown } | undefined)?.damagePlugs
  return Array.isArray(actual) && actual.length === target.damageSnapshot.length
    && target.damageSnapshot.every((kind, index) => kind === actual[index])
}

export function quarantineRefit(g: PlayerStationGame, run: RefitOrder) {
  if (run.quarantined) return
  run.quarantined = true
  run.paused = true
  if (g.shipLocks[run.shipId] === 'dock' && !dockShips(g).includes(run.shipId)) delete g.shipLocks[run.shipId]
}

export function checkRefitFleet(g: PlayerStationGame, fleet: Readonly<Record<string, unknown>>, mainId: string, foreign: ReadonlySet<string>) {
  for (const run of g.dock?.runs ?? []) {
    if (run.kind !== 'refit' || run.quarantined) continue
    if (run.shipId === mainId || foreign.has(run.shipId) || g.shipLocks[run.shipId] !== 'dock'
      || !refitMatches(run, fleet[run.shipId])) quarantineRefit(g, run)
  }
}

function invalid(): never { throw new Error('Invalid station dock snapshot') }
function fields(raw: unknown, keys: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(k => !keys.split(' ').includes(k))) invalid()
  return raw as Record<string, unknown>
}
function id(value: unknown): string {
  if (typeof value !== 'string' || value in Object.prototype || !/^[a-zA-Z0-9][a-zA-Z0-9.#:_-]{0,255}$/.test(value)) invalid()
  return value
}
function num(value: unknown, min = 1, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) invalid()
  return value
}
function flag(value: unknown): boolean {
  if (typeof value !== 'boolean') invalid()
  return value
}
function action(value: unknown): DockRun['kind'] {
  if (value !== 'ship' && value !== 'hull' && value !== 'restock' && value !== 'refit') invalid()
  return value
}
export function matchesKit(g: PlayerStationGame, kit: DockKit) {
  const template = g.security.templates?.find(t => t.slot === kit.slot)
  return template && template.shipIds.length === kit.shipIds.length && template.teamIds.length === kit.teamIds.length
    && template.shipIds.every((ship, i) => ship === kit.shipIds[i] && template.teamIds[i] === kit.teamIds[i])
}

function cleanKits(raw: unknown, g: PlayerStationGame) {
  if (!researchCompleted(g.research, 'station-kit') || !Array.isArray(raw) || !raw.length) return invalid()
  const seen = new Set<string>()
  return Array.from(raw, item => {
    const row = fields(item, 'slot shipIds teamIds itemId target limit remaining')
    if (!Array.isArray(row.shipIds) || !Array.isArray(row.teamIds) || !Array.isArray(row.remaining)
      || !row.shipIds.length || row.shipIds.length !== row.remaining.length || row.shipIds.length !== row.teamIds.length) invalid()
    const limit = num(row.limit), itemId = id(row.itemId)
    const kit = { itemId, limit, target: num(row.target), slot: num(row.slot, 0), shipIds: Array.from(row.shipIds, id),
      teamIds: Array.from(row.teamIds, id), remaining: Array.from(row.remaining, n => num(n, 0, limit)) }
    if (!matchesKit(g, kit)) invalid()
    for (const ship of kit.shipIds) {
      const key = ship + '/' + itemId
      if (seen.has(key)) invalid()
      seen.add(key)
    }
    return kit
  })
}

export function cleanDock(value: unknown, g: PlayerStationGame): StationDock | undefined {
  if (value === undefined) return
  const data = fields(value, 'runs last militaryReserve kits')
  if (!Array.isArray(data.runs) || data.runs.length > STATION_MAX_CELLS * 2 || !g.active || !g.station.built) invalid()
  const runs = data.runs.map((item): DockRun => {
    const kind = action(item?.kind)
    const row = fields(item, 'kind cellIndex slot people durationMs progressMs remainder paused ' + (kind === 'ship'
      ? 'blueprintId defId heavy materials bookSpent' : kind === 'hull' ? 'shipId cost'
      : kind === 'refit' ? 'shipId damageSnapshot damageIndex damageKind kits quarantined' : 'shipId itemId target limit count'))
    const cellIndex = num(row.cellIndex, 0, STATION_MAX_CELLS - 1)
    if (!dockSite(g, cellIndex, kind) || !validRemainder(row.remainder) || !Array.isArray(row.people)
      || row.people.length !== (kind === 'ship' ? 2 : 1)) invalid()
    const people = Array.from(row.people, index => num(index, 0, STATION_MAX_PEOPLE - 1))
    if (people.some(i => g.population.people[i]?.status !== 'resident')) invalid()
    const durationMs = num(row.durationMs)
    const common: DockOrder = { cellIndex, people, durationMs, progressMs: num(row.progressMs, 0, durationMs - 1), paused: flag(row.paused) }
    if (row.slot !== undefined) common.slot = num(row.slot, 0, dockSlots(g, cellIndex, kind) - 1)
    if (row.remainder !== undefined) common.remainder = num(row.remainder)
    if (kind === 'ship') {
      if (!Array.isArray(row.materials) || !row.materials.length || row.materials.length > 128) invalid()
      const materials = Array.from(row.materials, v => {
        const material = fields(v, 'itemId count')
        return { itemId: id(material.itemId), count: num(material.count) }
      })
      return { ...common, kind, blueprintId: id(row.blueprintId), defId: id(row.defId), heavy: flag(row.heavy),
        bookSpent: flag(row.bookSpent), materials }
    }
    const shipId = id(row.shipId)
    if (kind === 'hull') return { ...common, kind, shipId, cost: num(row.cost, 0) }
    if (kind === 'refit') {
      if (durationMs !== REFIT_MS || row.kits !== REFIT_KITS || !validRefitTarget(row)
        || row.quarantined !== undefined && (row.quarantined !== true || !common.paused)) invalid()
      return { ...common, kind, shipId, kits: REFIT_KITS, damageIndex: row.damageIndex, damageKind: row.damageKind,
        damageSnapshot: [...row.damageSnapshot], ...(row.quarantined ? { quarantined: true as const } : {}) }
    }
    const target = num(row.target), limit = num(row.limit)
    return { ...common, kind, shipId, itemId: id(row.itemId), target, limit, count: num(row.count, 1, Math.min(target, limit)) }
  })
  const dock: StationDock = { runs }
  if (data.kits !== undefined) dock.kits = cleanKits(data.kits, g)
  if (data.militaryReserve !== undefined) dock.militaryReserve = num(data.militaryReserve, 0)
  if (data.last !== undefined) {
    const kind = action((data.last as { kind?: unknown } | null)?.kind)
    const row = fields(data.last, 'kind cellIndex shipId' + (kind === 'refit' ? ' damageKind damageIndex' : ' itemId count'))
    if (kind === 'refit' && (!isDamage(row.damageKind) || !researchCompleted(g.research, 'station-refit'))) invalid()
    dock.last = { kind, shipId: id(row.shipId), cellIndex: num(row.cellIndex, 0, STATION_MAX_CELLS - 1),
      ...(kind === 'refit' && isDamage(row.damageKind) ? { damageIndex: num(row.damageIndex, 0), damageKind: row.damageKind } : {}),
      ...(kind === 'restock' ? { itemId: id(row.itemId), count: num(row.count, 0) } : {}) }
  }
  const check = { ...g, dock }
  for (const ids of [dockWorking(check), runs.map(r => r.cellIndex * 2 + (r.slot ?? 0)), dockShips(check)]) {
    if (new Set<string | number>(ids).size !== ids.length) invalid()
  }
  return dock
}
