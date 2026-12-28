import { goodLockedReason, bmGateLocked, playerTradingGood } from '../market/access'
import { relayTradable } from '../market/relayLedger'
import { buyAtMarket, sellAtMarket } from '../market/trading'
import { hasLimitedSupply } from '../marketLimitedSupply'
import type { GameState, NpcMarketOrder } from '../state'
import type { PlayerStationGameRuntime } from './gameRuntime'
import type { StationTrade, TradeReason } from './trade'

type Runtime = PlayerStationGameRuntime
type Offer = { units: number; gross: number; reason?: TradeReason; best?: number }
const blocked = (reason: TradeReason, best?: number): Offer => ({ units: 0, gross: 0, reason, best })
function localBook(runtime: Runtime, id: string, selling: boolean) {
  const { state } = runtime
  return ((selling ? state.market.npcBuy : state.market.npcSell)[id] ?? [])
    .filter(o => !o.bm && !o.relay && relayTradable(state, o) && Number.isSafeInteger(o.price) && o.price > 0 && Number.isSafeInteger(o.qty))
}

export function tradeQuote(runtime: Runtime, plan: StationTrade, requested: number): Offer {
  const id = plan.itemId, selling = plan.kind === 'surplus', { state, ctx } = runtime
  const def = ctx.marketGoods.get(id)
  if (!def || def.refId !== id || def.kind !== 'item' || !playerTradingGood(ctx, def)
    || hasLimitedSupply(def) || (selling ? def.playerSellable === false : def.playerBuyable === false)) return blocked('item')
  if (goodLockedReason(state, def) || !selling && bmGateLocked(state, def)) return blocked('standing')
  const book = localBook(runtime, id, selling).sort((a, b) => selling ? b.price - a.price : a.price - b.price)
  if (!state.market.pools[id] || !book.length) return blocked(selling ? 'demand' : 'supply')
  const best = book[0].price
  const remaining = plan.budget - plan.gross
  const limit = selling ? remaining : Math.min(remaining, state.wallet.isk)
  let units = 0, gross = 0
  let reason: TradeReason = selling ? 'demand' : 'supply'
  for (const o of book) {
    if (selling ? o.price < plan.price : o.price > plan.price) { reason = 'price'; break }
    const take = Math.min(o.qty, requested - units, Math.floor((limit - gross) / o.price))
    if (take < 1) { reason = remaining <= limit ? 'budget' : 'funds'; break }
    units += take
    gross += take * o.price
    if (units >= requested) break
    if (take < o.qty) { reason = remaining <= limit ? 'budget' : 'funds'; break }
  }
  return units > 0 ? { units, gross, best } : blocked(reason, best)
}

// 仅让市场撮合本次装运的本地挂单。未成交货不转挂单，玩家自己的托管、远端报价和其他商品原样保留。
export function fillStationTrade(runtime: Runtime, plan: StationTrade, requested: number) {
  const offer = tradeQuote(runtime, plan, requested)
  if (!offer.units) return { ...offer, amount: 0 }
  const id = plan.itemId, selling = plan.kind === 'surplus', { state, ctx } = runtime
  const side = selling ? 'npcBuy' : 'npcSell', original = state.market[side][id]
  const copies = new Map<NpcMarketOrder, NpcMarketOrder>(localBook(runtime, id, selling).map(o => [o, { ...o }]))
  const scratch: GameState = {
    ...state, orders: [], escrowItems: selling ? { [id]: offer.units } : {}, warehouse: { items: {} },
    logs: [...state.logs], firstStats: { ...state.firstStats }, wallet: { ...state.wallet },
    market: {
      pools: { [id]: { ...state.market.pools[id] } }, digest: {}, priceHistory: {},
      npcBuy: {}, npcSell: {}, [side]: { [id]: [...copies.values()] },
      orderSeq: state.market.orderSeq, lastTickGameMs: state.market.lastTickGameMs,
    },
  }
  const local = { ...ctx, marketGoods: new Map([[id, ctx.marketGoods.get(id)!]]) }
  const fill = selling ? sellAtMarket(scratch, local, id, offer.units) : buyAtMarket(scratch, local, id, offer.units)
  if (fill.remaining || scratch.orders.length || !Number.isSafeInteger(fill.total)
    || !Number.isSafeInteger(plan.amount + fill.total)
    || !selling && (offer.gross !== fill.total || scratch.warehouse.items[id] !== offer.units)
    || !Number.isFinite(scratch.wallet.isk) || scratch.wallet.isk > Number.MAX_SAFE_INTEGER) return { ...blocked('budget'), amount: 0 }
  const orders = original.map(o => copies.get(o) ?? o).filter(o => o.qty > 0)
  state.market = { ...state.market, pools: { ...state.market.pools, [id]: scratch.market.pools[id] },
    [side]: { ...state.market[side], [id]: orders } }
  state.wallet = scratch.wallet
  state.logs = scratch.logs
  state.firstStats = scratch.firstStats
  return { ...offer, amount: fill.total }
}
