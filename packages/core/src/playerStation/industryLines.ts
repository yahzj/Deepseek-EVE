import { advanceWork, validRemainder, workRemaining, type StationWork } from './adjacency'
import { STATION_MAX_CELLS, STATION_MAX_PEOPLE } from './stationLimits'
import type { PlayerStationBill } from './types'

export const INDUSTRY_BATCH_LIMIT = 1000
const SLOT_COUNT = 3
export interface StationIndustryHost {
  residents(): readonly number[]
  personAvailable(index: number): boolean
  automaticWorker?(index: number, substitute: boolean): boolean
  manualHandover?(cellIndex: number, slot: number): boolean
  facilityAvailable(cellIndex: number): boolean
  powered(cellIndex: number, slot?: number): boolean
  damageHeld?(cellIndex: number, slot: number): boolean
  slots?(cellIndex: number): number
  factor?(cellIndex: number, work: StationWork): number
  available(itemId: string): number
  settle(input: PlayerStationBill, output: PlayerStationBill): boolean
}

export interface IndustryPlan {
  shortage?: 'return' | 'handoff'
  batches?: number
  target?: number
  targetItemId?: string
  reserve?: Record<string, number>
}
export interface IndustryAddress { cellIndex: number; slot?: number }
export type IndustryControl = IndustryAddress & (
  | { kind: 'stop' | 'pause' | 'resume' }
  | { kind: 'shift'; mode: 'keep' | NonNullable<IndustryPlan['shortage']> }
  | { kind: 'takeover'; personIndex: number })
export type IndustryBlock = 'person' | 'facility' | 'no-run' | 'materials' | 'power' | 'paused' | 'completed' | 'committed'
export type IndustryReason = IndustryBlock | 'recipe' | 'busy' | 'batches' | 'invalid-action'
type Downtime = Partial<Record<Exclude<IndustryBlock, 'no-run' | 'completed'>, number>>
export interface IndustryRun extends IndustryAddress, IndustryPlan {
  personIndex?: number
  waitingFor?: number
  waitingBlock?: 'power' | 'committed'
  stalled?: { reason: keyof Downtime; ms: number }
  cycleMs: number
  progressMs: number
  remainder?: number
  batchesDone: number
  paused: boolean
  targetReached?: true
  downtime?: Downtime
}

export interface IndustryLine<R extends IndustryRun = IndustryRun> {
  run: R
  input: PlayerStationBill
  output: PlayerStationBill
  work: 'refine' | 'make' | 'equipment'
}
export function industrySlots(host: Pick<StationIndustryHost, 'slots'>, cell: number): number {
  const n = host.slots?.(cell) ?? 1
  return Number.isInteger(n) && n > 0 ? Math.min(n, SLOT_COUNT) : 0
}
export function industryFactor(host: Pick<StationIndustryHost, 'factor'>, cell: number, work: StationWork): number {
  return host.factor?.(cell, work) ?? 1
}
function integer(n: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max
}
export function industryRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
}
export function industryBill(value: unknown): value is Record<string, number> {
  return industryRecord(value) && Object.keys(value).length > 0
    && Object.entries(value).every(([id, n]) => id.trim().length > 0 && integer(n, 1))
}
export function validIndustryPlan(plan: IndustryPlan, input: PlayerStationBill, output: PlayerStationBill, allowContinuous: boolean) {
  if (plan.shortage !== undefined && plan.shortage !== 'return' && plan.shortage !== 'handoff') return false
  if (plan.reserve !== undefined && (!industryRecord(plan.reserve) ||
    !Object.entries(plan.reserve).every(([id, n]) => Object.hasOwn(input, id) && integer(n)))) return false
  if (plan.target !== undefined) {
    return integer(plan.target, 1) && plan.batches === undefined && typeof plan.targetItemId === 'string'
      && Object.hasOwn(output, plan.targetItemId)
  }
  return plan.targetItemId === undefined && (allowContinuous && plan.batches === undefined || integer(plan.batches, 1, INDUSTRY_BATCH_LIMIT))
}
export function industryPlan(plan: IndustryPlan, output: PlayerStationBill): IndustryPlan {
  return {
    ...(plan.shortage !== undefined ? { shortage: plan.shortage } : {}),
    ...(plan.batches !== undefined ? { batches: plan.batches } : {}),
    ...(plan.target !== undefined ? { target: plan.target } : {}),
    ...(plan.targetItemId !== undefined || plan.target !== undefined
      ? { targetItemId: plan.targetItemId === undefined ? Object.keys(output)[0] : plan.targetItemId } : {}),
    ...(plan.reserve !== undefined ? { reserve: { ...plan.reserve } } : {}),
  }
}
export function industryComplete(run: IndustryRun) {
  return !!run.targetReached || run.batchesDone === run.batches
}
function release(run: IndustryRun) {
  delete run.personIndex
  delete run.waitingFor
  delete run.waitingBlock
  delete run.shortage
  delete run.stalled
  delete run.remainder
  run.progressMs = 0
  run.paused = false
}

export function industryCommand<R extends IndustryRun>(runs: R[], host: StationIndustryHost,
  action: IndustryControl | (IndustryAddress & { kind: 'assign'; personIndex: number }),
  build: () => R | 'recipe' | 'batches'): { ok: true } | { ok: false; reason: IndustryReason } {
  if (!action || !['assign', 'stop', 'pause', 'resume', 'shift', 'takeover'].includes(action.kind)) return { ok: false, reason: 'invalid-action' }
  const { cellIndex, slot = 0 } = action
  if (!integer(cellIndex, 0, STATION_MAX_CELLS - 1) || !integer(slot, 0, SLOT_COUNT - 1)) return { ok: false, reason: 'facility' }
  const index = runs.findIndex(run => run.cellIndex === cellIndex && (run.slot ?? 0) === slot)
  const previous = runs[index]
  if (action.kind !== 'assign') {
    if (previous?.personIndex === undefined && previous?.waitingFor === undefined) return { ok: false, reason: 'no-run' }
    if (action.kind === 'shift' || action.kind === 'takeover') {
      if (host.manualHandover?.(cellIndex, slot)) return { ok: false, reason: 'busy' }
      if (action.kind === 'takeover') {
        const person = action.personIndex
        if (previous.waitingFor === undefined || runs.some(run => run.personIndex === person)) return { ok: false, reason: 'busy' }
        if (!integer(person, 0, STATION_MAX_PEOPLE - 1) || !host.residents().includes(person) || !host.personAvailable(person)) return { ok: false, reason: 'person' }
        previous.personIndex = person
        delete previous.waitingFor
        delete previous.waitingBlock
        delete previous.shortage
      } else if (action.mode === 'keep') {
        if (previous.waitingFor !== undefined) return { ok: false, reason: 'person' }
        delete previous.shortage
      } else if (action.mode === 'return' || action.mode === 'handoff') previous.shortage = action.mode
      else return { ok: false, reason: 'invalid-action' }
      return { ok: true }
    }
    if (action.kind === 'stop') release(previous)
    else {
      if (previous.paused !== (action.kind === 'pause')) delete previous.stalled
      previous.paused = action.kind === 'pause'
    }
    return { ok: true }
  }
  if (!host.facilityAvailable(cellIndex) || slot >= industrySlots(host, cellIndex)) return { ok: false, reason: 'facility' }
  const person = action.personIndex
  if (previous?.personIndex !== undefined || previous?.waitingFor !== undefined || runs.some(run => run.personIndex === person)) return { ok: false, reason: 'busy' }
  if (!integer(person, 0, STATION_MAX_PEOPLE - 1) || !host.residents().includes(person) || !host.personAvailable(person)) return { ok: false, reason: 'person' }
  const run = build()
  if (typeof run === 'string') return { ok: false, reason: run }
  if (action.slot !== undefined || host.slots) run.slot = slot
  if (run.target !== undefined && host.available(run.targetItemId!) >= run.target) return { ok: false, reason: 'completed' }
  if (previous) runs[index] = run
  else runs.push(run)
  return { ok: true }
}

export interface IndustryStockHold { minimum: number; committed: number }
export function industryStockFloor(hold: IndustryStockHold | undefined, reserve = 0) {
  return hold ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(hold.minimum, reserve) + hold.committed) : reserve
}

export function industryCapacity(input: PlayerStationBill, available: (id: string) => number, reserve?: PlayerStationBill) {
  return Math.min(...Object.entries(input).map(([id, n]) => Math.max(0, Math.floor((available(id) - (reserve?.[id] ?? 0)) / n))))
}
export function industryPreview(host: StationIndustryHost, cell: number, work: IndustryLine['work'],
  recipe: { input: PlayerStationBill; output: PlayerStationBill; cycleMs: number }, plan: IndustryPlan, promised: PlayerStationBill) {
  const capacity = industryCapacity(recipe.input, id => host.available(id), plan.reserve)
  const id = plan.targetItemId, stock = id ? host.available(id) : 0, committed = id ? promised[id] ?? 0 : 0
  const needed = plan.target !== undefined && id ? Math.max(0, Math.ceil((plan.target - stock - committed) / recipe.output[id])) : plan.batches
  const possible = Math.min(capacity, needed ?? Infinity)
  const factor = industryFactor(host, cell, work)
  const cycleMs = workRemaining({ progressMs: 0 }, recipe.cycleMs, factor)
  const stopMs = workRemaining({ progressMs: 0 }, possible * recipe.cycleMs, factor)
  const deficits = Object.entries(recipe.input).flatMap(([key, n]) => {
    const short = (possible + 1) * n + (plan.reserve?.[key] ?? 0) - host.available(key)
    return short > 0 && (needed === undefined || possible < needed) ? [{ id: key, short }] : []
  })
  return { capacity, stock, committed, needed, possible, factor, cycleMs, stopMs, deficits }
}
function atTarget(run: IndustryRun, host: StationIndustryHost) {
  return run.target !== undefined && !host.damageHeld?.(run.cellIndex, run.slot ?? 0) && host.available(run.targetItemId!) >= run.target
}
function basicBlock({ run, input }: IndustryLine, host: StationIndustryHost): IndustryBlock | undefined {
  if (industryComplete(run)) return 'completed'
  if (run.personIndex === undefined && run.waitingFor === undefined) return 'no-run'
  if (atTarget(run, host)) return 'completed'
  if (run.paused) return 'paused'
  if (host.damageHeld?.(run.cellIndex, run.slot ?? 0)) return 'facility'
  if (run.personIndex !== undefined && (!host.residents().includes(run.personIndex) || !host.personAvailable(run.personIndex))) return 'person'
  if (!host.facilityAvailable(run.cellIndex) || (run.slot ?? 0) >= industrySlots(host, run.cellIndex)) return 'facility'
  if (!industryCapacity(input, id => host.available(id), run.reserve)) return 'materials'
  if (run.waitingFor !== undefined) return run.waitingBlock ?? 'person'
}

function allocation(lines: IndustryLine[], host: StationIndustryHost) {
  const blocks = lines.map(line => basicBlock(line, host))
  const promised = new Map<string, number>()
  const commit = (output: PlayerStationBill, batches: number) => {
    for (const [id, n] of Object.entries(output)) promised.set(id, (promised.get(id) ?? 0) + n * batches)
  }
  // 指定批次已经承诺整单。库存目标只占下一批，优先保留已开工的一批。
  for (const [i, { run, output }] of lines.entries()) {
    if (run.personIndex === undefined && run.waitingFor === undefined || run.target !== undefined) continue
    if (run.batches !== undefined) commit(output, run.batches - run.batchesDone)
    else if (!blocks[i] || run.progressMs || run.remainder) commit(output, 1)
  }
  const targets = lines.map((_, i) => i).filter(i => lines[i].run.target !== undefined && !blocks[i])
  targets.sort((a, b) => Number(lines[b].run.progressMs > 0) - Number(lines[a].run.progressMs > 0))
  for (const i of targets) {
    const { run, output } = lines[i], id = run.targetItemId!
    if (host.available(id) + (promised.get(id) ?? 0) >= run.target!) blocks[i] = 'committed'
    else commit(output, 1)
  }
  return { blocks, promised }
}
export function industryRequests(lines: IndustryLine[], host: StationIndustryHost) {
  const { blocks } = allocation(lines, host)
  return lines.flatMap(({ run }, i) => blocks[i] ? [] : [run.cellIndex])
}
function schedule<R extends IndustryRun>(lines: IndustryLine<R>[], host: StationIndustryHost, preview = false) {
  const { blocks, promised } = allocation(lines, host)
  const jobs = lines.map(({ run, work }, i) => {
    const blocked = blocks[i] ?? (host.powered(run.cellIndex, run.slot ?? 0) ? undefined : 'power')
    const factor = preview || !blocked ? industryFactor(host, run.cellIndex, work) : 1
    const remainingMs = blocked === 'completed' ? 0 : workRemaining(run, run.cycleMs, factor)
    return { run, blocked, factor, remainingMs }
  })
  return { jobs, promised }
}
export function industryBlock(line: IndustryLine, host: StationIndustryHost) {
  return schedule([line], host).jobs[0].blocked
}
export function industryNextEvent(lines: IndustryLine[], host: StationIndustryHost) {
  const { jobs } = schedule(lines, host)
  return Math.min(Infinity, ...jobs.map(({ run, blocked, remainingMs }) =>
    blocked === 'completed' && (run.personIndex !== undefined || run.waitingFor !== undefined) ? 0 : blocked ? Infinity : remainingMs))
}
export function industryView<R extends IndustryRun>(lines: IndustryLine<R>[], host: StationIndustryHost) {
  const { jobs, promised } = schedule(lines, host, true)
  return { promised: Object.fromEntries(promised), runs: jobs.map(({ run, blocked, factor, remainingMs }, i) => {
    const { input, output } = lines[i]
    const capacity = industryCapacity(input, id => host.available(id), run.reserve)
    const targetStock = run.targetItemId ? host.available(run.targetItemId) : undefined
    const remainingBatches = run.target !== undefined ? Math.max(0, Math.ceil((run.target - targetStock!) / output[run.targetItemId!]))
      : run.batches === undefined ? undefined : run.batches - run.batchesDone
    const stock = Object.fromEntries(Object.keys(input).map(id => [id, host.available(id)]))
    const deficits = Object.entries(input).flatMap(([id, need]) => {
      const reserve = run.reserve?.[id] ?? 0
      const short = need + reserve - stock[id]
      return short > 0 ? [{ id, need, reserve, stock: stock[id], short }] : []
    })
    const possible = Math.min(capacity, remainingBatches ?? Infinity)
    const decision = blocked ? undefined : { batches: possible, completes: possible === remainingBatches,
      ms: workRemaining(run, possible * run.cycleMs, factor) }
    return { ...run, slot: run.slot ?? 0, ...(run.reserve && { reserve: { ...run.reserve } }),
      stalled: run.stalled?.reason === blocked && run.stalled ? { ...run.stalled } : undefined,
      manualHandover: !!host.manualHandover?.(run.cellIndex, run.slot ?? 0), deficits, decision, stock,
      ...(run.downtime && { downtime: { ...run.downtime } }), input: { ...input }, output: { ...output },
      blocked, factor, remainingMs, capacity, targetStock, completed: blocked === 'completed',
      remainingBatches: industryComplete(run) ? 0 : remainingBatches }
  }) }
}
function finishTargets(lines: IndustryLine[], host: StationIndustryHost) {
  for (const { run } of lines) if ((run.personIndex !== undefined || run.waitingFor !== undefined) && atTarget(run, host)) {
    run.targetReached = true
    release(run)
  }
}
export const shiftPhases = ['release', 'return', 'handoff'] as const
export type ShiftPhase = typeof shiftPhases[number]

// All domains release first. Give the original operators priority over substitute requests.
export function reconcileIndustry(lines: IndustryLine[], host: StationIndustryHost, phase: ShiftPhase) {
  for (const [i, line] of lines.entries()) {
    const { run } = line
    if (!run.shortage || run.paused || host.damageHeld?.(run.cellIndex, run.slot ?? 0) || host.manualHandover?.(run.cellIndex, run.slot ?? 0)) continue
    if (atTarget(run, host)) { run.targetReached = true; release(run); continue }
    if (phase === 'release') {
      delete run.waitingBlock
      if (run.personIndex !== undefined && !industryCapacity(line.input, id => host.available(id), run.reserve)) {
        run.waitingFor = run.personIndex
        delete run.personIndex
      }
      continue
    }
    const original = run.waitingFor
    const substitute = phase === 'handoff'
    if (original === undefined || run.waitingBlock || substitute && run.shortage !== 'handoff'
      || basicBlock(line, host) !== 'person') continue
    const canWork = (index: number) => !lines.some(other => other.run.personIndex === index)
      && host.personAvailable(index) && (host.automaticWorker?.(index, substitute) ?? !substitute)
    const person = host.residents().find(index => (substitute ? index !== original : index === original) && canWork(index))
    if (person === undefined) continue
    // Power and target allocation must see the prospective load, including this very slot.
    delete run.waitingFor
    run.personIndex = person
    const block = allocation(lines, host).blocks[i] ?? (host.powered(run.cellIndex, run.slot ?? 0) ? undefined : 'power')
    if (block) {
      delete run.personIndex
      run.waitingFor = original
      if (block === 'committed' || block === 'power') run.waitingBlock = block
    } else delete run.stalled
  }
}

export function advanceIndustry(lines: IndustryLine[], host: StationIndustryHost, deltaMs: number, name: 'refining' | 'manufacturing', deferShifts = false) {
  if (!integer(deltaMs)) throw new Error(`Invalid ${name} elapsed time`)
  if (!lines.length) return
  let left = deltaMs
  const reconcile = () => {
    finishTargets(lines, host)
    if (!deferShifts) for (const phase of shiftPhases) reconcileIndustry(lines, host, phase)
  }
  reconcile()
  do {
    const { jobs } = schedule(lines, host)
    const next = Math.min(Infinity, ...jobs.map(job => job.blocked ? Infinity : job.remainingMs))
    const step = Math.min(left, next)
    for (const { run, blocked, factor } of jobs) {
      if (!blocked) {
        delete run.stalled
        advanceWork(run, step, factor)
      }
      else if (step && (host.slots || run.slot !== undefined) && blocked !== 'no-run' && blocked !== 'completed') {
        const downtime = run.downtime ??= {}
        downtime[blocked] = Math.min(Number.MAX_SAFE_INTEGER, (downtime[blocked] ?? 0) + step)
        const elapsed = run.stalled?.reason === blocked ? run.stalled.ms : 0
        run.stalled = { reason: blocked, ms: Math.min(Number.MAX_SAFE_INTEGER, elapsed + step) }
      }
    }
    left -= step
    if (step < next) break
    for (const [i, { run, blocked }] of jobs.entries()) {
      if (blocked || run.progressMs < run.cycleMs) continue
      const { input, output } = lines[i]
      const overflow = run.progressMs - run.cycleMs, remainder = run.remainder
      run.progressMs = run.cycleMs
      delete run.remainder
      if (atTarget(run, host) || !industryCapacity(input, id => host.available(id), run.reserve)) continue
      if (!industryBill(output) || !integer(run.batchesDone + 1)) throw new Error(`Invalid ${name} batch`)
      if (!host.settle({ ...input }, { ...output })) {
        if (industryCapacity(input, id => host.available(id), run.reserve))
          throw new Error(`${name === 'refining' ? 'Refining' : 'Manufacturing'} settlement rejected without material shortage`)
        continue
      }
      run.batchesDone++
      run.progressMs = overflow
      if (remainder) run.remainder = remainder
      if (industryComplete(run)) release(run)
    }
    reconcile()
  } while (left || lines.some(({ run }) => run.progressMs >= run.cycleMs))
}

export function cleanIndustry<R extends IndustryRun>(value: unknown, name: 'refining' | 'manufacturing',
  parse: (entry: Record<string, unknown>, run: IndustryRun, invalid: () => never) => R) {
  const invalid = (): never => { throw new Error(`Invalid station ${name} snapshot`) }
  if (!industryRecord(value) || value.version !== 1 || !Array.isArray(value.runs)
    || value.runs.length > STATION_MAX_CELLS * SLOT_COUNT) return invalid()
  const people = new Set<number>(), occupied = new Set<number>()
  const runs = Array.from(value.runs, entry => {
    if (!industryRecord(entry)) return invalid()
    const { cellIndex, slot = 0, personIndex, progressMs, cycleMs, remainder, batchesDone, paused,
      targetReached, downtime, batches, reserve, target, targetItemId, waitingFor, waitingBlock, stalled, shortage } = entry
    if (!integer(cellIndex, 0, STATION_MAX_CELLS - 1) || !integer(slot, 0, SLOT_COUNT - 1)
      || !integer(cycleMs, 1) || !integer(progressMs, 0, cycleMs) || !validRemainder(remainder)
      || progressMs === cycleMs && remainder !== undefined || typeof paused !== 'boolean'
      || batches !== undefined && !integer(batches, 1, INDUSTRY_BATCH_LIMIT)
      || !integer(batchesDone, 0, batches) || targetReached !== undefined && (targetReached !== true || target === undefined)
      || target !== undefined && (!integer(target, 1) || batches !== undefined || typeof targetItemId !== 'string' || !targetItemId.trim())
      || target === undefined && targetItemId !== undefined || reserve !== undefined && !industryRecord(reserve)) return invalid()
    const address = cellIndex * SLOT_COUNT + slot
    if (occupied.has(address)) return invalid()
    occupied.add(address)
    if (waitingFor !== undefined && (!integer(waitingFor, 0, STATION_MAX_PEOPLE - 1) || !shortage || personIndex !== undefined)
      || waitingBlock !== undefined && (waitingFor === undefined || waitingBlock !== 'power' && waitingBlock !== 'committed')
      || shortage !== undefined && (waitingFor === undefined && personIndex === undefined || batchesDone === batches || targetReached)) return invalid()
    if (personIndex !== undefined) {
      if (!integer(personIndex, 0, STATION_MAX_PEOPLE - 1) || people.has(personIndex) || batchesDone === batches || targetReached) return invalid()
      people.add(personIndex)
    } else if (waitingFor === undefined && (paused || progressMs !== 0 || remainder !== undefined)) return invalid()
    const run: IndustryRun = { cellIndex, cycleMs, progressMs, batchesDone, paused,
      ...industryPlan(entry as IndustryPlan, {}), ...(entry.slot !== undefined ? { slot } : {}),
      ...(personIndex !== undefined ? { personIndex } : {}), ...(targetReached ? { targetReached } : {}) }
    if (typeof remainder === 'number') run.remainder = remainder
    if (typeof waitingFor === 'number') run.waitingFor = waitingFor
    if (waitingBlock === 'power' || waitingBlock === 'committed') run.waitingBlock = waitingBlock
    if (downtime !== undefined) {
      if (!industryRecord(downtime) || !Object.entries(downtime).every(([key, ms]) =>
        ['person', 'facility', 'materials', 'power', 'paused', 'committed'].includes(key) && integer(ms, 1))) return invalid()
      run.downtime = { ...downtime }
    }
    if (stalled !== undefined) {
      if (!industryRecord(stalled) || typeof stalled.reason !== 'string' || !run.downtime || !Object.hasOwn(run.downtime, stalled.reason)
        || !integer(stalled.ms, 1, run.downtime[stalled.reason as keyof Downtime])) return invalid()
      run.stalled = { reason: stalled.reason as keyof Downtime, ms: stalled.ms }
    }
    return parse(entry, run, invalid)
  })
  return { version: 1 as const, runs }
}
