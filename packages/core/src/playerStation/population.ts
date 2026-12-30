import { POPULATION_REVIVAL_BILL, prosperityGoal, receptionMaterials, receptionQuantity, receptionSupply, validReceptionOptions } from './populationGoal'
import type { PlayerStationPopulation, PopulationAction, PopulationHost, PopulationReason, PopulationTrip } from './populationTypes'
import { stationShape } from './adjacency'
import { missingPeople, rescuePopulationUnits } from './siegeRescueModel'
import { POPULATION_SOURCE_COUNT, stationSourceSize } from './residentCapacity'
import { dispatchAvailable, reconcileStationJobs, stationJobCommand, stationJobView, stationStaffing } from './residentJobs'
import { populationUnitSummary } from './populationLedger'

export { POPULATION_SOURCE_COUNT, POPULATION_REVIVAL_BILL }
export const POPULATION_UNIT_M3 = 100
export const POPULATION_REVIVAL_MS = 10 * 60_000
export const POPULATION_RECEIVE_MS = 2 * 60_000
export const POPULATION_LOCAL_TRAVEL_MS = 2 * 60_000
export const POPULATION_PORT_MS = 60_000
export const POPULATION_MAX_LANES = 4

export function createStationPopulation(size = POPULATION_SOURCE_COUNT): PlayerStationPopulation {
  return { version: 1, people: Array.from({ length: stationSourceSize(size) }, () => ({ status: 'dormant', receiveMs: 0 })), sourceMaterials: {} }
}

function counts(state: PlayerStationPopulation) {
  const result = { residents: 0, reserved: 0, dormant: 0, protected: 0, processing: 0, waiting: 0, aboard: 0, receiving: 0 }
  for (const { status } of state.people) {
    if (status === 'resident') result.residents++
    else {
      result[status]++
      if (status !== 'dormant') result.reserved++
    }
  }
  return result
}
function reception(host: PopulationHost, population: ReturnType<typeof counts>) {
  const { ready, capacity } = host.reception()
  const game = host.game?.()
  const size = game && stationShape(game.development)
  const laneLimit = size === 9 ? 1 : size === 16 ? 2 : POPULATION_MAX_LANES
  const supports = host.lanes?.() ?? 1
  const lanes = ready && capacity >= population.residents + population.reserved && Number.isSafeInteger(supports) && supports > 0
    ? Math.min(supports, laneLimit) : 0
  return { capacity, laneLimit, lanes, freeBeds: Math.max(0, capacity - population.residents - population.reserved) }
}
function phase(trip: PopulationTrip, next: PopulationTrip['phase']) {
  trip.phase = next
  trip.progressMs = 0
}
function finish(state: PlayerStationPopulation, host: PopulationHost, location: 'home' | 'source') {
  const trip = state.trip!
  if (Object.keys(trip.cargo).length > 0) host.give(trip.cargo)
  host.releaseShip(trip.shipId, location)
  delete state.trip
  if (state.plan?.stopped || state.plan?.remaining === 0 && state.plan.goal !== 'prosperity') delete state.plan
}
function protect(state: PlayerStationPopulation, host: PopulationHost) {
  for (const index of state.trip!.people) state.people[index].status = 'protected'
  finish(state, host, 'source')
}

function estimate(state: PlayerStationPopulation, host: PopulationHost, plan: NonNullable<PlayerStationPopulation['plan']>,
  population: ReturnType<typeof counts>, room: ReturnType<typeof reception>, materials?: ReturnType<typeof receptionMaterials>) {
  if (!host.sourceKnown()) return 'source'
  if (!room.lanes) return 'facilities'
  const ship = host.ship(plan.shipId)
  if (!ship?.available || !ship.auxiliary || ship.location === 'elsewhere' || !Number.isFinite(ship.freeM3) || ship.freeM3 < POPULATION_UNIT_M3) return 'ship'
  const capacity = Math.max(0, room.freeBeds - (plan.keepFree ?? 0))
  const protectedPeople = state.people.flatMap((person, index) => person.status === 'protected' ? [index] : [])
  const limit = Math.min(plan.remaining, Math.floor(ship.freeM3 / POPULATION_UNIT_M3), population.residents === 0 ? 1 : state.people.length)
  const queue = protectedPeople.slice(0, limit)
  const requested = Math.min(limit - queue.length, capacity, population.dormant)
  if (!requested && !queue.length) return 'capacity'
  const { local, total } = receptionSupply(materials ?? receptionMaterials(state, host), Math.min(plan.remaining - queue.length, population.dormant))
  const atSource = ship.location === 'source'
  // 来源站停靠船只不能隔空装载共仓物资；先由空船真实返回玩家站。
  const reposition = atSource && !queue.length && local === 0
  if (!reposition && host.canDepart?.() === false) return 'ship'
  const newUnits = Math.min(requested, atSource && !reposition ? local : total)
  const slots = queue.length + newUnits
  if (!slots) return 'materials'
  const bill: Record<string, number> = {}
  for (const [id, n] of Object.entries(POPULATION_REVIVAL_BILL)) {
    const needed = Math.max(0, n * newUnits - (state.sourceMaterials[id] ?? 0))
    if (needed > 0 && !reposition) bill[id] = needed
  }
  return { slots, bill, queue, atSource, reposition }
}

function departure(state: PlayerStationPopulation, host: PopulationHost, population: ReturnType<typeof counts>, room: ReturnType<typeof reception>) {
  const plan = state.plan!
  if (plan.byGap && host.canDepart?.() !== false) {
    const needed = Math.max(population.protected, stationStaffing(state, host).gap)
    if (!needed) { delete state.plan; return }
    plan.remaining = Math.min(plan.remaining, needed)
  }
  const offer = estimate(state, host, plan, population, room)
  if (typeof offer === 'string' || !host.claimShip(plan.shipId)) return
  const { slots, bill, queue, atSource, reposition } = offer
  if (Object.keys(bill).length && !host.take(bill)) { host.releaseShip(plan.shipId, atSource ? 'source' : 'home'); return }
  state.trip = { shipId: plan.shipId, phase: reposition ? 'empty-home' : atSource ? 'processing' : 'loading',
    progressMs: 0, positionMs: atSource ? POPULATION_LOCAL_TRAVEL_MS : 0, slots,
    people: [], protectedQueue: queue, cargo: bill, safety: false }
}

function pendingUnits(state: PlayerStationPopulation, host: PopulationHost, population: ReturnType<typeof counts>, freeBeds: number) {
  const trip = state.trip!, plan = state.plan!
  if (plan.stopped || trip.safety || !['loading', 'outbound', 'processing'].includes(trip.phase)) return 0
  const needed = receptionQuantity(plan, host, population.residents, plan.remaining)
  const open = Math.max(0, Math.min(trip.slots, plan.remaining, needed) - trip.people.length)
  const gap = plan.byGap ? stationStaffing(state, host).gap - population.reserved : population.dormant
  const fresh = Math.max(0, Math.min(freeBeds - (plan.keepFree ?? 0), population.dormant, gap))
  return Math.min(open, trip.protectedQueue.length + fresh)
}

function startUnit(state: PlayerStationPopulation): boolean {
  const trip = state.trip!
  let index = trip.protectedQueue.shift()
  if (index === undefined) {
    index = state.people.findIndex(p => p.status === 'dormant')
    if (index < 0 || Object.entries(POPULATION_REVIVAL_BILL).some(([id, n]) => (state.sourceMaterials[id] ?? 0) < n)) return false
    for (const [id, n] of Object.entries(POPULATION_REVIVAL_BILL)) {
      state.sourceMaterials[id] -= n
      if (state.sourceMaterials[id] === 0) delete state.sourceMaterials[id]
    }
  }
  state.people[index].status = 'processing'
  trip.active = index
  trip.people.push(index)
  trip.progressMs = 0
  return true
}

function limitProcessing(state: PlayerStationPopulation, lanes: number) {
  const trip = state.trip!
  const start = trip.people.findIndex(i => state.people[i].status === 'processing')
  if (start < 0 || start + lanes >= trip.people.length) return
  // 减少的处理位退回古站保护，接续时仍走原队列，不再扣料。
  const overflow = trip.people.splice(start + lanes)
  for (const i of overflow) state.people[i].status = 'protected'
  trip.protectedQueue.unshift(...overflow)
  trip.active = trip.people.at(-1)
}

function receiveGroup(state: PlayerStationPopulation, lanes: number) {
  const trip = state.trip!
  if (trip.active === undefined) {
    const group = trip.people.splice(0, lanes)
    group.sort((a, b) => state.people[b].receiveMs - state.people[a].receiveMs)
    for (const i of group) state.people[i].status = 'receiving'
    trip.people.unshift(...group)
  } else {
    for (let i = lanes; i < trip.people.length && state.people[trip.people[i]].status === 'receiving'; i++)
      state.people[trip.people[i]].status = 'aboard'
  }
  trip.active = trip.people[0]
  trip.progressMs = state.people[trip.active].receiveMs
}

/** 只协调当前时点，不把等待算作施工或人口处理工时。 */
export function reconcileStationPopulation(state: PlayerStationPopulation, host: PopulationHost): void {
  reconcileStationJobs(state, host)
  if (!state.plan) return
  const population = counts(state), room = reception(host, population)
  if (!state.trip) {
    if (state.plan.goal !== undefined) state.plan.remaining = Math.min(population.dormant + population.protected,
      receptionQuantity(state.plan, host, population.residents, state.plan.remaining))
    if (state.plan.stopped || state.plan.remaining === 0) { delete state.plan; return }
    departure(state, host, population, room)
  }
  const trip = state.trip
  if (!trip) return
  if (state.plan?.goal === 'prosperity' && !trip.people.length && !receptionQuantity(state.plan, host, population.residents, 0))
    state.plan.stopped = true
  if (!room.lanes) {
    if (trip.people.length > 0) trip.safety = true
    if (trip.phase === 'loading') { finish(state, host, 'home'); return }
    if (trip.phase === 'outbound') phase(trip, 'empty-home')
    if (trip.phase === 'inbound' || trip.phase === 'receiving') {
      for (const index of trip.people) state.people[index].status = 'aboard'
      delete trip.active
      phase(trip, 'safety-return')
    }
    if (trip.phase === 'boarding') { protect(state, host); return }
  }
  if (state.plan?.stopped && trip.people.length === 0) {
    if (trip.positionMs === 0) { finish(state, host, 'home'); return }
    if (trip.phase !== 'empty-home') phase(trip, 'empty-home')
  }
  if (trip.phase === 'empty-home' && trip.positionMs === 0) { finish(state, host, 'home'); return }
  if (trip.phase === 'safety-return' && trip.positionMs === POPULATION_LOCAL_TRAVEL_MS) { protect(state, host); return }
  if (trip.phase === 'processing' && !trip.safety && trip.active !== undefined && room.lanes < population.processing) {
    limitProcessing(state, room.lanes)
  }
  if (trip.phase === 'processing' && trip.active === undefined) {
    if (trip.safety) { protect(state, host); return }
    const units = Math.min(room.lanes, pendingUnits(state, host, population, room.freeBeds))
    for (let n = 0; n < units; n++) if (!startUnit(state)) break
    if (trip.active === undefined) phase(trip, trip.people.length ? 'boarding' : 'empty-home')
  }
  if (trip.phase === 'receiving') receiveGroup(state, room.lanes)
}

function remaining(trip: PopulationTrip) {
  if (trip.phase === 'outbound' || trip.phase === 'safety-return') return POPULATION_LOCAL_TRAVEL_MS - trip.positionMs
  if (trip.phase === 'inbound' || trip.phase === 'empty-home') return trip.positionMs
  return (trip.phase === 'processing' ? POPULATION_REVIVAL_MS : trip.phase === 'receiving' ? POPULATION_RECEIVE_MS : POPULATION_PORT_MS) - trip.progressMs
}

export function stationPopulationNextEventMs(state: PlayerStationPopulation): number {
  return state.trip ? remaining(state.trip) : Infinity
}

export function advanceStationPopulation(state: PlayerStationPopulation, host: PopulationHost, deltaMs: number, deferBoundary = false): void {
  if (!Number.isSafeInteger(deltaMs) || deltaMs < 0) throw new Error('Invalid population elapsed time')
  let left = deltaMs
  if (!deferBoundary) reconcileStationPopulation(state, host)
  while (state.trip && left > 0) {
    const trip = state.trip
    const step = Math.min(left, remaining(trip))
    trip.progressMs += step
    if (trip.phase === 'outbound' || trip.phase === 'safety-return') trip.positionMs += step
    if (trip.phase === 'inbound' || trip.phase === 'empty-home') trip.positionMs -= step
    if (trip.phase === 'receiving') {
      for (const index of trip.people) {
        if (state.people[index].status !== 'receiving') break
        state.people[index].receiveMs += step
      }
    }
    left -= step
    if (remaining(trip) > 0) break
    if (trip.phase === 'loading') phase(trip, 'outbound')
    else if (trip.phase === 'outbound') {
      for (const [id, n] of Object.entries(trip.cargo)) state.sourceMaterials[id] = (state.sourceMaterials[id] ?? 0) + n
      trip.cargo = {}
      phase(trip, 'processing')
    } else if (trip.phase === 'processing') {
      for (const index of trip.people) state.people[index].status = 'waiting'
      delete trip.active
      if (trip.safety) protect(state, host)
      else phase(trip, 'processing')
    } else if (trip.phase === 'boarding') {
      for (const index of trip.people) state.people[index].status = 'aboard'
      phase(trip, 'inbound')
    } else if (trip.phase === 'inbound') phase(trip, 'receiving')
    else if (trip.phase === 'receiving') {
      while (trip.people.length && state.people[trip.people[0]].receiveMs === POPULATION_RECEIVE_MS) {
        state.people[trip.people.shift()!].status = 'resident'
        state.plan!.remaining--
      }
      delete trip.active
      trip.progressMs = 0
      if (trip.people.length === 0) finish(state, host, 'home')
      else if (state.people[trip.people[0]].status === 'receiving') {
        trip.active = trip.people[0]
        trip.progressMs = state.people[trip.active].receiveMs
      }
    } else if (trip.phase === 'safety-return') protect(state, host)
    else finish(state, host, 'home')
    // 宿主可先结算同一时刻的设施变化，再协调下一单位，避免借用已经失效的接收条件。
    if (left > 0 || !deferBoundary) reconcileStationPopulation(state, host)
  }
}

export function stationPopulationCommand(state: PlayerStationPopulation, host: PopulationHost, action: PopulationAction): { ok: true } | { ok: false; reason: PopulationReason } {
  if (action.kind === 'stop') {
    if (!state.plan) return { ok: false, reason: 'no-plan' }
    state.plan.stopped = true
    reconcileStationPopulation(state, host)
    return { ok: true }
  }
  if (action.kind !== 'start') {
    const reason = stationJobCommand(state, host, action)
    return reason ? { ok: false, reason } : { ok: true }
  }
  if (state.plan || state.trip || host.canDepart?.() === false) return { ok: false, reason: 'busy' }
  if (!host.sourceKnown()) return { ok: false, reason: 'source' }
  if (host.game && !host.game().station.built) return { ok: false, reason: 'facilities' }
  const population = counts(state)
  if (!validReceptionOptions(action.goal, action.reserve, state.people.length) || action.goal !== undefined && action.byGap
    || !Number.isSafeInteger(action.count) || action.count < 1 || action.count > population.dormant + population.protected
    || action.keepFree !== undefined && (!Number.isSafeInteger(action.keepFree) || action.keepFree < 0 || action.keepFree > state.people.length)
    || action.byGap !== undefined && typeof action.byGap !== 'boolean'
    || typeof action.shipId !== 'string' || !action.shipId.trim() || action.shipId.length > 128) return { ok: false, reason: 'invalid-count' }
  if ((action.byGap || action.keepFree) && !dispatchAvailable(host)) return { ok: false, reason: 'research' }
  const ship = host.ship(action.shipId)
  if (!ship?.auxiliary || !Number.isFinite(ship.freeM3) || ship.freeM3 < POPULATION_UNIT_M3) return { ok: false, reason: 'ship' }
  if (action.byGap && !stationStaffing(state, host).gap && !population.protected) return { ok: false, reason: 'requirements' }
  const remaining = receptionQuantity(action, host, population.residents, action.count)
  if (!remaining || remaining > population.dormant + population.protected) return { ok: false, reason: 'invalid-count' }
  state.plan = { shipId: action.shipId, remaining, stopped: false, ...(action.keepFree ? { keepFree: action.keepFree } : {}),
    ...(action.goal !== undefined ? { goal: action.goal } : {}), ...(action.reserve ? { reserve: { ...action.reserve } } : {}),
    ...(action.byGap ? { byGap: true } : {}) }
  reconcileStationPopulation(state, host)
  return { ok: true }
}

export function stationPopulationView(state: PlayerStationPopulation, host: PopulationHost) {
  const population = counts(state)
  const game = host.game?.()
  const missing = game ? missingPeople(game) : []
  const room = reception(host, population)
  const materials = receptionMaterials(state, host, true)
  const { local, total } = receptionSupply(materials, population.dormant)
  const offer = state.plan && !state.trip ? estimate(state, host, state.plan, population, room, materials) : undefined
  const prosperity = prosperityGoal(host)
  const outstanding = state.plan?.goal === 'prosperity' && prosperity
    ? Math.max(state.trip?.people.length ?? 0, prosperity.target - population.residents) : state.plan?.remaining ?? 0
  return { ...population, unitSummary: populationUnitSummary(state, missing), sourceKnown: host.sourceKnown(), built: host.game?.().station.built ?? true,
    ...room, receptionReady: room.lanes > 0, departureBlocked: host.canDepart?.() === false, missing,
    rescue: game ? rescuePopulationUnits(game) : undefined,
    unitM3: POPULATION_UNIT_M3, supplied: total, sourceSupplied: local,
    prosperity, outstanding, dispatchUnlocked: dispatchAvailable(host), jobs: stationJobView(state, host),
    revivalBill: materials.map(row => ({ ...row, itemName: host.itemName?.(row.itemId) ?? row.itemId })),
    sourceMaterials: { ...state.sourceMaterials }, plan: state.plan ? { ...state.plan,
      ...(state.plan.reserve && { reserve: { ...state.plan.reserve } }) } : undefined,
    trip: state.trip ? { ...state.trip, people: [...state.trip.people], protectedQueue: [...state.trip.protectedQueue], cargo: { ...state.trip.cargo },
      remainingMs: remaining(state.trip), pending: pendingUnits(state, host, population, room.freeBeds) } : undefined,
    people: state.people.map(person => ({ ...person })), wait: typeof offer === 'string' ? offer : undefined }
}
