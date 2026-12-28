import { freeCargoM3Of } from '../inventory'
import { travelLegMs } from '../travel'
import { protectedStock } from './associationLogistics'
import { dockWorkerSlot } from './dockModel'
import { refitConflict } from './dockRefit'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { stationManufacturingView } from './manufacturing'
import { POPULATION_UNIT_M3 } from './population'
import { stationRefiningView } from './refining'
import { restoreRescueWorker, suspendRescueWorker } from './residentJobs'
import { stationSecurityPreview } from './security'
import { identity, SECURITY_SLOTS, STATION_SECURITY_TRAVEL_MS } from './securityModel'
import { damageHeld } from './siegeDamageModel'
import { deploySiege, fightSiege, finishSiegeFight, releaseSiege, siegeUnit } from './siegeFleet'
import { atSource, rescueResidents, rescueGuildMs, rescueKits, rescueWindowMs, type RescueBatch, type RescueTrip, type RescueWorker } from './siegeRescueModel'

export { missingPeople, newRescue, rescueDockBlocked, rescueResidents, type StationRescue } from './siegeRescueModel'
export { cleanRescue } from './siegeRescueSave'

function exposed(rt: Runtime) {
  const { g } = rt
  const cells = new Map<number, RescueWorker[]>()
  const add = (work: RescueWorker['work'], cell: number, slot: number, id: number) => {
    if (!rt.personFree(id, work !== 'dock' && slot >= 3 ? 'workshop' : work) || g.population.people[id]?.status !== 'resident') return
    const jobs = cells.get(cell) ?? []
    jobs.push({ work, cell, slot, id })
    cells.set(cell, jobs)
  }
  const disrupted = g.frontier.disruption?.service
  for (const run of g.dock?.runs ?? []) {
    if (disrupted === 'berth' || run.paused || damageHeld(g, run.cellIndex, run.slot) || !rt.operational(run.cellIndex)
      || run.kind === 'refit' && refitConflict(rt, run)) continue
    run.people.forEach((id, slot) => add('dock', run.cellIndex, dockWorkerSlot(run, slot), id))
  }
  for (const work of ['manufacturing', 'refining'] as const) {
    if (disrupted === 'industry') break
    const { runs } = work === 'manufacturing' ? stationManufacturingView(g.manufacturing, rt.manufacturingHost)
      : stationRefiningView(g.refining, rt.refiningHost)
    for (const run of runs) if (!run.blocked && run.personIndex !== undefined) add(work, run.cellIndex, run.slot, run.personIndex)
  }
  const positions = new Map<number, number>()
  for (const lane of g.workshop?.lanes ?? []) {
    if (!lane.seat || disrupted === 'industry') continue
    const { cellIndex, slot, personIndex } = lane.seat
    const cellSlot = cellIndex * 3 + slot
    const offset = positions.get(cellSlot) ?? 0
    positions.set(cellSlot, offset + 1)
    add(lane.work === 'refine' ? 'refining' : 'manufacturing', cellIndex, 3 + slot * 3 + offset, personIndex)
  }
  return [...cells.values()].sort((a, b) => a[0].cell - b[0].cell).map(jobs => jobs.sort((a, b) => a.id - b.id))
}

export function takeCaptives(rt: Runtime, options: { landed: number; source: number; residents: number; warning: boolean }): void {
  const { g } = rt, { landed, source, residents, warning } = options
  const rescue = g.siege.rescue
  if (rescue.batch || !Number.isSafeInteger(landed) || landed < 1 || !Number.isSafeInteger(residents) || residents < 20
    || !g.security.sources[source] || !rt.ready()) return
  const limit = Math.min(4, Math.floor(Math.min(residents, rescueResidents(g)) / 20), 2 * landed)
  if (!limit) return
  const skip = warning ? 2 : 0
  const workers = exposed(rt).slice(0, Math.min(landed, 2)).flatMap(jobs => jobs.slice(skip, skip + 2)).slice(0, limit)
  if (!workers.length) return
  for (const worker of workers) {
    if (worker.work === 'dock' || worker.slot < 3) suspendRescueWorker(g, worker)
    else {
      const lane = g.workshop?.lanes.find(l => l.seat?.personIndex === worker.id)
      if (lane) delete lane.seat
    }
  }
  const guards = g.security.sources[source].cleared ? 0 : new Set(workers.map(w => w.cell)).size
  rescue.batch = { source, takenAt: g.security.clockMs, guards, chased: false, workers, sheltered: [] }
}

function seats(rt: Runtime, ships: readonly string[]) {
  return Math.min(4, ships.reduce((sum, id) => sum + Math.floor(freeCargoM3Of(rt.state, rt.ctx, id) / POPULATION_UNIT_M3), 0))
}

function guildStock(rt: Runtime) {
  return Math.max(0, rt.host.available('repairkit-civ') - protectedStock(rt, 'repairkit-civ', 0))
}

function proposal(rt: Runtime, batch: RescueBatch, ids: string[]) {
  if (!rt.g.siege.closed || rt.g.security.mission && (rt.g.security.mission2 || !rt.securityHost.jointReady?.()))
    return { reason: 'busy' } as const
  const preview = stationSecurityPreview(rt.g.security, rt.securityHost, ids)
  if (!preview.ok) return { reason: preview.reason } as const
  const ships = preview.entry.shipIds
  const capacity = seats(rt, ships)
  if (!capacity) return { reason: 'ship' } as const
  const legMs = Math.max(...ships.map(id => travelLegMs(rt.state, rt.ctx, STATION_SECURITY_TRAVEL_MS / 60_000, id)))
  const time = batch.takenAt + rescueWindowMs() - rt.g.security.clockMs
  const kind = batch.guards && time > 0 ? 'chase' : 'rescue'
  if (kind === 'chase' && (batch.chased || time <= legMs)) return { reason: 'requirements' } as const
  return { legMs, seats: Math.min(capacity, atSource(batch).length), kind } as const
}

function dispatch(rt: Runtime, batch: RescueBatch, ids: string[]) {
  const plan = proposal(rt, batch, ids)
  if (plan.reason) return { ok: false, reason: plan.reason } as const
  if (!plan.seats || !deploySiege(rt, 'rescue', ids)) return { ok: false, reason: 'busy' } as const
  batch.trip = { kind: plan.kind, phase: 'outbound', endAt: rt.g.security.clockMs + plan.legMs, legMs: plan.legMs,
    seats: plan.seats, aboard: [] }
  if (plan.kind === 'chase') batch.chased = true
  return { ok: true } as const
}

export function rescueCommand(rt: Runtime, action: Record<string, unknown>) {
  if (action.kind !== 'rescue-dispatch' && action.kind !== 'rescue-guild') return { ok: false, reason: 'invalid-action' } as const
  const batch = rt.g.siege.rescue.batch
  if (!batch) return { ok: false, reason: 'requirements' } as const
  if (batch.guild || batch.trip) return { ok: false, reason: 'busy' } as const
  if (!atSource(batch).length) return { ok: false, reason: 'requirements' } as const
  if (action.kind === 'rescue-guild') {
    const people = atSource(batch)
    if (action.count !== people.length || action.takenAt !== batch.takenAt) return { ok: false, reason: 'requirements' } as const
    const kits = rescueKits(people.length)
    if (guildStock(rt) < kits || !rt.host.take({ 'repairkit-civ': kits })) return { ok: false, reason: 'supplies' } as const
    batch.guild = { endAt: rt.g.security.clockMs + rescueGuildMs(), people }
    return { ok: true } as const
  }
  if (!Array.isArray(action.teamIds) || !action.teamIds.length || !Array.from(action.teamIds).every(identity))
    return { ok: false, reason: 'invalid-action' } as const
  return dispatch(rt, batch, [...action.teamIds])
}

function transport(rt: Runtime, batch: RescueBatch, trip: RescueTrip, ships = siegeUnit(rt, 'rescue')?.shipIds ?? []) {
  if (!batch.guards) trip.aboard = atSource(batch).slice(0, Math.min(trip.seats, seats(rt, ships)))
  trip.phase = 'returning'
  trip.endAt = rt.g.security.clockMs + trip.legMs
  delete trip.result
}

function settleTrip(rt: Runtime, batch: RescueBatch, trip: RescueTrip) {
  const now = rt.g.security.clockMs
  if (trip.phase === 'outbound') {
    const result = batch.guards && atSource(batch).length
      ? fightSiege(rt, 'rescue', { line: trip.kind, round: 0, wave: 0, scale: 1, count: batch.guards }) : undefined
    if (!result) return transport(rt, batch, trip)
    trip.phase = 'fighting'
    trip.endAt = now + Math.max(1, result.durationMs)
    trip.result = result
  } else if (trip.phase === 'fighting') {
    const result = trip.result!
    const able = siegeUnit(rt, 'rescue')?.shipIds.filter(id => !result.siege?.disabled.includes(id)) ?? []
    finishSiegeFight(rt, 'rescue', result)
    if (result.outcome === 'victory') batch.guards = 0
    transport(rt, batch, trip, result.outcome === 'victory' ? able : [])
  } else {
    batch.sheltered.push(...trip.aboard)
    rt.g.siege.rescue.last = { kind: trip.kind, count: trip.aboard.length, at: now }
    releaseSiege(rt, 'rescue')
    delete batch.trip
  }
}

function liberated(rt: Runtime, batch: RescueBatch) {
  const { g } = rt
  const source = g.security.sources[batch.source]
  const returning = SECURITY_SLOTS.map(slot => g.security[slot]).find(m => m?.kind === 'clear' && m.completed && m.phase === 'returning'
    && !m.drill && m.sourceId === source.id && m.stage !== 'cutoff')
  if (batch.clear && returning?.id !== batch.clear.missionId) {
    batch.sheltered.push(...batch.clear.people)
    g.siege.rescue.last = { at: g.security.clockMs, kind: 'clear', count: batch.clear.people.length }
    delete batch.clear
  }
  if (!source.cleared || !batch.guards) return
  batch.guards = 0
  if (!returning) return
  // 出动中的营救队优先接走预留人数，清剿队可带回余下居民。
  const reserved = batch.trip && batch.trip.phase !== 'returning' ? batch.trip.seats : 0
  const candidates = batch.guild?.people ?? atSource(batch).slice(reserved)
  const people = candidates.slice(0, seats(rt, returning.shipIds))
  if (!people.length) return
  batch.clear = { missionId: returning.id, people }
  if (batch.guild) {
    batch.guild.people.splice(0, people.length)
    rt.host.give({ 'repairkit-civ': rescueKits(people.length) })
    if (!batch.guild.people.length) delete batch.guild
  }
}

export function rescueNext(rt: Runtime): number {
  const b = rt.g.siege.rescue.batch, now = rt.g.security.clockMs
  if (!b) return Infinity
  const until = b.takenAt + rescueWindowMs()
  return Math.max(0, Math.min(b.trip?.endAt ?? Infinity, b.guild?.endAt ?? Infinity, b.guards && until > now ? until : Infinity) - now)
}

export function reconcileRescue(rt: Runtime): void {
  const { g } = rt, rescue = g.siege.rescue, b = rescue.batch, now = g.security.clockMs
  if (!b) return
  liberated(rt, b)
  if (b.trip && b.trip.endAt <= now) settleTrip(rt, b, b.trip)
  if (b.guild && b.guild.endAt <= now) {
    b.sheltered.push(...b.guild.people)
    rescue.last = { at: now, kind: 'guild', count: b.guild.people.length }
    delete b.guild
  }
  if (b.sheltered.length && rt.ready()) {
    for (const worker of b.workers) if (b.sheltered.includes(worker.id)) restoreRescueWorker(g, worker)
    b.workers = b.workers.filter(worker => !b.sheltered.includes(worker.id))
    b.sheltered = []
  }
  if (!b.workers.length && !b.trip) { delete rescue.batch; return }
  const orders = g.siege.orders.rescue
  if (g.siege.closed && orders.length && b.guards && !b.chased && !b.trip && !b.guild && now < b.takenAt + rescueWindowMs() && atSource(b).length)
    dispatch(rt, b, orders)
}

export function rescueView(rt: Runtime, teamIds: string[] = []) {
  const { g } = rt, { batch: b, last } = g.siege.rescue, now = g.security.clockMs
  const source = b && g.security.sources[b.source]
  const pending = b ? atSource(b).length : 0
  const free = !!b && !b.trip && !b.guild && pending > 0
  const plan = free && teamIds.length ? proposal(rt, b, teamIds) : undefined
  const trip = b?.trip
  const phase = b?.guild ? 'guild' : trip?.phase
  const need = rescueKits(pending)
  return {
    last: last && { ...last }, source: source?.id, takenAt: b?.takenAt, guards: b?.guards ?? 0,
    missing: b?.workers.map(w => w.id) ?? [], sheltered: b?.sheltered.length ?? 0, pending,
    phase, kind: trip?.kind, aboard: trip?.aboard.length ?? 0, clearing: b?.clear?.people.length ?? 0,
    remainingMs: Math.max(0, (trip?.endAt ?? b?.guild?.endAt ?? now) - now),
    escapeMs: b?.guards ? Math.max(0, b.takenAt + rescueWindowMs() - now) : 0,
    available: guildStock(rt), need, durationMs: rescueGuildMs(), unitM3: POPULATION_UNIT_M3,
    free, chased: b?.chased ?? false, seats: plan?.seats ?? 0, reason: plan?.reason, legMs: plan?.legMs ?? 0,
    teams: g.crew.teams.filter(t => !t.archived).map(t => ({ id: t.id, name: t.name, available: !!rt.securityHost.team(t.id)?.available })),
  }
}
