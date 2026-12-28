import type { PirateBase, PirateDirector, PirateEvent, PirateReport, PirateScene, PirateSource, PirateTrip } from './pirateDirector'

export const SCOUT_MS = 45 * 60_000
export const RISK_MS = 2 * 3_600_000
export const JOINT_MS = 6 * 3_600_000
export const INTEL_MS = 12 * 3_600_000
export const RETURN_MS = 5 * 60_000
export const MAX_SEEN = 128
export const MAX_SIGHTINGS = 32
export const SOURCES: readonly PirateSource[] = [0, 1, 2]
export const ORIGINS: readonly PirateSource[][] = [
  [0, 1, 2], [0, 1, 2], [1], [1, 2], [0, 1], [0, 1, 2], [1], [1, 2],
  [1], [1], [2], [1, 2], [2], [2], [2], [2],
]

export function expire(b: PirateBase, now: number) {
  if (b.relay && now - b.relay.at >= INTEL_MS) delete b.relay
  if (b.sightings.length && now - b.sightings[0].at >= INTEL_MS) b.sightings = b.sightings.filter(r => now - r.at < INTEL_MS)
  if (b.defenses.length && now - b.defenses[0].at >= INTEL_MS) b.defenses = b.defenses.filter(r => now - r.at < INTEL_MS)
}

function addReport(records: PirateReport[], report: PirateReport, max: number) {
  if (records.some(r => r.trip.id === report.trip.id)) return
  records.push(report)
  records.sort((a, b) => a.at - b.at)
  if (records.length > max) records.splice(0, records.length - max)
}

export function deliver(bases: PirateBase[], e: PirateEvent) {
  const b = bases[e.source]
  if (!e.report || b.cleared || !e.forces.some(f => f.wave === e.reportWave && f.ships)) return
  const observed = e.second && e.reportWave === 1 ? e.second : e.trip
  const trip = e.phase === 'warning' ? { ...observed, loaded: false } : observed
  const report: PirateReport = { source: e.source, trip, at: e.dueAt, action: e.action }
  if (e.action < 8 && e.action !== 3) addReport(b.sightings, report, MAX_SIGHTINGS)
  if (e.action === 1) {
    const post = bases[1]
    if (!post.cleared) {
      post.relay = report
      for (const item of b.sightings) {
        if (item.trip.kind === trip.kind && item.trip.route === trip.route) addReport(post.sightings, item, MAX_SIGHTINGS)
      }
    }
  }
  if (e.action === 2) {
    b.position = report
    if (!bases[2].cleared) bases[2].position = report
  }
  if ((e.action === 3 || e.action >= 8 && e.action < 15) && b.position) {
    for (const partner of [bases[1], bases[2]]) {
      if (!partner.cleared && partner.position) addReport(partner.defenses, report, 2)
    }
  }
}

function sameLane(a: PirateTrip, b: PirateTrip) {
  return a.kind === b.kind && a.route === b.route
}
function relayPossible(base: PirateBase, trip: PirateTrip) {
  return base.sightings.some(r => sameLane(trip, r.trip) && (r.trip.loaded || !trip.loaded))
}
export function confirmed(base: PirateBase, trip: PirateTrip) {
  return trip.loaded && trip.kind !== 'mission'
    && base.sightings.filter(r => r.trip.loaded && r.trip.id !== trip.id && sameLane(r.trip, trip)).length >= 2
}
export const seenId = (id: string) => /^v[1-9][0-9]*$/.test(id) ? Number(id.slice(1)) : undefined
export function remember(d: PirateDirector, trip: PirateTrip) {
  d.seen.push(trip.id)
  if (d.seen.length > MAX_SEEN) {
    d.through = Math.max(d.through, seenId(d.seen.shift()!) ?? 0)
    d.seen = d.seen.filter(id => (seenId(id) ?? Infinity) > d.through)
  }
}

export function cutTrip(id: number): PirateTrip {
  return { kind: 'mission', route: 'supply', id: 'cut-' + id }
}

type Target = Pick<PirateEvent, 'action' | 'trip' | 'second' | 'cutId'>
function localTarget(scene: PirateScene, action: number) {
  switch (action) {
    case 8: return scene.warning
    case 9: case 14: return scene.berth && scene.exposed
    case 10: return scene.production
    case 12: return scene.berth
    default: return true
  }
}
export function targetPresent(d: PirateDirector, scene: PirateScene, event: PirateEvent, wave = event.wave) {
  const { action, trip, second } = event
  if (scene.paused || !localTarget(scene, action) || event.forces.some(f => d.bases[f.source].cleared)) return false
  if ((action === 2 || action === 3 || action >= 8) && d.bases[1].cleared) return false
  const visible = (t: PirateTrip) => scene.trips.some(s => s.id === t.id && sameLane(s, t)
    && (action < 4 || !t.loaded || s.loaded) && (action !== 11 || s.returning))
  if (action <= 7 || action === 11) return visible(trip)
  if (action === 13) return wave === 0 ? visible(trip) : !!second && visible(second)
  return true
}
export function jointReady(d: PirateDirector) {
  return [d.bases[1], d.bases[2]].every(b => !b.cleared && b.position && b.defenses.length >= 2)
}

function* riskTargets(d: PirateDirector, scene: PirateScene, trips: PirateTrip[], now: number): Generator<Target> {
  const post = d.bases[1]
  if (now >= d.jointAt && jointReady(d)) {
    if (d.pendingCut > d.lastCut) yield { action: 15, trip: cutTrip(d.pendingCut), cutId: d.pendingCut }
    if (!trips.length) return
    for (let n = 0; n < 3; n++) {
      const action = 12 + ((d.lastJoint >= 12 ? d.lastJoint - 11 : 0) + n) % 3
      if (!localTarget(scene, action)) continue
      if (action === 13) {
        const mine = trips.find(t => t.kind === 'mine' && confirmed(post, t))
        const trade = trips.find(t => (t.kind === 'cargo' || t.kind === 'liner') && confirmed(post, t))
        if (mine && trade) yield { action, trip: mine, second: trade }
      } else yield { action, trip: trips[0] }
    }
  }
  if (!trips.length) return
  const lanes = ['mine', 'cargo', 'pickup', 'liner']
  for (let n = 0; n < 8; n++) {
    const action = 4 + ((d.lastRisk >= 4 && d.lastRisk < 12 ? d.lastRisk - 3 : 0) + n) % 8
    if (action < 8) {
      for (const trip of trips) {
        if (trip.kind === lanes[action - 4] && trip.loaded) yield { action, trip }
      }
    } else if (post.position && localTarget(scene, action)) {
      const trip = action === 11 ? trips.find(t => t.kind === 'mission' && t.returning) : trips[0]
      if (trip) yield { action, trip }
    }
  }
}

export function* candidates(d: PirateDirector, now: number, scene: PirateScene): Generator<Target> {
  if (now < d.scoutAt && now < d.riskAt) return
  const trips = scene.trips.filter(t => (seenId(t.id) ?? Infinity) > d.through && !d.seen.includes(t.id))
  if (d.sequence && now >= d.riskAt) yield* riskTargets(d, scene, trips, now)
  if (now < d.scoutAt || !trips.length) return
  const post = d.bases[1]
  if (d.sequence && !post.cleared) {
    if (!post.position && post.relay) yield { action: 2, trip: trips[0] }
    if (post.position && post.defenses.length < 2) yield { action: 3, trip: trips[0] }
  }
  for (const trip of trips) {
    if (d.bases.some(b => relayPossible(b, trip))) yield { action: 1, trip }
    yield { action: 0, trip }
  }
  if (post.position) yield { action: 3, trip: trips[0] }
}

export function informed(d: PirateDirector, action: number, source: PirateSource, trip: PirateTrip) {
  const base = d.bases[source]
  if (base.cleared || base.ships === 0) return false
  if (action === 1) return relayPossible(base, trip)
  if (action >= 4 && action <= 7) return !!confirmed(base, trip)
  if (action === 3 || action >= 8) return !!base.position && !d.bases[1].cleared
  return true
}
