import type { GameState } from '../state'
import type { PlayerStationGame } from './gameTypes'
import { BODY_TRIP_LIMIT } from './rules'

export interface BodyFlight {
  shipId: string
  phase: 'outbound' | 'return' | 'legacy'
  cargo: Record<string, number>
  progressMs: number
  durationMs: number
  cancelled?: true
}

export function bodyLegRemainingMs(leg: BodyFlight) {
  return Math.max(0, leg.durationMs - leg.progressMs)
}

const statuses = ['running', 'stopping', 'stopped', 'materials', 'capacity', 'ship', 'complete', 'waiting'] as const
export interface SupplyPlan {
  readonly shipId: string
  readonly trips: number
  readonly status: typeof statuses[number]
}

// 保持旧版单船摘要可直接读取，多船时每艘只占一条记录。
export interface StationSupply extends SupplyPlan {
  readonly others?: SupplyPlan[]
}

export function supplyPlans(summary?: StationSupply): SupplyPlan[] {
  if (!summary) return []
  const { others, ...first } = summary
  return [first, ...(others ?? [])]
}

function summaryOf(plans: SupplyPlan[]): StationSupply | undefined {
  const [first, ...others] = plans
  return first && (others.length ? { ...first, others } : first)
}

export function setSupplyPlans(state: GameState, plans: SupplyPlan[]) {
  const next = summaryOf(plans)
  if (next) state.stationSupply = next
  else delete state.stationSupply
}

export function stopSupplies(state: GameState, shipId?: string): boolean {
  let changed = false
  const plans = supplyPlans(state.stationSupply).map((plan): SupplyPlan => {
    if (plan.status !== 'running' || shipId !== undefined && plan.shipId !== shipId) return plan
    changed = true
    return { ...plan, status: 'stopping' }
  })
  if (changed) setSupplyPlans(state, plans)
  return changed
}

function cleanPlan(raw: unknown, game: PlayerStationGame): SupplyPlan | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const { shipId, trips, status } = raw as SupplyPlan
  if (typeof shipId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:#-]{0,127}$/.test(shipId)
    || !Number.isSafeInteger(trips) || trips < 0 || trips > BODY_TRIP_LIMIT || !statuses.includes(status)) return
  if (status === 'running' || status === 'stopping') {
    const leg = game.bodyFlights?.find(run => run.shipId === shipId)
    if (trips === BODY_TRIP_LIMIT || !leg || game.shipLocks[shipId] !== 'population') return
    if (status === 'running' && (leg.cancelled || game.station.bodyPaused || !game.station.bodyApproved && !game.station.built)) return
  }
  return { shipId, trips, status }
}

/** 无效摘要不授予扣料权，也不丢弃正式运输账接管的货物。 */
export function cleanStationSupply(raw: unknown, game?: PlayerStationGame): StationSupply | undefined {
  if (!game?.active || !raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const { others } = raw as StationSupply
  const seen = new Set<string>()
  const plans: SupplyPlan[] = []
  for (const row of [raw, ...(Array.isArray(others) ? others : [])]) {
    const plan = cleanPlan(row, game)
    if (!plan || seen.has(plan.shipId)) continue
    seen.add(plan.shipId)
    plans.push(plan)
  }
  return summaryOf(plans)
}

export function afterSupplyArrival(plan: SupplyPlan, game: PlayerStationGame, enabled: boolean,
  depart: () => { ok: boolean; reason?: string }): SupplyPlan {
  const { shipId } = plan
  const trips = plan.trips + 1
  const body = game.station
  if (body.project || body.built) return { shipId, trips, status: 'complete' }
  if (!enabled || plan.status === 'stopping' || !body.bodyApproved || body.bodyPaused || trips >= BODY_TRIP_LIMIT) {
    return { shipId, trips, status: 'stopped' }
  }
  const next = depart()
  const status = next.ok ? 'running'
    : next.reason === 'materials' || next.reason === 'capacity' || next.reason === 'waiting' ? next.reason : 'ship'
  return { shipId, trips, status }
}
