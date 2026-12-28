import { blueprintProducingItem } from '../industry/manufacturing/blueprints'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import { INDUSTRY_BATCH_LIMIT, industryRecord, validIndustryPlan } from './industryLines'
import { residentRecipe, residentRecipes, type ResidentIndustry } from './residentOrdersRecipe'
import { addBill, keepStock, projectBill, residentStock, scheduledProjects, type Amounts } from './residentOrdersStock'
import { cleanResearchSupply, supplyOffers, supplyTask, type ResearchSupply, type SupplyLedger } from './residentOrdersSupply'
import { identity, integer } from './securityModel'
import { STATION_MAX_PEOPLE } from './stationLimits'
import type { WorkOffer } from './workshop'

export { residentRecipe }
export const RESIDENT_ORDER_LIMIT = STATION_MAX_PEOPLE
export interface ResidentPlan {
  industry: ResidentIndustry
  recipe: string
  priority: 0 | 1 | 2
  reserve?: Amounts
  batches?: number
  target?: number
  targetItemId?: string
  maintain?: true
}
export interface ResidentOrder extends ResidentPlan {
  id: number
  paused: boolean
  batchesDone: number
  projectLimit?: number
}
export interface ResidentOrders {
  version: 1
  sequence: number
  list: ResidentOrder[]
  projects?: string[]
  supply?: ResearchSupply
}

const ok = { ok: true } as const
const fail = (reason: string) => ({ ok: false as const, reason })
const invalid = (): never => { throw new Error('Invalid station resident order') }
const planFields = ['industry', 'recipe', 'priority', 'reserve', 'batches', 'target', 'targetItemId', 'maintain']
const allowed = (value: Record<string, unknown>, fields: string[]) => Object.keys(value).every(k => fields.includes(k))
const orderKey = (order: ResidentOrder) => 'r' + order.id
const compare = (a: ResidentOrder, b: ResidentOrder) => b.priority - a.priority || a.id - b.id

function planOf(value: Record<string, unknown>): ResidentPlan | undefined {
  const { industry, recipe, priority, reserve, batches, target, targetItemId, maintain } = value
  if (industry !== 'refining' && industry !== 'manufacturing' || !identity(recipe)
    || priority !== 0 && priority !== 1 && priority !== 2) return
  const plan: ResidentPlan = { industry, recipe, priority }
  if (reserve !== undefined) {
    if (!industryRecord(reserve) || Object.entries(reserve).some(([id, n]) => !identity(id) || !integer(n))) return
    plan.reserve = { ...reserve } as Amounts
  }
  if (batches !== undefined) {
    if (!integer(batches, INDUSTRY_BATCH_LIMIT) || !batches || target !== undefined || targetItemId !== undefined || maintain !== undefined) return
    return { ...plan, batches }
  }
  if (!integer(target) || !target || !identity(targetItemId) || maintain !== undefined && maintain !== true) return
  return { ...plan, target, targetItemId, ...(maintain && { maintain }) }
}

export function cleanResidentOrders(value: unknown, g: PlayerStationGame): ResidentOrders {
  if (!industryRecord(value) || !allowed(value, ['version', 'sequence', 'list', 'projects', 'supply']) || value.version !== 1
    || !integer(value.sequence) || !value.sequence && !value.supply || !Array.isArray(value.list) || value.list.length > RESIDENT_ORDER_LIMIT
    || Object.keys(value.list).length !== value.list.length || !g.active || !g.station.built) return invalid()
  const { sequence } = value
  const products = new Set<string>()
  let last = 0
  const list = Array.from(value.list, (entry): ResidentOrder => {
    if (!industryRecord(entry) || !allowed(entry, [...planFields, 'id', 'batchesDone', 'paused', 'projectLimit'])) return invalid()
    const { id, batchesDone, paused, projectLimit } = entry
    const plan = planOf(entry)
    if (!plan || !integer(id, sequence) || id <= last || typeof paused !== 'boolean'
      || !integer(batchesDone, plan.industry === 'refining' ? g.history.refiningPeak : g.history.manufacturingPeak)
      || plan.batches !== undefined && batchesDone >= plan.batches) return invalid()
    last = id
    if (projectLimit !== undefined) {
      if (!integer(projectLimit) || projectLimit <= batchesDone || plan.industry !== 'manufacturing'
        || !plan.targetItemId || plan.maintain || plan.reserve || products.has(plan.targetItemId)) return invalid()
      products.add(plan.targetItemId)
      return { ...plan, id, batchesDone, paused, projectLimit }
    }
    return { ...plan, id, batchesDone, paused }
  })
  const orders: ResidentOrders = { version: 1, sequence, list }
  if (value.supply !== undefined) orders.supply = cleanResearchSupply(value.supply)
  if (products.size || value.projects !== undefined) {
    const keys = new Set(scheduledProjects(g).map(w => w.key))
    if (!products.size || !Array.isArray(value.projects) || !value.projects.length || value.projects.length > keys.size
      || Array.from(value.projects).some(key => typeof key !== 'string' || !keys.delete(key))) return invalid()
    orders.projects = [...value.projects]
  }
  return orders
}

function recipeFor(rt: Runtime, plan: ResidentPlan, cache = residentRecipes(rt)) {
  const spec = residentRecipe(rt, plan.industry, plan.recipe, cache)
  if (!spec || !validIndustryPlan(plan, spec.input, spec.output, false)) return
  return { ...spec, work: plan.industry === 'refining' ? 'refine' as const : spec.equipment ? 'equipment' as const : 'make' as const }
}

export function validateResidentOrders(rt: Runtime): void {
  const { orders, workshop } = rt.g
  if (!orders?.list.length && !workshop?.lanes.some(lane => lane.key.startsWith('r'))) return
  if (!orders) return invalid()
  const cache = residentRecipes(rt)
  const maximum = orders.projects && projectBill(rt, orders.projects, true)
  const jobs = new Map<string, { work: WorkOffer['work']; order: ResidentOrder; working: number }>()
  for (const order of orders.list) {
    const spec = recipeFor(rt, order, cache)
    if (!spec) return invalid()
    if (order.projectLimit !== undefined) {
      const item = order.targetItemId!
      if (!maximum?.[item] || order.target! > maximum[item] || spec.work !== 'make'
        || order.recipe !== blueprintProducingItem(rt.ctx, item)?.id
        || order.projectLimit - order.batchesDone > Math.ceil(order.target! / spec.output[item])) return invalid()
    }
    jobs.set(orderKey(order), { work: spec.work, order, working: 0 })
  }
  for (const lane of workshop?.lanes ?? []) {
    if (!lane.key.startsWith('r')) continue
    const supply = supplyTask(orders.supply, lane.key)
    if (supply) {
      const spec = residentRecipe(rt, supply.refine ? 'refining' : 'manufacturing', supply.recipe, cache)
      if (!spec || lane.work !== (supply.refine ? 'refine' : 'make')
        || supply.refine && rt.ctx.items.get(supply.recipe)?.kind !== 'ore') return invalid()
      continue
    }
    const job = jobs.get(lane.key)
    if (!job || job.work !== lane.work || lane.seat && job.order.paused) return invalid()
    job.working++
    if (job.order.batches !== undefined && job.working > job.order.batches - job.order.batchesDone) return invalid()
  }
}

export function residentOrdersCommand(rt: Runtime, action: Record<string, unknown>): { ok: true } | { ok: false; reason: string } {
  const { g } = rt
  if (!g.active || !g.station.built) return fail('body-required')
  if (!industryRecord(action)) return fail('invalid-action')
  const { kind, id, priority = 1 } = action
  if (kind === 'projects') return placeProjects(rt, action)
  if (kind === 'stop-projects') {
    if (!g.orders?.projects || !allowed(action, ['kind', 'sequence']) || action.sequence !== g.orders.sequence) return fail('invalid-action')
    g.orders.list = g.orders.list.filter(o => !o.projectLimit)
    delete g.orders.projects
    return ok
  }
  if (kind === 'create') {
    if (!allowed(action, ['kind', ...planFields])) return fail('invalid-action')
    const plan = planOf({ ...action, priority })
    if (!plan) return fail('batches')
    const orders: ResidentOrders = g.orders ?? { version: 1, sequence: 0, list: [] }
    if (orders.list.length >= RESIDENT_ORDER_LIMIT || !integer(orders.sequence + 1)) return fail('capacity')
    const facility = plan.industry === 'refining' ? 'refinery' : 'manufacturing'
    if (!g.station.cells.some(c => c.kind === facility)) return fail('facility')
    if (!recipeFor(rt, plan)) return fail('recipe')
    if (plan.target !== undefined && !plan.maintain && rt.manufacturingHost.available(plan.targetItemId!) >= plan.target) return fail('completed')
    orders.list.push({ ...plan, id: ++orders.sequence, paused: false, batchesDone: 0 })
    g.orders = orders
    return ok
  }
  if (!integer(id) || !allowed(action, kind === 'priority' ? ['kind', 'id', 'priority'] : ['kind', 'id'])) return fail('invalid-action')
  const orders = g.orders, order = orders?.list.find(o => o.id === id)
  if (!orders || !order) return fail('no-run')
  if (kind === 'priority' && (action.priority === 0 || action.priority === 1 || action.priority === 2)) order.priority = action.priority
  else if (kind === 'pause' || kind === 'resume') order.paused = kind === 'pause'
  else if (kind === 'stop') {
    orders.list.splice(orders.list.indexOf(order), 1)
    if (order.projectLimit && !orders.list.some(o => o.projectLimit)) delete orders.projects
  }
  else return fail('invalid-action')
  return ok
}

type Balance = ReturnType<typeof residentStock>
function projectStock(rt: Runtime, balance: Balance, id: string) {
  return rt.host.available(id) - (balance.minimum[id] ?? 0) - (balance.pledged[id] ?? 0)
}

function coverage(rt: Runtime, balance: Balance, production: Amounts, id: string, project: boolean) {
  const onWay = balance.incoming[id] ?? 0
  const planned = (balance.promised[id] ?? 0) + (production[id] ?? 0)
  const available = rt.manufacturingHost.available(id)
  if (!project) return { stock: available, onWay, planned }
  // 仓内不足留存时，在途和排产先补留存。库存目标包含现货，不能再叠加一遍。
  const net = projectStock(rt, balance, id)
  const stock = Math.max(0, net), arriving = Math.max(0, net + onWay)
  const promised = Math.max(planned, (balance.goals[id] ?? 0) - available - onWay)
  return { stock, onWay: arriving - stock, planned: Math.max(0, net + onWay + promised - arriving) }
}

function retireTargets(rt: Runtime, balance?: Balance) {
  const orders = rt.g.orders
  if (!orders) return
  const { list } = orders
  let demand: Amounts | undefined
  if (orders.projects) {
    const active = new Set(scheduledProjects(rt.g).map(w => w.key))
    orders.projects = orders.projects.filter(key => active.has(key))
    demand = projectBill(rt, orders.projects)
    balance ??= residentStock(rt)
    for (const o of list) keepStock(balance.minimum, o.reserve)
  }
  for (let i = list.length - 1; i >= 0; i--) {
    const o = list[i]
    if (o.projectLimit !== undefined) {
      const item = o.targetItemId!, target = Math.min(o.target!, demand?.[item] ?? 0)
      const short = target - Math.max(0, projectStock(rt, balance!, item))
      if (short <= 0 || o.batchesDone >= o.projectLimit) list.splice(i, 1)
      else if (target < o.target!) {
        const units = residentRecipe(rt, 'manufacturing', o.recipe)!.output[item]
        o.target = target
        o.projectLimit = Math.min(o.projectLimit, o.batchesDone + Math.ceil(short / units))
      }
    } else if (!o.paused && !o.maintain && o.target !== undefined && rt.manufacturingHost.available(o.targetItemId!) >= o.target) list.splice(i, 1)
  }
  if (orders.projects && !list.some(o => o.projectLimit)) delete orders.projects
}

function allocate(rt: Runtime, draft?: ResidentOrder, balance = residentStock(rt)) {
  const list = [...(rt.g.orders?.list ?? [])]
  if (draft) list.push(draft)
  list.sort(compare)
  const cache = residentRecipes(rt)
  const { keep, pledged, minimum, goals } = balance
  const floor: Amounts = {}, committed: Amounts = {}, production: Amounts = {}
  const jobs = list.map(order => {
    const spec = recipeFor(rt, order, cache)
    if (!spec) return invalid()
    keepStock(floor, order.reserve)
    if (!order.paused && !order.projectLimit && order.targetItemId) {
      goals[order.targetItemId] = Math.max(goals[order.targetItemId] ?? 0, order.target!)
    }
    // 固定批数先承诺成品，库存目标只补一次净缺口。在制已包含在未交付批次中。
    if (!order.paused && order.batches !== undefined) addBill(production, spec.output, order.batches - order.batchesDone)
    return { order, spec }
  })
  keepStock(keep, floor)
  keepStock(minimum, floor)
  const rows = jobs.map(({ order, spec }) => {
    const item = order.targetItemId
    const { stock, onWay, planned } = item ? coverage(rt, balance, production, item, !!order.projectLimit)
      : { stock: 0, onWay: 0, planned: 0 }
    let needed = item ? Math.max(0, Math.ceil((order.target! - stock - onWay - planned) / spec.output[item]))
      : order.batches! - order.batchesDone
    if (order.projectLimit) needed = Math.min(needed, order.projectLimit - order.batchesDone)
    let count = order.paused ? 0 : Math.min(needed, Number.MAX_SAFE_INTEGER - order.batchesDone)
    const available: Amounts = {}
    for (const id in spec.input) {
      available[id] = Math.max(0, rt.host.available(id) - (keep[id] ?? 0) - (pledged[id] ?? 0) - (committed[id] ?? 0))
      count = Math.min(count, Math.floor(available[id] / spec.input[id]))
    }
    for (const id in spec.output) {
      const room = Number.MAX_SAFE_INTEGER - rt.manufacturingHost.available(id)
      count = Math.min(count, Math.floor(room / spec.output[id]))
    }
    if (count) {
      addBill(committed, spec.input, count)
      if (item) addBill(production, spec.output, count)
    }
    const offer: WorkOffer = { key: orderKey(order), kind: order.industry, recipe: order.recipe,
      cycleMs: spec.cycleMs, work: spec.work, count }
    return { order, spec, offer, stock, onWay, planned, needed, available }
  })
  return { rows, floor, committed, production }
}

export function residentSupplyLedger(rt: Runtime, balance = residentStock(rt),
  allocation = rt.g.orders?.list.length ? allocate(rt, undefined, balance) : undefined): SupplyLedger {
  if (!allocation) return { balance, production: {}, committed: {} }
  const { committed, production, rows } = allocation
  for (const { order, spec, needed, offer } of rows) {
    if (!order.paused && order.batches && needed > offer.count) addBill(committed, spec.input, needed - offer.count)
  }
  return { balance, production, committed }
}

export function residentOffers(rt: Runtime): WorkOffer[] {
  const orders = rt.g.orders
  if (!orders || !orders.list.length && !orders.supply) return []
  const balance = residentStock(rt)
  retireTargets(rt, balance)
  const allocation = allocate(rt, undefined, balance)
  const offers = allocation.rows.map(row => row.offer)
  if (orders.supply) offers.push(...supplyOffers(rt, residentSupplyLedger(rt, balance, allocation), true))
  return offers
}

export function residentCommitments(rt: Runtime, balance?: Balance): { floor: Amounts; committed: Amounts } {
  if (!rt.g.orders?.list.length) return { floor: {}, committed: {} }
  const { floor, committed } = allocate(rt, undefined, balance)
  return { floor, committed }
}

export function residentAllocation(rt: Runtime, id: string) {
  const { floor, committed } = residentCommitments(rt)
  return { floor: floor[id] ?? 0, committed: committed[id] ?? 0 }
}

export function residentReserve(rt: Runtime, id: string): number {
  const { floor, committed } = residentAllocation(rt, id)
  return floor + committed
}

export function residentView(rt: Runtime) {
  return rt.g.orders?.list.length ? allocate(rt).rows : []
}

export function residentPreview(rt: Runtime, plan: ResidentPlan) {
  const draft: ResidentOrder = { ...plan, id: (rt.g.orders?.sequence ?? 0) + 1, batchesDone: 0, paused: false }
  return allocate(rt, draft).rows.find(row => row.order === draft)!
}

export function residentProjectPlan(rt: Runtime) {
  const { g } = rt
  const keys = scheduledProjects(g).map(w => w.key).sort()
  const balance = residentStock(rt)
  const { demand } = balance
  const { production } = allocate(rt, undefined, balance)
  const cache = residentRecipes(rt)
  const limits: Amounts = {}
  const rows = Object.entries(demand).flatMap(([item, target]) => {
    const { stock, onWay, planned } = coverage(rt, balance, production, item, true)
    const short = target - stock - onWay - planned
    if (short <= 0) return []
    const recipe = blueprintProducingItem(rt.ctx, item)?.id
    const units = recipe && residentRecipe(rt, 'manufacturing', recipe, cache)?.output[item]
    const batches = units ? Math.ceil(short / units) : 0
    if (batches) limits[item] = batches
    return [{ item, target, short, recipe, batches }]
  })
  const size = Object.keys(limits).length
  const reason = g.orders?.projects ? 'busy' : !size ? 'completed'
    : !g.station.cells.some(c => c.kind === 'manufacturing') ? 'facility'
    : (g.orders?.list.length ?? 0) + size > RESIDENT_ORDER_LIMIT || !integer((g.orders?.sequence ?? 0) + size) ? 'capacity' : undefined
  return { rows, reason, action: { kind: 'projects', keys, limits } }
}

function placeProjects(rt: Runtime, action: Record<string, unknown>) {
  const { keys, limits } = action
  if (!allowed(action, ['kind', 'keys', 'limits']) || !Array.isArray(keys) || !industryRecord(limits)) return fail('invalid-action')
  const plan = residentProjectPlan(rt)
  if (plan.reason) return fail(plan.reason)
  // 拒绝过期预览，不能把点击之后追加的项目或扩大的缺口一并授权。
  if (keys.length !== plan.action.keys.length || plan.action.keys.some((key, i) => keys[i] !== key)
    || Object.keys(limits).length !== Object.keys(plan.action.limits).length
    || Object.entries(plan.action.limits).some(([id, n]) => limits[id] !== n)) return fail('invalid-action')
  const orders: ResidentOrders = rt.g.orders ??= { version: 1, sequence: 0, list: [] }
  orders.projects = plan.action.keys
  for (const row of plan.rows) {
    if (!row.batches || !row.recipe) continue
    orders.list.push({ id: ++orders.sequence, industry: 'manufacturing', recipe: row.recipe, priority: 0,
      paused: false, batchesDone: 0, targetItemId: row.item, target: row.target, projectLimit: row.batches })
  }
  return ok
}

export function completeResident(rt: Runtime, key: string, units: number): boolean {
  const orders = rt.g.orders
  if (orders?.supply && key.startsWith('r:')) {
    if (units !== 1) return false
    const offer = supplyOffers(rt, residentSupplyLedger(rt)).find(o => o.key === key)
    if (!offer?.count) return false
    const spec = residentRecipe(rt, offer.kind, offer.recipe)!
    const host = offer.kind === 'refining' ? rt.refiningHost : rt.manufacturingHost
    if (!host.settle(spec.input, spec.output)) return false
    const study=rt.g.research.program
    if(study)study.batches=(study.batches??0)+units
    const { once, refine } = orders.supply
    if (offer.kind === 'refining' && typeof refine !== 'boolean') addBill(orders.supply.refined ??= {}, spec.output)
    if (once) for (const id in spec.output) if (once[id]) once[id] = Math.max(0, once[id] - spec.output[id])
    return true
  }
  if (!orders?.list.length || !integer(units) || !units) return false
  const job = allocate(rt).rows.find(row => row.offer.key === key)
  if (!job || units > job.offer.count || !integer(job.order.batchesDone + units)) return false
  const { order, spec } = job
  const host = order.industry === 'refining' ? rt.refiningHost : rt.manufacturingHost
  const input: Amounts = {}, output: Amounts = {}
  for (const id in spec.input) input[id] = units * spec.input[id]
  for (const id in spec.output) {
    output[id] = units * spec.output[id]
    if (!integer(host.available(id) + output[id])) return false
  }
  if (!host.settle(input, output)) return false
  order.batchesDone += units
  const peak = order.industry === 'refining' ? 'refiningPeak' : 'manufacturingPeak'
  rt.g.history[peak] = Math.max(rt.g.history[peak], order.batchesDone)
  if (order.batches === order.batchesDone) orders.list.splice(orders.list.indexOf(order), 1)
  retireTargets(rt)
  return true
}
