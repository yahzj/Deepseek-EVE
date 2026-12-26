import type { ExchangeSnapshot } from '../client'
import type { BotConfig, DuelEntry, DuelReport, DuelView, Layout, Seat, StopLimits, Votes } from './duelTypes'

export const seats = [0, 1, 2] as const
export const limitNames = ['lossLimit', 'netLimit', 'drawdownLimit', 'streakLimit', 'roundLimit'] as const
export const maxShares = 10_000_000
export const defaultLayout: Layout = { votes: [2, 1, 2], insider: 1 }
export const spareLayout: Layout = { votes: [1, 3, 1], insider: 0 }

export function natural(value: string): number {
  if (!/^\d+$/.test(value)) return NaN
  const n = Number(value)
  return Number.isSafeInteger(n) && n <= maxShares ? n : NaN
}

export function sharesOf(snap: ExchangeSnapshot, code: string) {
  const h = snap.account.holdings.find((item) => item.code === code)
  const total = Math.max(0, Math.floor(h?.qty ?? 0))
  const available = Math.max(0, Math.min(total, Math.floor(h?.ownedQty ?? h?.availableQty ?? total)))
  const pending = snap.orders.some(
    (o) =>
      o.code === code &&
      o.side === 'buy' &&
      !o.reduceOnly &&
      !o.short &&
      o.leverage <= 1 &&
      o.qtyRemaining > 0 &&
      ['queued', 'open', 'partial'].includes(o.status),
  )
  return { available, total, pending }
}

export function votesLeft(layout: Layout): number {
  return 5 - layout.votes.reduce((sum, n) => sum + n, 0)
}

export function vote(layout: Layout, seat: Seat, change: -1 | 1): Layout {
  if ((change > 0 && !votesLeft(layout)) || (change < 0 && !layout.votes[seat])) return layout
  const votes: Votes = [...layout.votes]
  votes[seat] += change
  return { votes, insider: layout.insider }
}

export function different(a: Layout, b: Layout): boolean {
  return a.insider !== b.insider || seats.some((i) => a.votes[i] !== b.votes[i])
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object'
}

function numbers(obj: Record<string, unknown>, keys: readonly string[]): boolean {
  return keys.every((k) => Number.isSafeInteger(obj[k]))
}

export function layoutValid(v: unknown): v is Layout {
  return (
    isRecord(v) &&
    Array.isArray(v.votes) &&
    v.votes.length === 3 &&
    v.votes.every((n) => Number.isInteger(n) && n >= 0 && n <= 5) &&
    v.votes[0] + v.votes[1] + v.votes[2] === 5 &&
    seats.some((i) => v.insider === i)
  )
}

export function limitsValid(limits: StopLimits): 'invalid' | 'none' | 'small' | null {
  const values = limitNames.map((k) => limits[k])
  if (!values.every((v) => Number.isInteger(v) && v >= 0 && v <= maxShares)) return 'invalid'
  if (!values.some((v) => v > 0)) return 'none'
  return null
}

export function stopError(config: BotConfig): ReturnType<typeof limitsValid> {
  const error = limitsValid(config)
  if (error) return error
  const shares = [config.lossLimit, config.netLimit, config.drawdownLimit]
  return shares.some((n) => n > 0 && n < config.qty) ? 'small' : null
}

function entryValid(v: unknown): v is DuelEntry {
  return (
    isRecord(v) &&
    typeof v.code === 'string' &&
    !!v.code &&
    typeof v.qty === 'number' &&
    Number.isInteger(v.qty) &&
    v.qty > 0 &&
    v.qty <= maxShares &&
    layoutValid(v)
  )
}

function reportValid(v: unknown): v is DuelReport {
  return (
    isRecord(v) &&
    typeof v.code === 'string' &&
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    typeof v.auto === 'boolean' &&
    ['human', 'bot', 'ai'].includes(String(v.opponent)) &&
    numbers(v, ['ts', 'qty', 'delta']) &&
    layoutValid(v.mine) &&
    layoutValid(v.theirs) &&
    Array.isArray(v.seats) &&
    v.seats.length === 3 &&
    v.seats.every((n) => [-1, 0, 1].includes(n))
  )
}

export function validDuel(v: unknown): v is DuelView {
  if (!isRecord(v) || !Number.isSafeInteger(v.now) || !Array.isArray(v.reports) || !v.reports.every(reportValid))
    return false
  const q = v.queue
  const b = v.bot
  if (
    q !== null &&
    !(
      isRecord(q) &&
      numbers(q, ['queuedAt', 'aiAt']) &&
      typeof q.ticket === 'string' &&
      typeof q.auto === 'boolean' &&
      entryValid(q)
    )
  )
    return false
  return (
    b === null ||
    (isRecord(b) &&
      typeof b.enabled === 'boolean' &&
      typeof b.reason === 'string' &&
      numbers(b, [
        ...limitNames,
        'rounds',
        'wins',
        'losses',
        'draws',
        'net',
        'lost',
        'peak',
        'drawdown',
        'streak',
        'nextAt',
        'startedAt',
      ]) &&
      (b.alternate == null || layoutValid(b.alternate)) &&
      entryValid(b))
  )
}

export function score(seatValues: Votes) {
  const mine = seatValues.filter((v) => v > 0).length
  const theirs = seatValues.filter((v) => v < 0).length
  return { mine, theirs, result: mine >= 2 ? 1 : theirs >= 2 ? -1 : 0 }
}

export function moveInsider(report: DuelReport): { seat: Seat; result: number } | undefined {
  const { mine, theirs, delta } = report
  if (delta > 0) return
  let best: { seat: Seat; result: number } | undefined
  for (const seat of seats) {
    if (seat === mine.insider || mine.votes[seat] !== theirs.votes[seat]) continue
    const compare = (i: Seat) =>
      Math.sign(mine.votes[i] - theirs.votes[i]) || Number(i === seat) - Number(i === theirs.insider)
    const { result } = score([compare(0), compare(1), compare(2)])
    if (result > (best?.result ?? Math.sign(delta))) best = { seat, result }
  }
  return best
}

export function summarizeReports(history: readonly DuelReport[], code: string) {
  const reports: DuelReport[] = []
  const seen = new Set<string>()
  const locations: Votes = [0, 0, 0]
  const opportunities: DuelReport[] = []
  let wins = 0,
    losses = 0,
    net = 0,
    helped = 0
  for (const r of history) {
    if (r.code !== code || seen.has(r.id)) continue
    seen.add(r.id)
    reports.push(r)
    net += r.delta
    if (r.delta > 0) wins++
    if (r.delta < 0) losses++
    locations[r.theirs.insider]++
    const without = (i: Seat) => Math.sign(r.mine.votes[i] - r.theirs.votes[i]) || -Number(r.theirs.insider === i)
    if (score([without(0), without(1), without(2)]).result < Math.sign(r.delta)) helped++
    if (moveInsider(r)) opportunities.push(r)
  }
  const most = seats.filter((i) => locations[i] === Math.max(...locations))
  const frequent = reports.length >= 3 && most.length === 1 ? most[0] : null
  return {
    reports,
    wins,
    losses,
    draws: reports.length - wins - losses,
    net,
    helped,
    locations,
    frequent,
    opportunities,
  }
}

export function elapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')
  const prefix = seconds >= 3600 ? pad(Math.floor(seconds / 3600)) + ':' : ''
  return prefix + pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60)
}
