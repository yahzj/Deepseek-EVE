import type { PlayerStationGame } from './gameTypes'
import { PLAYER_STATION_BODY_BILL } from './rules'

const statuses = ['running', 'stopping', 'stopped', 'materials', 'capacity', 'ship', 'complete'] as const
export interface StationSupply {
  readonly shipId: string
  readonly trips: number
  readonly status: typeof statuses[number]
}

// 每趟至少运送一个单位，且取消主体即结束本轮指令。
const maxTrips = Object.values(PLAYER_STATION_BODY_BILL).reduce((a, b) => a + b, 0)

/** 旧档或损坏的摘要不授予扣料权，也不丢弃已经由正式运输账接管的货物。 */
export function cleanStationSupply(raw: unknown, game?: PlayerStationGame): StationSupply | undefined {
  if (!game?.active || !raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const { shipId, trips, status } = raw as StationSupply
  if (typeof shipId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:#-]{0,127}$/.test(shipId)
    || !Number.isSafeInteger(trips) || trips < 0 || trips > maxTrips || !statuses.includes(status)) return
  if (status === 'running' || status === 'stopping') {
    const leg = game.delivery
    if (trips === maxTrips || leg?.target !== 'body' || leg.shipId !== shipId || game.shipLocks[shipId] !== 'population') return
    if (status === 'running' && (!game.station.bodyApproved || game.station.bodyPaused || game.station.project || game.station.built)) return
  }
  return { shipId, trips, status }
}

export function afterSupplyArrival(plan: StationSupply, game: PlayerStationGame, enabled: boolean,
  depart: () => { ok: boolean; reason?: string }): StationSupply {
  const { shipId } = plan
  const trips = plan.trips + 1
  const body = game.station
  if (body.project || body.built) return { shipId, trips, status: 'complete' }
  if (!enabled || plan.status === 'stopping' || !body.bodyApproved || body.bodyPaused || trips >= maxTrips) {
    return { shipId, trips, status: 'stopped' }
  }
  const next = depart()
  const status = next.ok ? 'running' : next.reason === 'materials' || next.reason === 'capacity' ? next.reason : 'ship'
  return { shipId, trips, status }
}
