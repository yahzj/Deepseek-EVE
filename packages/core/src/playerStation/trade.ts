import { freeCargoM3Of } from '../inventory'
import { advanceAssociation, associationCommand, associationContact, associationNext, validateAssociation } from './association'
import { PICKUP_CARRIER } from './associationModel'
import { cargoUnits, protectedStock, stationRoute } from './associationLogistics'
import { routeBusy, routeUnsafe } from './frontierRoutes'
import { stationShipAvailable } from './gameShips'
import type { PlayerStationGameRuntime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import { POPULATION_LOCAL_TRAVEL_MS, POPULATION_REVIVAL_BILL } from './population'
import { receptionFloor } from './populationGoal'
import { researchCompleted } from './research'
import { fillStationTrade, tradeQuote } from './tradeMarket'

const parts = ['part-circuit', 'part-armor-plate', 'part-frame', 'part-cable', 'part-coolant', 'part-gyro', 'part-lens']
export const TRADE_GOODS = {
  parts, ammo: ['ammo-kinetic-l'], surplus: [...parts, 'ammo-kinetic-l', 'repairkit-civ', 'min-tritanium', 'min-pyerite', 'min-mexallon'],
  transfer: Object.keys(POPULATION_REVIVAL_BILL),
}
export const TRADE_TRIPS_MAX = 20
export type TradeKind = keyof typeof TRADE_GOODS
export type TradeRisk = 'open' | 'hold' | 'escorted'
const reasons = ['item', 'standing', 'price', 'budget', 'funds', 'supply', 'demand', 'stock', 'capacity', 'ship', 'power',
  'risk', 'escort', 'research', 'service', 'busy', 'invalid-action', 'fulfilled', 'trips', 'source', 'stopped'] as const
export type TradeReason = typeof reasons[number]
export interface TradeTerms {
  kind: TradeKind
  pickup?: true
  itemId: string
  shipId: string
  quantity: number
  price: number
  budget: number
  reserve: number
  trips: number
  risk: TradeRisk
}
interface TradeLeg {
  contact?: true
  phase: 'outbound' | 'returning'
  progressMs: number
  durationMs: number
  units: number
  filled: number
}
export interface StationTrade extends TradeTerms {
  version: 1
  status: 'running' | 'stopping' | 'waiting' | 'finished'
  reason?: TradeReason
  runs: number
  filled: number
  gross: number
  amount: number
  escortAfter: number
  leg?: TradeLeg
}
type Runtime = PlayerStationGameRuntime
const integer = (v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max
const validKind = (v: unknown): v is TradeKind => typeof v === 'string' && Object.hasOwn(TRADE_GOODS, v)
const identity = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:#-]{0,127}$/.test(id)
  && id !== 'constructor' && id !== 'prototype'
const buying = (p: TradeTerms) => p.kind === 'parts' || p.kind === 'ammo'
const ok = { ok: true } as const
const fail = (reason: TradeReason) => ({ ok: false as const, reason })
function terms(value: Record<string, unknown>): TradeTerms | undefined {
  const { kind, itemId, quantity, price, budget, reserve, trips, risk, pickup } = value
  if (pickup !== undefined && (pickup !== true || kind !== 'surplus' || risk !== 'open')) return
  const shipId = pickup ? PICKUP_CARRIER : value.shipId
  if (!validKind(kind) || typeof itemId !== 'string' || !TRADE_GOODS[kind].includes(itemId) || !identity(shipId)
    || !integer(quantity, 1) || !integer(reserve) || !integer(trips, 1, kind === 'parts' ? 1 : TRADE_TRIPS_MAX)
    || !integer(price, kind === 'transfer' ? 0 : 1) || !integer(budget, kind === 'transfer' ? 0 : 1)
    || risk !== 'open' && risk !== 'hold' && risk !== 'escorted'
    || kind === 'transfer' && (price || budget || risk !== 'open')) return
  return { kind, itemId, shipId, quantity, price, budget, reserve, trips, risk, ...(pickup === true && { pickup }) }
}
function createPlan(input: TradeTerms, g: PlayerStationGame): StationTrade {
  return { ...input, version: 1, status: 'running', runs: 0, filled: 0, gross: 0, amount: 0, escortAfter: g.security.sequence }
}
export function tradeConditions(runtime: Runtime) {
  const { g } = runtime
  const service = g.station.cells.some(c => c.kind === 'service' && runtime.operational(c.cellIndex))
  const dispatch = researchCompleted(g.research, 'station-dispatch')
  const routing = researchCompleted(g.research, 'station-routing')
  const source = g.security.sources.find(s => s.id === 'ano-harbor-escort')
  const observed = source?.cleared || source?.surveyed || researchCompleted(g.research, 'station-observation') && runtime.warningView().online
  return { dispatch, routing, service, ready: runtime.ready(), observed, threat: !!source && !source.cleared }
}
function condition(runtime: Runtime, p: TradeTerms): TradeReason | undefined {
  const c = tradeConditions(runtime)
  if (!c.dispatch || p.risk !== 'open' && !c.routing) return 'research'
  if (!c.service) return 'service'
  if (!c.ready) return 'power'
}

function sourceDemand(g: PlayerStationGame, id: string) {
  const dormant = g.population.people.filter(person => person.status === 'dormant').length
  const inFlight = (g.delivery?.target === 'source' ? g.delivery.cargo[id] ?? 0 : 0) + (g.population.trip?.cargo[id] ?? 0)
  return Math.max(0, dormant * POPULATION_REVIVAL_BILL[id] - (g.population.sourceMaterials[id] ?? 0) - inFlight)
}
function remaining(runtime: Runtime, p: StationTrade) {
  const left = p.quantity - p.filled
  if (p.kind === 'parts') return Math.max(0, Math.min(left, p.quantity - runtime.host.available(p.itemId)))
  if (p.kind === 'transfer') return Math.min(left, sourceDemand(runtime.g, p.itemId))
  return left
}
function activeEscort(g: PlayerStationGame, p: StationTrade) {
  return g.security.reports.some(report => report.id > p.escortAfter && report.kind === 'returned'
    && report.route === 'harbor' && !report.reason && g.security.reports.some(r => r.kind === 'escort'
      && r.outcome === 'victory' && r.missionId === report.missionId && r.id < report.id && !r.drill))
}
function duration(runtime: Runtime, p: TradeTerms) {
  if (p.kind === 'transfer') return POPULATION_LOCAL_TRAVEL_MS
  if (p.pickup) return runtime.g.association?.route?.durationMs ?? 0
  return stationRoute(runtime, p.shipId).durationMs
}
export function tradeCapacity(runtime: Runtime, p: TradeTerms) {
  const { state, ctx, g } = runtime
  const free = p.pickup ? g.association?.route?.capacityM3 ?? 0 : state.fleet[p.shipId] ? freeCargoM3Of(state, ctx, p.shipId) : 0
  return cargoUnits(runtime, p.itemId, free)
}
export function associationBusy(g: PlayerStationGame) {
  return !!g.association?.trial?.leg || g.association?.handover?.progressMs !== undefined || !!g.contract?.leg
}

interface Preview { units: number; durationMs: number; gross: number; best?: number; reason?: TradeReason }
function preflight(runtime: Runtime, p: StationTrade): Preview {
  const { g } = runtime
  const blocked = (reason: TradeReason): Preview => ({ units: 0, durationMs: 0, gross: 0, reason })
  if (associationBusy(g)) return blocked('busy')
  if (p.pickup && !g.association?.route) return blocked('invalid-action')
  const stop = condition(runtime, p)
  if (stop) return blocked(stop)
  const wanted = remaining(runtime, p)
  if (!wanted) return blocked(p.kind === 'transfer' && p.filled < p.quantity ? 'source' : 'fulfilled')
  if (p.runs >= p.trips) return blocked('trips')
  if (p.kind !== 'transfer' && p.gross >= p.budget) return blocked('budget')
  if (!p.pickup && !runtime.shipFree(p.shipId)) return blocked('ship')
  const durationMs = duration(runtime, p)
  if (!integer(durationMs, 1)) return blocked('ship')
  const limit = tradeCapacity(runtime, p)
  if (!limit) return blocked('capacity')
  const stock = runtime.host.available(p.itemId)
  const floor = p.kind === 'transfer' ? receptionFloor(runtime.populationHost, g.population.plan, p.itemId, p.reserve)
    : p.pickup ? protectedStock(runtime, p.itemId, p.reserve) : p.reserve
  const units = Math.min(wanted, limit, buying(p) ? Number.MAX_SAFE_INTEGER - stock : stock - floor)
  if (units <= 0) return blocked('stock')
  if (p.kind === 'transfer') return { units, durationMs, gross: 0 }
  const quote = tradeQuote(runtime, p, units)
  if (p.pickup && !quote.reason && routeUnsafe(g)) {
    return { ...quote, durationMs, reason: 'risk' }
  }
  if (!quote.reason && tradeConditions(runtime).threat) {
    if (p.risk === 'hold') return { ...quote, durationMs, reason: 'risk' }
    if (p.risk === 'escorted' && !activeEscort(g, p)) return { ...quote, durationMs, reason: 'escort' }
  }
  return { ...quote, durationMs }
}

export function previewTrade(runtime: Runtime, input: Record<string, unknown>): Preview {
  const parsed = terms(input)
  return parsed ? preflight(runtime, createPlan(parsed, runtime.g)) : { units: 0, durationMs: 0, gross: 0, reason: 'invalid-action' }
}

export function surplusBid(runtime: Runtime, itemId: string) {
  const plan = createPlan({ kind: 'surplus', itemId, shipId: PICKUP_CARRIER, pickup: true,
    quantity: 1, price: 1, budget: Number.MAX_SAFE_INTEGER, reserve: 0, trips: 1, risk: 'open' }, runtime.g)
  const quote = tradeQuote(runtime, plan, 1)
  return quote.units ? quote.best : undefined
}

function terminal(p: StationTrade, reason: TradeReason) {
  return p.runs >= p.trips || ['fulfilled', 'source', 'trips', 'stopped', 'budget'].includes(reason)
}
function halt(p: StationTrade, reason: TradeReason) {
  p.status = terminal(p, reason) ? 'finished' : 'waiting'
  p.reason = reason
}
export function resumeTradeBlock(runtime: Runtime) {
  const p = runtime.g.trade
  if (p?.status !== 'waiting') return
  const { reason } = preflight(runtime, p)
  return reason && !terminal(p, reason) ? reason : undefined
}
function dispatch(runtime: Runtime, p: StationTrade) {
  if(runtime.g.siege.closed){halt(p,'risk');return}
  const check = preflight(runtime, p)
  if (check.reason) { halt(p, check.reason); return }
  const { units, durationMs } = check
  if (!buying(p) && !runtime.host.take({ [p.itemId]: units })) { halt(p, 'stock'); return }
  p.leg = { phase: 'outbound', progressMs: 0, durationMs, units, filled: 0 }
  if (!p.pickup && p.kind !== 'transfer' && !runtime.g.association?.contacted &&
    runtime.g.population.people.some(person => person.status === 'resident')) p.leg.contact = true
  p.escortAfter = runtime.g.security.sequence
  p.status = 'running'
  delete p.reason
  p.runs++
  if (!p.pickup) runtime.g.shipLocks[p.shipId] = 'trade'
}

export function tradeCommand(runtime: Runtime, action: Record<string, unknown>): { ok: boolean; reason?: string } {
  if (!action || !runtime.g.active) return fail('invalid-action')
  const { g } = runtime, p = g.trade
  if (action.kind === 'trial' || action.kind === 'trial-cancel' || action.kind === 'handover'
    || typeof action.kind === 'string' && action.kind.startsWith('association-')) return associationCommand(runtime, action)
  if (action.kind === 'escort') {
    if (!researchCompleted(g.research, 'station-dispatch')) return fail('research')
    if (!Array.isArray(action.teamIds) || action.route !== 'local' && action.route !== 'harbor') return fail('invalid-action')
    return runtime.command('security', { kind: 'start', missionKind: 'escort', route: action.route,
      teamIds: action.teamIds, target: g.security.mission ? 'mission2' : 'mission' })
  }
  if (action.kind === 'start') {
    if (p && p.status !== 'finished') return fail('busy')
    const parsed = terms({ ...action, kind: action.order })
    if (!parsed) return fail('invalid-action')
    const plan = createPlan(parsed, g)
    dispatch(runtime, plan)
    if (!plan.leg && plan.reason !== 'risk' && plan.reason !== 'escort') return fail(plan.reason ?? 'invalid-action')
    g.trade = plan
    return ok
  }
  if (!p || p.status === 'finished') return fail('invalid-action')
  if (action.kind === 'resume' && p.status === 'waiting') {
    const resumed = { ...p }
    dispatch(runtime, resumed)
    if (resumed.status === 'waiting') return fail(resumed.reason ?? 'invalid-action')
    g.trade = resumed
    return ok
  }
  if (action.kind !== 'stop' || p.status === 'stopping') return fail('invalid-action')
  const leg = p.leg
  if (!leg) halt(p, 'stopped')
  else {
    p.status = 'stopping'
    p.reason = 'stopped'
    if (leg.phase === 'outbound') {
      leg.phase = 'returning'
      leg.durationMs = Math.max(1, leg.progressMs)
      leg.progressMs = 0
    }
  }
  return ok
}

function arrive(runtime: Runtime, p: StationTrade, leg: TradeLeg) {
  leg.phase = 'returning'
  leg.progressMs = 0
  const blocked = condition(runtime, p)
  if (blocked) { p.reason = blocked; return }
  const wanted = Math.min(leg.units, remaining(runtime, p))
  if (wanted < 1) { p.reason = p.kind === 'transfer' ? 'source' : 'fulfilled'; return }
  if (p.kind === 'transfer') {
    const stored = runtime.g.population.sourceMaterials
    stored[p.itemId] = (stored[p.itemId] ?? 0) + wanted
    leg.filled = wanted
  } else {
    const fill = fillStationTrade(runtime, p, wanted)
    if (!fill.units) { p.reason = fill.reason; return }
    leg.filled = fill.units
    p.gross += fill.gross
    p.amount += fill.amount
  }
  p.filled += leg.filled
}
export function tradeCargo(p: StationTrade) {
  return !p.leg ? 0 : buying(p) ? p.leg.filled : p.leg.units - p.leg.filled
}
function unload(runtime: Runtime, p: StationTrade) {
  const cargo = tradeCargo(p)
  if (cargo) runtime.host.give({ [p.itemId]: cargo })
  if (!p.pickup) delete runtime.g.shipLocks[p.shipId]
  if (p.leg?.contact && p.leg.filled) associationContact(runtime)
  if(runtime.g.siege.suspendedTrade&&p.reason==='risk'&&!p.leg?.filled&&p.runs>0)p.runs--
  delete p.leg
  if (p.pickup && p.filled === p.quantity && p.reason === 'risk') halt(p, 'fulfilled')
  else if (p.reason) halt(p, p.reason)
  else if (p.filled === p.quantity || p.kind === 'parts' && !remaining(runtime, p)) halt(p, 'fulfilled')
  else if (p.kind !== 'transfer' && p.gross === p.budget) halt(p, 'budget')
  else if (p.runs >= p.trips) halt(p, 'trips')
  else dispatch(runtime, p)
}
export function tradeNext(runtime: Runtime) {
  const p = runtime.g.trade
  if (p?.leg) return p.pickup && p.status === 'running' && p.reason !== 'risk' && routeBusy(runtime.g)
    ? Infinity : p.leg.durationMs - p.leg.progressMs
  return associationNext(runtime)
}
export function advanceTrade(runtime: Runtime, step: number) {
  if (!integer(step)) throw new Error('Invalid station trade elapsed time')
  const p = runtime.g.trade
  if (!p?.leg) return advanceAssociation(runtime, step)
  if (tradeNext(runtime) === Infinity) return
  while (p?.leg && step > 0) {
    const leg = p.leg
    const elapsed = Math.min(step, leg.durationMs - leg.progressMs)
    leg.progressMs += elapsed
    step -= elapsed
    if (leg.progressMs < leg.durationMs) break
    if (leg.phase === 'outbound') arrive(runtime, p, leg)
    else unload(runtime, p)
  }
}

function invalid(): never { throw new Error('Invalid station trade') }
function fields(raw: unknown, keys: string): asserts raw is Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || ![Object.prototype, null].includes(Object.getPrototypeOf(raw))
    || Object.keys(raw).some(key => !keys.split(' ').includes(key))) return invalid()
}
export function cleanTrade(value: unknown, g: PlayerStationGame): StationTrade | undefined {
  if (value === undefined) return
  fields(value, 'version kind pickup itemId shipId quantity price budget reserve trips risk runs filled gross amount escortAfter status reason leg')
  const t = terms(value)
  if (!t || !g.active || !g.station.built || !researchCompleted(g.research, 'station-dispatch')
    || t.risk !== 'open' && !researchCompleted(g.research, 'station-routing')) return invalid()
  const p = value as unknown as StationTrade
  if (p.pickup && (!g.association?.route || p.shipId !== PICKUP_CARRIER)
    || associationBusy(g) && p.status !== 'finished' && !(g.contract?.leg && p.status === 'waiting')) return invalid()
  if (p.version !== 1 || !integer(p.runs, 0, p.trips) || !integer(p.filled, 0, p.quantity)
    || !integer(p.gross, 0, p.budget) || !integer(p.amount) || !integer(p.escortAfter, 0, g.security.sequence)
    || !['running', 'waiting', 'stopping', 'finished'].includes(p.status)
    || p.reason !== undefined && !reasons.includes(p.reason) || p.status === 'stopping' && p.reason !== 'stopped'
    || !p.runs && p.filled || !p.filled && (p.gross || p.amount)
    || p.kind !== 'transfer' && p.gross < p.filled
    || buying(p) && (p.gross !== p.amount || p.gross > p.price * p.filled)
    || p.kind === 'transfer' && p.amount || p.kind === 'surplus' && p.gross < p.price * p.filled
    || !!p.leg !== (p.status === 'running' || p.status === 'stopping') || !p.leg && !p.reason
    || !p.leg && p.reason && terminal(p, p.reason) !== (p.status === 'finished')) return invalid()
  const leg = p.leg
  if (leg !== undefined) {
    fields(leg, 'phase progressMs durationMs units filled contact')
    if (leg.contact !== undefined && (leg.contact !== true || p.pickup || p.kind === 'transfer' || g.association?.contacted)
      || p.pickup && (leg.durationMs > g.association!.route!.durationMs
        || p.status === 'running' && p.reason !== 'risk' && leg.durationMs !== g.association!.route!.durationMs)) return invalid()
    if (!p.runs || !['outbound', 'returning'].includes(leg.phase)
      || !integer(leg.durationMs, 1, 8 * 24 * 3600000) || !integer(leg.progressMs, 0, leg.durationMs - 1)
      || leg.progressMs > g.station.clockMs
      || !integer(leg.units, 1, p.quantity) || !integer(leg.filled, 0, Math.min(leg.units, p.filled))
      || p.filled - leg.filled + leg.units > p.quantity
      || leg.phase === 'outbound' && (leg.filled || p.reason)
      || leg.phase === 'returning' && (!leg.filled && !p.reason || !!leg.filled && p.reason && p.status !== 'stopping' && !(p.pickup && p.reason === 'risk'))
      || p.status === 'running' && p.reason === 'stopped') return invalid()
  }
  return { ...p, ...(leg ? { leg: { ...leg } } : {}) }
}

export function validateTrade(runtime: Runtime) {
  validateAssociation(runtime)
  const { g, state, ctx } = runtime
  const p = g.trade
  if (!p?.leg) return
  if (!p.pickup && (g.shipLocks[p.shipId] !== 'trade' || !stationShipAvailable(state, ctx, p.shipId, true))
    || p.pickup && (p.kind !== 'surplus' || p.shipId !== PICKUP_CARRIER || !g.association?.route)
    || !ctx.items.has(p.itemId) || tradeCapacity(runtime, p) < p.leg.units) return invalid()
}
