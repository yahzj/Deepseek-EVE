import type { SimContext } from '../types'
import { marketGoodOf } from '../market/access'
import type { FrontierItems, FrontierView } from './frontierModel'

function marketValue(ctx: SimContext, items: FrontierItems) {
  let total = 0
  for (const [id, amount] of Object.entries(items)) {
    if (amount === 0) continue
    const kind = ctx.modules.has(id) ? 'module' : 'item'
    const direct = ctx.marketGoods.get(id)
    const good = direct?.kind === kind && direct.refId === id ? direct : marketGoodOf(ctx, kind, id)
    if (!good || !Number.isSafeInteger(good.basePrice) || good.basePrice <= 0 || !Number.isSafeInteger(amount) || amount < 0) return
    total += amount * good.basePrice
    if (!Number.isSafeInteger(total)) return
  }
  return total
}

export function frontierSettlement(ctx: SimContext, totals: Pick<FrontierView['totals'], 'loot' | 'spent'>) {
  const value = marketValue(ctx, totals.loot)
  const cost = marketValue(ctx, totals.spent)
  const net = value !== undefined && cost !== undefined ? value - cost : undefined
  return { value, cost, net }
}
