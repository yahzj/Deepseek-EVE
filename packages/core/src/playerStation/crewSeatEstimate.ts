import { workRemaining } from './adjacency'
import { CREW_QUALIFICATION_MS, type StationCrewHost, type stationCrewView } from './crew'
import { CREW_TURN_GROWTH, crewTrainingMs } from './crewCareer'
import { simulationRemaining } from './crewTraining'

type View = ReturnType<typeof stationCrewView>
type Team = View['teams'][number]

function occupiedMs(team: Team, host: StationCrewHost, cell: number, examWaiting = false) {
  if (team.activity === 'qualifying') return workRemaining({
    progressMs: team.qualificationMs, remainder: team.qualificationRemainder,
  }, CREW_QUALIFICATION_MS, host.factor?.(cell, 'qualification'))
  const target = team.career.target ?? team.potential
  const boundary = team.growth + CREW_TURN_GROWTH - team.growth % CREW_TURN_GROWTH
  const end = team.career.rotate || examWaiting ? Math.min(target, boundary) : target
  return Math.max(0, simulationRemaining(team, crewTrainingMs(team.growth, end), host.tutored?.(team.id)))
}

/** 只推算现有候补首次入席。轮训让席后排回队尾，无需逐格推进或改动队伍。 */
export function crewSeatEstimates(view: View, host: StationCrewHost) {
  const estimates = new Map<string, number>()
  const queue = view.teams.filter(t => t.queuePosition).sort((a, b) => a.queuePosition - b.queuePosition)
  if (!queue.length || !host.ready()) return estimates
  const waiting = queue.filter(team => !team.blocked || team.blocked === 'seat')
  const exams = waiting.filter(team => team.activity === 'qualifying')
  const seats = view.seats.flatMap(seat => {
    const current = view.teams.find(team => team.id === seat.teamId)
    if (seat.academy || !seat.online || current?.blocked) return []
    const free = current ? occupiedMs(current, host, seat.cellIndex, exams.length > 0) : 0
    const resume = exams.length && current && !current.career.rotate && current.activity === 'training'
      ? occupiedMs(current, host, seat.cellIndex) - free : 0
    return [{ cell: seat.cellIndex, free, resume }]
  })
  if (!seats.length) return estimates
  const earliest = () => seats.reduce((a, b) => a.free <= b.free ? a : b)
  const interrupted: number[] = []
  for (const team of exams) {
    const next = seats.reduce((a, b) => a.free === b.free && a.resume && !b.resume ? b : a.free <= b.free ? a : b)
    if (next.resume) interrupted.push(next.resume)
    next.resume = 0
    estimates.set(team.id, next.free)
    next.free += occupiedMs(team, host, next.cell)
  }
  for (const seat of seats) seat.free += seat.resume
  for (const team of waiting) {
    if (team.activity === 'qualifying') continue
    if (team.career.yieldedAtMs === undefined) {
      while (interrupted.length) earliest().free += interrupted.shift()!
    }
    const next = earliest()
    estimates.set(team.id, next.free)
    next.free += occupiedMs(team, host, next.cell)
  }
  return estimates
}
