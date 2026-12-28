import type { CrewSeat, CrewTeam, StationCrew, StationCrewHost } from './crew'
import { compareTraining, recordQualificationYield } from './crewCareer'
import { CREW_COURSES, type CrewCourse } from './crewContent'
import { STATION_MAX_CELLS } from './stationLimits'

function awaitingExam(team: CrewTeam, host: StationCrewHost) {
  return !team.selection && team.activity === 'qualifying' && (!host.seats || !team.paused && !!team.shipId)
}

function seatKey(seat: Pick<CrewSeat, 'cellIndex' | 'slot'>) { return seat.cellIndex * 2 + seat.slot }
export function validSeat(cell: unknown, slot: unknown) {
  return typeof cell === 'number' && Number.isSafeInteger(cell) && cell >= 0 && cell < STATION_MAX_CELLS && (slot === 0 || slot === 1)
}
export function stationCrewSeats(state: StationCrew, host: StationCrewHost): (CrewSeat & { team?: CrewTeam })[] {
  const seats = host.seats?.() ?? [{ cellIndex: 0, slot: 0, online: host.trainingReady() }]
  const seen = new Set<number>()
  const assigned = new Map(state.teams.flatMap(team => team.seat ? [[seatKey(team.seat), team] as const] : []))
  const unassigned = state.teams.filter(team => !team.seat && team.activity === 'training')
    .concat(state.teams.filter(team => !team.seat && awaitingExam(team, host)))
  let next = 0
  return seats.filter(seat => {
    if (!validSeat(seat.cellIndex, seat.slot) || seen.has(seatKey(seat)) || seen.size >= 4) return false
    seen.add(seatKey(seat))
    return true
  }).map(seat => ({ ...seat, team: seat.academy ? undefined : assigned.get(seatKey(seat)) ?? unassigned[next++] }))
}
export function courseUnlocked(host: StationCrewHost, course: CrewCourse) {
  return !CREW_COURSES[course].professional || (host.professional?.() ?? true)
}
export function trainingBlock(team: CrewTeam, host: StationCrewHost, queued: boolean): string | undefined {
  if (team.paused) return 'paused'
  if (!team.shipId) return 'ship'
  if (!host.ready()) return 'facilities'
  if (!host.teamAvailable(team.id)) return 'busy'
  if (team.members.some(index => !host.residents().includes(index))) return 'person'
  if (team.activity === 'qualifying') return undefined
  const ship = host.ship(team.shipId)
  if (!ship || !ship.home || ship.tier > team.tier || queued && !ship.available) return 'ship'
  if (ship.flagship) return 'flagship'
  if (!courseUnlocked(host, team.course)) return 'professional'
  if (!ship.trainingTags.includes(team.course)) return 'course'
  return undefined
}
export function queued(team: CrewTeam) {
  return team.planned && !team.paused && team.activity === 'idle' && team.growth < team.potential && !team.archived
}
export function reconcileStationCrew(state: StationCrew, host: StationCrewHost): void {
  const seats = stationCrewSeats(state, host)
  for (const { team, cellIndex, slot, online, academy } of seats) {
    if (team) {
      if (host.seats && !team.seat) team.seat = { cellIndex, slot }
      continue
    }
    if (academy || !online || !host.ready()) continue
    for (const candidate of state.teams.filter(queued).sort(compareTraining)) {
      if (!queued(candidate) || trainingBlock(candidate, host, true) || !host.claimShip(candidate.shipId!)) continue
      candidate.activity = 'training'
      if (candidate.career) delete candidate.career.yieldedAtMs
      if (host.seats) candidate.seat = { cellIndex, slot }
      break
    }
  }
}

function release(team: CrewTeam, host: StationCrewHost) {
  host.releaseShip(team.shipId!)
  team.activity = 'idle'
  delete team.seat
}

export function finishTrainingTurn(state: StationCrew, host: StationCrewHost, boundaries: CrewTeam[]) {
  const continuing: CrewTeam[] = []
  for (const team of boundaries) {
    if (team.planned && !team.career?.rotate) continuing.push(team)
    else {
      if (team.career?.rotate) team.career.lastTurnMs = state.clockMs
      release(team, host)
    }
  }
  if (!continuing.length) return
  const seats = stationCrewSeats(state, host)
  let needed = state.teams.filter(t => !t.seat && awaitingExam(t, host) && !seats.some(s => s.team === t)
    && !trainingBlock(t, host, true)).length
  for (const team of continuing) {
    if (!needed) break
    recordQualificationYield(team, state.clockMs)
    release(team, host)
    needed--
  }
}
