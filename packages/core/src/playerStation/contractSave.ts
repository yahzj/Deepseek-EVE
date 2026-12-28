import type { PlayerStationGame } from './gameTypes'
import { CONTRACT_CYCLE_MS, CONTRACT_MINERALS, CONTRACT_TYPES, availableAssembly, contractSchedule,
  type StationContract, calibrationMs, shipped, fieldTech } from './contractModel'
import { validRemainder } from './adjacency'
import { researchCompleted } from './research'
import { industryRecord } from './industryLines'
import { integer } from './securityModel'
import { TRADE_TRIPS_MAX } from './trade'

function invalid(): never { throw new Error('Invalid station contract') }

function fields(value: unknown, keys: string): asserts value is Record<string, unknown> {
  if (!industryRecord(value) || Object.keys(value).some(k => !keys.split(' ').includes(k))) invalid()
}

export function validReserve(value: unknown): value is Record<string, number> {
  return industryRecord(value) && Object.entries(value).every(([id, n]) =>
    CONTRACT_MINERALS.some(item => item === id) && integer(n))
}

export function cleanContract(value: unknown, g: PlayerStationGame): StationContract {
  fields(value, 'version type trips self reserve paused stopping base batches runs leg')
  const c = value as unknown as StationContract
  const route = g.association?.route
  if (!g.active || !g.station.built || !g.association?.partner || !route ||
    c.version !== 1 || c.type !== 'normal' && c.type !== 'large' ||
    !integer(c.trips, TRADE_TRIPS_MAX) || !integer(c.runs, c.trips) || !integer(c.base) ||
    typeof c.self !== 'boolean' || typeof c.paused !== 'boolean' || typeof c.stopping !== 'boolean' ||
    !validReserve(c.reserve) || !Array.isArray(c.batches)) invalid()
  const { batches, leg } = c, duration = route.durationMs
  const plan = contractSchedule(c, route)
  const { limit, received, group, span, outgoing, units, finished } = plan
  const committed = group + Number(!!leg || c.runs % span > 0)
  if (!limit || !integer(c.base + limit) || batches.length > Math.min(limit, group + 1)
    || batches.length < Math.min(plan.count, committed) || outgoing > plan.count ||
    finished && (leg !== undefined || c.runs % span || c.paused)) invalid()
  let elapsed = 2 * duration * c.runs
  if (leg !== undefined) {
    fields(leg, 'phase remainingMs')
    if (g.trade?.leg || !integer(leg.remainingMs, duration) || !leg.remainingMs ||
      leg.phase !== 'inbound' && leg.phase !== 'returning' && leg.phase !== 'recall' && leg.phase !== 'diverted') invalid()
    elapsed += leg.phase === 'recall' ? Math.max(0, leg.remainingMs - 1)
      : duration * (plan.returning ? 2 : 1) - leg.remainingMs
  }
  if (elapsed > g.station.clockMs) invalid()

  const spec = CONTRACT_TYPES[c.type]
  for (const [i, b] of batches.entries()) {
    fields(b, 'inspect parts assemble kit reports calibration')
    if (b.reports !== undefined || b.calibration !== undefined) {
      if (i >= received || !researchCompleted(g.research, fieldTech(c.type))
        || b.reports !== undefined && (!integer(b.reports, units) || !b.reports)) invalid()
      if (b.calibration !== undefined) {
        if (!Array.isArray(b.calibration) || !b.calibration.length || shipped(c, plan, i)
          || b.calibration.length > Math.min(g.development.outer ? 4 : 2, units - (b.reports ?? 0))) invalid()
        for (const job of b.calibration) {
          fields(job, 'progressMs remainder')
          if (!integer(job.progressMs, calibrationMs(c.type) - 1) || !job.progressMs || !validRemainder(job.remainder)) invalid()
        }
      }
    }
    if (!integer(b.inspect, spec.inspect * units) || !integer(b.parts, b.kit ? units : 0) ||
      !integer(b.assemble, spec.assemble * units) || availableAssembly(c.type, b) < 0 ||
      i >= received && (b.inspect || b.parts || b.assemble) ||
      (i < outgoing || i === outgoing && (leg || c.runs % span)) && b.assemble !== spec.assemble * units) invalid()
    if (b.kit !== undefined) {
      fields(b.kit, 'input cycleMs')
      const { input, cycleMs } = b.kit
      if (!c.self || !integer(cycleMs, CONTRACT_CYCLE_MS) || !cycleMs || !validReserve(input)
        || CONTRACT_MINERALS.some(id => !input[id] || input[id] % units || !integer(input[id] * limit))) invalid()
    }
  }
  return structuredClone(c)
}
