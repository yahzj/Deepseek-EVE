import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import { advanceWork, validRemainder, workRemaining, type TimedStationWork } from './adjacency'
import { industryComplete, industryRecord } from './industryLines'
import { stationSlots } from './development'
import { damageHeld } from './siegeDamageModel'
import { missingPeople } from './siegeRescueModel'
import { playerStationPower } from './runtime'
import { PLAYER_FACILITIES } from './rules'
import { completeResident, residentOffers } from './residentOrders'
import { supplyTask } from './residentOrdersSupply'
import { completeContract, contractOffers } from './contract'
import { CONTRACT_TYPES, CONTRACT_CYCLE_MS, contractKey, contractSchedule, availableAssembly } from './contractModel'
export { workshopReserve } from './workshopReserve'

type Duty = 'refining' | 'manufacturing'
export interface WorkOffer {
  key: string
  kind: Duty
  recipe: string
  cycleMs: number
  count: number
  work?: 'refine' | 'make' | 'equipment'
}
interface Seat { cellIndex: number; slot: number; personIndex: number }
interface Lane extends TimedStationWork {
  key: string
  seat?: Seat
  cycleMs: number
  work: NonNullable<WorkOffer['work']>
}
export interface Workshop { lanes: Lane[] }
type Block = 'power' | 'person' | 'facility' | 'busy'
const blocks = new WeakMap<PlayerStationGame, Map<string, Block>>()

export function workStatus(g: PlayerStationGame, key?: string) {
  const lanes = (g.workshop?.lanes ?? []).filter(l => key === undefined || l.key === key)
  const cells = lanes.flatMap(l => l.seat ? [l.seat.cellIndex] : [])
  return { workers: cells.length, working: lanes.length, progressMs: Math.max(0, ...lanes.map(l => l.progressMs)), cells }
}

export function workBlock(rt: Runtime, key: string): Block | undefined {
  return blocks.get(rt.g)?.get(key)
}

function invalid(): never { throw new Error('Invalid station workshop') }
const index = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
export function cleanWorkshop(value: unknown, g: PlayerStationGame, person: (i: number, q: 'engineer' | null) => void): Workshop {
  if (!industryRecord(value) || !Array.isArray(value.lanes) || !value.lanes.length || value.lanes.length > 4096) invalid()
  const occupied = new Map<string, { key: string; count: number }>()
  const tasks = new Map<string, { recipe: string; refine: boolean; remaining: number; paused: boolean; cycle?: number }>()
  for (const o of g.orders?.list ?? []) tasks.set('r' + o.id, {
    recipe: o.recipe, refine: o.industry === 'refining', remaining: o.batches === undefined ? 225 : Math.min(225, o.batches - o.batchesDone),
    paused: o.paused,
  })
  const c = g.contract
  if (c && g.association?.route) {
    const { units, paid, received } = contractSchedule(c, g.association.route)
    for (let i = paid; i < received; i++) {
      const batch = c.batches[i]
      const saved = { cycle: CONTRACT_CYCLE_MS, paused: c.paused }
      tasks.set(contractKey(c, i, 'inspect'), { ...saved, recipe: 'contract-inspect', refine: true, remaining: units * CONTRACT_TYPES[c.type].inspect - batch.inspect })
      tasks.set(contractKey(c, i, 'assemble'), { ...saved, recipe: 'contract-assemble', refine: false, remaining: availableAssembly(c.type, batch) })
      if (batch.kit) tasks.set(contractKey(c, i, 'parts'), {
        ...saved, recipe: 'contract-parts', cycle: batch.kit.cycleMs, refine: false, remaining: units - batch.parts,
      })
    }
  }
  const absent = new Set(missingPeople(g))
  const supplySeats = new Set<string>()
  const lanes = value.lanes.map((l): Lane => {
    if (!industryRecord(l) || typeof l.key !== 'string' || !/^[rc][A-Za-z0-9_:.\/-]{1,100}$/.test(l.key)
      || !(l.key.startsWith('r') ? g.orders : g.contract) || !index(l.cycleMs) || !l.cycleMs
      || !index(l.progressMs) || l.progressMs >= l.cycleMs || !validRemainder(l.remainder)
      || l.work !== 'refine' && l.work !== 'make' && l.work !== 'equipment') invalid()
    if (!tasks.has(l.key)) {
      const supply = supplyTask(g.orders?.supply, l.key)
      if (supply && l.work !== 'equipment') tasks.set(l.key, supply)
    }
    const task = tasks.get(l.key)
    if (!task || task.remaining-- <= 0 || task.refine !== (l.work === 'refine') ||
      task.cycle !== undefined && (task.cycle !== l.cycleMs || l.work === 'equipment') ||
      l.seat && task.paused || !l.seat && !l.progressMs && !l.remainder) invalid()
    const lane: Lane = { key: l.key, work: l.work, cycleMs: l.cycleMs, progressMs: l.progressMs }
    if (l.remainder !== undefined) lane.remainder = l.remainder as number
    if (l.seat !== undefined) {
      if (!industryRecord(l.seat)) invalid()
      if (l.key.startsWith('r:')) {
        if (supplySeats.has(l.work)) invalid()
        supplySeats.add(l.work)
      }
      const { personIndex, cellIndex, slot } = l.seat
      if (!index(personIndex) || !index(cellIndex) || !index(slot) || absent.has(personIndex)) invalid()
      const level = stationSlots(g.development, cellIndex)
      const cell = g.station.cells.find(c => c.cellIndex === cellIndex)
      if (slot >= level || cell?.kind !== (lane.work === 'refine' ? 'refinery' : 'manufacturing')
        || !cell.enabled || damageHeld(g, cellIndex, slot) || manualSlot(g, cellIndex, slot)) invalid()
      const address = cellIndex + '/' + slot
      const found = occupied.get(address) ?? { key: task.recipe, count: 0 }
      if (found.key !== task.recipe || ++found.count > level) invalid()
      occupied.set(address, found)
      // 生产线快照兼容普通居民和工程师，读取时按存档资格核对。
      person(personIndex, g.training.qualifications[personIndex] === 'engineer' ? 'engineer' : null)
      lane.seat = { personIndex, cellIndex, slot }
    }
    return lane
  })
  return { lanes }
}

function manualSlot(g: PlayerStationGame, cell: number, slot: number) {
  const matches = (r: {cellIndex: number; slot?: number}) => r.cellIndex === cell && (r.slot ?? 0) === slot
  return g.population.handovers?.some(matches) || [g.manufacturing, g.refining].some(line =>
    line.runs.some(r => matches(r) && !industryComplete(r) && (r.personIndex !== undefined || r.waitingFor !== undefined)))
}

export function releaseWorkshop(g: PlayerStationGame) {
  for (const lane of g.workshop?.lanes ?? []) delete lane.seat
}

interface Device { cellIndex: number; slot: number; level: number; used: number; key?: string }
function devices(rt: Runtime) {
  const g = rt.g
  const result: Record<Duty, Device[]> = { refining: [], manufacturing: [] }
  for (const cell of g.station.cells) {
    if (!cell.enabled || cell.kind !== 'refinery' && cell.kind !== 'manufacturing') continue
    const kind = cell.kind === 'refinery' ? 'refining' : 'manufacturing'
    const id = cell.cellIndex
    if (!rt[kind === 'refining' ? 'refiningHost' : 'manufacturingHost'].facilityAvailable(id)) continue
    const level = stationSlots(g.development, id)
    for (let slot = 0; slot < level; slot++) {
      if (!damageHeld(g, id, slot) && !manualSlot(g, id, slot)) result[kind].push({ cellIndex: id, slot, level, used: 0 })
    }
  }
  return result
}

export function workshopSpeed(g: PlayerStationGame, cell: number) {
  return 1 + (stationSlots(g.development, cell) - 1) / 10
}

function activeOffers(rt: Runtime) {
  const jobs = rt.g.orders ? residentOffers(rt) : []
  const home = jobs.filter(o => !o.key.startsWith('r:'))
  const supply = jobs.filter(o => o.key.startsWith('r:'))
  const visiting = rt.g.contract ? contractOffers(rt) : []
  return { home, supply, visiting }
}

export function assignWorkshop(rt: Runtime) {
  const { g } = rt
  if (!g.orders && !g.contract && !g.workshop) return
  releaseWorkshop(g)
  const { home, supply, visiting } = activeOffers(rt)
  const demand = [...home, ...supply, ...visiting]
  const old = g.workshop?.lanes ?? []
  const lanes: Lane[] = []
  const work = new Map<string, Lane[]>()
  const waiting = new Map<string, Block>()
  blocks.set(g, waiting)
  for (const o of demand) {
    if (work.has(o.key) || !index(o.count) || !index(o.cycleMs) || !o.cycleMs) invalid()
    const carry = old.filter(l => l.key === o.key && (l.progressMs || l.remainder))
      .sort((a, b) => b.progressMs - a.progressMs || (b.remainder ?? 0) - (a.remainder ?? 0))
    for (const l of carry) {
      if (l.cycleMs !== o.cycleMs) {
        l.progressMs = Math.floor(l.progressMs * o.cycleMs / l.cycleMs)
        l.cycleMs = o.cycleMs
        delete l.remainder
      }
    }
    lanes.push(...carry)
    work.set(o.key, carry)
  }
  if (lanes.length) g.workshop = { lanes }
  else delete g.workshop
  if (!demand.some(o => o.count)) return

  const all = devices(rt)
  const baseline = rt.host.workingCells?.() ?? []
  const power = playerStationPower(g.station, g.station.projects, rt.host)
  let spare = power.supply - power.runningDemand - power.constructionRequested
  const blocked = g.frontier.disruption?.service === 'industry' || !power.receptionReady ||
    power.populationCapacity < g.population.people.filter(p => p.status !== 'dormant').length
  const busy = new Set(baseline)
  const allocated = new Map<string, number>()
  const operator = rt.manufacturingHost
  let candidate = 0
  const nextWorker = () => {
    while (candidate < g.population.people.length && (g.training.qualifications[candidate] !== null && g.training.qualifications[candidate] !== 'engineer'
      || g.population.people[candidate].status !== 'resident' || !rt.personFree(candidate, 'workshop')
      || operator.automaticWorker?.(candidate, true) === false)) candidate++
    return candidate < g.population.people.length ? candidate : undefined
  }

  function take(o: WorkOffer): boolean {
    const done = allocated.get(o.key) ?? 0
    if (done >= o.count) return false
    const slots = all[o.kind]
    const def = PLAYER_FACILITIES[o.kind === 'refining' ? 'refinery' : 'manufacturing']
    const draw = (d: Device) => def.workPower! - (busy.has(d.cellIndex) ? 0 : def.power)
    const valid = (d: Device) => d.used < d.level && (!d.key || d.key === o.recipe)
    const device = slots.find(d => valid(d) && draw(d) <= spare)
    const person = nextWorker()
    if (blocked || !device || person === undefined) {
      if (!done) waiting.set(o.key, blocked ? 'power' : !slots.length ? 'facility' : !slots.some(valid) ? 'busy' :
        !device ? 'power' : 'person')
      return false
    }
    spare -= draw(device)
    busy.add(device.cellIndex)
    device.key = o.recipe
    device.used++
    const list = work.get(o.key)!
    const lane = list[done] ?? { key: o.key, cycleMs: o.cycleMs, progressMs: 0,
      work: o.work ?? (o.kind === 'refining' ? 'refine' : 'make') }
    if (!list[done]) { list.push(lane); lanes.push(lane) }
    lane.seat = { personIndex: person, cellIndex: device.cellIndex, slot: device.slot }
    allocated.set(o.key, done + 1)
    candidate++
    return true
  }
  for (const group of [home, supply, visiting]) {
    if (group === supply) {
      const assigned = new Set<Duty>()
      for (const o of supply) if (!assigned.has(o.kind) && take(o)) assigned.add(o.kind)
      continue
    }
    if (group === home) for (const o of group) take(o)
    for (const o of group) {
      let more = true
      while (more) more = take(o)
    }
  }
  if (lanes.length) g.workshop = { lanes }
}

function segment(rt: Runtime, elapsed?: number) {
  const lanes = rt.g.workshop?.lanes
  if (!lanes?.length) return Infinity
  const factors = new Map<number, number>()
  let next = Infinity
  const finished = new Map<string, Lane[]>()
  for (const l of lanes) {
    if (!l.seat) continue
    const cell = l.seat.cellIndex
    let factor = factors.get(cell)
    if (factor === undefined) {
      factor = rt.factor(cell, l.work)
      factors.set(cell, factor)
    }
    if (elapsed === undefined) next = Math.min(next, workRemaining(l, l.cycleMs, factor))
    else {
      advanceWork(l, elapsed, factor)
      if (l.progressMs >= l.cycleMs) {
        const list = finished.get(l.key) ?? []
        list.push(l)
        finished.set(l.key, list)
      }
    }
  }
  for (const [key, jobs] of finished) {
    let ok: boolean
    if (key.startsWith('r')) {
      rt.activeWorkshop = jobs[0].seat?.personIndex
      try { ok = completeResident(rt, key, jobs.length) }
      finally { rt.activeWorkshop = undefined }
    } else ok = completeContract(rt, key, jobs.length)
    for (const l of jobs) {
      l.progressMs = ok ? 0 : l.cycleMs - 1
      delete l.remainder
    }
    if (ok && key.startsWith('r')) {
      const name = jobs[0].work === 'refine' ? 'refiningPeak' : 'manufacturingPeak'
      rt.g.history[name] = Math.max(rt.g.history[name], jobs.length)
    }
  }
  return next
}

export function workshopNext(rt: Runtime) { return segment(rt) }
export function advanceWorkshop(rt: Runtime, deltaMs: number) {
  if (deltaMs > 0) segment(rt, deltaMs)
}
