import type { PlayerStationGame } from './gameTypes'
import { researchCompleted } from './research'
import { identity, integer } from './securityModel'

export const TRIAL_ITEM = 'part-circuit'
export const TRIAL_UNITS = 100
export const MAINTENANCE_ITEM = 'repairkit-civ'
export const MAINTENANCE_UNITS = 5
export { STATION_ROUTE_PROSPERITY as HANDOVER_PROSPERITY } from './prosperity'
export const PICKUP_CARRIER = 'association'
export interface AssociationRoute { capacityM3: number; durationMs: number }
interface Order {
  reserve: number
  stock: number
  paused?: 'manual' | 'failed'
  returnMs?: number
}
interface Trial extends Order {
  shipId: string
  leg?: AssociationRoute & { units: number; progressMs: number; shipId: string; unloaded?: true }
  cancelling?: true
}
interface Handover extends Order { progressMs?: number }
export interface StationAssociation {
  version: 1
  contacted: boolean
  callsign?: string
  delivered: number
  route?: AssociationRoute
  trial?: Trial
  handover?: Handover
  escorted: boolean
  maintenance: number
  partner: boolean
  producer?: number
  teamIds?: string[]
  teamNames?: string[]
}
export function newAssociation(): StationAssociation {
  return { version: 1, contacted: false, delivered: 0, escorted: false, maintenance: 0, partner: false }
}
export function associationShip(g: PlayerStationGame): string | undefined {
  return g.association?.trial?.leg?.shipId
}
export function trialDelivered(a: StationAssociation | undefined) {
  const leg = a?.trial?.leg
  return (a?.delivered ?? 0) + (leg?.unloaded ? leg.units : 0)
}
export function associationSailing(g: PlayerStationGame): 'trial' | 'pickup' | 'handover' | 'contract' | undefined {
  const a = g.association, p = g.trade
  if (a?.trial?.leg && !a.trial.returnMs) return 'trial'
  if (a?.handover?.progressMs !== undefined && !a.handover.returnMs) return 'handover'
  if (p?.pickup && p.leg && p.status === 'running' && p.reason !== 'risk') return 'pickup'
  const phase = g.contract?.leg?.phase
  if (phase === 'inbound' || phase === 'returning') return 'contract'
}

function invalid(): never { throw new Error('Invalid station association') }
function fields(value: unknown, keys: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Object.keys(value).some(k => !keys.split(' ').includes(k))) invalid()
}
function validRoute(r: AssociationRoute) {
  return Number.isFinite(r.capacityM3) && r.capacityM3 > 0 && r.capacityM3 <= Number.MAX_SAFE_INTEGER
    && integer(r.durationMs, 8 * 24 * 3600000) && r.durationMs > 0
}
function checkOrder(o: Order, maximum: number, progress?: number) {
  if (!integer(o.reserve) || !integer(o.stock, maximum)
    || o.paused !== undefined && o.paused !== 'manual' && o.paused !== 'failed'
    || o.returnMs !== undefined && (!o.paused || progress === undefined || !integer(o.returnMs, Math.max(1, progress)) || !o.returnMs)
    || o.paused && progress !== undefined && !o.returnMs) invalid()
}
export function cleanAssociation(value: unknown, g: PlayerStationGame): StationAssociation {
  if (value === undefined) return newAssociation()
  fields(value, 'version contacted callsign delivered route trial handover escorted maintenance partner producer teamIds teamNames')
  const a = value as unknown as StationAssociation
  const { route, trial, handover, teamIds, teamNames } = a
  if (a.version !== 1 || typeof a.contacted !== 'boolean' || typeof a.escorted !== 'boolean'
    || typeof a.partner !== 'boolean' || !integer(a.delivered, TRIAL_UNITS)
    || ![0, MAINTENANCE_UNITS].includes(a.maintenance)
    || (a.callsign !== undefined) !== a.contacted || a.contacted && (typeof a.callsign !== 'string' || !a.callsign.length
      || !g.active || !g.station.built || !researchCompleted(g.research, 'station-dispatch')
      || !g.population.people.some(p => p.status === 'resident'))
    || !a.contacted && (trial || a.delivered)
    || !!route !== (a.delivered === TRIAL_UNITS) || route && trial !== undefined
    || !route && (a.escorted || handover !== undefined) || a.partner !== (a.maintenance === MAINTENANCE_UNITS)
    || a.partner && (!a.escorted || handover !== undefined) || a.escorted && !a.partner && !handover
    || (a.producer !== undefined) !== !!(a.maintenance || handover?.stock)
    || a.producer !== undefined && (!integer(a.producer) || g.population.people[a.producer]?.status !== 'resident')
    || (a.maintenance || handover?.stock) && !researchCompleted(g.research, 'station-supplies')
    || (teamIds !== undefined) !== a.escorted || (teamNames !== undefined) !== a.escorted) invalid()
  if (teamNames !== undefined && (!Array.isArray(teamNames) || teamNames.length !== teamIds?.length
    || Array.from(teamNames).some(name => typeof name !== 'string' || !name.trim() || name.length > 48))) invalid()
  if (teamIds !== undefined && (!Array.isArray(teamIds) || !teamIds.length || teamIds.length > g.crew.sequence
    || new Set(teamIds).size !== teamIds.length || Array.from(teamIds).some(id =>
      !identity(id) || !/^crew-[1-9]\d*$/.test(id) || Number(id.slice(5)) > g.crew.sequence))) invalid()
  if (route !== undefined) {
    fields(route, 'durationMs capacityM3')
    if (!validRoute(route)) invalid()
  }
  if (trial !== undefined) {
    fields(trial, 'shipId reserve stock leg paused returnMs cancelling')
    const { leg } = trial
    if (leg !== undefined) {
      fields(leg, 'durationMs capacityM3 shipId units progressMs unloaded')
      if (!identity(leg.shipId) || !validRoute(leg) || !integer(leg.units, TRIAL_UNITS - a.delivered) || !leg.units
        || leg.unloaded !== undefined && (leg.unloaded !== true || leg.progressMs < leg.durationMs)
        || !integer(leg.progressMs, Math.min(g.station.clockMs, 2 * leg.durationMs - 1))) invalid()
    }
    checkOrder(trial, TRIAL_UNITS - a.delivered - (leg?.units ?? 0), leg?.progressMs)
    if (!identity(trial.shipId) || trial.cancelling !== undefined &&
      (trial.cancelling !== true || trial.stock || !trial.returnMs)) invalid()
  }
  if (handover !== undefined) {
    fields(handover, 'reserve stock progressMs paused returnMs')
    checkOrder(handover, MAINTENANCE_UNITS, handover.progressMs)
    if (handover.progressMs !== undefined && (a.escorted || !integer(handover.progressMs,
      Math.min(g.station.clockMs, 2 * route!.durationMs - 1)) || !handover.returnMs && !g.security.guard)) invalid()
  }
  return { ...a, ...(route && { route: { ...route } }), ...(teamIds && { teamIds: [...teamIds] }),
    ...(teamNames && { teamNames: [...teamNames] }),
    ...(trial && { trial: { ...trial, ...(trial.leg && { leg: { ...trial.leg } }) } }),
    ...(handover && { handover: { ...handover } }) }
}
