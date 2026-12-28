import { different } from './duelModel'
import type { DuelCommand, DuelEntry, DuelReport, DuelView } from './duelTypes'
import { shareUnits } from '../format'
import { stakeUnits } from '../trading/poolModel'

export function confirmedJoinCue(qty: number, available: number) {
  return qty > 0 && qty === available ? 'exchange-allin' : 'exchange-bet'
}

export function newManualReport(
  previous: DuelView | undefined,
  view: DuelView,
  entry?: DuelEntry,
): DuelReport | undefined {
  const seat = entry ?? previous?.queue
  const result = view.reports[0]
  if (
    !previous ||
    !seat ||
    view.queue ||
    !result ||
    result.auto ||
    previous.reports.some((item) => item.id === result.id)
  )
    return
  if (result.ts < previous.now || result.ts > view.now) return
  const stake = stakeUnits(seat)
  const actual = stakeUnits(result)
  if (
    result.code === seat.code &&
    stake > 0 &&
    actual > 0 && actual <= stake && (result.requestedUnits ?? actual) === stake &&
    !different(result.mine, seat)
  )
    return result
}

export function mayDropRetry(before: DuelView, next: DuelView, command: DuelCommand): boolean {
  if (next.now < before.now) return false
  if (command.path === '/duel/cancel') return next.queue?.ticket !== command.body.ticket
  if (command.path === '/duel/bot' && command.body.action === 'stop') {
    return !next.bot?.enabled || next.bot.startedAt !== before.bot?.startedAt
  }

  // 有新对局或其他设备已启动托管时，旧报名不得重发，须允许玩家处理当前队列和策略。
  if (next.queue || next.bot?.enabled) return true
  if (command.path === '/duel/bot') {
    return !!next.bot && next.bot.startedAt >= before.now && next.bot.startedAt !== before.bot?.startedAt
  }
  return next.reports.some(
    (r) => !r.auto && r.ts >= before.now && r.ts <= next.now && !before.reports.some((old) => old.id === r.id),
  )
}

export function acceptedStake(previous: DuelView | undefined, view: DuelView, entry: DuelEntry, available: number) {
  const stake = stakeUnits(entry)
  const availableUnits = shareUnits(available)
  if (!previous || previous.queue || !Number.isSafeInteger(availableUnits) || stake <= 0 || stake > availableUnits)
    return null
  const queue = view.queue
  const confirmed =
    queue &&
    !queue.auto &&
    queue.ticket &&
    queue.queuedAt >= previous.now &&
    queue.queuedAt <= view.now &&
    queue.code === entry.code &&
    stakeUnits(queue) === stake &&
    !different(queue, entry)
  if (confirmed) return confirmedJoinCue(stake, availableUnits)
  const report = newManualReport(previous, view, entry)
  return report ? confirmedJoinCue(stakeUnits(report), availableUnits) : null
}
