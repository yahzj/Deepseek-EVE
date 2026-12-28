import { useState } from 'react'
import { reportTime } from './StationSiegeSummary'
import type { FrontierView } from '../../../../../../../packages/core/src/playerStation/frontier'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { PlayerStationText } from './PlayerStationPanel'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import './StationPirates.css'

type RecordEntry = FrontierView['reports'][number]
type Security = ReturnType<PlayerStationGameRuntime['securityView']>
type Items = RecordEntry['loot']
type Totals = FrontierView['totals']

const actions = [
  ['ui.stationPirates.001', 'ui.stationPirates.017'],
  ['ui.stationPirates.002', 'ui.stationPirates.018'],
  ['ui.stationPirates.003', 'ui.stationPirates.019'],
  ['ui.stationPirates.004', 'ui.stationPirates.020'],
  ['ui.stationPirates.005', 'ui.stationPirates.021'],
  ['ui.stationPirates.006', 'ui.stationPirates.022'],
  ['ui.stationPirates.007', 'ui.stationPirates.023'],
  ['ui.stationPirates.008', 'ui.stationPirates.024'],
  ['ui.stationPirates.009', 'ui.stationPirates.025'],
  ['ui.stationPirates.010', 'ui.stationPirates.026'],
  ['ui.stationPirates.011', 'ui.stationPirates.027'],
  ['ui.stationPirates.012', 'ui.stationPirates.028'],
  ['ui.stationPirates.013', 'ui.stationPirates.029'],
  ['ui.stationPirates.014', 'ui.stationPirates.030'],
  ['ui.stationPirates.015', 'ui.stationPirates.031'],
  ['ui.stationPirates.016', 'ui.stationPirates.032'],
] as const
const outcomes = {
  sighting: 'ui.stationPirates.033', intercepted: 'ui.stationPirates.034',
  escaped: 'ui.stationPirates.035', evaded: 'ui.stationPirates.036',
  victory: 'ui.stationPirates.037', defeat: 'ui.stationPirates.038',
  cleared: 'ui.stationPirates.039', cancelled: 'ui.stationPirates.040',
} satisfies Record<RecordEntry['outcome'], string>
const routes = {
  mine: 'ui.stationPirates.041', cargo: 'ui.stationPirates.042', people: 'ui.stationPirates.043',
  liner: 'ui.stationPirates.044', sortie: 'ui.stationPirates.045',
} satisfies Record<RecordEntry['route'], string>
const threats = ['ui.stationPirates.065', 'ui.stationPirates.066', 'ui.stationPirates.067']
const targets: Record<number, string> = {
  8: 'ui.playerStation.warning', 9: 'ui.stationPirates.105', 10: 'ui.stationPirates.106',
  11: 'ui.stationPirates.107', 12: 'ui.stationPirates.108', 14: 'ui.stationPirates.105', 15: 'ui.stationPirates.109',
}

function targetName(text: PlayerStationText, entry: NonNullable<FrontierView['current']> | RecordEntry) {
  if (entry.action === 13 && 'phase' in entry) return text(routes.mine) + ' / ' + text('ui.playerStationGame.security.harbor')
  return text(targets[entry.action] ?? routes[entry.route])
}

export function actionName(text: PlayerStationText, action: number) {
  return text(action < 0 ? outcomes.sighting : actions[action]?.[0] ?? 'ui.stationPirates.092')
}

function resultLine(text: PlayerStationText, report: RecordEntry) {
  return [report.action >= 0 && actionName(text, report.action), text(outcomes[report.outcome])].filter(Boolean).join(' · ')
}

function balance(text: PlayerStationText, totals: Pick<Totals, 'won' | 'lost' | 'avoided'>) {
  return text('ui.stationPirates.073', {
    p1: number.format(totals.won), p2: number.format(totals.avoided), p3: number.format(totals.lost),
  })
}

export function pirateVisit({ reports, totals }: FrontierView) {
  return { id: reports[0]?.id ?? 0, ...totals, loot: { ...totals.loot }, spent: { ...totals.spent } }
}

export function pirateWatch(frontier: FrontierView, prior: ReturnType<typeof pirateVisit> | undefined,
  text: PlayerStationText, itemName: (id: string) => string) {
  const { current, reports: [last], unsafe, delayMs, totals, secured } = frontier
  const fresh = last && last.id > (prior?.id ?? 0)
  const parts: string[] = []
  if (unsafe) parts.push(text('ui.stationPirates.090'))
  if (delayMs > 0) parts.push(text('ui.stationPirates.058', { p1: Math.ceil(delayMs / 60_000) }))
  const approaching = !!current && current.phase !== 'returning'
  if (approaching) parts.push(actionName(text, current.action), targetName(text, current))
  else if (fresh) parts.push(secured ? text('ui.stationPirates.091')
    : last.action >= 12 && last.outcome !== 'cancelled' ? actionName(text, last.action) : resultLine(text, last))
  const won = totals.won - (prior?.won ?? 0), lost = totals.lost - (prior?.lost ?? 0)
  const avoided = totals.avoided - (prior?.avoided ?? 0)
  const changes = (key: 'loot' | 'spent') => Object.entries(totals[key]).flatMap(([id, n]) => {
    const amount = n - (prior?.[key][id] ?? 0)
    return amount > 0 ? [`${itemName(id)} × ${number.format(amount)}`] : []
  }).join(' / ')
  const loot = changes('loot'), spent = changes('spent')
  if (won || lost || avoided || loot || spent) {
    parts.push(text(prior ? 'ui.stationPirates.086' : 'ui.stationPirates.087'))
    if (won || lost || avoided) parts.push(balance(text, { won, lost, avoided }))
    if (loot) parts.push(text('ui.stationReturn.035', { p1: loot }))
    if (spent) parts.push(text('ui.stationPirates.089', { p1: spent }))
  }
  if (!parts.length) return
  const source = approaching ? current.source : fresh ? last.source : undefined
  return {
    message: parts.join(' · '), alert: unsafe || delayMs > 0 || approaching || !!(fresh && ['defeat', 'sighting'].includes(last.outcome)),
    source: frontier.warning ? source : undefined,
  }
}

interface Props {
  frontier: FrontierView
  security: Security
  text: PlayerStationText
  sourceName: (id: string) => string
  materialList: (items: Items) => string
  passive: boolean
  threat: (id: string) => number
}

function interceptAdvice({ security, text }: Props) {
  if (!security.ready) return text('ui.playerStationGame.status.facilities')
  if (!security.guard) return text('ui.stationPirates.096')
  if (security.guardBlocked) return text(`ui.playerStationGame.status.${security.guardBlocked}`)
  if (Object.keys(security.guardSupplies?.missing ?? {}).length)
    return text(security.guard.paused ? 'ui.stationPirates.098' : 'ui.stationPirates.099')
  return text(security.guard.paused ? 'ui.stationPirates.097' : 'ui.stationPirates.095')
}

function nextStep(props: Props, sighting: boolean) {
  const { frontier: { secured, current, sources, reports: [last] }, security, text } = props
  if (secured) return
  if (sighting) return text('ui.stationPirates.053')
  if (current?.phase === 'outbound') {
    const alternative = current.action === 13 ? 'ui.stationPirates.104' : current.action < 4 ? 'ui.stationPirates.102'
      : current.action < 8 ? 'ui.stationPirates.103' : undefined
    return [interceptAdvice(props), security.ready && alternative && text(alternative)].filter(Boolean).join(' ')
  }
  if (current?.phase === 'fighting') return text('ui.stationPirates.085')
  if (current?.phase === 'returning' || last?.outcome === 'defeat' || last?.outcome === 'evaded') return text('ui.stationPirates.101')
  if (sources.some(s => s.located && !s.cleared)) return text('ui.stationPirates.070')
  return text(last?.outcome === 'cleared' ? 'ui.stationPirates.113' : last ? 'ui.stationPirates.071' : 'ui.stationPirates.055')
}

function Situation(props: Props) {
  const { frontier, security, text, sourceName } = props
  const { current, reports: [last], warning, unsafe, secured, delayMs } = frontier
  const sighting = current ? current.action < 0 : last?.outcome === 'sighting'
  const event = current ?? (sighting ? last : undefined)
  const source = event && security.sources[event.source]
  const phase = current?.phase
  const primary = secured ? text('ui.stationPirates.056') : event ? actionName(text, event.action) : text('ui.stationPirates.054')
  const advice = nextStep(props, sighting)
  if (security.raid) return <strong className="wh-pirates-status">{text('ui.stationPirates.100')} · {sourceName(security.raid.sourceId)}</strong>
  return <div className="wh-pirates-status">
    <div className="app-player-station-project-head">
      <strong className={event && phase !== 'returning' ? 'is-missing' : undefined}>{primary}</strong>
      {current && !sighting && <strong>{text(phase === 'outbound' ? 'ui.stationPirates.046'
        : phase === 'fighting' ? 'ui.stationPirates.047' : 'ui.stationPirates.048')}</strong>}
    </div>
    {event && !secured && <>
      <div className="app-player-station-notice">
        {warning && source && <strong>{sourceName(source.id)}</strong>}
        <span>{targetName(text, event)}</span>
        {event.ships > 0 && <span>{text('ui.stationPirates.049', { p1: event.ships })}</span>}
        {current && current.waves > 1 && <span>{text('ui.stationPirates.050', { p1: current.wave, p2: current.waves })}</span>}
        {!warning ? <span title={text('ui.stationPirates.110')}>{text('ui.stationPirates.052')}</span> : current && !sighting && phase === 'outbound' &&
          <span>{text('ui.stationPirates.051', { p1: Math.ceil(current.remainingMs / 1000) })}</span>}
      </div>
      {phase === 'returning' ? <span>{text(last?.action === event.action ? outcomes[last.outcome] : 'ui.stationPirates.112')}</span>
        : actions[event.action] && <span>{text(actions[event.action][1])}</span>}
    </>}
    {unsafe && <strong className="is-missing">{text('ui.stationPirates.057')}</strong>}
    {delayMs > 0 && <span className="is-missing">{text('ui.stationPirates.058', { p1: Math.ceil(delayMs / 60_000) })}</span>}
    {advice && <span>{advice}</span>}
  </div>
}

function Sources({ frontier, security, text, sourceName, materialList, passive, threat }: Props) {
  return <div className="wh-pirates-sources">
    {frontier.sources.map(({ index, cleared, ready, located, defence, stock }) => {
      const source = security.sources[index]
      const observed = source.surveyed || passive
      return <div className="app-player-station-project" key={source.id}>
        <div className="app-player-station-project-head">
          <strong>{sourceName(source.id)}</strong>
          <span>{text(cleared ? 'ui.playerStationGame.status.cleared' : located ? 'ui.stationPirates.059' : 'ui.stationPirates.060')}</span>
        </div>
        {!cleared && <>
          <span className="app-dim">{text(threats[index])}</span>
          <div className="app-player-station-notice">
            <span>{text('ui.stationPirates.062', { p1: ready })}</span>
            <span>{text('ui.stationPirates.061', { p1: defence })}</span>
          </div>
          <span>{Object.values(stock).some(n => n > 0)
            ? <>{text('ui.stationPirates.063')} · {materialList(stock)}</> : text('ui.stationPirates.064')}</span>
          {observed ? <span className="app-dim">
            {text('ui.stationPirates.069', { p1: threat(source.id) })}
            {index !== 2 && !security.sources[2].cleared && <> · {text('ui.playerStationGame.security.support')}</>}
          </span> : <span className="app-dim">{text('ui.stationPirates.068')}</span>}
          {source.surveyed && <span>{text(`ui.playerStationGame.security.clue.${source.id}`)}</span>}
        </>}
      </div>
    })}
  </div>
}

function reportGroups(reports: RecordEntry[]) {
  const groups: RecordEntry[][] = []
  for (const row of reports) {
    const group = groups.at(-1)
    const newer = group?.at(-1)
    if (group && newer && row.action >= 12 && row.action === newer.action && row.source === newer.source
      && row.outcome !== 'cancelled' && row.waves === newer.waves - (newer.outcome === 'cancelled' ? 0 : 1)) group.push(row)
    else groups.push([row])
  }
  return groups
}

function groupResult(text: PlayerStationText, group: RecordEntry[]) {
  if (group.length === 1) return resultLine(text, group[0])
  const counts = { won: 0, lost: 0, avoided: 0 }
  for (const { outcome } of group) {
    if (outcome === 'victory' || outcome === 'intercepted') counts.won++
    if (outcome === 'defeat') counts.lost++
    if (outcome === 'evaded') counts.avoided++
  }
  return actionName(text, group[0].action) + ' · ' + balance(text, counts)
}

function Reports({ frontier: { reports, totals, warning }, text, security, materialList, sourceName }: Props) {
  const [limit, setLimit] = useState(8)
  if (!reports.length && !totals.won && !totals.lost && !totals.avoided) return null
  const groups = reportGroups(reports)
  const ledger = ({ loot, spent }: Pick<Totals, 'loot' | 'spent'>) => <dl className="app-player-station-recovery-list">
    <div><dt>{text('ui.stationReturn.036')}</dt><dd>{materialList(loot)}</dd></div>
    <div><dt>{text('ui.playerStationGame.security.consumed')}</dt><dd>{materialList(spent)}</dd></div>
  </dl>
  function entry(report: RecordEntry) {
    const source = security.sources[report.source]
    const battle = ['intercepted', 'victory', 'defeat'].includes(report.outcome)
    return <div className="app-player-station-project" key={report.id}>
      <div className="app-player-station-project-head">
        <strong>{resultLine(text, report)}</strong>
        <span className="app-dim">{reportTime(text, report.at, security.clockMs)}</span>
      </div>
      <div className="app-player-station-notice">
        {source && (warning || report.outcome !== 'sighting') && <span>{sourceName(source.id)}</span>}
        {report.outcome !== 'cleared' && <span>{targetName(text, report)}</span>}
        {report.ships > 0 && <span>{text('ui.stationPirates.049', { p1: report.ships })}</span>}
        {report.action >= 12 && report.waves > 0 && report.outcome !== 'cancelled' &&
          <span>{text('ui.stationPirates.079', { p1: report.waves })}</span>}
        {battle && <span>{text(report.intercepted ? 'ui.stationPirates.075' : 'ui.stationPirates.076')}
          {' · '}{text(report.controlled ? 'ui.stationPirates.077' : 'ui.stationPirates.078')}</span>}
      </div>
      {report.missing && Object.keys(report.missing).length > 0 &&
        <span className="is-missing">{text('ui.playerStationGame.security.short', { p1: materialList(report.missing) })}</span>}
      {(battle || Object.keys(report.loot).length > 0 || Object.keys(report.spent).length > 0) && ledger(report)}
    </div>
  }
  return <details className="app-player-station-disclosure wh-pirates-reports">
    <summary>
      <strong>{text('ui.stationPirates.072')}</strong>
      {groups[0] && <span>{text('ui.stationPirates.084')} · {groupResult(text, groups[0])}</span>}
      <span className="app-dim">{text('ui.stationPirates.082')} · {balance(text, totals)}</span>
    </summary>
    {ledger(totals)}
    <div className="app-dim">{text('ui.stationPirates.080')}</div>
    {reports.length > 0 && <h4 className="app-player-station-label">{text('ui.stationPirates.081')}</h4>}
    {groups.slice(0, limit).map(group => group.length === 1 ? entry(group[0]) :
      <details className="app-player-station-disclosure wh-pirates-waves" key={group.at(-1)!.id}>
        <summary>{groupResult(text, group)}</summary>
        {group.map(entry)}
      </details>)}
    {groups.length > limit && <button type="button" className="app-btn is-small" onClick={() => setLimit(n => n + 8)}>
      {text('ui.playerStationGame.security.older')}
    </button>}
  </details>
}

export function StationPirates(props: Props) {
  return <div className="wh-pirates">
    <Situation {...props} />
    <Reports {...props} />
    <Sources {...props} />
  </div>
}
