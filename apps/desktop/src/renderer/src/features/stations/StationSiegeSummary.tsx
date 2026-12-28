import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { PlayerStationGame } from '../../../../../../../packages/core/src/playerStation/gameTypes'
import { siegeView } from '../../../../../../../packages/core/src/playerStation/siegeHost'
import { damageView } from '../../../../../../../packages/core/src/playerStation/siegeDamage'
import { PLAYER_FACILITIES } from '../../../../../../../packages/core/src/playerStation/rules'
import { warView, type WarView } from '../../../../../../../packages/core/src/playerStation/siegeWar'
import { spoilsView } from '../../../../../../../packages/core/src/playerStation/siegeSpoils'
import type { PlayerStationText, PlayerStationView } from './PlayerStationPanel'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import './StationSiege.css'

const phases = {
  idle: 'ui.stationSiege.002', warning: 'ui.stationSiege.003', strike: 'ui.stationSiege.004',
  front: 'ui.stationSiege.005', final: 'ui.stationSiege.006',
}
const outcomes = {
  cleared: 'ui.stationSiege.008', repelled: 'ui.stationSiege.009', held: 'ui.stationSiege.010', defeat: 'ui.stationSiege.011',
}
const blocks = {
  rescue: 'ui.stationSiege.083', power: 'ui.stationSiege.084', war: 'ui.stationSiege.085',
  guard: 'ui.stationSiege.086', damage: 'ui.stationSiege.087',
}

export function siegeBlock(text: PlayerStationText, blocking: keyof typeof blocks) {
  return text(blocks[blocking])
}

export function siegeClock(text: PlayerStationText, ms: number, elapsed = false) {
  const round = elapsed ? Math.floor : Math.ceil
  if (ms < 60_000) return text('ui.stationSiege.111', { p1: Math.max(0, round(ms / 1000)) })
  const minutes = round(ms / 60_000)
  return minutes < 60 ? text('ui.playerStation.minutes', { p1: minutes })
    : text('ui.stationSiege.016', { p1: Math.floor(minutes / 60), p2: minutes % 60 })
}

export function reportTime(text: PlayerStationText, at: number, now: number) {
  return text('ui.stationReturn.031', { p1: siegeClock(text, at, true), p2: siegeClock(text, Math.max(0, now - at), true) })
}

export function siegeBill(rt: PlayerStationGameRuntime, items: Record<string, number>) {
  return Object.entries(items).filter(([, n]) => n > 0)
    .map(([id, n]) => (rt.ctx.modules.get(id)?.name ?? rt.host.itemName(id)) + ' × ' + number.format(n)).join(' / ')
}

export function siegeHeading(war: WarView, text: PlayerStationText) {
  const line = [text(war.outcome && !war.active ? outcomes[war.outcome] : phases[war.phase])]
  if (war.resolved) line.push(text('ui.stationSiege.007'))
  if (war.phase === 'warning') line.push(text('ui.stationSiege.012', { p1: siegeClock(text, war.remainingMs) }))
  if (war.round > 0 && (war.phase === 'front' || war.phase === 'strike'))
    line.push(text('ui.stationSiege.015', { p1: war.round, p2: war.rounds }))
  return line.join(' · ')
}

type Stats = Pick<PlayerStationGame['siege'], 'engaged' | 'wins' | 'destroyed'>
export function siegeStats(text: PlayerStationText, stats: Stats) {
  return text('ui.stationSiege.035', {
    p1: number.format(stats.engaged), p2: number.format(stats.wins), p3: number.format(stats.destroyed),
  })
}

export function siegeVisit(g: PlayerStationGame) {
  const z = g.siege
  return {
    incidents: z.incidents, phase: z.war.phase, sequence: z.war.sequence, resolved: z.war.resolved,
    engaged: z.engaged, wins: z.wins, destroyed: z.destroyed, spent: { ...z.spent },
    missing: z.rescue.batch?.workers.length ?? 0, damaged: g.development.damaged.length + z.damage.light.length,
    reopened: z.lastReopen,
  }
}

function repairStatus(rt: PlayerStationGameRuntime, text: PlayerStationText) {
  if (!rt.g.development.damaged.length) return []
  const damage = damageView(rt)
  const rows = damage.shelter ? [text('ui.stationDamage.024')] : []
  for (const cell of damage.heavy) {
    const name = text(PLAYER_FACILITIES[cell.kind].nameId)
    const status = cell.paused ? text('ui.stationDamage.013')
      : cell.repairing ? text('ui.stationDamage.012', { p1: Math.ceil(cell.remainingMs / 60_000) })
      : text('ui.stationDamage.003')
    rows.push(name + ' · ' + status)
    if (!cell.repairing) for (const item of cell.materials) {
      if (item.missing) rows.push(text('ui.stationDamage.016', { p1: rt.host.itemName(item.id), p2: item.missing }))
    }
  }
  return rows
}

export function siegeWatch(rt: PlayerStationGameRuntime, power: PlayerStationView['power'], text: PlayerStationText,
  current: ReturnType<typeof siegeVisit>, prior: ReturnType<typeof siegeVisit> | undefined, hasPortHint = false) {
  const { g } = rt, z = g.siege
  const incident = z.incident
  const newIncident = current.incidents > (prior?.incidents ?? 0)
  const saved = Math.max(0, (newIncident ? incident?.captives ?? 0 : prior?.missing ?? 0) - current.missing)
  const priorDamage = newIncident ? incident?.damage ?? 0 : prior?.damaged ?? 0
  const repaired = Math.max(0, priorDamage - current.damaged)
  const active = current.phase !== 'idle'
  const warChanged = current.sequence !== (prior?.sequence ?? 0) || prior && (prior.phase !== current.phase || prior.resolved !== current.resolved)
  const stats = {
    engaged: current.engaged - (prior?.engaged ?? 0), wins: current.wins - (prior?.wins ?? 0),
    destroyed: current.destroyed - (prior?.destroyed ?? 0),
  }
  const reopened = current.reopened !== undefined && prior?.reopened !== current.reopened
  const pending = z.spoils.batches.includes('pending')
  const short = Object.keys(z.missingStock).length > 0
  if (!active && !z.closed && !newIncident && !warChanged && !current.missing && !current.damaged && !saved && !repaired
    && !short && z.remaining && !pending && !reopened && !stats.engaged && !stats.wins && !stats.destroyed && !Object.keys(z.disabled).length) return
  const defence = siegeView(rt)
  const title = [
    text('ui.stationSiege.098'), text('ui.stationSiege.094', { p1: current.missing }),
    text('ui.stationSiege.099', { p1: number.format(power.supply), p2: number.format(power.demand) }),
  ]
  if (current.damaged) title.push(text('ui.stationSiege.095', { p1: current.damaged }))
  if (z.closed && !hasPortHint) title.push(text('ui.stationSiege.079'))
  else if (!z.closed && reopened) title.push(text('ui.stationSiege.116'))
  if (active || warChanged) {
    const war = warView(rt)
    if (!war.drillOnly || war.outcome) title.push(siegeHeading(war, text))
  }
  if (active && !defence.orders.auto) title.push(text('ui.stationSiege.051'))
  else if (active && !g.security.guard) title.push(text('ui.stationSiege.103'))
  else if (active && g.security.guard?.paused) title.push(text('ui.stationSiege.109'))
  const rows = repairStatus(rt, text)
  if (z.closed) {
    rows.push(text('ui.stationSiege.082'))
    if (!hasPortHint) title.push(!rt.ready() ? text('ui.stationSiege.084') : defence.blocking ? siegeBlock(text, defence.blocking)
      : text(defence.canReopen ? 'ui.stationSiege.088' : 'ui.stationSiege.121'))
  }
  if (g.frontier.blockade) rows.push(text('ui.stationSiege.033'))
  if (newIncident && incident?.captives) rows.push(text('ui.stationSiege.115', { p1: incident.captives }))
  if (saved) rows.push(text('ui.stationSiege.100', { p1: saved }))
  if (repaired) rows.push(text('ui.stationSiege.101', { p1: repaired }))
  const batch = z.rescue.batch, trip = batch?.trip
  const end = trip?.endAt ?? batch?.guild?.endAt
  if (trip?.phase === 'returning' && !trip.aboard.length) {
    rows.push(text('ui.stationRescue.024', { p1: Math.max(0, Math.ceil((trip.endAt - g.security.clockMs) / 60_000)) }))
  } else if (end !== undefined) {
    const state = trip && trip.phase !== 'returning' ? trip.kind === 'chase' ? 'ui.stationSiege.117' : 'ui.stationSiege.118' : 'ui.stationSiege.119'
    rows.push(text(state) + ' · ' + siegeClock(text, end - g.security.clockMs))
  }
  if (z.damage.light.length) rows.push(text('ui.stationSiege.120', {
    p1: siegeClock(text, Math.max(...z.damage.light.map(d => d.until)) - g.security.clockMs),
  }))
  if (defence.disabled.length) rows.push(text('ui.stationSiege.090', { p1: defence.disabled.length }))
  if (!defence.remaining || active || stats.engaged || short) {
    const budget = text('ui.stationSiege.062', {
      p1: number.format(defence.remaining), p2: number.format(defence.orders.budget),
    })
    if (!defence.remaining) {
      title.push(budget)
      rows.push(text('ui.stationSiege.108'))
    } else rows.push(budget)
  }
  if (active || newIncident || short || !defence.remaining) {
    rows.push(text(defence.orders.auto ? 'ui.stationSiege.114' : 'ui.stationSiege.113'))
    rows.push(defence.orders.expensive ? text('ui.stationSiege.124', { p1: z.kits, p2: z.drones }) : text('ui.stationReturn.033'))
  }
  if (short) rows.push(text('ui.stationReturn.034', { p1: siegeBill(rt, defence.missingStock) }))
  if (stats.engaged || stats.wins || stats.destroyed)
    rows.push(text(prior ? 'ui.stationPirates.086' : 'ui.stationSiege.110') + ' · ' + siegeStats(text, stats))
  const spent = siegeBill(rt, Object.fromEntries(Object.entries(current.spent)
    .map(([id, n]) => [id, n - (prior?.spent[id] ?? 0)])))
  if (spent) rows.push(text('ui.stationPirates.089', { p1: spent }))
  if (pending) {
    const spoils = spoilsView(rt)
    rows.push(text('ui.stationSiege.102', { p1: spoils.pending }) + ' · ' + siegeBill(rt, spoils.pendingGoods))
  }
  if (defence.orders.reserve.length) rows.push(text('ui.stationSiege.104'))
  return { title: title.join(' · '), rows, alert: z.closed || active || short || !defence.remaining || !!current.missing || !!current.damaged || !!defence.disabled.length }
}

export function StationSiegeSummary({ summary, pirate, open, text }: {
  summary: NonNullable<ReturnType<typeof siegeWatch>>
  pirate?: string
  open: () => void
  text: PlayerStationText
}) {
  return <details className={`wh-siege-watch app-player-station-disclosure${summary.alert ? ' is-alert' : ''}`}>
    <summary>{summary.title}</summary>
    <div className="wh-siege-section">
      {summary.rows.length > 0 && <span>{summary.rows.join(' · ')}</span>}
      {pirate && <span>{pirate}</span>}
      <div><button type="button" className="app-btn is-small" onClick={open}>{text('ui.stationSiege.097')}</button></div>
    </div>
  </details>
}
