import type { ExchangeClient, ExchangeSnapshot } from '../client'
import type { Issue } from '../trading/market'
import type { PoolQuote } from '../trading/poolModel'

export interface DuelProps {
  client: ExchangeClient
  snap: ExchangeSnapshot
  code: string
  onSelectCode: (code: string) => void
  onToast: (message: string, error?: boolean) => void
  guest: boolean
  onRequireLogin: () => void
  onDeposit: () => void
  onTopUp?: (amount: number, onFunded?: () => void) => void
  refreshPool?: () => void
  onBuy: (code: string) => void
  onBot: () => void
  onOrders?: () => void
  onRefresh: () => void
  ipoPhase?: 'disabled' | 'open' | 'listed' | 'failed' | 'loading'
  myBid?: Issue['myBid']
  offer?: Pick<Issue, 'endAt' | 'offeredQty' | 'subscribedQty'>
  pool?: PoolQuote
}

export type Seat = 0 | 1 | 2
export type Votes = [number, number, number]

export interface Layout {
  votes: Votes
  insider: Seat
}

export interface DuelEntry extends Layout {
  tierCredits?: number
  code: string
  qty: number
  units?: number
}

export interface DuelQueue extends DuelEntry {
  ticket: string
  auto: boolean
  queuedAt: number
  aiAt: number
}

export interface StopLimits {
  lossLimit: number
  netLimit: number
  drawdownLimit: number
  streakLimit: number
  roundLimit: number
}

export interface BotConfig extends DuelEntry, StopLimits {
  publish?: boolean
  alternate?: Layout
  alternateMode?: 'loss' | 'even'
}

export interface DuelBot extends BotConfig {
  challenge?: string
  enabled: boolean
  rounds: number
  wins: number
  losses: number
  draws: number
  net: number
  lost: number
  peak: number
  drawdown: number
  streak: number
  reason: string
  nextAt: number
  startedAt: number
}

export interface DuelReport {
  tierCredits?: number
  requestedUnits?: number
  id: string
  ts: number
  code: string
  qty: number
  units?: number
  auto: boolean
  opponent: 'human' | 'bot' | 'ai'
  name: string
  mine: Layout
  theirs: Layout
  seats: Votes
  delta: number
}

export interface DuelView {
  now: number
  queue: DuelQueue | null
  bot: DuelBot | null
  reports: DuelReport[]
}

export type DuelCommand =
  | { path: '/duel/join'; body: DuelEntry & { ticket?: string } }
  | { path: '/duel/cancel'; body: { ticket: string } }
  | { path: '/duel/bot'; body: (BotConfig & { action: 'start' }) | { action: 'stop' } }
