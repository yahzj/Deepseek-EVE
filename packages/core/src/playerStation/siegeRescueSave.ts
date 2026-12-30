import { dockWorkerSlot } from './dockModel'
import { researchCompleted, researchParallelLines } from './research'
import { stationTrainingJobs } from './training'
import { academyJobs } from './academy'
import type { PlayerStationGame } from './gameTypes'
import { integer, SECURITY_SLOTS } from './securityModel'
import { resultOf } from './securitySave'
import { newRescue, rescueGuildMs, rescueWindowMs, type RescueWorker, type StationRescue } from './siegeRescueModel'
import { STATION_MAX_CELLS } from './stationLimits'

function invalid(): never { throw new Error('Invalid station rescue snapshot') }
function fields(value: unknown, allowed: string) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => allowed.split(' ').includes(key))
}

export function cleanRescue(raw: unknown, g: PlayerStationGame): StationRescue {
  const post = g.siege?.assigned.rescue
  if (raw === undefined) return post ? invalid() : newRescue()
  if (!fields(raw, 'batch last')) return invalid()
  const state = structuredClone(raw) as StationRescue
  const { batch: b, last } = state, now = g.security.clockMs
  if (last !== undefined && (!fields(last, 'at kind count') || !integer(last.at, now) || !integer(last.count, 4)
    || !['chase', 'rescue', 'clear', 'guild'].includes(last.kind))) return invalid()
  if (b === undefined) return post ? invalid() : state
  if (!fields(b, 'source takenAt guards chased workers sheltered trip guild clear') || !g.active || !g.station.built
    || !g.siege.closed || !!post !== !!b.trip || !g.siege.incident || g.siege.incident.source !== b.source || g.siege.incident.at !== b.takenAt
    || !integer(b.source, g.security.sources.length - 1) || !integer(b.takenAt, now) || typeof b.chased !== 'boolean'
    || !integer(b.guards, 2) || b.guards && g.security.sources[b.source].cleared
    || !Array.isArray(b.workers) || b.workers.length < 1 || b.workers.length > Math.min(4, g.siege.incident.captives)
    || b.workers.length * 20 > g.population.people.filter(p => p.status === 'resident').length) return invalid()
  const busy = new Set([
    ...g.mining.runs.map(r => r.personIndex), ...g.crew.teams.flatMap(t => t.members),
    ...g.station.projects.map(p => p.engineerIndex), ...g.development.projects.flatMap(p => p.engineerIndices),
    ...g.manufacturing.runs.map(r => r.personIndex), ...g.refining.runs.map(r => r.personIndex),
    ...academyJobs(g.academy).map(job => job.personIndex), ...stationTrainingJobs(g.training).map(job => job.personIndex),
    g.research.assignment?.personIndex, ...researchParallelLines(g.research).map(line => line.personIndex),
  ])
  const people = new Set<number>(), posts = new Set<string>()
  const cells = new Map<number, { work: RescueWorker['work']; count: number }>()
  const maxDockSlot = researchCompleted(g.research, 'station-twin-yard') ? 3 : 1
  for (const w of b.workers) {
    if (!fields(w, 'id cell slot work keep after') || !integer(w.id, g.population.people.length - 1)
      || people.has(w.id) || busy.has(w.id) || g.population.people[w.id].status !== 'resident'
      || !integer(w.cell, STATION_MAX_CELLS - 1) || !integer(w.slot, w.work === 'dock' ? maxDockSlot : g.workshopVersion ? 11 : 2)
      || w.slot >= 3 && (w.keep !== undefined || w.after !== undefined)
      || !['dock', 'refining', 'manufacturing'].includes(w.work) || posts.has(w.cell + '/' + w.slot)
      || w.keep !== undefined && (w.work === 'dock' || w.keep !== true) || w.after !== undefined && (!w.keep || w.after !== true)
      || g.dock?.runs.some(run => run.people.includes(w.id) && (w.work !== 'dock' || run.cellIndex !== w.cell || dockWorkerSlot(run, run.people.indexOf(w.id)) !== w.slot))) return invalid()
    people.add(w.id)
    posts.add(w.cell + '/' + w.slot)
    const cell = cells.get(w.cell) ?? { work: w.work, count: 0 }
    if (cell.work !== w.work || ++cell.count > 2) return invalid()
    cells.set(w.cell, cell)
  }
  if (cells.size > 2 || b.guards && b.guards !== cells.size) return invalid()
  const placed = new Set<number>()
  function assign(ids: number[]) {
    if (!Array.isArray(ids) || ids.length > people.size) invalid()
    for (const i of ids) {
      if (!people.has(i) || placed.has(i)) invalid()
      placed.add(i)
    }
  }
  assign(b.sheltered)
  if (b.clear !== undefined) {
    const c = b.clear
    if (!fields(c, 'missionId people') || !integer(c.missionId) || b.guards || !g.security.sources[b.source].cleared
      || !SECURITY_SLOTS.some(slot => {
        const m = g.security[slot]
        return m?.id === c.missionId && m.kind === 'clear' && m.phase === 'returning' && m.completed
          && !m.drill && m.stage !== 'cutoff' && m.sourceId === g.security.sources[b.source].id
      })) return invalid()
    assign(c.people)
    if (!c.people.length) return invalid()
  }
  if (b.guild !== undefined) {
    const guild = b.guild
    if (!fields(guild, 'endAt people') || b.trip !== undefined || !integer(guild.endAt, now + rescueGuildMs())
      || guild.endAt <= now || guild.endAt < b.takenAt + rescueGuildMs()) return invalid()
    assign(guild.people)
    if (!guild.people.length || placed.size !== people.size) return invalid()
  }
  if (b.trip !== undefined) {
    const t = b.trip
    const unit = post && g.security[post]
    if (!unit || unit.kind !== 'escort' || unit.phase !== 'outbound'
      || t?.phase !== 'returning' && (unit.paused || g.siege.previous.rescue || unit.shipIds.some(id => id in g.siege.disabled)))
      return invalid()
    if (!fields(t, 'kind phase endAt legMs seats aboard result') || !['chase', 'rescue'].includes(t.kind)
      || !['outbound', 'fighting', 'returning'].includes(t.phase) || !integer(t.legMs, rescueGuildMs()) || !t.legMs
      || !integer(t.endAt) || t.endAt <= now || !integer(t.seats, 4) || !t.seats || t.kind === 'chase' && !b.chased
      || t.kind === 'chase' && t.phase === 'outbound' && t.endAt >= b.takenAt + rescueWindowMs()) return invalid()
    assign(t.aboard)
    if (t.aboard.length > t.seats || t.aboard.length && (t.phase !== 'returning' || b.guards)
      || t.phase !== 'returning' && t.seats > people.size - placed.size
      || t.kind === 'rescue' && b.guards && now < b.takenAt + rescueWindowMs()) return invalid()
    if (t.phase === 'fighting') {
      t.result = resultOf(t.result)
      const proof = t.result.siege
      if (t.endAt > now + t.result.durationMs || t.endAt - t.result.durationMs < b.takenAt + t.legMs
        || t.kind === 'chase' && t.endAt - t.result.durationMs >= b.takenAt + rescueWindowMs()
        || !proof || proof.fleet.length !== unit.shipIds.length || proof.fleet.some(s => !unit.shipIds.includes(s.shipId))
        || proof.targets.length || proof.endAt !== undefined && proof.endAt !== t.endAt
        || t.result.crewEvents?.some(e => unit.shipIds[unit.teamIds.indexOf(e.teamId)] !== e.shipId || !unit.shipIds.includes(e.targetShipId))
        || t.result.missing || (t.result.destroyed ?? 0) > 2 || Object.keys(t.result.reward).length) return invalid()
    } else if (t.result !== undefined || t.endAt > now + t.legMs
      || t.endAt < b.takenAt + t.legMs * (t.phase === 'outbound' ? 1 : 2)) return invalid()
  }
  return state
}
