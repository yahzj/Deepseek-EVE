import { useState } from 'react'
import type { PlayerStationGameRuntime as Runtime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { drillAmmoPairs, drillShortage, type AmmoPair, type DrillIssue, type DrillReport, type DrillStage,
  type DrillWave } from '../../../../../../../packages/core/src/playerStation/drillDebrief'
import type { PlayerStationText } from './PlayerStationPanel'
import type { DrillPreview } from './stationDrill'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import { siegeBill } from './StationSiegeSummary'
import './stationDebrief.css'

type Props = { runtime: Runtime; text: PlayerStationText }
const lines = {
  near: 'ui.stationSiege.019', trade: 'ui.stationSiege.017', supply: 'ui.stationSiege.018',
  strike: 'ui.stationSiege.004', final: 'ui.stationSiege.006',
  chase: 'ui.stationSiege.021', rescue: 'ui.stationRescue.001',
}
const issues: Record<DrillIssue, string> = {
  stock: 'ui.stationDebrief.002', limit: 'ui.stationDebrief.003', disabled: 'ui.stationDebrief.004',
  timeout: 'ui.stationDebrief.005', 'cannot-engage': 'ui.stationDebrief.006', hull: 'ui.stationDebrief.007',
  unknown: 'ui.stationDebrief.008', closed: 'ui.stationSiege.079', guard: 'ui.stationSiege.086',
  damage: 'ui.stationSiege.087', power: 'ui.stationSiege.084', rescue: 'ui.stationSiege.083',
}
const roles = {
  lander: 'ui.stationDebrief.009', pickup: 'ui.stationDebrief.010', saboteur: 'ui.stationDebrief.011',
  siege: 'ui.stationDebrief.012', jammer: 'ui.stationDebrief.013', flagship: 'ui.stationDebrief.014', relay: 'ui.stationDebrief.015',
}

export function stageName(text: PlayerStationText, stage: DrillStage) {
  const line = text(lines[stage.line])
  if (stage.line === 'chase' || stage.line === 'rescue') return line
  return stage.line === 'final' || stage.line === 'strike'
    ? text('ui.stationDebrief.016', { p1: line, p2: stage.wave })
    : text('ui.stationDebrief.017', { p1: line, p2: stage.round, p3: stage.wave })
}

export function drillHeadline(report: DrillReport, text: PlayerStationText) {
  if (report.status === 'passed') return text('ui.stationDebrief.018')
  const stage = report.shortage ? report.stopped?.stage : report.last?.stage
  const at = report.status === 'recovery' ? text('ui.stationDebrief.019')
    : text('ui.stationSiege.011') + (stage ? ' · ' + stageName(text, stage) : '')
  return at + ' · ' + text(issues[report.issue ?? 'unknown'])
}

export function supplyWarning(runtime: Runtime, text: PlayerStationText, shortage = drillShortage(runtime)) {
  if (!shortage) return text('ui.stationFarewell.016')
  const { need, remaining, budget, missing } = shortage
  const load = text('ui.stationDebrief.020', { p1: number.format(need), p2: number.format(remaining), p3: number.format(budget) })
  const stock = siegeBill(runtime, missing)
  const notices = [load]
  if (stock) notices.push(text('ui.stationDebrief.021', { p1: stock }))
  if (remaining < need) notices.push(text(issues.limit))
  return notices.join(' · ')
}

export function objective(text: PlayerStationText, targets: DrillWave['targets'], fought: boolean) {
  if (!targets.length) return text('ui.stationDebrief.022')
  return targets.map(t => {
    const role = text(roles[t.role])
    if (!fought) return role
    const result = [role]
    if (t.completedMs !== undefined) result.push(text('ui.stationDebrief.023'))
    if (t.killedMs !== undefined) result.push(text('ui.stationDebrief.024'))
    else if (t.completedMs === undefined) result.push(text('ui.stationDebrief.025'))
    return result.join(' · ')
  }).join(' / ')
}

export function DisabledFit({ runtime, text, report, visit }: Props & { report: DrillReport; visit?: () => void }) {
  const { firstDisabled, disabledFittings: ships, shortage } = report
  if (!firstDisabled || !ships?.length || report.status === 'passed') return null
  const hasRoom = ships.some(s => s.high + s.mid + s.low > 0)
  const names = (items: string[]) => items.map(id => runtime.host.itemName(id)).join(' / ')
  return <div className="sf-debrief-ammo" data-station-loss="">
    <strong>{text(ships.length > 1 && firstDisabled.elapsedMs === undefined ? 'ui.stationDebrief.029' : 'ui.stationDebrief.030',
      { p1: stageName(text, firstDisabled.stage), p2: firstDisabled.ships.join(' / ') })}</strong>
    {ships.map(s => <div key={s.id}>
      {text('ui.stationDebrief.044', { p1: s.name, p2: s.high, p3: s.mid, p4: s.low })}
      <div className="app-dim">{s.preferred.length ? text('ui.stationDebrief.045', { p1: names(s.preferred) })
        : text('ui.stationDebrief.053')}
        {!!s.loaded.length && <span>{' · '}{text('ui.stationDebrief.046', { p1: names(s.loaded) })}</span>}
      </div>
    </div>)}
    <div>{text('ui.stationDebrief.047', { p1: number.format(report.remaining) })}</div>
    {shortage && <div className="sf-warn">{supplyWarning(runtime, text, shortage)}</div>}
    {hasRoom && <div>{text('ui.stationDebrief.048')}</div>}
    {visit && <button type="button" className="app-btn is-small" onClick={visit}>{text('ui.stationDebrief.052')}</button>}
  </div>
}

export function DrillBreakdown({ runtime, text, report }: Props & { report: DrillReport }) {
  const { firstSetback, last, stopped, firstDisabled, disabled, ammo, fallback, shortage } = report
  const item = runtime.host.itemName
  const other = siegeBill(runtime, report.other)
  return <details className="sf-debrief" data-station-debrief={report.status}>
    <summary>{text('ui.stationDebrief.026', { p1: number.format(report.deployed), p2: number.format(report.destroyed) })}</summary>
    {firstSetback && firstSetback !== last && <p>{text('ui.stationDebrief.027', { p1: stageName(text, firstSetback.stage) })}
      {' · '}{firstSetback.issue ? text(issues[firstSetback.issue]) : objective(text, firstSetback.targets, true)}</p>}
    {last && <p>{text('ui.stationDebrief.028', { p1: stageName(text, last.stage), p2: last.destroyed, p3: last.enemies,
      p4: last.able, p5: last.total })}{' · '}{objective(text, last.targets, true)}</p>}
    {firstDisabled && <p className="sf-warn">{text(firstDisabled.ships.length > 1 && firstDisabled.elapsedMs === undefined
      ? 'ui.stationDebrief.029' : 'ui.stationDebrief.030', {
      p1: stageName(text, firstDisabled.stage), p2: firstDisabled.ships.join(' / '),
    })}</p>}
    {disabled.length > (firstDisabled?.ships.length ?? 0) && <p>{text('ui.stationDebrief.031', { p1: disabled.join(' / ') })}</p>}
    {stopped && <p>{text('ui.stationDebrief.032', { p1: stageName(text, stopped.stage), p2: objective(text, stopped.targets, false) })}</p>}
    {shortage && <p className="sf-warn">{supplyWarning(runtime, text, shortage)}</p>}
    <p>{text('ui.stationDebrief.033', { p1: number.format(report.budget), p2: number.format(report.initial),
      p3: number.format(report.remaining) })}</p>
    {ammo.map(a => <div key={a.id} className="sf-debrief-ammo">
      <strong>{item(a.id)}</strong>{' · '}{text('ui.stationDebrief.034', { p1: a.selected.length, p2: number.format(a.stock),
        p3: number.format(a.used), p4: number.format(a.left) })}
      {a.selected.length > 0 && <div className="app-dim">{a.selected.join(' / ')}</div>}
    </div>)}
    {!ammo.length && <p>{text('ui.stationDebrief.035')}</p>}
    {!!ammo.length && !fallback.length && report.deployed > 0 && <p>{text('ui.stationDebrief.036')}</p>}
    {fallback.map(f => <p className="sf-warn" key={f.from + f.to}>{text('ui.stationDebrief.037', {
      p1: stageName(text, f.stage), p2: f.ship, p3: item(f.from), p4: item(f.to),
    })}</p>)}
    {other && <p>{text('ui.stationDebrief.038', { p1: other })}</p>}
  </details>
}

export function AmmoComparison({ runtime, text, preview, start }: Props & {
  preview?: DrillPreview; start?: (pair: AmmoPair) => void
}) {
  const [open, setOpen] = useState(!!preview)
  const pairs = open && start ? drillAmmoPairs(runtime) : []
  const label = (id: string) => text('ui.stationDebrief.039', { p1: runtime.host.itemName(id), p2: number.format(runtime.host.available(id)) })
  return <details className="sf-debrief" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{text('ui.stationDebrief.040')}</summary>
    <p className="app-dim">{text('ui.stationDebrief.041')}</p>
    {start && (pairs.length ? pairs.map(pair => <button key={pair.join('/')} className="app-btn is-small"
      type="button" onClick={() => start(pair)} data-station-compare={pair.join('/')}>
      {text('ui.stationDebrief.042', { p1: label(pair[0]), p2: label(pair[1]) })}
    </button>) : <p>{text('ui.stationDebrief.043')}</p>)}
    {preview && <div role="status">{preview.map(({ id, report }) => <div key={id} data-station-preview={id}>
      <p><strong>{runtime.host.itemName(id)}</strong>{' · '}<span className={report.issue ? 'sf-warn' : 'sf-ok'}>
        {drillHeadline(report, text)}</span></p>
      <DisabledFit runtime={runtime} text={text} report={report} />
      <DrillBreakdown runtime={runtime} text={text} report={report} />
    </div>)}</div>}
  </details>
}
