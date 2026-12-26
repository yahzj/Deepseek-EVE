import { isEn } from '../../i18n/locale'

export function money(n: number): string {
  if (!Number.isFinite(n)) return '—'
  return Math.round(n).toLocaleString('zh-CN')
}


export function pnlMoney(n: number): string {
  if (!Number.isFinite(n)) return '—'
  const formatted = Math.abs(Math.round(n)).toLocaleString('zh-CN')
  if (n > 0) return `+${formatted}`
  if (n < 0) return `-${formatted}`
  return '0'
}

export function amount(n: number): string {
  if (!Number.isFinite(n)) return '—'
  return n.toLocaleString('zh-CN', { maximumFractionDigits: 6 })
}

export const SHARE_UNITS = 1_000_000
export const MAX_SHARE_UNITS = 10_000_000 * SHARE_UNITS

export function shareUnits(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > 10_000_000) return NaN
  const units = Math.round(value * SHARE_UNITS)
  return Number.isSafeInteger(units) && units <= MAX_SHARE_UNITS ? units : NaN
}

export function parseShareUnits(raw: string): number {
  const value = raw.trim()
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(value)
  if (!match) return NaN
  const whole = Number(match[1])
  const frac = Number((match[2] ?? '').padEnd(6, '0'))
  if (!Number.isSafeInteger(whole) || whole > 10_000_000) return NaN
  const units = whole * SHARE_UNITS + frac
  return Number.isSafeInteger(units) && units <= MAX_SHARE_UNITS ? units : NaN
}

export function formatShareUnits(units: number): string {
  if (!Number.isSafeInteger(units) || units < 0) return '—'
  return amount(units / SHARE_UNITS)
}

export function shareUnitsText(units: number): string {
  if (!Number.isSafeInteger(units) || units < 0 || units > MAX_SHARE_UNITS) return ''
  const whole = Math.floor(units / SHARE_UNITS)
  const frac = String(units % SHARE_UNITS).padStart(6, '0').replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : String(whole)
}

export function price(n: number): string {
  if (!Number.isFinite(n)) return '—'
  return Math.round(n).toLocaleString('zh-CN')
}

export function pct(n: number): string {
  if (!Number.isFinite(n)) return '—'
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`
}

export function pctAbs(n: number): string {
  if (!Number.isFinite(n)) return '—'
  return `${Math.abs(n).toFixed(2)}%`
}

export function clock(ts: number): string {
  const d = new Date(ts)
  const p2 = (n: number): string => (n < 10 ? `0${n}` : String(n))
  return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`
}

export function shortTime(ts: number): string {
  const d = new Date(ts)
  const p2 = (n: number): string => (n < 10 ? `0${n}` : String(n))
  return `${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`
}

export function round(n: number, digits = 2): number {
  const f = 10 ** digits
  return Math.round(n * f) / f
}

export function periodIndex(roundNo: number, roundSec = 300): number {
  if (!Number.isFinite(roundNo) || roundNo <= 0 || roundSec <= 0) return 0
  const startSec = roundNo * roundSec
  const dayStart = Math.floor(startSec / 86400) * 86400
  return Math.floor((startSec - dayStart) / roundSec) + 1
}

export function turnover(n: number): string {
  const unit = isEn() ? ' Credits' : ' 信用点'
  if (!Number.isFinite(n) || n <= 0) return `0${unit}`
  if (n >= 1e9) return `${Math.round(n / 1e9).toLocaleString('zh-CN')}B${unit}`
  if (n >= 1e6) return `${Math.round(n / 1e6).toLocaleString('zh-CN')}M${unit}`
  if (n >= 1e3) return `${Math.round(n / 1e3).toLocaleString('zh-CN')}K${unit}`
  return `${Math.round(n).toLocaleString('zh-CN')}${unit}`
}

export function creditUnit(): string {
  return isEn() ? 'Credits' : '信用点'
}
