import type { BeltDef, GalaxyDef, GalaxyEdgeDef } from '../types'
import { PLAYER_STATION_GALAXY_ID } from './rules'

export const STATION_MINING_ROUTE_PROTECTION_MS = 24 * 60 * 60_000
export const STATION_MINING_ROUTE_PATROL_RESERVE_MAX = 5

export type StationMiningRouteStatus = 'open' | 'locked' | 'protected' | 'contested'
export type StationMiningRoutePatrolPauseReason = 'stock' | 'teams' | 'defeat' | 'stopped' | 'offline'

export interface StationMiningRoutePatrol {
  teamIds: string[]
  minimumStock: Record<string, number>
  reserveBatches: number
  patrolCount: number
  lastPatrolMs?: number
  pausedReason?: StationMiningRoutePatrolPauseReason
}

export interface StationMiningRoute {
  galaxyId: string
  status: StationMiningRouteStatus
  protectedUntilMs?: number
  clearCount: number
  lastClearMs?: number
  patrol?: StationMiningRoutePatrol
}

export interface StationMiningRoutes {
  version: 1
  routes: StationMiningRoute[]
}

export interface StationMiningRouteContext {
  belts: ReadonlyMap<string, BeltDef>
  galaxies: ReadonlyMap<string, GalaxyDef>
  galaxyEdges: readonly GalaxyEdgeDef[]
}

export interface StationMiningRouteView extends StationMiningRoute {
  name: string
  beltIds: string[]
  beltNames: string[]
  remainingMs?: number
  availableForClear: boolean
}

export type StationMiningRoutePatrolAction =
  | { kind: 'route-patrol'; action: 'enable'; galaxyId: string; teamIds: string[]; reserveBatches?: number }
  | { kind: 'route-patrol'; action: 'resume' | 'disable'; galaxyId: string }

const identity = (value: unknown): value is string => typeof value === 'string'
  && value.length > 0 && value.length <= 128 && !['constructor', 'prototype'].includes(value)
  && /^[a-zA-Z0-9][a-zA-Z0-9_.:#-]*$/.test(value)
const integer = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max

const cleanBill = (value: unknown): Record<string, number> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid mining route patrol stock')
  const raw = value as Record<string, unknown>
  const result: Record<string, number> = {}
  for (const [id, amount] of Object.entries(raw)) {
    if (!identity(id) || !integer(amount)) throw new Error('Invalid mining route patrol stock')
    result[id] = amount
  }
  return result
}

const cleanPatrol = (value: unknown): StationMiningRoutePatrol => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid mining route patrol')
  const raw = value as Record<string, unknown>
  if (Object.keys(raw).some(key => !['teamIds', 'minimumStock', 'reserveBatches', 'patrolCount', 'lastPatrolMs', 'pausedReason'].includes(key))
    || !Array.isArray(raw.teamIds) || !raw.teamIds.length || raw.teamIds.length > 12
    || raw.teamIds.some(id => !identity(id)) || new Set(raw.teamIds).size !== raw.teamIds.length
    || !integer(raw.reserveBatches, STATION_MINING_ROUTE_PATROL_RESERVE_MAX) || raw.reserveBatches < 1
    || !integer(raw.patrolCount) || raw.lastPatrolMs !== undefined && !integer(raw.lastPatrolMs)
    || raw.pausedReason !== undefined && !['stock', 'teams', 'defeat', 'stopped', 'offline'].includes(String(raw.pausedReason))) {
    throw new Error('Invalid mining route patrol')
  }
  return { teamIds: [...raw.teamIds] as string[], minimumStock: cleanBill(raw.minimumStock), reserveBatches: raw.reserveBatches as number,
    patrolCount: raw.patrolCount as number,
    ...(raw.lastPatrolMs !== undefined ? { lastPatrolMs: raw.lastPatrolMs as number } : {}),
    ...(raw.pausedReason !== undefined ? { pausedReason: raw.pausedReason as StationMiningRoutePatrolPauseReason } : {}) }
}

export function createStationMiningRoutes(): StationMiningRoutes {
  return { version: 1, routes: [] }
}

/** P0 只纳入空间站所在星系和一跳邻近星系。没有矿带的星系不会进入路线表。 */
export function stationMiningRouteGalaxyIds(ctx: StationMiningRouteContext): string[] {
  const ids = new Set<string>([PLAYER_STATION_GALAXY_ID])
  for (const edge of ctx.galaxyEdges) {
    if (edge.from === PLAYER_STATION_GALAXY_ID) ids.add(edge.to)
    if (edge.to === PLAYER_STATION_GALAXY_ID) ids.add(edge.from)
  }
  const withBelts = [...ids].filter(id => [...ctx.belts.values()].some(belt => belt.galaxyId === id))
  return [PLAYER_STATION_GALAXY_ID, ...withBelts.filter(id => id !== PLAYER_STATION_GALAXY_ID)]
}

/** 旧档第一次读取时补齐路线元数据，不改变本地矿带之外的任何存档内容。 */
export function ensureStationMiningRoutes(state: StationMiningRoutes | undefined, ctx: StationMiningRouteContext): StationMiningRoutes {
  const routes = state ?? createStationMiningRoutes()
  const existing = new Map(routes.routes.map(route => [route.galaxyId, route]))
  for (const galaxyId of stationMiningRouteGalaxyIds(ctx)) {
    const current = existing.get(galaxyId)
    if (current) {
      if (galaxyId === PLAYER_STATION_GALAXY_ID) {
        current.status = 'open'
        delete current.protectedUntilMs
      }
      continue
    }
    routes.routes.push({ galaxyId, status: galaxyId === PLAYER_STATION_GALAXY_ID ? 'open' : 'locked', clearCount: 0 })
  }
  routes.routes.sort((a, b) => a.galaxyId === PLAYER_STATION_GALAXY_ID ? -1 : b.galaxyId === PLAYER_STATION_GALAXY_ID ? 1 : a.galaxyId.localeCompare(b.galaxyId))
  return routes
}

export function cleanStationMiningRoutes(value: unknown): StationMiningRoutes {
  if (value === undefined) return createStationMiningRoutes()
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid station mining routes snapshot')
  const raw = value as Record<string, unknown>
  if (raw.version !== 1 || !Array.isArray(raw.routes) || raw.routes.length > 32) throw new Error('Invalid station mining routes snapshot')
  const seen = new Set<string>()
  const routes = raw.routes.map(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('Invalid station mining route snapshot')
    const row = entry as Record<string, unknown>
    if (Object.keys(row).some(key => !['galaxyId', 'status', 'protectedUntilMs', 'clearCount', 'lastClearMs', 'patrol'].includes(key))
      || !identity(row.galaxyId) || seen.has(row.galaxyId) || !['open', 'locked', 'protected', 'contested'].includes(String(row.status))
      || !integer(row.clearCount) || row.status === 'open' && row.protectedUntilMs !== undefined
      || row.status === 'protected' && row.protectedUntilMs === undefined || row.status === 'locked' && row.protectedUntilMs !== undefined
      || row.protectedUntilMs !== undefined && !integer(row.protectedUntilMs)
      || row.lastClearMs !== undefined && !integer(row.lastClearMs)) throw new Error('Invalid station mining route snapshot')
    seen.add(row.galaxyId)
    return {
      galaxyId: row.galaxyId,
      status: row.status as StationMiningRouteStatus,
      ...(row.protectedUntilMs !== undefined ? { protectedUntilMs: row.protectedUntilMs as number } : {}),
      clearCount: row.clearCount as number,
      ...(row.lastClearMs !== undefined ? { lastClearMs: row.lastClearMs as number } : {}),
      ...(row.patrol !== undefined ? { patrol: cleanPatrol(row.patrol) } : {}),
    }
  })
  return { version: 1, routes }
}

export function advanceStationMiningRoutes(state: StationMiningRoutes, nowMs: number): void {
  if (!integer(nowMs)) throw new Error('Invalid mining route clock')
  for (const route of state.routes) {
    if (route.status !== 'protected' || route.protectedUntilMs === undefined || route.protectedUntilMs > nowMs) continue
    route.status = 'contested'
    delete route.protectedUntilMs
  }
}

export function stationMiningRoutesNextEventMs(state: StationMiningRoutes, nowMs: number): number {
  return Math.min(Infinity, ...state.routes.filter(route => route.status === 'protected' && route.protectedUntilMs !== undefined)
    .map(route => Math.max(0, route.protectedUntilMs! - nowMs)))
}

export function stationMiningRouteForBelt(state: StationMiningRoutes, ctx: StationMiningRouteContext, beltId: string): StationMiningRoute | undefined {
  const galaxyId = ctx.belts.get(beltId)?.galaxyId
  return galaxyId && stationMiningRouteGalaxyIds(ctx).includes(galaxyId)
    ? state.routes.find(route => route.galaxyId === galaxyId) : undefined
}

export function stationMiningRouteOpen(state: StationMiningRoutes, ctx: StationMiningRouteContext, beltId: string, nowMs: number): boolean {
  const route = stationMiningRouteForBelt(state, ctx, beltId)
  if (!route) return false
  return route.status === 'open' || route.status === 'protected' && (route.protectedUntilMs ?? 0) > nowMs
}

export function stationMiningRouteKnown(state: StationMiningRoutes, ctx: StationMiningRouteContext, beltId: string): boolean {
  return !!stationMiningRouteForBelt(state, ctx, beltId)
}

export function stationMiningRouteCanClear(state: StationMiningRoutes, ctx: StationMiningRouteContext, galaxyId: string, nowMs: number): boolean {
  if (!stationMiningRouteGalaxyIds(ctx).includes(galaxyId)) return false
  const route = state.routes.find(entry => entry.galaxyId === galaxyId)
  if (!route || galaxyId === PLAYER_STATION_GALAXY_ID) return false
  return route.status !== 'protected' || (route.protectedUntilMs ?? 0) <= nowMs
}

export function clearStationMiningRoute(state: StationMiningRoutes, galaxyId: string, nowMs: number): boolean {
  const route = state.routes.find(entry => entry.galaxyId === galaxyId)
  if (!route || route.galaxyId === PLAYER_STATION_GALAXY_ID || route.status === 'protected' && (route.protectedUntilMs ?? 0) > nowMs) return false
  route.status = 'protected'
  route.protectedUntilMs = nowMs + STATION_MINING_ROUTE_PROTECTION_MS
  route.lastClearMs = nowMs
  route.clearCount++
  return true
}

export function configureStationMiningRoutePatrol(state: StationMiningRoutes, galaxyId: string, teamIds: readonly string[],
  minimumStock: Readonly<Record<string, number>>, reserveBatches: number): boolean {
  const route = state.routes.find(entry => entry.galaxyId === galaxyId)
  if (!route || route.clearCount < 1 || route.status === 'locked' || route.status === 'open'
    || !integer(reserveBatches, STATION_MINING_ROUTE_PATROL_RESERVE_MAX) || reserveBatches < 1
    || !teamIds.length || teamIds.length > 12 || new Set(teamIds).size !== teamIds.length || teamIds.some(id => !identity(id))) return false
  const stock = cleanBill(minimumStock)
  route.patrol = { teamIds: [...teamIds], minimumStock: stock, reserveBatches, patrolCount: route.patrol?.patrolCount ?? 0,
    ...(route.patrol?.lastPatrolMs !== undefined ? { lastPatrolMs: route.patrol.lastPatrolMs } : {}) }
  return true
}

export function disableStationMiningRoutePatrol(state: StationMiningRoutes, galaxyId: string): boolean {
  const route = state.routes.find(entry => entry.galaxyId === galaxyId)
  if (!route?.patrol) return false
  delete route.patrol
  return true
}

export function resumeStationMiningRoutePatrol(state: StationMiningRoutes, galaxyId: string): boolean {
  const route = state.routes.find(entry => entry.galaxyId === galaxyId)
  if (!route?.patrol) return false
  delete route.patrol.pausedReason
  return true
}

export function stationMiningRoutePatrolled(state: StationMiningRoutes, galaxyId: string, nowMs: number): boolean {
  const route = state.routes.find(entry => entry.galaxyId === galaxyId)
  if (!route?.patrol || route.status === 'locked' || route.status === 'open') return false
  route.status = 'protected'
  route.protectedUntilMs = nowMs + STATION_MINING_ROUTE_PROTECTION_MS
  route.patrol.patrolCount++
  route.patrol.lastPatrolMs = nowMs
  delete route.patrol.pausedReason
  return true
}

export function stationMiningRoutePatrolFailed(state: StationMiningRoutes, galaxyId: string, reason: StationMiningRoutePatrolPauseReason): boolean {
  const route = state.routes.find(entry => entry.galaxyId === galaxyId)
  if (!route?.patrol) return false
  route.patrol.pausedReason = reason
  return true
}

export function stationMiningRoutePatrolConfigured(state: StationMiningRoutes, galaxyId: string): boolean {
  const route = state.routes.find(entry => entry.galaxyId === galaxyId)
  return !!route?.patrol && route.status === 'contested' && !route.patrol.pausedReason
}

export function stationMiningRoutesView(state: StationMiningRoutes, ctx: StationMiningRouteContext, nowMs: number): StationMiningRouteView[] {
  advanceStationMiningRoutes(state, nowMs)
  const candidateIds = new Set(stationMiningRouteGalaxyIds(ctx))
  return state.routes.flatMap(route => {
    if (!candidateIds.has(route.galaxyId)) return []
    const galaxy = ctx.galaxies.get(route.galaxyId)
    const belts = [...ctx.belts.values()].filter(belt => belt.galaxyId === route.galaxyId)
    if (!galaxy || !belts.length) return []
    const remainingMs = route.status === 'protected' && route.protectedUntilMs !== undefined
      ? Math.max(0, route.protectedUntilMs - nowMs) : undefined
    return [{ ...route, name: galaxy.name, beltIds: belts.map(belt => belt.id), beltNames: belts.map(belt => belt.name),
      ...(remainingMs !== undefined ? { remainingMs } : {}), availableForClear: route.status !== 'open' && remainingMs === undefined }]
  })
}
