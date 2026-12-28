import { STATION_COURSE_MS } from './training'
import type { StationQualification } from './training'
import { advanceWork, validRemainder, workRemaining } from './adjacency'
import type { StationWork } from './adjacency'
import { STATION_MAX_CELLS, STATION_MAX_PEOPLE } from './stationLimits'

export interface StationAcademySeat { cellIndex: number; seatIndex: number }
export interface StationAcademyJob {
  cellIndex: number
  seatIndex?: number
  personIndex: number
  course: StationQualification
  progressMs: number
  remainder?: number
  paused: boolean
}
export interface StationAcademy { version: 1; active?: StationAcademyJob; additional?: StationAcademyJob[] }
export interface StationAcademyHost {
  candidate(personIndex: number): boolean
  facility(cellIndex: number): boolean
  powered(cellIndex: number, slot?: number): boolean
  qualify(personIndex: number, course: StationQualification): void
  seats?(): readonly StationAcademySeat[]
  factor?(cellIndex: number, work: StationWork): number
}
export type StationAcademyAction = { kind: 'assign'; cellIndex: number; seatIndex?: number; personIndex: number; course: StationQualification }
  | { kind: 'pause' | 'resume' | 'release'; cellIndex?: number; seatIndex?: number }
export function createStationAcademy(): StationAcademy { return { version: 1 } }

export function academyJobs(state: StationAcademy): StationAcademyJob[] {
  return state.active ? [state.active, ...state.additional ?? []] : []
}
function storeJobs(state: StationAcademy, jobs: StationAcademyJob[]) {
  if (jobs.length) state.active = jobs[0]
  else delete state.active
  if (jobs.length > 1) state.additional = jobs.slice(1)
  else delete state.additional
}
const validIndex = (n: number, upper: number) => Number.isInteger(n) && n >= 0 && n < upper
const sameSeat = (job: StationAcademyJob, seat: StationAcademySeat) => job.cellIndex === seat.cellIndex && (job.seatIndex ?? 0) === seat.seatIndex
const rate = (job: StationAcademyJob, host: StationAcademyHost) => host.factor?.(job.cellIndex, 'academy') ?? 1

export function stationAcademyBlock(state: StationAcademy, host: StationAcademyHost, active = state.active): string | undefined {
  return !active ? 'unassigned' : active.paused ? 'paused' : !host.candidate(active.personIndex) ? 'person'
    : !host.facility(active.cellIndex) ? 'facility' : host.seats && !host.seats().some(seat => sameSeat(active, seat)) ? 'seat'
    : !host.powered(active.cellIndex, active.seatIndex ?? 0) ? 'power' : undefined
}
export function stationAcademyCommand(state: StationAcademy, host: StationAcademyHost, action: StationAcademyAction) {
  const jobs = academyJobs(state)
  if (action.kind === 'assign') {
    if ((!host.seats && jobs.length) || jobs.length >= 4) return { ok: false, reason: 'busy' }
    if (!validIndex(action.personIndex, STATION_MAX_PEOPLE) || !host.candidate(action.personIndex)
      || jobs.some(job => job.personIndex === action.personIndex)) return { ok: false, reason: 'person' }
    if (!validIndex(action.cellIndex, STATION_MAX_CELLS) || !host.facility(action.cellIndex)) return { ok: false, reason: 'facility' }
    if (action.course !== 'engineer' && action.course !== 'researcher') return { ok: false, reason: 'course' }
    const seats = host.seats?.() ?? [{ cellIndex: action.cellIndex, seatIndex: 0 }]
    const selected = seats.find(seat => seat.cellIndex === action.cellIndex && validIndex(seat.seatIndex, 2)
      && (action.seatIndex === undefined || seat.seatIndex === action.seatIndex) && !jobs.some(job => sameSeat(job, seat)))
    if (!selected) return { ok: false, reason: 'seat' }
    jobs.push({ cellIndex: action.cellIndex, personIndex: action.personIndex, course: action.course, progressMs: 0, paused: false,
      ...(host.seats || action.seatIndex !== undefined ? { seatIndex: selected.seatIndex } : {}) })
    storeJobs(state, jobs)
  } else {
    if (!['pause', 'resume', 'release'].includes(action.kind)) return { ok: false, reason: 'invalid-action' }
    const job = action.cellIndex === undefined && action.seatIndex === undefined ? state.active
      : jobs.find(entry => entry.cellIndex === action.cellIndex && (entry.seatIndex ?? 0) === (action.seatIndex ?? 0))
    if (!job) return { ok: false, reason: 'unassigned' }
    if (action.kind === 'release') storeJobs(state, jobs.filter(entry => entry !== job))
    else job.paused = action.kind === 'pause'
  }
  return { ok: true }
}
export function stationAcademyView(state: StationAcademy, host: StationAcademyHost) {
  const jobs = academyJobs(state)
  return { version: state.version, active: state.active && { ...state.active },
    jobs: jobs.map(job => ({ ...job, seatIndex: job.seatIndex ?? 0, blocked: stationAcademyBlock(state, host, job),
    remainingMs: workRemaining(job, STATION_COURSE_MS, rate(job, host)), factor: rate(job, host) })),
    availableSeats: (host.seats?.() ?? []).filter(seat => !jobs.some(job => sameSeat(job, seat))).map(seat => ({ ...seat })) }
}
export function stationAcademyNextEventMs(state: StationAcademy, host: StationAcademyHost) {
  return Math.min(Infinity, ...academyJobs(state).map(job => stationAcademyBlock(state, host, job) ? Infinity
    : workRemaining(job, STATION_COURSE_MS, rate(job, host))))
}
export function advanceStationAcademy(state: StationAcademy, host: StationAcademyHost, deltaMs: number) {
  if (!Number.isSafeInteger(deltaMs) || deltaMs < 0) throw new Error('Invalid academy elapsed time')
  let left = deltaMs
  while (left > 0 && state.active) {
    const jobs = academyJobs(state)
    const running = jobs.filter(job => !stationAcademyBlock(state, host, job)).map(job => ({ job, ratio: rate(job, host) }))
    if (!running.length) break
    const step = Math.min(left, ...running.map(({ job, ratio }) => workRemaining(job, STATION_COURSE_MS, ratio)))
    for (const { job, ratio } of running) advanceWork(job, step, ratio)
    for (const { job } of running) if (job.progressMs >= STATION_COURSE_MS) host.qualify(job.personIndex, job.course)
    storeJobs(state, jobs.filter(job => job.progressMs < STATION_COURSE_MS))
    left -= step
  }
}
export function cleanStationAcademy(value: unknown): StationAcademy {
  const invalid = (): never => { throw new Error('Invalid academy snapshot') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  const raw = value as StationAcademy
  if (raw.version !== 1 || raw.active === null || raw.additional !== undefined && (!raw.active || !Array.isArray(raw.additional)
    || !raw.additional.length || raw.additional.length >= 4)) return invalid()
  const jobs: StationAcademyJob[] = []
  if (raw.active !== undefined) for (const a of [raw.active, ...raw.additional ?? []]) {
    if (!a || typeof a !== 'object' || Array.isArray(a) || !validIndex(a.cellIndex, STATION_MAX_CELLS)
      || !validIndex(a.personIndex, STATION_MAX_PEOPLE) || a.seatIndex !== undefined && !validIndex(a.seatIndex, 2)
      || !['engineer', 'researcher'].includes(a.course) || typeof a.paused !== 'boolean'
      || !Number.isSafeInteger(a.progressMs) || a.progressMs < 0 || a.progressMs >= STATION_COURSE_MS || !validRemainder(a.remainder)
      || jobs.some(job => job.personIndex === a.personIndex || sameSeat(job, { cellIndex: a.cellIndex, seatIndex: a.seatIndex ?? 0 }))) return invalid()
    jobs.push({ cellIndex: a.cellIndex, personIndex: a.personIndex, course: a.course, progressMs: a.progressMs, paused: a.paused,
      ...(a.seatIndex !== undefined ? { seatIndex: a.seatIndex } : {}), ...(a.remainder !== undefined ? { remainder: a.remainder } : {}) })
  }
  const state = createStationAcademy()
  storeJobs(state, jobs)
  return state
}
