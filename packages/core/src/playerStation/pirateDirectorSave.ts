import type { PirateBase, PirateDirector, PirateEvent, PirateLoot, PirateReport, PirateTrip } from './pirateDirector'
import { formation, manifest, PIRATE_WAVES, SHIPS, STOCK } from './pirateDirectorFleet'
import {
  cutTrip, expire, JOINT_MS, MAX_SEEN, MAX_SIGHTINGS, ORIGINS, RETURN_MS, RISK_MS, SCOUT_MS, seenId, SOURCES,
} from './pirateDirectorIntel'
import { approachMs, WAVE_MS } from './pirateDirectorRuntime'

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid pirate director snapshot')
}
function integer(n: unknown, max = Number.MAX_SAFE_INTEGER, min = 0): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max
}
function fields(value: unknown, keys: string) {
  check(value && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null))
  const allowed = keys.split(' ')
  check(Object.keys(value).every(key => allowed.includes(key)))
}
function list(rows: unknown, max: number) {
  check(Array.isArray(rows) && rows.length <= max && Object.keys(rows).length === rows.length)
}
function bill(items: PirateLoot, caps: PirateLoot) {
  fields(items, Object.keys(caps).join(' '))
  for (const [id, count] of Object.entries(items)) check(integer(count, caps[id], 1))
}

function checkCleared(cleared: readonly boolean[]) {
  check(cleared.length === 3 && SOURCES.every(i => typeof cleared[i] === 'boolean'))
}
export function newPirates(cleared: readonly boolean[]): PirateDirector {
  checkCleared(cleared)
  return {
    bases: SOURCES.map(i => ({
      cleared: cleared[i], ships: cleared[i] ? 0 : SHIPS[i], destroyed: cleared[i] ? SHIPS[i] : 0,
      stock: cleared[i] ? {} : { ...STOCK[i] }, captured: {}, lost: cleared[i] ? { ...STOCK[i] } : {},
      sightings: [], defenses: [],
    })),
    sequence: 0, seen: [], through: 0, scoutAt: 0, riskAt: 0, jointAt: 0, lastAction: -1,
    lastRisk: -1, lastJoint: -1, repeats: 0, lastCut: 0, pendingCut: 0,
  }
}

function checkTrip(t: PirateTrip, d: PirateDirector, cutId?: number) {
  fields(t, 'id kind route loaded returning')
  check(typeof t.id === 'string' && typeof t.route === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:#-]{0,127}$/.test(t.route))
  check(['mine', 'cargo', 'pickup', 'liner', 'mission'].includes(t.kind))
  check((t.loaded === undefined || typeof t.loaded === 'boolean') && (t.returning === undefined || typeof t.returning === 'boolean'))
  if (cutId !== undefined) {
    const expected = cutTrip(cutId)
    check(t.id === expected.id && t.route === expected.route && t.kind === expected.kind && !t.loaded && !t.returning)
  } else {
    const serial = seenId(t.id)
    check(integer(serial) && (serial <= d.through || d.seen.includes(t.id)))
  }
}
function checkReport(r: PirateReport, d: PirateDirector, now: number) {
  fields(r, 'source trip at action')
  check(integer(r.source, 2) && integer(r.action, 14) && ORIGINS[r.action].includes(r.source))
  check(integer(r.at, now, RETURN_MS))
  checkTrip(r.trip, d)
  check(r.trip.id !== d.active?.trip.id && r.trip.id !== d.active?.second?.id)
}
function checkIntel(b: PirateBase, index: number, d: PirateDirector, now: number) {
  list(b.sightings, MAX_SIGHTINGS)
  list(b.defenses, 2)
  for (const records of [b.sightings, b.defenses]) {
    let last = -1
    const ids = new Set<string>()
    for (const r of records) {
      checkReport(r, d, now)
      check(!b.cleared && !ids.has(r.trip.id) && r.at > last)
      ids.add(r.trip.id)
      last = r.at
      if (records === b.sightings) {
        check(r.action < 8 && r.action !== 3 && (index === r.source || index === 1))
      } else {
        check(b.position && (r.action === 3 || r.action >= 8) && r.at > b.position.at)
      }
    }
  }
  if (b.relay !== undefined) {
    checkReport(b.relay, d, now)
    check(!b.cleared && index === 1 && b.relay.action === 1)
  }
  if (b.position !== undefined) {
    checkReport(b.position, d, now)
    check(!b.cleared && index !== 0 && b.position.action === 2)
  }
  expire(b, now)
}
function checkBase(b: PirateBase, index: number, d: PirateDirector, now: number, cleared: boolean) {
  fields(b, 'cleared ships destroyed stock captured lost sightings relay position defenses')
  check(b.cleared === cleared && integer(b.ships, SHIPS[index]) && integer(b.destroyed, SHIPS[index]))
  const cap = STOCK[index]
  for (const items of [b.stock, b.captured, b.lost]) bill(items, cap)
  if (cleared) check(b.ships === 0 && !Object.keys(b.stock).length)
  const away = d.active?.forces.filter(f => f.source === index) ?? []
  check(b.ships + b.destroyed + away.reduce((n, f) => n + f.ships, 0) === SHIPS[index])
  for (const [id, count] of Object.entries(cap)) {
    const inFlight = away.reduce((n, f) => n + (f.stock[id] ?? 0), 0)
    check((b.stock[id] ?? 0) + (b.captured[id] ?? 0) + (b.lost[id] ?? 0) + inFlight === count)
  }
  checkIntel(b, index, d, now)
}

function checkForces(e: PirateEvent) {
  const plan = formation(e.action, e.source)
  list(e.forces, plan.length)
  check(e.forces.length === plan.length)
  const caps: PirateLoot = {}
  const issued: PirateLoot = {}
  for (const [wave] of PIRATE_WAVES[e.action].entries()) {
    const limit = manifest(e.action, wave)
    const cargo: PirateLoot = {}
    const intact = wave > e.wave || (wave === e.wave && e.phase !== 'return') || (wave === 0 && e.skippedMine)
    for (const [i, unit] of plan.entries()) {
      if (unit.wave !== wave) continue
      const f = e.forces[i]
      fields(f, 'source wave ships stock')
      check(f.source === unit.source && f.wave === wave && integer(f.ships, unit.ships))
      if (intact) check(f.ships === unit.ships)
      bill(f.stock, limit)
      if (!f.ships) check(!Object.keys(f.stock).length)
      for (const [id, n] of Object.entries(f.stock)) {
        check(STOCK[f.source][id])
        cargo[id] = (cargo[id] ?? 0) + n
      }
    }
    if (e.phase === 'warning') check(!Object.keys(cargo).length)
    else if (intact) check(Object.keys(cargo).length)
    for (const [id, count] of Object.entries(limit)) {
      check((cargo[id] ?? 0) <= count)
      caps[id] = (caps[id] ?? 0) + count
      issued[id] = (issued[id] ?? 0) + (cargo[id] ?? 0)
    }
  }
  bill(e.issued, caps)
  check((e.phase === 'warning') === (Object.keys(e.issued).length === 0))
  for (const [id, count] of Object.entries(issued)) {
    check((e.issued[id] ?? 0) >= count)
    if ((!e.wave || e.skippedMine) && e.phase !== 'return') check((e.issued[id] ?? 0) === count)
  }
}

function checkEvent(e: PirateEvent, d: PirateDirector, now: number, cleared: readonly boolean[]) {
  fields(e, 'id action source wave phase startedAt dueAt trip second forces issued report reportWave cutId skippedMine')
  check(e.id === d.sequence && e.id > 0 && integer(e.source, 2) && integer(e.action, 15) && e.action === d.lastAction)
  check(ORIGINS[e.action].includes(e.source) && integer(e.wave, PIRATE_WAVES[e.action].length - 1))
  check(['warning', 'approach', 'battle', 'return'].includes(e.phase) && (e.phase === 'warning') === (e.id === 1))
  check(integer(e.startedAt, now) && integer(e.dueAt, now + RETURN_MS + 40_000, e.startedAt))
  if (e.phase === 'warning') {
    check(e.action === 0 && e.dueAt === e.startedAt + RETURN_MS && (cleared[e.source] || e.report === true))
  } else {
    const first = e.startedAt + approachMs(e.action)
    if (e.phase === 'return') check(e.dueAt >= e.startedAt + RETURN_MS)
    else if (!e.wave) check(e.dueAt === first)
    else check(e.dueAt >= first + e.wave * WAVE_MS)
    if (e.phase === 'battle') check(e.dueAt <= now)
    if (e.phase === 'approach' && e.wave) check(e.dueAt <= now + WAVE_MS || (e.skippedMine && e.dueAt === first + WAVE_MS))
  }
  if (e.phase !== 'battle') check(e.dueAt >= now)
  if (e.action < 4) check(d.scoutAt === e.startedAt + SCOUT_MS)
  else check(d.lastRisk === e.action && d.riskAt === e.startedAt + RISK_MS)
  if (e.action >= 12) check(d.lastJoint === e.action && d.jointAt === e.startedAt + JOINT_MS)
  if (e.action === 15) check(e.cutId === d.lastCut && !!e.cutId)
  else check(e.cutId === undefined)
  checkTrip(e.trip, d, e.cutId)
  if (e.action >= 4 && e.action < 8) check(e.trip.kind === ['mine', 'cargo', 'pickup', 'liner'][e.action - 4] && e.trip.loaded)
  if (e.action === 11) check(e.trip.kind === 'mission' && e.trip.returning)
  if (e.action === 13) {
    check(e.second && e.second.id !== e.trip.id && e.trip.kind === 'mine' && e.trip.loaded)
    checkTrip(e.second, d)
    check((e.second.kind === 'cargo' || e.second.kind === 'liner') && e.second.loaded)
  } else check(e.second === undefined)
  if (e.skippedMine !== undefined) check(e.action === 13 && e.wave === 1 && e.skippedMine === true)
  checkForces(e)
  if (e.phase === 'approach') check(!e.forces.some(f => cleared[f.source]))
  if (e.report !== undefined) {
    check(e.report === true && !cleared[e.source] && (e.phase === 'return' || e.phase === 'warning' || e.wave > 0))
    check(integer(e.reportWave, e.wave) && (!e.skippedMine || e.reportWave === 1))
    if (e.phase === 'approach' || e.phase === 'battle') check(e.reportWave < e.wave)
    check(e.forces.some(f => f.ships && f.wave === e.reportWave))
  } else check(e.reportWave === undefined)
}

export function cleanPirates(raw: unknown, now: number, cleared: readonly boolean[]): PirateDirector {
  checkCleared(cleared)
  check(integer(now, Number.MAX_SAFE_INTEGER - JOINT_MS))
  fields(raw, 'bases sequence active seen through scoutAt riskAt jointAt lastAction lastRisk lastJoint repeats lastCut pendingCut')
  const d = structuredClone(raw) as PirateDirector
  check(integer(d.sequence) && integer(d.through) && integer(d.lastCut) && integer(d.pendingCut))
  check(!d.pendingCut || d.pendingCut > d.lastCut)
  check(integer(d.scoutAt, now + SCOUT_MS) && integer(d.riskAt, now + RISK_MS) && integer(d.jointAt, now + JOINT_MS))
  check(integer(d.lastAction, 15, -1) && (d.lastRisk === -1 || integer(d.lastRisk, 15, 4))
    && (d.lastJoint === -1 || integer(d.lastJoint, 15, 12)) && integer(d.repeats, 2))
  check((d.sequence === 0) === (d.lastAction === -1) && (d.sequence === 0) === (d.repeats === 0))
  if (!d.sequence) check(!d.through && !d.scoutAt && !d.riskAt && !d.jointAt && !d.lastCut && d.lastRisk === -1 && d.lastJoint === -1)
  else check(d.scoutAt >= SCOUT_MS && (d.sequence === 1 || now >= SCOUT_MS))
  if (d.lastRisk !== -1) check(d.riskAt >= RISK_MS)
  if (d.lastJoint !== -1) check(d.jointAt >= JOINT_MS && d.lastRisk !== -1)
  else check(!d.lastCut && !d.jointAt)
  if (d.lastAction >= 4) check(d.lastAction === d.lastRisk)
  if (d.lastRisk >= 12) check(d.lastJoint === d.lastRisk)
  list(d.seen, Math.min(MAX_SEEN, 2 * d.sequence))
  check(new Set(d.seen).size === d.seen.length && d.seen.every(id => typeof id === 'string' && integer(seenId(id), Number.MAX_SAFE_INTEGER, d.through + 1)))
  if (d.sequence) check(d.seen.length || d.through)
  list(d.bases, 3)
  check(d.bases.length === 3)
  if (d.active !== undefined) checkEvent(d.active, d, now, cleared)
  for (const i of SOURCES) checkBase(d.bases[i], i, d, now, cleared[i])
  return d
}
