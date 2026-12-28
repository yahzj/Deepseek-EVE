import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Check, Circle, Shield, Square } from 'lucide-react'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { handoverView } from '../../../../../../../packages/core/src/playerStation/handover'
import { handoverGuard } from '../../../../../../../packages/core/src/playerStation/associationLogistics'
import { missingPeople } from '../../../../../../../packages/core/src/playerStation/siegeRescueModel'
import { STATION_NUMBER } from './PlayerStationDetails'
import type { PlayerStationText } from './PlayerStationPanel'
import { crewForDisplay } from './stationCrewNames'
import { proofLine, type StationGoalLocation } from './stationFinaleFacts'
import { previewStationAmmo, runStationDrill, type DrillPreview } from './stationDrill'
import type { AmmoPair, DrillReport } from '../../../../../../../packages/core/src/playerStation/drillDebrief'
import { AmmoComparison, DisabledFit, DrillBreakdown, drillHeadline, supplyWarning } from './StationDebrief'

type View = ReturnType<typeof handoverView>
type Result = Awaited<ReturnType<typeof runStationDrill>>
interface Props {
  runtime: PlayerStationGameRuntime
  text: PlayerStationText
  visit: (target: StationGoalLocation) => void
  review: boolean
  onRunningChange: (running: boolean) => void
}

const messages = {
  passed: 'ui.stationFarewell.013',
  fire: 'ui.stationDebrief.050',
  plan: 'ui.stationDebrief.049',
  stock: 'ui.stationDebrief.051',
  changed: 'ui.stationFarewell.014',
  guard: 'ui.stationFarewell.015',
  supplies: 'ui.stationFarewell.016',
  defeat: 'ui.stationFarewell.017',
  recovery: 'ui.stationFarewell.018',
  cancelled: 'ui.stationFarewell.019',
  error: 'ui.stationFarewell.020',
  busy: 'ui.stationFarewell.021',
  authority: 'ui.stationFarewell.022',
} satisfies Record<Result | NonNullable<View['drillBlock']>, string>

const reasons = {
  power: 'ui.playerStationGame.finale.needPower',
  residents: 'ui.stationFarewell.023',
  industry: 'ui.stationFarewell.024',
  crew: 'ui.stationFarewell.025',
  materials: 'ui.stationFarewell.026',
  association: 'ui.stationFarewell.027',
} satisfies Record<NonNullable<View['reason']>, string>

function Drill({ runtime, text, view, visit, onRunningChange }: Pick<Props, 'runtime' | 'text' | 'visit' | 'onRunningChange'> & { view: View }) {
  const active = useRef<AbortController | null>(null)
  const [percent, setPercent] = useState<number>()
  const [result, setResult] = useState<Result>()
  const [report, setReport] = useState<DrillReport>()
  const [preview, setPreview] = useState<DrillPreview>()
  const [comparing, setComparing] = useState(false)
  const running = percent !== undefined
  useLayoutEffect(() => () => {
    if (!active.current) return
    active.current.abort()
    active.current = null
    onRunningChange(false)
  }, [onRunningChange])

  function finish(outcome?: Result) {
    active.current = null
    setComparing(false)
    setPercent(undefined)
    setResult(outcome)
    onRunningChange(false)
  }
  async function toggle(pair?: AmmoPair) {
    if (active.current) {
      active.current.abort()
      finish('cancelled')
      return
    }
    if (!view.canDrill) return
    const controller = new AbortController()
    active.current = controller
    setComparing(!!pair)
    setPreview(undefined)
    if (!pair) setReport(undefined)
    setResult(undefined)
    setPercent(0)
    onRunningChange(true)
    try {
      const progress = (value: number) => {
        if (!controller.signal.aborted) setPercent(Math.floor(Math.max(0, Math.min(1, value)) * 100))
      }
      if (pair) {
        const reports = await previewStationAmmo(runtime, pair, progress, controller.signal)
        if (controller.signal.aborted) return
        setPreview(reports)
        finish(reports ? undefined : 'changed')
        return
      }
      const outcome = await runStationDrill(runtime, progress, controller.signal, value => {
        if (!controller.signal.aborted) setReport(value)
      })
      if (!controller.signal.aborted) finish(outcome)
    } catch {
      if (!controller.signal.aborted) finish('error')
    }
  }

  const outcome = result === 'passed' && !view.defense ? 'changed' : result
  const changed = messages[view.changed === 'supplies' ? 'stock' : view.changed ?? 'changed']
  const block = !view.defense && !view.canDrill ? view.drillBlock : undefined
  return <section className="sf-drill">
    <div className="sf-row">
      <h3><Shield size={17} aria-hidden />{text('ui.stationFarewell.008')}</h3>
      <button className={'app-btn' + (!running && view.canDrill && !view.defense ? ' is-primary' : '')}
        type="button" disabled={!running && !view.canDrill} onClick={() => toggle()} data-station-drill={running ? 'cancel' : 'start'}>
        {running && <Square size={12} aria-hidden />}{text(running ? 'ui.stationFarewell.010' : 'ui.stationFarewell.009')}
      </button>
    </div>
    <p className="app-dim">{text('ui.stationFarewell.011')}</p>
    {running && <div className="sf-drill-progress">
      <progress value={percent} max={100} aria-label={text(comparing ? 'ui.stationDebrief.040' : 'ui.stationFarewell.009')} />
      <span>{text(comparing ? 'ui.stationDebrief.001' : 'ui.stationFarewell.012', { p1: percent })}</span>
    </div>}
    <div role="status" aria-atomic="true">
      {outcome && <p className={outcome === 'passed' ? 'sf-ok' : 'sf-warn'} data-station-drill-result={outcome}>
        {outcome === 'changed' && view.changed ? text(changed) : report && outcome === report.status && report.issue ? drillHeadline(report, text) : text(messages[outcome])}
      </p>}
      {!running && !outcome && view.changed && <p className="sf-warn">{text(changed)}</p>}
      {!running && block && block !== outcome && <p className="sf-warn">
        {block === 'supplies' ? supplyWarning(runtime, text) : text(messages[block])}
      </p>}
    </div>
    {report && !running && <DisabledFit runtime={runtime} text={text} report={report}
      visit={() => visit({ tab: 'security', section: 'defense' })} />}
    {report && !running && <DrillBreakdown runtime={runtime} text={text} report={report} />}
    {!running && (view.canDrill || preview) && <AmmoComparison runtime={runtime} text={text}
      preview={preview} start={view.canDrill ? toggle : undefined} />}
  </section>
}

export function StationWatchReport({ runtime, text }: Pick<Props, 'runtime' | 'text'>) {
  const { teams, people } = handoverGuard(runtime)
  const { remaining, orders } = runtime.g.siege
  const ships = new Map(runtime.shipsView().map(ship => [ship.id, ship.name]))
  return <section className="sf-summary">
    <h3>{text('ui.stationFarewell.007')}</h3>
    <strong>{text('ui.stationAssociation.042', { p1: teams.length, p2: people })}</strong>
    <p>{text('ui.stationSiege.062', { p1: STATION_NUMBER.format(remaining), p2: STATION_NUMBER.format(orders.budget) })}</p>
    {teams.map(crewForDisplay(text, runtime.g.crew)).map(team => {
      const ship = team.shipId && ships.get(team.shipId)
      return <p key={team.id}>{ship ? text('ui.playerStationGame.finale.onShip', { p1: team.name, p2: ship }) : team.name}</p>
    })}
  </section>
}

export function StationHandover({ runtime, text, visit, review, onRunningChange }: Props) {
  const view = handoverView(runtime)
  const { reason, cellIndex } = view
  const production: StationGoalLocation = reason === 'power' || (reason === 'industry' && cellIndex === undefined)
    ? { tab: 'construction', cellIndex } : { tab: 'production', line: 'manufacturing', cellIndex }
  const life: StationGoalLocation = reason === 'residents' && missingPeople(runtime.g).length
    ? { tab: 'security', section: 'recovery' } : reason === 'residents' && !runtime.g.population.people.some(p => p.status === 'resident')
      ? { tab: 'population' } : { tab: 'construction', cellIndex }
  const row = (id: string, ready: boolean, name: string, target: StationGoalLocation) => {
    const label = text(name)
    const Icon = ready ? Check : Circle
    const drill = !ready && id === 'defense' && view.canDrill
    const state = text(ready ? 'ui.playerStationGame.finale.complete' : drill ? 'ui.stationFarewell.045' : 'ui.stationFarewell.043')
    return <li className={ready ? 'sf-ok' : 'sf-warn'} data-handover={id}>
      <Icon size={15} aria-hidden />
      <span>{label}</span>
      {ready || drill ? <span>{state}</span> : <button className="app-btn is-small" type="button" onClick={() => visit(target)}
        aria-label={[label, state, text('ui.playerStationGame.tab.' + target.tab)].join(' · ')}>
        {text('ui.playerStationGame.tab.' + target.tab)}<ArrowRight size={14} aria-hidden />
      </button>}
    </li>
  }
  return <section className="sf-readiness" data-station-handover>
    <ul>
      {row('life', view.life, 'ui.stationFarewell.004', life)}
      {row('production', view.production, 'ui.stationFarewell.005', production)}
      {row('association', view.association, 'ui.stationFarewell.006', { tab: 'security', section: 'routes' })}
      {row('guard', view.guard, 'ui.stationFarewell.007', { tab: 'security', section: runtime.g.security.guard ? 'defense' : 'fleet' })}
      {row('defense', view.defense, 'ui.stationFarewell.008', { tab: 'security' })}
    </ul>
    {reason && <p className="sf-warn">{text(reason === 'power' && view.life ? 'ui.stationFarewell.039' : reasons[reason])}</p>}
    {view.proof && <p className={view.defense ? 'sf-ok' : 'sf-warn'} data-station-proof={view.proof.kind}>
      {!view.defense && <span>{text('ui.playerStationGame.finale.recorded')} · </span>}
      {proofLine(text, view.proof)}
    </p>}
    {!review && <Drill runtime={runtime} text={text} visit={visit} view={view} onRunningChange={onRunningChange} />}
    {review && view.association && runtime.g.association?.callsign && <p className="sf-receipt">
      {text('ui.stationAssociation.011', { p1: runtime.g.association.callsign })}
    </p>}
  </section>
}
