import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import { TRIAL_ITEM, TRIAL_UNITS } from './associationModel'
import { INDUSTRY_BATCH_LIMIT, industryBill, industryRecord } from './industryLines'
import { POPULATION_REVIVAL_BILL, receptionQuantity, sourceTransit } from './populationGoal'
import { SCIENCE_BILLS } from './scienceCatalog'
import { integer } from './securityModel'
import { residentRecipe, residentRecipes } from './residentOrdersRecipe'
import { addBill, keepStock, type Amounts, type residentStock } from './residentOrdersStock'
import type { WorkOffer } from './workshop'

export const RESEARCH_PARTS = [...new Set(Object.values(SCIENCE_BILLS).flatMap(bill => Object.keys(bill)))]
export type RefiningPermit = boolean | Readonly<Amounts>
export interface ResearchSupply {
  demand: Amounts
  refine: RefiningPermit
  reserve: Amounts
  once?: Amounts
  refined?: Amounts
}
export interface SupplyLedger {
  balance: ReturnType<typeof residentStock>
  production: Amounts
  committed: Amounts
}

const invalid = (): never => { throw new Error('Invalid station research supply') }
function validAmounts(value: unknown, demand: Amounts): value is Amounts {
  return industryRecord(value) && Object.entries(value).every(([id, n]) =>
    Object.hasOwn(demand, id) && integer(n, demand[id]))
}

export function cleanResearchSupply(raw: unknown): ResearchSupply {
  if (!industryRecord(raw) || Object.keys(raw).some(k => !['demand', 'refine', 'reserve', 'once', 'refined'].includes(k))) return invalid()
  const { demand, refine, reserve, once, refined } = raw
  if (!industryBill(demand) || Object.keys(demand).some(id => !RESEARCH_PARTS.includes(id))
    || typeof refine !== 'boolean' && !validAmounts(refine, demand)
    || !industryRecord(reserve) || Object.keys(reserve).length > 128
    || Object.entries(reserve).some(([id, n]) => !/^(min|part|ore|gas|ice)-[a-z0-9-]+$/.test(id) || !integer(n))
    || refined !== undefined && (!industryBill(refined) || Object.keys(refined).some(id => !/^min-[a-z0-9-]+$/.test(id)))
    || once !== undefined && (!industryBill(once) || !validAmounts(once, demand))) return invalid()
  return { demand: { ...demand }, refine: typeof refine === 'boolean' ? refine : { ...refine },
    reserve: { ...reserve } as Amounts, ...(once && { once: { ...once } }), ...(refined && { refined: { ...refined } }) }
}

export function supplyTask(supply: ResearchSupply | undefined, key: string) {
  if (!supply || !key.startsWith('r:')) return
  const recipe = key.slice(2), refine = recipe.startsWith('ore-')
  if (refine ? !supply.refine || typeof supply.refine !== 'boolean' && !Object.values(supply.refine).some(Boolean)
    : !recipe.startsWith('bp-') || !Object.hasOwn(supply.once ?? supply.demand, recipe.slice(3))) return
  return { recipe, refine, paused: false, remaining: 1 }
}

export function setSupply(g: PlayerStationGame, value?: ResearchSupply) {
  if (!g.active || !g.station.built) return
  const demand = value && Object.fromEntries(Object.entries(value.demand).filter(([, n]) => n !== 0))
  const refine = value && typeof value.refine !== 'boolean'
    ? Object.fromEntries(Object.entries(value.refine).filter(([, n]) => n !== 0)) : value?.refine
  const supply = value && demand && Object.keys(demand).length && (!value.once || Object.keys(value.once).length)
    ? cleanResearchSupply({ ...value, demand, refine }) : undefined
  if (supply) {
    const previous = g.orders?.supply
    if (previous?.refined && !supply.once && !previous.once && typeof refine === 'object' && Object.keys(refine).length) {
      supply.refined = previous.refined
    }
    g.orders ??= { version: 1, sequence: 0, list: [] }
    g.orders.supply = supply
  } else if (g.orders?.supply) {
    delete g.orders.supply
    if (!g.orders.sequence) delete g.orders
  } else return
  if (g.workshop) {
    g.workshop.lanes = g.workshop.lanes.filter(l => !l.key.startsWith('r:') || supplyTask(supply, l.key))
    if (!g.workshop.lanes.length) delete g.workshop
  }
}

function revivalStock(rt: Runtime) {
  const { plan, people, trip, sourceMaterials } = rt.g.population
  const keep: Amounts = {}
  if (!plan || plan.stopped) return keep
  const dormant = people.filter(p => p.status === 'dormant').length
  const residents = people.filter(p => p.status === 'resident').length
  const pending = receptionQuantity(plan, rt.populationHost, residents, plan.remaining) - (people.length - dormant - residents)
  const count = Math.max(0, Math.min(dormant, pending))
  for (const [id, units] of Object.entries(POPULATION_REVIVAL_BILL)) {
    const aboard = sourceTransit(rt.populationHost, id)
    keep[id] = Math.max(0, count * units - (sourceMaterials[id] ?? 0) - (trip?.cargo[id] ?? 0) - aboard)
  }
  return keep
}

export function researchStock(rt: Runtime, ledger: SupplyLedger, reserve: Readonly<Amounts> = {}) {
  const { balance, production, committed } = ledger
  const { g } = rt
  const floors = { ...balance.keep }
  keepStock(floors, reserve)
  keepStock(floors, g.contract?.reserve)
  const a = g.association, trial = a?.trial
  if (trial) keepStock(floors, { [TRIAL_ITEM]: trial.reserve })
  const trialDue = trial && !trial.cancelling && trial.paused !== 'manual'
    ? TRIAL_UNITS - a!.delivered - trial.stock - (trial.leg?.units ?? 0) : 0
  const revival = revivalStock(rt)
  function net(id: string, minimum = 0) {
    return rt.host.available(id) - Math.max(minimum, floors[id] ?? 0)
      - (balance.pledged[id] ?? 0) - (committed[id] ?? 0) - (revival[id] ?? 0)
  }
  function free(id: string, minimum = 0) {
    return Math.max(0, net(id, minimum))
  }
  function forecast(id: string) {
    const stock = net(id), incoming = balance.incoming[id] ?? 0
    const planned = (balance.promised[id] ?? 0) + (production[id] ?? 0)
    const onWay = Math.max(0, stock + incoming) - Math.max(0, stock)
    const promised = Math.max(0, planned - (id === TRIAL_ITEM ? trialDue : 0))
    const after = stock + incoming + promised
    return { free: Math.max(0, stock), onWay, planned: Math.max(0, after) - Math.max(0, stock + incoming), after }
  }
  return { free, forecast, trialDue }
}

type Stock = ReturnType<typeof researchStock>
export function researchCoverage(stock: Stock, demand: Readonly<Amounts>) {
  return Object.entries(demand).map(([id, target]) => {
    if (!RESEARCH_PARTS.includes(id) || !integer(target)) return invalid()
    const { free, onWay, planned, after } = stock.forecast(id)
    return { id, target, free, onWay, planned, short: Math.max(0, target - Math.max(0, after)) }
  })
}

function refineryOffers(rt: Runtime, stock: Stock, needs: Amounts, cache: ReturnType<typeof residentRecipes>) {
  const missing: Amounts = {}
  for (const id in needs) {
    const { after } = stock.forecast(id)
    if (after >= 0) missing[id] = Math.max(0, needs[id] - after)
  }
  if (!Object.values(missing).some(Boolean)) return []
  const ores: { id: string; spec: NonNullable<ReturnType<typeof residentRecipe>>; batches: number; price: number }[] = []
  for (const [id, item] of rt.ctx.items) {
    if (item.kind !== 'ore' || !item.refine?.some(row => missing[row.mineralId])) continue
    const spec = residentRecipe(rt, 'refining', id, cache)
    if (!spec) continue
    const batches = Math.min(INDUSTRY_BATCH_LIMIT, Math.floor(stock.free(id) / spec.input[id]))
    if (batches) ores.push({ id, spec, batches, price: item.baseSellPriceIsk * spec.input[id] })
  }
  // 先处理来源最少的矿物，副产物冲抵后再决定下一炉。
  const choices = Object.keys(missing).filter(id => missing[id]).map(id => ({
    id, sources: ores.filter(o => o.spec.output[id]).sort((a, b) =>
      a.price / a.spec.output[id] - b.price / b.spec.output[id]),
  })).sort((a, b) => a.sources.length - b.sources.length)
  const offers = new Map<string, WorkOffer>()
  for (const { id, sources } of choices) {
    for (const ore of sources) {
      if (missing[id] <= 0) break
      const { spec, id: recipe } = ore
      let count = Math.min(ore.batches, Math.ceil(missing[id] / spec.output[id]))
      for (const k in spec.output) count = Math.min(count, Math.floor((Number.MAX_SAFE_INTEGER - rt.host.available(k)) / spec.output[k]))
      if (!count) continue
      ore.batches -= count
      for (const k in spec.output) if (missing[k]) missing[k] -= count * spec.output[k]
      const queued = offers.get(recipe)
      if (queued) queued.count += count
      else offers.set(recipe, { key: 'r:' + recipe, recipe, kind: 'refining', work: 'refine', count, cycleMs: spec.cycleMs })
    }
  }
  return [...offers.values()]
}

export function supplyOffers(rt: Runtime, ledger: SupplyLedger, reconcile = false): WorkOffer[] {
  const order = rt.g.orders?.supply
  if (!order) return []
  const stock = researchStock(rt, ledger, order.reserve)
  const cache = residentRecipes(rt)
  const needs: Amounts = {}, offers: WorkOffer[] = []
  const fromStock: WorkOffer[] = []
  for (const { id, target, short, free, onWay, planned } of researchCoverage(stock, order.demand)) {
    const units = Math.min(short, order.once ? order.once[id] ?? 0 : short)
    if (reconcile && order.once) {
      const left = Math.min(order.once[id] ?? 0, target - free)
      if (left > 0) order.once[id] = left
      else delete order.once[id]
    }
    if (!units || id === TRIAL_ITEM && stock.trialDue > 0 || stock.forecast(id).after < 0) continue
    const recipe = 'bp-' + id
    const spec = residentRecipe(rt, 'manufacturing', recipe, cache)
    if (!spec?.output[id]) continue
    const batch = spec.output[id]
    const batches = Math.min(INDUSTRY_BATCH_LIMIT, Math.ceil(units / batch),
      Math.floor((Number.MAX_SAFE_INTEGER - rt.host.available(id)) / batch))
    let count = batches
    for (const item in spec.input) count = Math.min(count, Math.floor(stock.free(item) / spec.input[item]))
    const offer: WorkOffer = { key: 'r:' + recipe, recipe, kind: 'manufacturing', work: 'make', count, cycleMs: spec.cycleMs }
    offers.push(offer)
    const permit = typeof order.refine === 'boolean' ? order.refine ? units : 0
      : Math.max(0, (order.refine[id] ?? 0) - free - onWay - planned)
    if (permit) addBill(needs, spec.input, Math.min(batches, Math.ceil(permit / batch)))
    else fromStock.push(offer)
  }
  // 两席权限不同时，先给获准炼矿的课题留出刚炼好的共用材料。
  if (order.refined) {
    for (const offer of fromStock) {
      const { input } = residentRecipe(rt, offer.kind, offer.recipe, cache)!
      for (const id in input) {
        const held = Math.min(needs[id] ?? 0, order.refined[id] ?? 0)
        offer.count = Math.min(offer.count, Math.floor(Math.max(0, stock.free(id) - held) / input[id]))
      }
    }
    if (reconcile) {
      for (const id in order.refined) {
        const left = Math.min(needs[id] ?? 0, order.refined[id], stock.free(id))
        if (left) order.refined[id] = left
        else delete order.refined[id]
      }
      if (!Object.keys(order.refined).length) delete order.refined
    }
  }
  if (reconcile && order.once && !Object.keys(order.once).length) setSupply(rt.g, undefined)
  if (Object.keys(needs).length) offers.push(...refineryOffers(rt, stock, needs, cache))
  return offers
}
