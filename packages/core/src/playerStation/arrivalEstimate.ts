import { POPULATION_LOCAL_TRAVEL_MS as travel, POPULATION_PORT_MS as port, POPULATION_REVIVAL_MS as revive,
  POPULATION_RECEIVE_MS as receive, POPULATION_MAX_LANES } from './population'
import type { PlayerStationPopulation, PopulationTrip } from './populationTypes'
import { STATION_MAX_PEOPLE } from './stationLimits'
export { receptionPreview, receptionSupply } from './populationGoal'

const validLanes = (n: number) => Number.isSafeInteger(n) && n >= 1 && n <= POPULATION_MAX_LANES

function receiveTime(units: number, lanes: number, progress: number[], active = 0) {
  let ms = 0
  for (let from = 0; from < units;) {
    const end = Math.min(units, from + (from === 0 && active ? active : lanes))
    let longest = 0
    for (let i = from; i < end; i++) longest = Math.max(longest, receive - (progress[i] ?? 0))
    ms += longest
    from = end
  }
  return ms
}

export function receptionEstimate(n: number, seats: number, first: boolean, lanes = 1,
  start?: { people: PlayerStationPopulation['people']; sourceSupplied?: number }) {
  if (!Number.isSafeInteger(n) || n < 1 || n > STATION_MAX_PEOPLE || !Number.isSafeInteger(seats) || seats < 1 || !validLanes(lanes)) return
  const saved = start?.people.filter(p => p.status === 'protected').map(p => p.receiveMs) ?? []
  let trips = 0, ms = 0
  while (n > 0) {
    let units = Math.min(n, !trips && first ? 1 : seats)
    const local = !trips ? start?.sourceSupplied : undefined
    if (local !== undefined && local + saved.length > 0) units = Math.min(units, local + saved.length)
    else ms += port + travel + (local === undefined ? 0 : travel)
    ms += Math.ceil(units / lanes) * revive + port + travel + receiveTime(units, lanes, saved.splice(0, units))
    n -= units
    trips++
  }
  return { trips, ms }
}

export function incomingEstimate(pop: Pick<PlayerStationPopulation, 'people' | 'plan'> & { lanes?: number },
  trip: PopulationTrip & { pending?: number }, lanes = pop.lanes ?? 1) {
  if (!validLanes(lanes) || trip.safety || trip.phase === 'empty-home' || trip.phase === 'safety-return') return
  const canStart = !pop.plan?.stopped && ['loading', 'outbound', 'processing'].includes(trip.phase)
  const pending = canStart ? trip.pending ?? trip.slots - trip.people.length : 0
  const units = trip.people.length + pending
  if (!units) return
  const progress = [...trip.people, ...trip.protectedQueue.slice(0, pending)].map(i => pop.people[i].receiveMs)
  const active = trip.phase === 'receiving' ? trip.people.filter(i => pop.people[i].status === 'receiving').length : 0
  const left = receiveTime(units, lanes, progress, active)
  if (trip.phase === 'receiving') return left
  if (trip.phase === 'inbound') return left + trip.positionMs
  if (trip.phase === 'boarding') return left + travel + port - trip.progressMs
  const home = left + travel + port + Math.ceil(pending / lanes) * revive
  if (trip.phase === 'processing') return home + (trip.active === undefined ? 0 : revive - trip.progressMs)
  return home + travel - trip.positionMs + (trip.phase === 'loading' ? port - trip.progressMs : 0)
}
