import type { PirateDirector, PirateEvent, PirateLoot, PirateOutcome, PirateScene } from './pirateDirector'
import { dock, PIRATE_WAVES, reserve, resolveCargo } from './pirateDirectorFleet'
import {
  candidates, deliver, expire, informed, INTEL_MS, JOINT_MS, ORIGINS, remember, RETURN_MS, RISK_MS, SCOUT_MS, targetPresent,
} from './pirateDirectorIntel'

export function approachMs(action: number) {
  return action < 4 ? 20_000 : action < 8 ? 25_000 : action < 12 ? 30_000 : 40_000
}
export const WAVE_MS = 1_000

function repeatAt(d: PirateDirector) {
  return d.lastAction < 4 ? d.scoutAt + SCOUT_MS : d.riskAt + RISK_MS
}

/** 绝对游戏毫秒。接战阶段的下一时刻由宿主持有。 */
export function nextPirateAt(d: PirateDirector, now: number) {
  if (d.active) return d.active.phase === 'battle' ? Infinity : Math.max(now, d.active.dueAt)
  const timers: number[] = []
  if (d.bases.some(b => !b.cleared && b.ships)) {
    timers.push(d.scoutAt, d.riskAt, d.jointAt)
    if (d.repeats === 2) timers.push(repeatAt(d))
  }
  for (const b of d.bases) {
    for (const report of [b.relay, b.sightings[0], b.defenses[0]]) {
      if (report) timers.push(report.at + INTEL_MS)
    }
  }
  return Math.min(...timers.filter(at => at > now))
}

function depart(d: PirateDirector, now: number, scene: PirateScene) {
  const warning = !d.sequence
  for (const target of candidates(d, now, scene)) {
    const { action, trip, second, cutId } = target
    if (action === d.lastAction && d.repeats === 2 && now < repeatAt(d)) continue
    for (const source of ORIGINS[action]) {
      if (!informed(d, action, source, trip)) continue
      const fleet = reserve(d.bases, action, source, warning)
      if (!fleet) continue
      d.active = {
        id: ++d.sequence, source, action, wave: 0, startedAt: now, trip: { ...trip }, ...fleet,
        phase: warning ? 'warning' : 'approach', dueAt: now + (warning ? RETURN_MS : approachMs(action)),
        ...(warning && { report: true, reportWave: 0 }), ...(second && { second: { ...second } }), ...(cutId && { cutId }),
      }
      if (cutId) {
        d.lastCut = cutId
        d.pendingCut = 0
      } else remember(d, trip)
      if (second) remember(d, second)
      d.repeats = d.sequence > 2 && action === d.lastAction && d.repeats === 1 ? 2 : 1
      d.lastAction = action
      if (action < 4) d.scoutAt = now + SCOUT_MS
      if (action >= 4) {
        d.riskAt = now + RISK_MS
        d.lastRisk = action
      }
      if (action >= 12) {
        d.jointAt = now + JOINT_MS
        d.lastJoint = action
      }
      return
    }
  }
}

function recall(e: PirateEvent, now: number) {
  e.phase = 'return'
  e.dueAt = now + RETURN_MS
}

/** 仅返回到时应战的一波。已交战时换线、撤离或清源仍须先结清该波。 */
export function updatePirates(d: PirateDirector, now: number, scene: PirateScene): PirateEvent | undefined {
  const e = d.active
  if (scene.cutId && scene.cutId > d.lastCut && scene.cutId > d.pendingCut) d.pendingCut = scene.cutId
  for (const b of d.bases) expire(b, now)
  if (!e) {
    if (!scene.paused && !d.bases.every(b => b.cleared || !b.ships)) depart(d, now, scene)
    return
  }
  if (e.phase === 'battle') return e
  if (e.phase === 'approach') {
    if (!targetPresent(d, scene, e)) {
      if (e.action === 13 && e.wave === 0 && targetPresent(d, scene, e, 1)) {
        e.skippedMine = true
        e.wave = 1
        e.dueAt = Math.max(e.dueAt, now) + WAVE_MS
      } else recall(e, now)
    } else {
      if (e.action < 4 && scene.trips.some(t => t.id === e.trip.id && t.loaded)) e.trip.loaded = true
      if (now >= e.dueAt) {
        e.phase = 'battle'
        return e
      }
    }
    return
  }
  if (now < e.dueAt) return
  deliver(d.bases, e)
  dock(d.bases, e)
  delete d.active
  for (const b of d.bases) expire(b, now)
  d.scoutAt = Math.max(now + 1, d.scoutAt)
  d.riskAt = Math.max(now + 1, d.riskAt)
}

export function settlePirateWave(d: PirateDirector, now: number, result: PirateOutcome): PirateLoot {
  const e = d.active
  if (!e || e.phase !== 'battle' || e.id !== result.id || e.wave !== result.wave || now < e.dueAt) return {}
  const waves = PIRATE_WAVES[e.action]
  const size = waves[e.wave]
  if (!Number.isSafeInteger(result.destroyed) || result.destroyed < 0 || result.destroyed > size) throw new Error('Invalid pirate casualties')
  const loot = resolveCargo(d.bases, e, result)
  const withdrawn = e.forces.some(f => d.bases[f.source].cleared) || ((e.action === 3 || e.action >= 8) && d.bases[1].cleared)
  const escaped = !result.intercepted && result.destroyed < size && (result.reported ?? !result.won)
  if (escaped && !withdrawn && !e.report) {
    e.report = true
    e.reportWave = e.wave
  }
  if (e.wave + 1 < waves.length && !withdrawn && !(e.action === 15 && result.leaderDefeated)) {
    e.wave++
    e.phase = 'approach'
    e.dueAt = now + WAVE_MS
  } else recall(e, now)
  return loot
}

export function clearPirateSource(d: PirateDirector, source: number): PirateLoot {
  const b = d.bases[source]
  if (!b || b.cleared || !Number.isInteger(source)) return {}
  const loot = b.stock
  for (const [id, count] of Object.entries(loot)) b.captured[id] = (b.captured[id] ?? 0) + count
  b.stock = {}
  b.cleared = true
  b.destroyed += b.ships
  b.ships = 0
  b.sightings = []
  b.defenses = []
  delete b.position
  delete b.relay
  const e = d.active
  if (e && (e.forces.some(f => f.source === source) || source === 1 && (e.action === 3 || e.action >= 8))) {
    delete e.report
    delete e.reportWave
    if (e.phase === 'approach') recall(e, e.dueAt)
    if (e.phase !== 'battle' && d.bases.every(base => base.cleared)) {
      dock(d.bases, e)
      delete d.active
    }
  }
  return loot
}
