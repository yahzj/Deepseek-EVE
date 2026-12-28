import type { PlayerStationGame } from './gameTypes'
import { CONTRACT_TYPES, contractPayment, contractSchedule } from './contractModel'
import { ATLAS_COUNT, ATLAS_FEE } from './fieldAtlas'

function reviewed(g?: PlayerStationGame) {
  const a = g?.field?.atlas
  return a ? (a.period - 1) * ATLAS_COUNT + a.done : 0
}

export function workshopSnapshot(g?: PlayerStationGame) {
  const order = g?.contract
  const route = g?.association?.route
  const schedule = order && route && contractSchedule(order, route)
  const operations = order?.batches.reduce((n, b) => n + b.inspect + b.parts + b.assemble, 0) ?? 0
  const work = g?.orders?.list.map(({ id, batchesDone, batches, maintain }) =>
    ({ id, done: batchesDone, batches, maintain }))
  return { work, paid: schedule?.paid ?? 0, received: schedule?.received ?? 0, operations,
    fees: g?.field?.fees ?? 0, savedMs: g?.field?.savedMs ?? 0, reviews: reviewed(g) }
}

export function workshopChanges(before: ReturnType<typeof workshopSnapshot>, g: PlayerStationGame) {
  let batches = 0, completed = 0, replenished = 0
  const current = new Map(g.orders?.list.map(order => [order.id, order]))
  for (const old of before.work ?? []) {
    const now = current.get(old.id)
    if (!now && !old.maintain) completed++
    const added = Math.max(0, (now?.batchesDone ?? old.batches ?? old.done) - old.done)
    if (old.maintain) replenished += added
    else if (now) batches += added
  }
  let delivered = 0, income = 0, finished = false
  let received = 0, operations = 0, pending = 0
  const c = g.contract, route = g.association?.route
  if (c && route) {
    const plan = contractSchedule(c, route)
    for (let i = before.paid; i < plan.paid; i++) {
      delivered += plan.units
      income += contractPayment(c.type, c.batches[i], plan.units)
    }
    finished = plan.finished && delivered > 0
    const after = workshopSnapshot(g)
    received = Math.max(0, after.received - before.received) * plan.units
    operations = Math.max(0, after.operations - before.operations)
    const required = CONTRACT_TYPES[c.type].assemble * plan.units
    pending = c.batches.slice(plan.paid).filter(batch => batch.assemble === required).length * plan.units
  }
  const fees = Math.max(0, (g.field?.fees ?? 0) - before.fees)
  const savedMs = Math.max(0, (g.field?.savedMs ?? 0) - before.savedMs)
  const reviews = Math.max(0, reviewed(g) - before.reviews)
  if (completed || batches || replenished || delivered || received || operations || reviews || savedMs || fees) {
    return { completed, batches, replenished, delivered, income, finished, received, operations, pending,
      fees, savedMs, reviews, reviewIncome: reviews * ATLAS_FEE }
  }
}
