import { advanceWork, validRemainder, workRemaining } from './adjacency'
import type { StationWork } from './adjacency'
import { POPULATION_SOURCE_COUNT, restoredSourceSize, stationSourceSize } from './residentCapacity'
import { STATION_MAX_CELLS } from './stationLimits'
import type { StationStaffing } from './residentJobs'

export type StationQualification = 'engineer' | 'researcher'
export const STATION_COURSE_MS = 30 * 60_000
const isCourse = (value: unknown): value is StationQualification => value === 'engineer' || value === 'researcher'

export interface StationTraining {
  version: 1
  /** 与来源人口身份下标对应，仅保存资格，不复制居民数量。 */
  qualifications: (StationQualification | null)[]
  queue: StationQualification[]
  active?: {
    personIndex: number
    course: StationQualification | null
    from?: StationQualification
    cellIndex?: number
    slot?: number
    progressMs: number
    remainder?: number
    paused: boolean
  }
  /** 第二条及之后的服务中心课程线。首条继续使用 active 以兼容旧档。 */
  additional?: NonNullable<StationTraining['active']>[]
}
export interface StationTrainingHost {
  residents(): readonly number[]
  /** 实际岗位互斥由宿主提供；不能从工作或其他课程中强抽人口。 */
  available(personIndex: number): boolean
  ready(): boolean
  serviceCell?(): number | undefined
  /** 在线服务中心及其工位数。旧宿主只提供 serviceCell 时按一条线处理。 */
  serviceCells?(): readonly { cellIndex: number; slots: number }[]
  online?(cellIndex: number): boolean
  factor?(cellIndex: number, work: StationWork): number
  reserved?(): number
  targets?(): StationStaffing | undefined
}
export type StationTrainingAction = { kind: 'enqueue'; course: StationQualification; count?: number }
  | { kind: 'retrain'; personIndex: number; course: StationQualification | null }
  | { kind: 'remove'; index: number; count?: number } | { kind: 'pause' | 'resume' | 'cancel'; lineIndex?: number }
export type StationTrainingReason = 'invalid-action' | 'queue-full' | 'no-course' | 'invalid-index' | 'busy' | 'person' | 'facilities'

export function createStationTraining(size = POPULATION_SOURCE_COUNT): StationTraining {
  return { version: 1, qualifications: Array.from({ length: stationSourceSize(size) }, () => null), queue: [] }
}

export function stationTrainingJobs(state: StationTraining): NonNullable<StationTraining['active']>[] {
  return state.active ? [state.active, ...state.additional ?? []] : []
}

function storeJobs(state: StationTraining, jobs: NonNullable<StationTraining['active']>[]) {
  if (jobs.length) state.active = jobs[0]
  else delete state.active
  if (jobs.length > 1) state.additional = jobs.slice(1)
  else delete state.additional
}

function serviceSeats(host: StationTrainingHost) {
  const cells = host.serviceCells?.() ?? (host.serviceCell?.() === undefined ? [] : [{ cellIndex: host.serviceCell()!, slots: 1 }])
  return cells.flatMap(cell => Array.from({ length: Math.max(0, Math.floor(cell.slots)) }, (_, slot) => ({ cellIndex: cell.cellIndex, slot })))
}

function seatOf(job: NonNullable<StationTraining['active']>) {
  return { cellIndex: job.cellIndex ?? -1, slot: job.slot ?? 0 }
}

function freeServiceSeat(state: StationTraining, host: StationTrainingHost) {
  const occupied = new Set(stationTrainingJobs(state).map(job => {
    const seat = seatOf(job)
    return `${seat.cellIndex}.${seat.slot}`
  }))
  return serviceSeats(host).find(seat => !occupied.has(`${seat.cellIndex}.${seat.slot}`))
    ?? (!host.serviceCells && !host.serviceCell && !occupied.has('-1.0') ? { cellIndex: -1, slot: 0 } : undefined)
}

function candidates(state: StationTraining, host: StationTrainingHost) {
  const busy = new Set(stationTrainingJobs(state).map(job => job.personIndex))
  return [...host.residents()].filter(index => Number.isInteger(index) && index >= 0 && index < state.qualifications.length
    && state.qualifications[index] === null && !busy.has(index) && host.available(index)).sort((a, b) => a - b)
}
function canTeach(host: StationTrainingHost, cellIndex: number | undefined) {
  return host.ready() && (cellIndex === undefined && (!host.serviceCells && !host.serviceCell || serviceSeats(host).length > 0)
    || cellIndex === -1 && !host.serviceCells && !host.serviceCell
    || cellIndex !== undefined && cellIndex >= 0 && (host.online?.(cellIndex) !== false))
}
function canAdvance(state: StationTraining, host: StationTrainingHost) {
  return stationTrainingJobs(state).filter(job => !job.paused && canTeach(host, job.cellIndex))
    .filter(job => host.residents().includes(job.personIndex) && host.available(job.personIndex))
}
function factor(host: StationTrainingHost, cell: number | undefined, retraining: boolean) {
  return cell === undefined ? 1 : host.factor?.(cell, retraining ? 'retrain' : 'course') ?? 1
}
export function stationCourseLoad(state: StationTraining) {
  return state.qualifications.filter(Boolean).length + state.queue.length + stationTrainingJobs(state).filter(job => !job.from).length
}
function openings(state: StationTraining, host: StationTrainingHost) {
  return Math.max(0, state.qualifications.length - stationCourseLoad(state) - (host.reserved?.() ?? 0))
}

export function reconcileStationTraining(state: StationTraining, host: StationTrainingHost): void {
  const jobs = stationTrainingJobs(state)
  for (const job of jobs) {
    if (job.cellIndex === undefined) {
      const seat = freeServiceSeat(state, host)
      if (seat && seat.cellIndex >= 0) Object.assign(job, seat)
    }
  }
  while (state.queue.length) {
    const seat = freeServiceSeat(state, host)
    if (!seat || !canTeach(host, seat.cellIndex)) break
    const personIndex = candidates(state, host)[0]
    if (personIndex === undefined) break
    jobs.push({ personIndex, course: state.queue.shift()!, progressMs: 0, paused: false,
      ...(seat.cellIndex >= 0 ? seat : {}) })
    storeJobs(state, jobs)
  }
}

export function stationTrainingNextEventMs(state: StationTraining, host: StationTrainingHost): number {
  return Math.min(Infinity, ...canAdvance(state, host).map(job =>
    workRemaining(job, STATION_COURSE_MS, factor(host, job.cellIndex, !!job.from))))
}

export function advanceStationTraining(state: StationTraining, host: StationTrainingHost, deltaMs: number, deferBoundary = false): void {
  if (!Number.isSafeInteger(deltaMs) || deltaMs < 0) throw new Error('Invalid training elapsed time')
  // 联动推进已在段首分配岗位，段末刚释放的人从下一段开始计时。
  if (!deferBoundary) reconcileStationTraining(state, host)
  let left = deltaMs
  while (left > 0) {
    const running = canAdvance(state, host)
    if (!running.length) break
    const step = Math.min(left, ...running.map(job => workRemaining(job, STATION_COURSE_MS, factor(host, job.cellIndex, !!job.from))))
    for (const job of running) advanceWork(job, step, factor(host, job.cellIndex, !!job.from))
    left -= step
    const jobs = stationTrainingJobs(state)
    const finished = new Set(running.filter(job => job.progressMs >= STATION_COURSE_MS))
    for (const job of finished) state.qualifications[job.personIndex] = job.course
    if (finished.size) storeJobs(state, jobs.filter(job => !finished.has(job)))
    if (left > 0 || !deferBoundary) reconcileStationTraining(state, host)
    if (!finished.size) break
  }
}

export function stationTrainingCommand(state: StationTraining, host: StationTrainingHost, action: StationTrainingAction): { ok: true } | { ok: false; reason: StationTrainingReason } {
  if (action.kind === 'enqueue') {
    const count = action.count === undefined ? 1 : action.count
    if (!isCourse(action.course) || !Number.isSafeInteger(count) || count < 1) return { ok: false, reason: 'invalid-action' }
    if (count > openings(state, host)) return { ok: false, reason: 'queue-full' }
    for (let i = 0; i < count; i++) state.queue.push(action.course)
  } else if (action.kind === 'retrain') {
    const { personIndex, course } = action
    if (stationTrainingJobs(state).some(job => job.personIndex === personIndex)) return { ok: false, reason: 'busy' }
    const from = state.qualifications[personIndex]
    if (!Number.isInteger(personIndex) || !from || !host.residents().includes(personIndex) || !host.available(personIndex)) return { ok: false, reason: 'person' }
    if (course !== null && (!isCourse(course) || course === from)) return { ok: false, reason: 'invalid-action' }
    const seat = freeServiceSeat(state, host)
    if (!seat || !canTeach(host, seat.cellIndex)) return { ok: false, reason: 'facilities' }
    storeJobs(state, [...stationTrainingJobs(state), { personIndex, from, course, progressMs: 0, paused: false,
      ...(seat.cellIndex >= 0 ? seat : {}) }])
  } else if (action.kind === 'remove') {
    const count = action.count === undefined ? 1 : action.count
    if (!Number.isSafeInteger(action.index) || action.index < 0 || !Number.isSafeInteger(count) || count < 1
      || action.index + count > state.queue.length) return { ok: false, reason: 'invalid-index' }
    state.queue.splice(action.index, count)
  } else if (action.kind === 'pause' || action.kind === 'resume' || action.kind === 'cancel') {
    const lineIndex = action.lineIndex === undefined ? 0 : action.lineIndex
    const jobs = stationTrainingJobs(state)
    if (!Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= jobs.length) return { ok: false, reason: 'no-course' }
    if (action.kind === 'cancel') storeJobs(state, jobs.filter((_, index) => index !== lineIndex))
    else jobs[lineIndex].paused = action.kind === 'pause'
  } else return { ok: false, reason: 'invalid-action' }
  reconcileStationTraining(state, host)
  return { ok: true }
}

export function stationTrainingView(state: StationTraining, host: StationTrainingHost) {
  const active = state.active, jobs = stationTrainingJobs(state), residents = host.residents(), cell = active?.cellIndex ?? host.serviceCell?.()
  const ready = canTeach(host, cell), slots = openings(state, host)
  const blocked = active && !active.paused ? !ready ? 'facilities'
    : !residents.includes(active.personIndex) || !host.available(active.personIndex) ? 'person' : undefined : undefined
  const free = residents.filter(index => !jobs.some(job => job.personIndex === index) && host.available(index))
  const qualified = free.filter(index => !!state.qualifications[index])
  const targets = host.targets?.()
  const courseFactor = factor(host, cell, false), retrainFactor = factor(host, cell, true)
  return { durationMs: STATION_COURSE_MS, seatCount: serviceSeats(host).length || (!host.serviceCells && !host.serviceCell ? 1 : 0), seatUsed: jobs.length, residents: residents.length,
    engineers: residents.filter(index => state.qualifications[index] === 'engineer').length,
    researchers: residents.filter(index => state.qualifications[index] === 'researcher').length,
    ordinary: free.length - qualified.length, qualified, ready, slots, courseFactor, retrainFactor,
    targets: targets && { ...targets }, canEnqueue: slots > 0,
    active: active ? { ...active, blocked, remainingMs: workRemaining(active, STATION_COURSE_MS, active.from ? retrainFactor : courseFactor) } : undefined,
    lines: jobs.map(job => ({ ...job, blocked: job.paused ? 'paused' : canAdvance(state, host).includes(job) ? undefined : 'facilities',
      remainingMs: workRemaining(job, STATION_COURSE_MS, job.from ? factor(host, job.cellIndex, true) : factor(host, job.cellIndex, false)) })),
    queue: [...state.queue], qualifications: [...state.qualifications],
    wait: !active && state.queue.length > 0 ? !ready ? 'facilities' : free.length === qualified.length ? 'person' : undefined : undefined }
}

/** 课程快照必须与人口身份成对验证，拒绝给未接收人口发资格或重复占席。 */
export function cleanStationTraining(value: unknown, residents: readonly number[], size?: number): StationTraining {
  const invalid = (): never => { throw new Error('Invalid station training snapshot') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  const raw = value as Record<string, unknown>
  if (raw.version !== 1 || !Array.isArray(raw.qualifications) || !Array.isArray(raw.queue)
    || raw.queue.length > raw.qualifications.length || !Array.from(raw.queue).every(isCourse)) return invalid()
  const length = raw.qualifications.length, target = restoredSourceSize(length, size)
  const settled = new Set(residents)
  if (residents.some(index => !Number.isInteger(index) || index < 0 || index >= length)) return invalid()
  const qualifications = Array.from(raw.qualifications, (entry, index) => {
    if (entry !== null && (!isCourse(entry) || !settled.has(index))) return invalid()
    return entry as StationQualification | null
  })
  const state: StationTraining = { version: 1, qualifications, queue: [...raw.queue] }
  if (raw.additional !== undefined && (!Array.isArray(raw.additional) || !raw.active || raw.additional.length > 15)) return invalid()
  const rawJobs = raw.active === undefined ? [] : [raw.active, ...(Array.isArray(raw.additional) ? raw.additional : [])]
  if (rawJobs.length) {
    if (rawJobs.some(a => !a || typeof a !== 'object' || Array.isArray(a))) return invalid()
    const usedPeople = new Set<number>(), usedSeats = new Set<string>()
    for (const rawJob of rawJobs) {
      const a = rawJob as NonNullable<StationTraining['active']> & { slot?: unknown }
      const slot = a.slot === undefined ? 0 : Number(a.slot)
      if (!Number.isInteger(slot) || slot < 0 || slot > 3) return invalid()
    if (!Number.isInteger(a.personIndex) || !settled.has(a.personIndex)
      || (a.from === undefined ? qualifications[a.personIndex] !== null || !isCourse(a.course)
        : !isCourse(a.from) || qualifications[a.personIndex] !== a.from || a.course === a.from || a.course !== null && !isCourse(a.course))
      || a.cellIndex !== undefined && (!Number.isInteger(a.cellIndex) || a.cellIndex < 0 || a.cellIndex >= STATION_MAX_CELLS)
      || !Number.isSafeInteger(a.progressMs) || a.progressMs < 0 || a.progressMs >= STATION_COURSE_MS
      || !validRemainder(a.remainder) || typeof a.paused !== 'boolean' || usedPeople.has(a.personIndex)
      || a.cellIndex !== undefined && usedSeats.has(`${a.cellIndex}.${slot}`)) return invalid()
    usedPeople.add(a.personIndex)
    if (a.cellIndex !== undefined) usedSeats.add(`${a.cellIndex}.${slot}`)
    const job = { personIndex: a.personIndex, course: a.course, progressMs: a.progressMs, paused: a.paused,
      ...(a.from ? { from: a.from } : {}), ...(a.cellIndex !== undefined ? { cellIndex: a.cellIndex } : {}),
      ...(a.slot !== undefined ? { slot } : {}), ...(a.remainder !== undefined ? { remainder: a.remainder } : {}) }
    if (!state.active) state.active = job
    else (state.additional ??= []).push(job)
    }
  }
  if (stationCourseLoad(state) > length) return invalid()
  while (qualifications.length < target) qualifications.push(null)
  return state
}
