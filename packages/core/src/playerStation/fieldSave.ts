import type { PlayerStationGame } from './gameTypes'
import type { StationField } from './fieldService'
import { installedSeats } from './buildingPlan'
import { calibrationFee, contractSchedule, shipped } from './contractModel'
import { stationSlots } from './development'
import { ATLAS_COUNT, ATLAS_MS, atlasPage, validAtlasHours } from './fieldAtlas'
import { rotationRemaining } from './sciencePlan'
import { isReview } from './scienceCatalog'
import { industryRecord } from './industryLines'
import { researchCompleted, researchParallelLines } from './research'
import { integer } from './securityModel'
import { damageHeld } from './siegeDamageModel'
import { missingPeople } from './siegeRescueModel'

function invalid(): never { throw new Error('Invalid station field service') }
function fields(value: unknown, allowed: string) {
  if (!industryRecord(value) || Object.keys(value).some(k => !allowed.split(' ').includes(k))) invalid()
}
function array(value: unknown) {
  if (!Array.isArray(value) || value.length > 4 || Object.keys(value).length !== value.length) invalid()
}

export function fieldCapacity(g: PlayerStationGame, lab: number) {
  return !g.development.expanded ? 0 : g.development.outer && stationSlots(g.development, lab) >= 2 ? 4 : 2
}

export function validateFieldLinks(g: PlayerStationGame, f = g.field, recovery = g.recoveryVersion===1) {
  const a = f?.atlas
  let progress = 0
  for (const id of ['atlas-a', 'atlas-b'] as const) {
    const job = atlasPage(g, id)!
    const assigned = g.research.assignment && g.research.projectId === id || researchParallelLines(g.research).some(line => line.projectId === id)
    if (job.completed || (assigned || job.progressMs || job.remainder)
      && (!a || a.done === ATLAS_COUNT || a.last && a.last !== id)) invalid()
    progress += job.progressMs
  }
  if (a) {
    fields(a, 'period observedAt done paused last waiting idle rotation')
    if((a.waiting || a.idle) && a.last==='atlas-b')invalid()
    if(a.idle!==undefined && (!recovery || a.idle!==true || a.waiting || !g.research.assignment
      || g.research.projectId!=='atlas-a' || g.research.queue.length))invalid()
    if(a.rotation!==undefined){
      const r=a.rotation
      fields(r,'hours workedMs')
      if(!recovery || !(a.waiting||a.idle) || !validAtlasHours(r.hours) || !r.hours || !integer(r.workedMs,g.station.clockMs-a.observedAt)
        || rotationRemaining(r)<0)invalid()
    }
    if (!g.association?.contacted || !researchCompleted(g.research, 'station-atlas')
      || !integer(a.period) || !a.period || !integer(a.observedAt, g.station.clockMs)
      || !integer(a.done, ATLAS_COUNT) || typeof a.paused !== 'boolean' || a.paused && a.done === ATLAS_COUNT
      || a.waiting !== undefined && (a.waiting !== true || a.done===ATLAS_COUNT || !recovery && (a.done || progress)
        || g.research.assignment && isReview(g.research.projectId) || researchParallelLines(g.research).some(line => isReview(line.projectId)))
      || (a.done === ATLAS_COUNT - 1 ? a.last !== 'atlas-a' && a.last !== 'atlas-b' : a.last !== undefined)
      || (a.period - 1) * ATLAS_COUNT * ATLAS_MS > 4 * a.observedAt
      || a.done * ATLAS_MS + progress > 4 * (g.station.clockMs - a.observedAt - (a.rotation?.workedMs??0))) invalid()
  }
  if (g.crew.teams.some(t => t.tutorRemainder) && (!f || !researchCompleted(g.research, 'station-tutor'))) invalid()
  const c = g.contract
  if (c && g.association?.route) {
    if (!f && c.batches.some(b => b.reports || b.calibration)) invalid()
    const { paid } = contractSchedule(c, g.association.route)
    const fees = c.batches.slice(0, paid).reduce((n, b) => n + (b.reports ?? 0) * calibrationFee(c.type), 0)
    if (f && (f.fees < fees || !c.base && f.fees !== fees)) invalid()
  } else if (f?.fees) invalid()
}

export function cleanField(raw: unknown, g: PlayerStationGame, recovery = g.recoveryVersion===1): StationField {
  fields(raw, 'version normal large training trainingFirst posts fees savedMs atlas')
  const f = raw as StationField
  array(f.training)
  array(f.posts)
  if (!g.active || !g.station.built || !g.development.expanded || f.version !== 1
    || typeof f.normal !== 'boolean' || typeof f.large !== 'boolean' || typeof f.trainingFirst !== 'boolean'
    || !integer(f.fees) || f.fees % calibrationFee('normal') || !integer(f.savedMs, g.crew.clockMs)
    || (f.normal || f.large || f.fees) && !g.association?.partner
    || (f.normal || f.fees) && !researchCompleted(g.research, 'station-calibrate')
    || f.large && !researchCompleted(g.research, 'station-link')
    || (f.trainingFirst || f.training.length || f.savedMs) && !researchCompleted(g.research, 'station-tutor')
    || f.atlas !== undefined && !industryRecord(f.atlas)) invalid()
  validateFieldLinks(g, f, recovery)
  const seats = installedSeats(g.station, g.development, g.academy)
  const unique = new Set<string>(), people = new Set(missingPeople(g))
  for (const seat of f.training) {
    fields(seat, 'cellIndex slot')
    const key = seat.cellIndex + '/' + seat.slot
    if (unique.has(key) || !seats.some(s => s.cellIndex === seat.cellIndex && s.slot === seat.slot)) invalid()
    unique.add(key)
  }
  const usable = (i: number, slot: number) => g.station.cells.some(c => c.cellIndex === i && c.enabled)
    && !g.station.projects.some(p => p.cellIndex === i) && !damageHeld(g, i, slot)
  const c = g.contract, plan = c && g.association?.route && contractSchedule(c, g.association.route)
  for (const p of f.posts) {
    fields(p, p.kind === 'tutor' ? 'personIndex lab kind teamId' : 'personIndex lab kind batch unit')
    if (!integer(p.lab) || !usable(p.lab, 0) || !g.station.cells.some(s => s.cellIndex === p.lab && s.kind === 'research')
      || f.posts.length > fieldCapacity(g, p.lab) || p.lab !== f.posts[0].lab || !integer(p.personIndex)
      || people.has(p.personIndex) || g.population.people[p.personIndex]?.status !== 'resident'
      || g.training.qualifications[p.personIndex] !== 'researcher' || p.personIndex === g.research.assignment?.personIndex
      || researchParallelLines(g.research).some(line => p.personIndex === line.personIndex)) invalid()
    people.add(p.personIndex)
    if (p.kind === 'tutor') {
      const team = g.crew.teams.find(t => t.id === p.teamId)
      const seat = team?.seat
      if (team?.activity !== 'training' || team.paused || !seat || !usable(seat.cellIndex, seat.slot)
        || !unique.has(seat.cellIndex + '/' + seat.slot) || unique.has(p.teamId)) invalid()
      unique.add(p.teamId)
    } else if (p.kind === 'contract') {
      const key = 'c' + p.batch + '/' + p.unit
      if (!c || !f[c.type] || !plan || c.paused || g.frontier.disruption?.service === 'industry'
        || !integer(p.batch, plan.received - 1) || shipped(c, plan, p.batch)
        || !integer(p.unit, plan.units - (c.batches[p.batch].reports ?? 0) - 1) || unique.has(key)
        || !g.station.cells.some(s => s.kind === 'manufacturing' && usable(s.cellIndex, 0))) invalid()
      unique.add(key)
    } else invalid()
  }
  return structuredClone(f)
}
