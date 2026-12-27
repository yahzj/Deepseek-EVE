import type { ExchangeSnapshot } from '../client'
import { MAX_SHARE_UNITS, SHARE_UNITS, parseShareUnits, shareUnits } from '../format'
import { reportDelta as reportDeltaShares, stakeUnits } from '../trading/poolModel'
import type { BotConfig, DuelBot, DuelEntry, DuelReport, DuelView, Layout, Seat, StopLimits, Votes } from './duelTypes'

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

export function shareQuantity(value: string): number {
  const units = parseShareUnits(value)
  return Number.isFinite(units) ? units / SHARE_UNITS : NaN
}

export function entryQuantity(entry: { qty: number; units?: number }): number {
  return stakeUnits(entry) / SHARE_UNITS
}

export function reportQuantity(report: { qty: number; units?: number }): number {
  return entryQuantity(report)
}

export function reportDelta(report: DuelReport): number {
  return reportDeltaShares(report)
}

export function botView(bot: DuelBot | null | undefined): DuelBot | null | undefined {
  const units = bot?.units
  if (!bot || typeof units !== 'number' || !Number.isSafeInteger(units) || units <= 0) return bot
  const { units: _units, ...rest } = bot
  const shares = (value: number) => value / SHARE_UNITS
  return {
    ...rest,
    qty: shares(units),
    lossLimit: shares(bot.lossLimit),
    netLimit: shares(bot.netLimit),
    drawdownLimit: shares(bot.drawdownLimit),
    net: shares(bot.net),
    lost: shares(bot.lost),
    peak: shares(bot.peak),
    drawdown: shares(bot.drawdown),
  }
}

export function restoredStake(text: string, available: number): string {
  const qty = natural(text)
  return qty > 0 && qty <= Math.floor(available) ? String(qty) : '1'
}

export function sharesOf(snap: ExchangeSnapshot, code: string) {
  const h = snap.account.holdings.find((item) => item.code === code)
  const totalUnits = Number.isSafeInteger(h?.units)
    ? Math.max(0, h!.units!)
    : Math.max(0, Math.round((h?.qty ?? 0) * SHARE_UNITS))
  let availableUnits = Number.isSafeInteger(h?.availableUnits)
    ? Math.max(0, Math.min(totalUnits, h!.availableUnits!))
    : Math.max(0, Math.round((h?.availableQty ?? h?.qty ?? 0) * SHARE_UNITS))
  if (Number.isSafeInteger(h?.ownedUnits)) {
    availableUnits = Math.min(availableUnits, Math.max(0, h!.ownedUnits!))
  } else if (h?.ownedQty !== undefined) {
    const fraction = Number.isSafeInteger(h.availableUnits) ? availableUnits % SHARE_UNITS : 0
    availableUnits = Math.min(availableUnits, Math.max(0, Math.round(h.ownedQty * SHARE_UNITS) + fraction))
  }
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
  return { available: availableUnits / SHARE_UNITS, total: totalUnits / SHARE_UNITS, pending }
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
  const shareLimits = [limits.lossLimit, limits.netLimit, limits.drawdownLimit]
  const roundLimits = [limits.streakLimit, limits.roundLimit]
  if (!shareLimits.every((v) => v >= 0 && Number.isFinite(shareUnits(v)) && (v === 0 || shareUnits(v) > 0)))
    return 'invalid'
  if (!roundLimits.every((v) => Number.isInteger(v) && v >= 0 && v <= maxShares)) return 'invalid'
  if (!limitNames.some((key) => limits[key] > 0)) return 'none'
  return null
}

export function stopError(config: BotConfig): ReturnType<typeof limitsValid> {
  const error = limitsValid(config)
  if (error) return error
  const shares = [config.lossLimit, config.netLimit, config.drawdownLimit]
  return shares.some((n) => n > 0 && n < config.qty) ? 'small' : null
}

function entryValid(v: unknown): v is DuelEntry {
  if (!isRecord(v) || typeof v.code !== 'string' || !v.code || typeof v.qty !== 'number' || !layoutValid(v)) return false
  if (v.units !== undefined) {
    if (!Number.isSafeInteger(v.units) || (v.units as number) <= 0 || (v.units as number) > MAX_SHARE_UNITS) return false
    return v.qty === 0
  }
  return (
    Number.isInteger(v.qty) &&
    v.qty > 0 &&
    v.qty <= maxShares
  )
}

function reportValid(v: unknown): v is DuelReport {
  const units = isRecord(v) ? v.units : undefined
  return (
    isRecord(v) &&
    typeof v.code === 'string' &&
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    typeof v.auto === 'boolean' &&
    ['human', 'bot', 'ai'].includes(String(v.opponent)) &&
    numbers(v, ['ts', 'qty', 'delta']) &&
    (units === undefined ||
      (typeof units === 'number' && Number.isSafeInteger(units) && units > 0 && units <= MAX_SHARE_UNITS)) &&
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

export function replaySeats(mine: Layout, theirs: Layout): Votes {
  const compare = (i: Seat) =>
    Math.sign(mine.votes[i] - theirs.votes[i]) || Number(i === mine.insider) - Number(i === theirs.insider)
  return [compare(0), compare(1), compare(2)]
}

export interface VoteMove {
  from: Seat
  to: Seat
  layout: Layout
  after: Votes
  result: number
}

export function moveVote(report: DuelReport): VoteMove | undefined {
  const { mine, theirs, delta } = report
  if (delta > 0) return
  let best: VoteMove | undefined
  let bestMargin = -Infinity
  let bestSurplus = -Infinity
  for (const from of seats) {
    if (!mine.votes[from]) continue
    for (const to of seats) {
      if (to === from) continue
      const layout = vote(vote(mine, from, -1), to, 1)
      const after = replaySeats(layout, theirs)
      const { result, mine: won, theirs: lost } = score(after)
      if (result <= Math.sign(delta)) continue
      const margin = won - lost
      const surplus = mine.votes[from] - theirs.votes[from]
      if (!best || result > best.result ||
          (result === best.result && (margin > bestMargin || (margin === bestMargin && surplus > bestSurplus)))) {
        best = { from, to, layout, after, result }
        bestMargin = margin
        bestSurplus = surplus
      }
    }
  }
  return best
}

export function recentDuelForm(history: readonly DuelReport[], code: string) {
  const recent: DuelReport[] = []
  const seen = new Set<string>()
  for (const report of history) {
    if (seen.has(report.id)) continue
    if (report.code !== code || report.auto) break
    seen.add(report.id)
    recent.push(report)
  }
  const [last, previous] = recent
  const repeatedLayout = last && previous && !different(last.mine, previous.mine) ? last.mine : undefined
  let losses = 0
  for (const report of recent) {
    if (report.delta >= 0) break
    losses++
  }
  return { repeatedLayout, losses }
}

export function moveInsider(report: DuelReport): { seat: Seat; result: number } | undefined {
  const { mine, theirs, delta } = report
  if (delta > 0) return
  let best: { seat: Seat; result: number } | undefined
  for (const seat of seats) {
    if (seat === mine.insider || mine.votes[seat] !== theirs.votes[seat]) continue
    const { result } = score(replaySeats({ ...mine, insider: seat }, theirs))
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
    const delta = reportDelta(r)
    net += delta
    if (delta > 0) wins++
    if (delta < 0) losses++
    locations[r.theirs.insider]++
    const without = (i: Seat) => Math.sign(r.mine.votes[i] - r.theirs.votes[i]) || -Number(r.theirs.insider === i)
    if (score([without(0), without(1), without(2)]).result < Math.sign(delta)) helped++
    if (moveInsider(r) || moveVote(r)) opportunities.push(r)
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
