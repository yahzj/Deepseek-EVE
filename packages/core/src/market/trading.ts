import { ceilFinalQuantity } from '../quantity'
import { bumpFirst } from '../firstTasks'
import { addLog } from '../state'
import type { GameState } from '../state'
import type { SimContext } from '../types'
import type { CommandResult } from '../engine'
import { consumeLimitedSupply, limitedSupplyAvailable } from '../marketLimitedSupply'
import { ensureMarket } from './initialize'
import { bumpFirstMarketTrade, goodName } from './labels'
import { sellStandingMult, marketSellSkillMult, netAfterTax, levelOf } from './pricing'
import { pushSellOrder, placeBuyOrder } from './orders'
import { goodLockedReason, bmGateLocked, marketGoodOf, playerTradingGood } from './access'
import { relayAvailableQty, relayTradable, recordRelayFill } from './relayLedger'
import { depositGood } from './stock'
import { marketQuote } from './view'

export function sellAtMarket(
  state: GameState,
  ctx: SimContext,
  goodKey: string,
  qty: number,
): { sold: number; total: number; avg: number; remaining: number } {
  ensureMarket(state, ctx)
  const mk = state.market
  const def = ctx.marketGoods.get(goodKey)
  if (!def || !playerTradingGood(ctx, def) || qty <= 0) return { sold: 0, total: 0, avg: 0, remaining: qty }
  let remaining = qty
  let total = 0
  const fillPrices: number[] = []
  let npcSold = 0
  const buyList = mk.npcBuy[goodKey] ?? []
  const sorted = [...buyList].sort((a, b) => b.price - a.price)
  for (const npc of sorted) {
    if (remaining <= 0) break
    if (!relayTradable(state, npc) || (!npc.relay && def.playerSellable === false)) continue
    const take = Math.min(remaining, relayAvailableQty(state, npc))
    const idx = buyList.indexOf(npc)
    if (idx < 0) continue
    total += take * npc.price
    fillPrices.push(npc.price)
    remaining -= take
    recordRelayFill(state, npc, take)
    if (!npc.relay) npcSold += take
    npc.qty -= take
    if (npc.qty <= 0) buyList.splice(idx, 1)
  }
  const sold = qty - remaining
  if (sold > 0) bumpFirstMarketTrade(state)
  const mult = sellStandingMult(state, def) * marketSellSkillMult(state, def.kind)
  const gross = ceilFinalQuantity(total * mult)
  const net = netAfterTax(state, ctx, gross)
  const tax = gross - net
  state.wallet.isk += net
  bumpFirst(state, 'marketIncome', net)
  state.escrowItems[goodKey] = Math.max(0, (state.escrowItems[goodKey] ?? 0) - sold)
  const pool = mk.pools[goodKey]
  if (pool) {
    pool.netVol -= npcSold
    if (def.poolTarget && def.poolTarget > 0) pool.q += npcSold
  }
  if (sold > 0) {
    const text =
      `市价售出 ${goodName(ctx, goodKey)}×${sold.toLocaleString('zh-CN')}（税后入账 ${net.toLocaleString('zh-CN')} 信用点，${fillPrices.length} 笔）` +
      `${mult > 1 ? '（含协会声望加成）' : ''}${tax > 0 ? `，贸易税 ${tax.toLocaleString('zh-CN')} 信用点` : ''}。`
    const params = {
      p1: goodName(ctx, goodKey),
      p2: sold.toLocaleString('zh-CN'),
      p3: net.toLocaleString('zh-CN'),
      p4: fillPrices.length.toLocaleString('zh-CN'),
    }
    const id = mult > 1 ? 'core.market.038' : 'core.market.040'
    if (tax > 0) addLog(state, 'trade', text, id, { ...params, p5Id: 'core.market.037', p5p1: tax.toLocaleString('zh-CN') })
    else addLog(state, 'trade', text, id, params)
  }
  if (remaining > 0 && sold > 0) {
    const edge = fillPrices[fillPrices.length - 1]!
    pushSellOrder(state, goodKey, edge, remaining)
    addLog(
      state,
      'trade',
      // ⟪文案调整 2026-12-23⟫ 分开说明已成交与转挂单的数量。
      `已按市价卖出 ${sold.toLocaleString('zh-CN')}，暂无更多收购单。剩余 ${remaining.toLocaleString('zh-CN')} 已自动挂为限价卖单，挂单免费。`,
      'core.market.022',
      { p1: sold.toLocaleString('zh-CN'), p2: remaining.toLocaleString('zh-CN') },
    )
  } else if (remaining > 0) {
    addLog(state, 'trade', '市场收购簿为空，暂时无人收购——可挂限价卖单等收购单浮现。', 'core.market.019')
  }
  return { sold, total: net, avg: sold > 0 ? Math.round(net / sold) : 0, remaining }
}

export function buyAtMarket(
  state: GameState,
  ctx: SimContext,
  goodKey: string,
  qty: number,
): {
  bought: number
  total: number
  avg: number
  remaining: number
  shipUid: string | null
  blocked?: 'no-stock' | 'insufficient-isk' | 'standing' | 'not-buyable'
} {
  ensureMarket(state, ctx)
  const mk = state.market
  const def = ctx.marketGoods.get(goodKey)
  if (!def || !playerTradingGood(ctx, def) || qty <= 0) return { bought: 0, total: 0, avg: 0, remaining: qty, shipUid: null, blocked: 'no-stock' }
  if (goodLockedReason(state, def) !== null) {
    return { bought: 0, total: 0, avg: 0, remaining: qty, shipUid: null, blocked: 'standing' }
  }
  if (def.playerBuyable === false && !(mk.npcSell[goodKey] ?? []).some(o => o.relay && relayTradable(state, o))) {
    return { bought: 0, total: 0, avg: 0, remaining: qty, shipUid: null, blocked: 'not-buyable' }
  }
  const bmLock = bmGateLocked(state, def)
  let remaining = qty
  let total = 0
  let npcBought = 0
  let shipUid: string | null = null
  let blocked: 'no-stock' | 'insufficient-isk' | 'standing' | undefined =
    (mk.npcSell[goodKey] ?? []).length === 0 ? 'no-stock' : undefined
  const sellList = mk.npcSell[goodKey] ?? []
  const sorted = [...sellList].sort((a, b) => a.price - b.price)
  for (const npc of sorted) {
    if (remaining <= 0) break
    if (!relayTradable(state, npc) || (!npc.relay && def.playerBuyable === false)) continue
    if (bmLock && (npc.relay || !npc.bm)) {
      blocked = 'standing'
      continue
    }
    const take = Math.min(remaining, relayAvailableQty(state, npc), npc.relay ? Infinity : limitedSupplyAvailable(mk.pools[goodKey], def), def.kind === 'ship' ? 50 : Infinity)
    if (take <= 0) continue
    const value = take * npc.price
    if (state.wallet.isk < value) {
      blocked = 'insufficient-isk'
      break
    }
    const idx = sellList.indexOf(npc)
    if (idx < 0) continue
    state.wallet.isk -= value
    if (!npc.relay) {
      consumeLimitedSupply(mk.pools[goodKey], def, take, state.gameMs)
      npcBought += take
    }
    recordRelayFill(state, npc, take)
    total += value
    remaining -= take
    const depUid = depositGood(state, ctx, goodKey, take)
    if (depUid) shipUid = depUid
    npc.qty -= take
    if (npc.qty <= 0) sellList.splice(idx, 1)
  }
  const bought = qty - remaining
  if (bought > 0) bumpFirstMarketTrade(state)
  const pool = mk.pools[goodKey]
  if (pool) {
    pool.netVol += npcBought
    if (def.poolTarget && def.poolTarget > 0) pool.q = Math.max(0, pool.q - npcBought)
  }
  if (bought > 0) {
    addLog(
      state,
      'trade',
      `市价购入 ${goodName(ctx, goodKey)}×${bought.toLocaleString('zh-CN')}（${total.toLocaleString('zh-CN')} 信用点）。`,
      'core.market.023',
      { p1: goodName(ctx, goodKey), p2: bought.toLocaleString('zh-CN'), p3: total.toLocaleString('zh-CN') },
    )
  }
  if (remaining > 0) {
    if (bmLock && bought === 0) {
      addLog(state, 'trade', `常驻供应待「深空工业协会」声望 ${def.bmStanding} 解锁。`, 'core.market.020', {
        p1: def.bmStanding ?? 0,
      })
    } else {
      addLog(
        state,
        'trade',
        `市价买入成交 ${bought.toLocaleString('zh-CN')} 后供应簿吃穿，剩余 ${remaining.toLocaleString('zh-CN')}——可稍等补给或挂限价买单。`,
        'core.market.024',
        { p1: bought.toLocaleString('zh-CN'), p2: remaining.toLocaleString('zh-CN') },
      )
    }
  }
  const reason = bought >= qty ? undefined : bought > 0 ? 'no-stock' : (blocked ?? 'no-stock')
  return { bought, total, avg: bought > 0 ? Math.round(total / bought) : 0, remaining, shipUid, ...(reason ? { blocked: reason } : {}) }
}

export function buyBasicAiCore(state: GameState, ctx: SimContext): CommandResult {
  const good = marketGoodOf(ctx, 'aicore', 'basic')
  if (!good) return { ok: false, error: '基础 AI 核心暂未在市场流通。', errorId: 'core.ai.001' }
  const quote = marketQuote(state, ctx, good.key)
  const ask = quote.sell ?? ceilFinalQuantity(levelOf(state, ctx, good.key) * 1.06)
  if (state.wallet.isk < ask) {
    return {
      ok: false,
      error: `信用点不足：基础 AI 核心约 ${ask.toLocaleString('zh-CN')} 信用点（现有 ${state.wallet.isk.toLocaleString('zh-CN')}）。`,
      errorId: 'core.market.047',
      errorParams: { p1: ask.toLocaleString('zh-CN'), p2: state.wallet.isk.toLocaleString('zh-CN') },
    }
  }
  if (quote.sell !== undefined) {
    const res = buyAtMarket(state, ctx, good.key, 1)
    if (res.bought > 0) {
      addLog(
        state,
        'trade',
        `已购入 基础 AI 核心（市场价 ${res.total.toLocaleString('zh-CN')} 信用点）。AI 核心 = 你的分身，可指派给闲置舰船。`,
        'core.ai.009',
        { p1: res.total.toLocaleString('zh-CN') },
      )
      return { ok: true }
    }
  }
  const order = placeBuyOrder(state, ctx, good.key, ask, 1)
  if (!order) return { ok: false, error: '挂收购单失败（钱包余额不足或订单无法成立）。', errorId: 'core.ai.002' }
  addLog(
    state,
    'trade',
    `基础 AI 核心供应簿暂时被买空——已自动挂收购单 @ ${order.price.toLocaleString('zh-CN')} 信用点，到货自动入核心库（可随时撤销）。`,
    'core.ai.010',
    { p1: order.price.toLocaleString('zh-CN') },
  )
  return { ok: true }
}
