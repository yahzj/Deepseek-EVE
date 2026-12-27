import { MAX_SHARE_UNITS, SHARE_UNITS } from '../format'
import { tr } from '../../../i18n/locale'

export interface PoolTier {
  credits: number
  units: number
  qtyText: string
}

export interface PoolTrade {
  id: number
  ts: number
  side: 'buy' | 'sell'
  units: number
  cash: number
  fee: number
  price: number
}

export interface PoolQuote {
  tierMatching?: boolean
  enabled: boolean
  code: string
  shareReserveUnits?: number
  shareReserveText?: string
  cashReserve?: number
  price?: number
  feeBp?: number
  tiers?: PoolTier[]
  trades?: PoolTrade[]
  updatedAt?: number
}

export interface PoolTradeResult {
  pool?: PoolQuote
  code: string
  side: 'buy' | 'sell'
  units: number
  unitsText: string
  cash: number
  cashDelta: number
  fee: number
  price: number
  replayed?: boolean
}

export interface PoolBuyQuote {
  units: number
  fee: number
  price: number
  averagePrice: number
}

export interface PoolSellQuote {
  gross: number
  fee: number
  payout: number
  averagePrice: number
  price: number
}

export function validPool(value: unknown): value is PoolQuote {
  if (!value || typeof value !== 'object') return false
  const pool = value as Partial<PoolQuote>
  if (typeof pool.enabled !== 'boolean') return false
  if (!pool.enabled) return true
  return (
    typeof pool.code === 'string' &&
    Number.isSafeInteger(pool.shareReserveUnits) &&
    pool.shareReserveUnits! > 0 &&
    Number.isSafeInteger(pool.cashReserve) &&
    pool.cashReserve! > 0 &&
    Number.isSafeInteger(pool.price) &&
    pool.price! > 0 &&
    Number.isFinite(pool.feeBp) &&
    pool.feeBp! >= 0 &&
    Array.isArray(pool.tiers) &&
    Array.isArray(pool.trades)
  )
}

function safeNumber(value: bigint): number {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) return NaN
  return Number(value)
}

export function quotePoolBuy(pool: PoolQuote, budget: number): PoolBuyQuote | null {
  if (
    !pool.enabled ||
    !Number.isSafeInteger(budget) ||
    budget <= 0 ||
    !Number.isSafeInteger(pool.shareReserveUnits) ||
    !Number.isSafeInteger(pool.cashReserve) ||
    !Number.isFinite(pool.feeBp)
  )
    return null
  const shares = BigInt(pool.shareReserveUnits!)
  const cash = BigInt(pool.cashReserve!)
  const gross = BigInt(budget)
  const feeAmount = (gross * BigInt(pool.feeBp!)) / 10_000n
  const net = gross - feeAmount
  if (net <= 0n || shares <= 1n) return null
  const units = (shares * net) / (cash + net)
  if (units <= 0n || units >= shares) return null
  const remainingShares = shares - units
  const remainingCash = cash + net + feeAmount
  const price = (remainingCash * BigInt(SHARE_UNITS)) / remainingShares
  const averagePrice = (net * BigInt(SHARE_UNITS) + units - 1n) / units
  const out = {
    units: safeNumber(units),
    fee: safeNumber(feeAmount),
    price: safeNumber(price),
    averagePrice: safeNumber(averagePrice),
  }
  return Object.values(out).every(Number.isFinite) ? out : null
}

export function quotePoolSell(pool: PoolQuote, units: number): PoolSellQuote | null {
  if (
    !pool.enabled ||
    !Number.isSafeInteger(units) ||
    units <= 0 ||
    units > MAX_SHARE_UNITS ||
    !Number.isSafeInteger(pool.shareReserveUnits) ||
    !Number.isSafeInteger(pool.cashReserve) ||
    !Number.isFinite(pool.feeBp)
  )
    return null
  const shares = BigInt(pool.shareReserveUnits!)
  const cash = BigInt(pool.cashReserve!)
  const stake = BigInt(units)
  const gross = (cash * stake) / (shares + stake)
  if (gross <= 0n || gross >= cash) return null
  const feeAmount = (gross * BigInt(pool.feeBp!)) / 10_000n
  const payout = gross - feeAmount
  if (payout <= 0n) return null
  const averagePrice = (gross * BigInt(SHARE_UNITS) + stake - 1n) / stake
  const price = ((cash - gross + feeAmount) * BigInt(SHARE_UNITS)) / (shares + stake)
  const out = {
    gross: safeNumber(gross),
    fee: safeNumber(feeAmount),
    payout: safeNumber(payout),
    averagePrice: safeNumber(averagePrice),
    price: safeNumber(price),
  }
  return Object.values(out).every(Number.isFinite) ? out : null
}

export function stakeUnits(entry: { qty: number; units?: number }): number {
  if (Number.isSafeInteger(entry.units) && entry.units! > 0) return entry.units!
  if (Number.isFinite(entry.qty) && entry.qty > 0) return Math.round(entry.qty * SHARE_UNITS)
  return 0
}

export function reportDelta(report: { delta: number; units?: number }): number {
  return Number.isSafeInteger(report.units) && report.units! > 0 ? report.delta / SHARE_UNITS : report.delta
}

export function budgetForUnits(pool: PoolQuote, target: number): number {
  if (!Number.isSafeInteger(target) || target <= 0 || target >= (pool.shareReserveUnits ?? 0)) return NaN
  const fits = (budget: number) => (quotePoolBuy(pool, budget)?.units ?? 0) >= target
  let low = 1
  let high = 500_000_000_000
  if (!fits(high)) return NaN
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (fits(mid)) high = mid
    else low = mid + 1
  }
  return low
}

export function poolTierLabel(credits: number): string {
  if (!Number.isFinite(credits) || credits <= 0) return '—'
  if (credits >= 100_000_000) {
    const value = credits / 100_000_000
    return tr('ui.stockPool.052', { p1: Number.isInteger(value) ? value : value.toFixed(2) })
  }
  if (credits >= 10_000) {
    const value = credits / 10_000
    return tr('ui.stockPool.051', { p1: Number.isInteger(value) ? value : value.toFixed(2) })
  }
  return String(credits)
}
