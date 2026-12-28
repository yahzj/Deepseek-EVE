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
    progressMs: number
    remainder?: number
    paused: boolean
  }
}
export interface StationTrainingHost {
  residents(): readonly number[]
  /** 实际岗位互斥由宿主提供；不能从工作或其他课程中强抽人口。 */
  available(personIndex: number): boolean
  ready(): boolean
  serviceCell?(): number | undefined
  online?(cellIndex: number): boolean
  factor?(cellIndex: number, work: StationWork): number
  reserved?(): number
  targets?(): StationStaffing | undefined
}
export type StationTrainingAction = { kind: 'enqueue'; course: StationQualification; count?: number }
  | { kind: 'retrain'; personIndex: number; course: StationQualification | null }
  | { kind: 'remove'; index: number; count?: number } | { kind: 'pause' | 'resume' | 'cancel' }
export type StationTrainingReason = 'invalid-action' | 'queue-full' | 'no-course' | 'invalid-index' | 'busy' | 'person' | 'facilities'

export function createStationTraining(size = POPULATION_SOURCE_COUNT): StationTraining {
  return { version: 1, qualifications: Array.from({ length: stationSourceSize(size) }, () => null), queue: [] }
}

function candidates(state: StationTraining, host: StationTrainingHost) {
  return [...host.residents()].filter(index => Number.isInteger(index) && index >= 0 && index < state.qualifications.length
    && state.qualifications[index] === null && state.active?.personIndex !== index && host.available(index)).sort((a, b) => a - b)
}
function canTeach(host: StationTrainingHost, cellIndex: number | undefined) {
  return host.ready() && (cellIndex === undefined ? !host.serviceCell : host.online?.(cellIndex) !== false)
}
function canAdvance(state: StationTraining, host: StationTrainingHost) {
  const active = state.active
  return !!active && !active.paused && canTeach(host, active.cellIndex ?? host.serviceCell?.())
    && host.residents().includes(active.personIndex) && host.available(active.personIndex)
}
function factor(host: StationTrainingHost, cell: number | undefined, retraining: boolean) {
  return cell === undefined ? 1 : host.factor?.(cell, retraining ? 'retrain' : 'course') ?? 1
}
export function stationCourseLoad(state: StationTraining) {
  return state.qualifications.filter(Boolean).length + state.queue.length + (state.active && !state.active.from ? 1 : 0)
}
function openings(state: StationTraining, host: StationTrainingHost) {
  return Math.max(0, state.qualifications.length - stationCourseLoad(state) - (host.reserved?.() ?? 0))
}

export function reconcileStationTraining(state: StationTraining, host: StationTrainingHost): void {
  if (state.active && state.active.cellIndex === undefined) {
    const cell = host.serviceCell?.()
    if (cell !== undefined) state.active.cellIndex = cell
  }
  if (state.active || state.queue.length === 0) return
  const cellIndex = host.serviceCell?.()
  if (!canTeach(host, cellIndex)) return
  const personIndex = candidates(state, host)[0]
  if (personIndex === undefined) return
  state.active = { personIndex, course: state.queue.shift()!, progressMs: 0, paused: false, ...(cellIndex !== undefined ? { cellIndex } : {}) }
}

export function stationTrainingNextEventMs(state: StationTraining, host: StationTrainingHost): number {
  const active = state.active
  return active && canAdvance(state, host)
    ? workRemaining(active, STATION_COURSE_MS, factor(host, active.cellIndex ?? host.serviceCell?.(), !!active.from)) : Infinity
}

export function advanceStationTraining(state: StationTraining, host: StationTrainingHost, deltaMs: number, deferBoundary = false): void {
  if (!Number.isSafeInteger(deltaMs) || deltaMs < 0) throw new Error('Invalid training elapsed time')
  // 联动推进已在段首分配岗位，段末刚释放的人从下一段开始计时。
  if (!deferBoundary) reconcileStationTraining(state, host)
  let left = deltaMs
  while (left > 0 && canAdvance(state, host)) {
    const active = state.active!
    const ratio = factor(host, active.cellIndex, !!active.from)
    const step = Math.min(left, workRemaining(active, STATION_COURSE_MS, ratio))
    advanceWork(active, step, ratio)
    left -= step
    if (active.progressMs < STATION_COURSE_MS) break
    state.qualifications[active.personIndex] = active.course
    delete state.active
    if (left > 0 || !deferBoundary) reconcileStationTraining(state, host)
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
    if (state.active) return { ok: false, reason: 'busy' }
    const from = state.qualifications[personIndex]
    if (!Number.isInteger(personIndex) || !from || !host.residents().includes(personIndex) || !host.available(personIndex)) return { ok: false, reason: 'person' }
    if (course !== null && (!isCourse(course) || course === from)) return { ok: false, reason: 'invalid-action' }
    const cellIndex = host.serviceCell?.()
    if (!canTeach(host, cellIndex)) return { ok: false, reason: 'facilities' }
    state.active = { personIndex, from, course, progressMs: 0, paused: false, ...(cellIndex !== undefined ? { cellIndex } : {}) }
  } else if (action.kind === 'remove') {
    const count = action.count === undefined ? 1 : action.count
    if (!Number.isSafeInteger(action.index) || action.index < 0 || !Number.isSafeInteger(count) || count < 1
      || action.index + count > state.queue.length) return { ok: false, reason: 'invalid-index' }
    state.queue.splice(action.index, count)
  } else if (action.kind === 'pause' || action.kind === 'resume' || action.kind === 'cancel') {
    if (!state.active) return { ok: false, reason: 'no-course' }
    if (action.kind === 'cancel') delete state.active
    else state.active.paused = action.kind === 'pause'
  } else return { ok: false, reason: 'invalid-action' }
  reconcileStationTraining(state, host)
  return { ok: true }
}

export function stationTrainingView(state: StationTraining, host: StationTrainingHost) {
  const active = state.active, residents = host.residents(), cell = active?.cellIndex ?? host.serviceCell?.()
  const ready = canTeach(host, cell), slots = openings(state, host)
  const blocked = active && !active.paused ? !ready ? 'facilities'
    : !residents.includes(active.personIndex) || !host.available(active.personIndex) ? 'person' : undefined : undefined
  const free = residents.filter(index => active?.personIndex !== index && host.available(index))
  const qualified = free.filter(index => !!state.qualifications[index])
  const targets = host.targets?.()
  const courseFactor = factor(host, cell, false), retrainFactor = factor(host, cell, true)
  return { durationMs: STATION_COURSE_MS, seatCount: 1, seatUsed: active ? 1 : 0, residents: residents.length,
    engineers: residents.filter(index => state.qualifications[index] === 'engineer').length,
    researchers: residents.filter(index => state.qualifications[index] === 'researcher').length,
    ordinary: free.length - qualified.length, qualified, ready, slots, courseFactor, retrainFactor,
    targets: targets && { ...targets }, canEnqueue: slots > 0,
    active: active ? { ...active, blocked, remainingMs: workRemaining(active, STATION_COURSE_MS, active.from ? retrainFactor : courseFactor) } : undefined,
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
  if (raw.active !== undefined) {
    if (!raw.active || typeof raw.active !== 'object' || Array.isArray(raw.active)) return invalid()
    const a = raw.active as NonNullable<StationTraining['active']>
    if (!Number.isInteger(a.personIndex) || !settled.has(a.personIndex)
      || (a.from === undefined ? qualifications[a.personIndex] !== null || !isCourse(a.course)
        : !isCourse(a.from) || qualifications[a.personIndex] !== a.from || a.course === a.from || a.course !== null && !isCourse(a.course))
      || a.cellIndex !== undefined && (!Number.isInteger(a.cellIndex) || a.cellIndex < 0 || a.cellIndex >= STATION_MAX_CELLS)
      || !Number.isSafeInteger(a.progressMs) || a.progressMs < 0 || a.progressMs >= STATION_COURSE_MS
      || !validRemainder(a.remainder) || typeof a.paused !== 'boolean') return invalid()
    state.active = { personIndex: a.personIndex, course: a.course, progressMs: a.progressMs, paused: a.paused,
      ...(a.from ? { from: a.from } : {}), ...(a.cellIndex !== undefined ? { cellIndex: a.cellIndex } : {}),
      ...(a.remainder !== undefined ? { remainder: a.remainder } : {}) }
  }
  if (stationCourseLoad(state) > length) return invalid()
  while (qualifications.length < target) qualifications.push(null)
  return state
}
