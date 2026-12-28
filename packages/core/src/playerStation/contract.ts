import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { flightHeld, gatherTraffic, routeBusy, routeUnsafe } from './frontierRoutes'
import { integer } from './securityModel'
import { industryRecord } from './industryLines'
import { TRADE_TRIPS_MAX } from './trade'
import type { WorkOffer } from './workshop'
import {
  CONTRACT_CYCLE_MS, CONTRACT_TYPES, availableAssembly, contractCapacity, contractPayment, contractKey, calibrationFee,
  contractSchedule, type ContractStep, type StationContract,
} from './contractModel'
import { prepareContractBatch } from './contractMaterials'
import { validReserve } from './contractSave'

export type { StationContract } from './contractModel'
export { cleanContract } from './contractSave'

const ok = { ok: true } as const
const fail = (reason: string) => ({ ok: false as const, reason })

export function contractCommand(rt: Runtime, action: Record<string, unknown>): { ok: true } | { ok: false; reason: string } {
  const { g } = rt, c = g.contract, route = g.association?.route
  if (!g.active || !g.station.built || !g.association?.partner || !route) return fail('requirements')
  if (!industryRecord(action)) return fail('invalid-action')
  const { kind } = action
  const keys = kind === 'sign' ? ['kind', 'type', 'trips', 'self', 'reserve'] : ['kind']
  if (Object.keys(action).some(key => !keys.includes(key))) return fail('invalid-action')
  if (kind === 'sign') {
    if (c && !contractSchedule(c, route).finished) return fail('busy')
    const { type = 'normal', trips = TRADE_TRIPS_MAX, self = false, reserve = {} } = action
    if (type !== 'normal' && type !== 'large' || !integer(trips, TRADE_TRIPS_MAX) || typeof self !== 'boolean'
      || !validReserve(reserve)) return fail('invalid-action')
    const { limit } = contractCapacity(route, trips)
    if (!limit) return fail('capacity')
    const base = c ? c.base + c.batches.length : 0
    if (!integer(base + limit)) return fail('invalid-action')
    g.contract = { version: 1, type, trips, self, reserve: { ...reserve }, paused: false, stopping: false,
      base, batches: [], runs: 0 }
  } else if (!c || contractSchedule(c, route).finished) return fail('invalid-action')
  else if (kind === 'pause' && !c.paused) c.paused = true
  else if (kind === 'resume' && c.paused) c.paused = false
  else if (kind === 'stop' && !c.stopping) {
    c.stopping = true
    c.paused = false
  } else return fail('invalid-action')
  reconcileContract(rt)
  return ok
}

function portBlock(rt: Runtime) {
  if (!rt.ready()) return 'power'
  if (!rt.g.station.cells.some(cell => cell.kind === 'service' && rt.operational(cell.cellIndex))) return 'service'
}

export function contractBlock(rt: Runtime, c: StationContract) {
  const { g } = rt
  if (g.siege.closed) return 'closed'
  if (c.paused) return 'paused'
  if (routeUnsafe(g) || c.leg && flightHeld(g, 'trade:contract')) return 'risk'
  if (g.trade?.leg) return 'trade'
  if (!c.leg || c.leg.phase === 'inbound') return portBlock(rt)
}

export function reconcileContract(rt: Runtime): void {
  const { g } = rt, c = g.contract
  if (!c || !g.association?.partner || !g.association.route || c.leg || c.paused) return
  const plan = contractSchedule(c, g.association.route)
  if (plan.finished || plan.outgoing >= 0 && c.batches[plan.outgoing].assemble !== plan.units * CONTRACT_TYPES[c.type].assemble
    || contractBlock(rt, c)) return
  if (plan.incoming && c.batches.length === plan.group) c.batches.push(prepareContractBatch(rt, c, plan.units))
  c.leg = { phase: 'inbound', remainingMs: g.association.route.durationMs }
  gatherTraffic(rt)
}

export function contractNext(rt: Runtime): number {
  const { g } = rt, leg = g.contract?.leg
  if (!leg) return Infinity
  if (leg.phase === 'recall' || leg.phase === 'diverted') return leg.remainingMs
  if (routeBusy(g) || flightHeld(g, 'trade:contract') || g.siege.closed || g.frontier.blockade
    || leg.phase === 'inbound' && portBlock(rt)) return Infinity
  return leg.remainingMs
}

function returnToAssociation(rt: Runtime, c: StationContract) {
  const { span, outgoing, units } = contractSchedule(c, rt.g.association!.route!)
  if (outgoing >= 0 && (c.runs + 1) % span === 0) {
    const batch = c.batches[outgoing]
    const balance = rt.state.wallet.isk + contractPayment(c.type, batch, units)
    if (!Number.isFinite(balance) || balance > Number.MAX_SAFE_INTEGER) throw new Error('Station contract balance overflow')
    if (batch.reports && rt.g.field) rt.g.field.fees += batch.reports * calibrationFee(c.type)
    rt.state.wallet.isk = balance
  }
  c.runs++
  delete c.leg
  if (contractSchedule(c, rt.g.association!.route!).finished) c.paused = false
}

export function advanceContract(rt: Runtime, deltaMs: number): void {
  if (!integer(deltaMs)) throw new Error('Invalid station contract elapsed time')
  const c = rt.g.contract
  while (c?.leg && deltaMs > 0) {
    const remaining = contractNext(rt)
    if (remaining === Infinity) return
    if (deltaMs < remaining) {
      c.leg.remainingMs -= deltaMs
      return
    }
    deltaMs -= remaining
    if (c.leg.phase === 'inbound') {
      const { outgoing } = contractSchedule(c, rt.g.association!.route!)
      if (outgoing >= 0) delete c.batches[outgoing].calibration
      c.leg = { phase: 'returning', remainingMs: rt.g.association!.route!.durationMs }
    }
    else if (c.leg.phase === 'recall') delete c.leg
    else returnToAssociation(rt, c)
  }
}

type AvailableWork = (index: number, step: ContractStep, count: number, cycleMs: number) => void

function forEachContractStep(rt: Runtime, visit: AvailableWork) {
  const c = rt.g.contract
  if (!c) return
  const { units, paid, received } = contractSchedule(c, rt.g.association!.route!)
  const spec = CONTRACT_TYPES[c.type]
  for (let i = paid; i < received; i++) {
    const b = c.batches[i]
    const remaining = units * spec.inspect - b.inspect, ready = availableAssembly(c.type, b)
    if (remaining > 0) visit(i, 'inspect', remaining, CONTRACT_CYCLE_MS)
    if (b.kit && b.parts < units) visit(i, 'parts', units - b.parts, b.kit.cycleMs)
    if (ready > 0) visit(i, 'assemble', ready, CONTRACT_CYCLE_MS)
  }
}

function suspended(rt: Runtime, c: StationContract) {
  return c.paused || rt.g.frontier.disruption?.service === 'industry'
}

export function contractOffers(rt: Runtime): WorkOffer[] {
  const c = rt.g.contract
  if (!c) return []
  const offers: WorkOffer[] = [], paused = suspended(rt, c)
  forEachContractStep(rt, (index, step, count, cycleMs) => {
    const inspect = step === 'inspect'
    offers.push({ key: contractKey(c, index, step), kind: inspect ? 'refining' : 'manufacturing',
      recipe: 'contract-' + step, cycleMs, count: paused ? 0 : count, work: inspect ? 'refine' : 'make' })
  })
  return offers
}

export function completeContract(rt: Runtime, key: string, units: number): boolean {
  const c = rt.g.contract
  if (!c || suspended(rt, c) || !integer(units) || !units) return false
  let accepted = false
  forEachContractStep(rt, (index, step, count) => {
    if (units <= count && key === contractKey(c, index, step)) {
      c.batches[index][step] += units
      accepted = true
    }
  })
  return accepted
}
