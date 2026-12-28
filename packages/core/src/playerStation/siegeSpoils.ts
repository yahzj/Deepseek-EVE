import { AMMO_IDS } from '../combat/player/factors'
import { marketGoodOf } from '../market/access'
import type { PlayerStationGameRuntime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'

type BatchState = 'unsecured' | 'pending' | 'collected'
export interface SiegeSpoils {
  batches: BatchState[]
}

const PER_FRONT = 12
const FINAL_START = 3 * PER_FRONT
const TOTAL = FINAL_START + 4
const MAX_VALUE = 1_280_000
const ARMOR = 'part-armor-plate'
const CHIP = 'part-qchip'
const AMMO = Object.values(AMMO_IDS)

// 商路、增援、近站各占连续 12 批。末战依次为预警、登陆、设施、旗舰。
export function newSpoils(): SiegeSpoils {
  return { batches: Array<BatchState>(TOTAL).fill('unsecured') }
}

export function cleanSpoils(raw: unknown, g: PlayerStationGame): SiegeSpoils {
  if (raw === undefined) return newSpoils()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !('batches' in raw)
    || !Object.hasOwn(raw, 'batches') || Object.keys(raw).length !== 1
    || !Array.isArray(raw.batches) || raw.batches.length !== TOTAL || Object.keys(raw.batches).length !== TOTAL) {
    throw new Error('Invalid station siege spoils')
  }
  const batches = [...raw.batches]
  // 缺少战役的旧档只能有空账。有战役时由 cleanWar 核对每个批号。
  if (batches.some(s => s !== 'unsecured' && s !== 'pending' && s !== 'collected')
    || (!g.siege?.war && batches.some(s => s !== 'unsecured'))) {
    throw new Error('Invalid station siege spoils')
  }
  return { batches }
}

// 只有战役结算实际夺取的批次，提前截断与正常交战共用编号。
export function earnSpoils(rt: PlayerStationGameRuntime, batch: number): void {
  if (!Number.isSafeInteger(batch) || batch < 0 || batch >= TOTAL) return
  const { batches } = rt.g.siege.spoils
  if (batches[batch] === 'unsecured') batches[batch] = 'pending'
}

export function spoilsNext(_rt: PlayerStationGameRuntime): number {
  return Infinity
}

export function reconcileSpoils(_rt: PlayerStationGameRuntime): void {
  // 军需只随战役结算和手动取回变化。离线、清源和解除威胁都不补发。
}

function goods(count: number) {
  return { [ARMOR]: 100 * count, [CHIP]: 10 * count }
}

function countBatches(batches: BatchState[]) {
  const pending = batches.filter(s => s === 'pending').length
  const collected = batches.filter(s => s === 'collected').length
  return { pending, collected, secured: pending + collected, total: batches.length }
}

export function spoilsView(rt: PlayerStationGameRuntime) {
  const { batches } = rt.g.siege.spoils
  const { sources } = rt.g.security
  const counts = countBatches(batches)
  const front = (i: number) => countBatches(batches.slice(i * PER_FRONT, (i + 1) * PER_FRONT))
  const final = batches.slice(FINAL_START)
  return {
    ...counts,
    // 首次解除沿用战役或旧档清源证据，不随军需取回而消耗。
    resolved: rt.g.siege.war.resolved || (sources.length === 3 && sources.every(s => s.cleared)),
    perBatch: goods(1), pendingGoods: goods(counts.pending),
    trade: front(0), supply: front(1), near: front(2), final: countBatches(final), objectives: final,
  }
}

function unitPrice(rt: PlayerStationGameRuntime, id: string) {
  if (!rt.ctx.items.has(id)) return
  const entry = rt.ctx.marketGoods.get(id)
  const good = entry?.kind === 'item' && entry.refId === id ? entry : marketGoodOf(rt.ctx, 'item', id)
  if (good && Number.isSafeInteger(good.basePrice) && good.basePrice > 0) return good.basePrice
}

function valueOf(rt: PlayerStationGameRuntime, items: Record<string, number>) {
  let total = 0
  for (const [id, n] of Object.entries(items)) {
    if (n === 0) continue
    const price = unitPrice(rt, id)
    if (!price || !Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(total + n * price)) return
    total += n * price
  }
  return total
}

function ordinaryAmmo(rt: PlayerStationGameRuntime) {
  return AMMO.flatMap(id => {
    const price = unitPrice(rt, id)
    return price && rt.ctx.items.get(id)?.kind === 'ammo' ? [{ id, price }] : []
  })
}

export function ordinaryAmmoBudget(rt: PlayerStationGameRuntime, rounds: number) {
  if (!Number.isSafeInteger(rounds) || rounds <= 0) return
  const costs = ordinaryAmmo(rt).map(({ price }) => price * rounds)
  if (costs.length !== AMMO.length || !costs.every(Number.isSafeInteger)) return
  return { min: Math.min(...costs), max: Math.max(...costs) }
}

function rearmBill(items: ReturnType<typeof goods>, armorPrice: number, chipPrice: number,
  value: number, id: string, price: number) {
  if (price > value) return
  // 一发值 P 时，P 件同种材料总能整换成弹药。只需在两种余料都不足 P 件的组合中找最小余值。
  let best = value
  let bill: Record<string, number> | undefined
  for (let plates = 0; plates <= items[ARMOR] && plates < price && plates * armorPrice < best; plates++) {
    for (let chips = 0; chips <= items[CHIP] && chips < price; chips++) {
      const rest = plates * armorPrice + chips * chipPrice
      if (rest >= best) break
      if ((value - rest) % price !== 0) continue
      best = rest
      bill = { [id]: (value - rest) / price }
      if (plates) bill[ARMOR] = plates
      if (chips) bill[CHIP] = chips
    }
  }
  return bill
}

// 只用缴获批号计收益。取回和重新授权都不改变累计实耗，也不需要旧档补记领取方式。
export function spoilsSettlement(rt: PlayerStationGameRuntime) {
  const view = spoilsView(rt)
  const armorPrice = unitPrice(rt, ARMOR), chipPrice = unitPrice(rt, CHIP)
  const batch = armorPrice && chipPrice && view.perBatch[ARMOR] * armorPrice + view.perBatch[CHIP] * chipPrice
  const batchValue = batch && batch * TOTAL <= MAX_VALUE ? batch : undefined
  const securedValue = batchValue && batchValue * view.secured
  const pendingValue = batchValue && batchValue * view.pending
  const spentValue = valueOf(rt, rt.g.siege.spent)
  const netValue = securedValue !== undefined && spentValue !== undefined ? securedValue - spentValue : undefined
  const options = pendingValue && armorPrice && chipPrice ? ordinaryAmmo(rt).flatMap(({ id, price }) => {
    const bill = rearmBill(view.pendingGoods, armorPrice, chipPrice, pendingValue, id, price)
    return bill ? [{ id, price, bill }] : []
  }) : []
  return { ...view, securedValue, pendingValue, spentValue, netValue, options,
    collectedValue: batchValue && batchValue * view.collected, totalValue: batchValue && batchValue * TOTAL }
}

export function spoilsCommand(rt: PlayerStationGameRuntime, action: Record<string, unknown>) {
  if (!action || Array.isArray(action) || !Object.hasOwn(action, 'kind') || action.kind !== 'spoils-collect'
    || Object.keys(action).some(key => key !== 'kind' && key !== 'ammo')) {
    return { ok: false, reason: 'invalid-action' } as const
  }
  const ammo = action.ammo
  if ('ammo' in action && (!Object.hasOwn(action, 'ammo') || typeof ammo !== 'string' || !AMMO.includes(ammo))) {
    return { ok: false, reason: 'invalid-action' } as const
  }
  const ledger = rt.g.siege.spoils
  if (ledger.batches.length !== TOTAL) return { ok: false, reason: 'invalid-action' } as const
  const { pendingValue, pendingGoods, options } = spoilsSettlement(rt)
  if (!pendingValue) return { ok: false, reason: 'requirements' } as const

  // 共仓对整单先校验再入库，入库成功后才销账。
  const bill = ammo === undefined ? pendingGoods : options.find(option => option.id === ammo)?.bill
  if (!bill || valueOf(rt, bill) !== pendingValue || Object.entries(bill).some(([id, n]) => {
    const stock = rt.host.available(id)
    return stock < 0 || !Number.isSafeInteger(stock) || !Number.isSafeInteger(stock + n)
  })) {
    return { ok: false, reason: 'requirements' } as const
  }
  rt.host.give(bill)
  ledger.batches = ledger.batches.map(s => s === 'pending' ? 'collected' : s)
  return { ok: true } as const
}
