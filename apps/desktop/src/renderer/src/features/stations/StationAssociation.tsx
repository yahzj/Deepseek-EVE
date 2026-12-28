import { useState } from 'react'
import { Pause, Play, Square } from 'lucide-react'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { HANDOVER_PROSPERITY, MAINTENANCE_UNITS, TRIAL_UNITS, trialDelivered } from '../../../../../../../packages/core/src/playerStation/associationModel'
import { associationMaterials, handoverGuard, trialCarrier } from '../../../../../../../packages/core/src/playerStation/associationLogistics'
import { stationProsperity } from '../../../../../../../packages/core/src/playerStation/prosperity'
import { routeBusy, routeUnsafe } from '../../../../../../../packages/core/src/playerStation/frontierRoutes'
import { frontierView } from '../../../../../../../packages/core/src/playerStation/frontier'
import { pirateVisit, pirateWatch } from './StationPirates'
import { StationContract } from './StationContract'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import type { StationGameCommand } from './PlayerStationGameSupport'
import { crewForDisplay } from './stationCrewNames'
import type { PlayerStationText } from './PlayerStationPanel'
import './StationAssociation.css'

interface Props {
  runtime: PlayerStationGameRuntime
  text: PlayerStationText
  onCommand: StationGameCommand
}

function escortNames(runtime: PlayerStationGameRuntime, text: PlayerStationText) {
  const { association, crew } = runtime.g
  const display = crewForDisplay(text, crew)
  return association?.teamNames?.map((name, index) => {
    const id = association.teamIds?.[index]
    return id ? display({ id, name }).name : name
  }).join(' / ')
}

function GuardPreview({ runtime, text }: Props) {
  const { teams, people, supplies, reason, budget } = handoverGuard(runtime)
  const secured = runtime.g.security.sources.every(s => s.cleared)
  const frontier = runtime.g.frontier.director.active ? frontierView(runtime) : undefined
  const incoming = frontier?.current && frontier.current.phase !== 'returning' ? frontier.current : undefined
  const shipNames = new Map(runtime.shipsView().map(s => [s.id, s.name]))
  const bill = (entries: Record<string, number>) => Object.entries(entries)
    .map(([id, n]) => runtime.host.itemName(id) + ' × ' + number.format(n)).join(' / ')
  const reasonText = { unassigned: 'ui.stationAssociation.038', paused: 'ui.stationAssociation.039',
    busy: 'ui.stationAssociation.040', command: 'ui.stationAssociation.059', power: 'ui.playerStationGame.trade.reason.power' }
  return <div className="app-player-station-project">
    {frontier && incoming ? <div className="app-player-station-actions is-missing">
      <strong>{pirateWatch(frontier, pirateVisit(frontier), text, runtime.host.itemName)?.message}</strong>
      <span>{text('ui.stationPirates.049', { p1: incoming.ships })}</span>
      {incoming.waves > 1 && <span>{text('ui.stationPirates.050', { p1: incoming.wave, p2: incoming.waves })}</span>}
      {frontier.warning && incoming.phase === 'outbound' &&
        <span>{text('ui.stationPirates.051', { p1: Math.ceil(incoming.remainingMs / 1000) })}</span>}
    </div> : <span className={routeUnsafe(runtime.g) ? 'is-missing' : 'app-dim'}>
      {text(secured ? 'ui.stationAssociation.046' : routeUnsafe(runtime.g) ? 'ui.stationAssociation.044' : 'ui.stationAssociation.045')}
    </span>}
    {!!teams.length && <>
      <div className="app-player-station-actions">
        <strong>{text('ui.stationAssociation.042', { p1: teams.length, p2: people })}</strong>
        {budget && <span>{text('ui.playerStationGame.security.budget', { p1: teams.length, p2: budget.maxShips,
          p3: budget.cost, p4: budget.capacity })}</span>}
      </div>
      <span>{teams.map(crewForDisplay(text, runtime.g.crew)).map(t => t.name + ' · ' + shipNames.get(t.shipId!)).join(' / ')}</span>
      {supplies && !!Object.keys(supplies.need).length && <span>{text('ui.stationAssociation.043')} · {bill(supplies.need)}</span>}
      {!!supplies?.damaged.length && <span className="is-missing">{text('ui.stationAssociation.060')}</span>}
      <span className="app-dim">{text('ui.stationAssociation.056')}</span>
    </>}
    {reason && <span className="is-missing">{reason === 'supplies'
      ? text('ui.playerStationGame.security.short', { p1: bill(supplies!.missing) }) : text(reasonText[reason])}</span>}
  </div>
}

function Materials({ runtime, text, handover, reserve }: Props & { handover: boolean; reserve: number }) {
  const view = associationMaterials(runtime, handover, reserve)
  const { id, target, needed, waiting, aboard, delivered, batches, materials, runs, keep, short, supplies, licensed } = view
  return <>
    <strong>{handover ? text('ui.stationAssociation.034', { p1: needed, p2: waiting, p3: delivered })
      : text('ui.stationAssociation.014', { p1: needed, p2: waiting, p3: aboard, p4: delivered })}</strong>
    <progress value={target - needed} max={target} aria-label={runtime.host.itemName(id)} />
    {needed > 0 && <>
      <span>{text('ui.stationAssociation.013', { p1: runtime.host.itemName(id) })}</span>
      {handover && <div className="app-player-station-actions">
        {!supplies && <span className="is-missing">{text('ui.stationAssociation.035')}</span>}
        {!licensed && <span className="is-missing">{text('ui.stationAssociation.036')}</span>}
        {supplies && licensed && <span className="app-dim">{text('ui.stationAssociation.037')}</span>}
      </div>}
      <div className="app-player-station-actions">
        <span>{text('ui.stationAssociation.015', { p1: number.format(batches) })}</span>
        {materials.map(({ itemId, amount, missing }) => <span key={itemId} className={missing ? 'is-missing' : ''}>
          {runtime.host.itemName(itemId)} × {number.format(amount)}
          {!!missing && <> · {text('ui.stationAssociation.016', { p1: number.format(missing) })}</>}
        </span>)}
      </div>
      {!runs.length && <span className="app-dim">{text('ui.stationAssociation.055')}</span>}
      {runs.map(r => <span key={r.cellIndex + '-' + r.slot} className={r.blocked ? 'is-missing' : 'app-dim'}>
        {text('ui.playerStationGame.industry.slot', { p1: r.cellIndex + 1, p2: r.slot + 1 })} · {text(!r.blocked
          ? 'ui.playerStationGame.manufacturing.running' : r.blocked === 'committed'
            ? 'ui.playerStationGame.industry.committed' : 'ui.playerStationGame.status.' + r.blocked)}
      </span>)}
    </>}
    <div className="app-player-station-actions">
      <span>{text('ui.stationAssociation.023', { p1: number.format(runtime.host.available(id)), p2: number.format(keep) })}</span>
      {!!short && <span className="is-missing">{text('ui.stationAssociation.065')}</span>}
    </div>
  </>
}

function AssociationOrder(props: Props) {
  const { runtime, text, onCommand } = props
  const { g } = runtime, a = g.association!
  const { trial, handover, route } = a
  const order = trial ?? handover
  const ships = route ? [] : runtime.shipsView().filter(s => s.auxiliary)
  const [ship, setShip] = useState<string>()
  const [floor, setFloor] = useState<string>()
  const shipId = ship ?? trial?.shipId ?? ships.find(s => runtime.shipFree(s.id))?.id ?? ''
  const input = floor ?? String(order?.reserve ?? 0)
  const reserve = /^\d+$/.test(input) ? Number(input) : NaN
  const invalid = !Number.isSafeInteger(reserve)
  const changed = order && (reserve !== order.reserve || !!trial && shipId !== trial.shipId)
  const carrier = !route && shipId !== trial?.leg?.shipId ? trialCarrier(runtime, shipId) : undefined
  const leg = trial?.leg
  const progress = leg?.progressMs ?? handover?.progressMs
  const duration = 2 * (leg?.durationMs ?? route?.durationMs ?? 0)
  const inFlight = progress !== undefined
  const blocked = invalid || !!carrier?.reason && trial?.shipId !== shipId
  const action = (kind: string) => {
    onCommand('trade', { kind, reserve, ...(!route && { shipId }) })
    setFloor(undefined)
    setShip(undefined)
  }
  return <div className="app-player-station-project">
    <span>{route ? text('ui.stationAssociation.031', { p1: MAINTENANCE_UNITS })
      : text('ui.stationAssociation.012', { p1: TRIAL_UNITS })}</span>
    <Materials {...props} handover={!!route} reserve={invalid ? order?.reserve ?? 0 : reserve} />
    {route && !a.escorted && <GuardPreview {...props} />}
    {a.escorted && <strong>{text('ui.stationAssociation.064')} · {escortNames(runtime, text)}</strong>}
    {!g.siege.closed && handover && !a.escorted && !handover.paused && !inFlight && <span className="app-dim">{text('ui.stationAssociation.066')}</span>}
    {!trial?.cancelling && <>
      <div className="app-player-station-actions">
        {!route && <label className="app-player-station-field">{text('ui.stationAssociation.069')}
          <select value={shipId} onChange={e => setShip(e.target.value)}>
            <option value="">{text('ui.playerStationGame.crew.selectShip')}</option>
            {ships.map(s => <option key={s.id} value={s.id} disabled={s.id !== leg?.shipId && !runtime.shipFree(s.id)}>{s.name}</option>)}
          </select>
        </label>}
        <label className="app-player-station-field">{text('ui.playerStationGame.trade.reserve')}
          <input type="number" inputMode="numeric" min={0} step={1} max={Number.MAX_SAFE_INTEGER}
            value={input} onChange={e => setFloor(e.target.value)} aria-invalid={invalid} />
        </label>
        {order && <button className="app-btn" type="button" disabled={g.siege.closed || !changed || blocked}
          onClick={() => action('association-update')}>{text(route ? 'ui.stationAssociation.058' : 'ui.stationAssociation.021')}</button>}
      </div>
      {invalid && <span className="is-missing">{text('ui.stationAssociation.068')}</span>}
      {!g.siege.closed && carrier?.reason && <span className="is-missing">{text('ui.playerStationGame.trade.reason.' + carrier.reason)}</span>}
      {carrier && carrier.units > 0 && <span>{text('ui.stationAssociation.017', {
        p1: number.format(carrier.units), p2: Math.ceil((TRIAL_UNITS - trialDelivered(a)) / carrier.units),
        p3: number.format(2 * carrier.durationMs / 60000),
      })}</span>}
      <span className="app-dim">{text('ui.stationAssociation.022')} {!route && text(leg ? 'ui.stationAssociation.061' : 'ui.stationAssociation.054')}</span>
      {!route && !trial && <span className="app-dim">{text('ui.stationAssociation.062')}</span>}
    </>}
    {order?.paused && <span className="is-missing" role="status">{text(order.paused === 'manual'
      ? trial?.cancelling ? 'ui.stationAssociation.020' : 'ui.stationAssociation.050'
      : handover ? order.returnMs ? 'ui.stationAssociation.063' : 'ui.stationAssociation.047'
        : order.returnMs ? 'ui.stationAssociation.057' : 'ui.stationAssociation.050')}</span>}
    {inFlight && <div className="app-player-station-actions">
      {leg && <strong>{ships.find(s => s.id === leg.shipId)?.name}</strong>}
      {!order?.returnMs && handover && <strong>{text('ui.stationAssociation.041')}</strong>}
      {!order?.returnMs && routeBusy(g) ? <span className="is-missing">{text('ui.stationAssociation.030')}</span>
        : <span>{text(order?.returnMs ? 'ui.stationAssociation.051' : 'ui.stationAssociation.024', {
          p1: Math.ceil((order?.returnMs ?? duration - progress) / 1000),
        })}</span>}
    </div>}
    {!a.escorted && g.trade && g.trade.status !== 'finished' && <span className="is-missing">{text('ui.stationAssociation.053')}</span>}
    {!runtime.ready() && <span className="is-missing">{text('ui.playerStationGame.trade.reason.power')}</span>}
    {!trial?.cancelling && <div className="app-player-station-actions">
      {!order ? <button type="button" className="app-btn is-primary" disabled={g.siege.closed || blocked || !runtime.ready()}
        onClick={() => action(route ? 'handover' : 'trial')}>
        <Play size={14} aria-hidden />{text(route ? 'ui.stationAssociation.032' : 'ui.stationAssociation.018')}
      </button> : order.paused ?
        <button type="button" className="app-btn is-primary" disabled={g.siege.closed || !!order.returnMs}
          onClick={() => onCommand('trade', { kind: 'association-resume' })}>
          <Play size={14} aria-hidden />{text(a.escorted ? 'ui.stationAssociation.067' : 'ui.stationAssociation.049')}
        </button> : !a.escorted &&
        <button type="button" className="app-btn" onClick={() => onCommand('trade', { kind: 'association-pause' })}>
          <Pause size={14} aria-hidden />{text('ui.stationAssociation.048')}
        </button>}
      {trial && <><button type="button" className="app-btn is-warn" onClick={() => onCommand('trade', { kind: 'trial-cancel' })}>
        <Square size={14} aria-hidden />{text('ui.stationAssociation.019')}</button>
        <span className="app-dim">{text('ui.stationAssociation.020')}</span></>}
    </div>}
  </div>
}

export function StationAssociation(props: Props) {
  const { runtime, text } = props
  const a = runtime.g.association
  if (!a?.contacted) return <span className="app-dim">{text('ui.stationAssociation.002')}</span>
  const { route, handover, trial, partner } = a
  const prosperity = route && !partner ? stationProsperity(runtime).total : 0
  const eligible = !partner && (handover || prosperity >= HANDOVER_PROSPERITY)
  const stage = partner ? 'ui.stationAssociation.007' : !route ? 'ui.stationAssociation.003'
    : eligible ? 'ui.stationAssociation.006' : 'ui.stationAssociation.004'
  return <details className="app-station-association" data-station-association>
    <summary>
      <strong>{text('ui.stationAssociation.001')}</strong> · {text(stage)}
      {!route && <> · {text('ui.stationAssociation.070', { p1: trialDelivered(a), p2: TRIAL_UNITS })}</>}
      {route && !eligible && !partner && <> · {text('ui.stationAssociation.005', { p1: prosperity, p2: HANDOVER_PROSPERITY })}</>}
      {runtime.g.siege.closed && !a.escorted && !partner && <span className="is-missing"> · {text('ui.stationSiege.079')}</span>}
      {(trial?.paused || handover?.paused) && <span className="is-missing"> · {text('ui.playerStationGame.status.paused')}</span>}
      {a.escorted && !partner && <> · {text('ui.stationAssociation.033')}</>}
    </summary>
    {route && <div className="app-player-station-actions">
      <span>{text('ui.stationAssociation.025', { p1: number.format(route.capacityM3), p2: number.format(2 * route.durationMs / 60000) })}</span>
      <span>{text('ui.stationAssociation.004')}</span>
    </div>}
    {(!route || eligible) && <AssociationOrder key={route ? 'handover' : 'trial'} {...props} />}
    {partner && route && <StationContract {...props} />}
    {partner && a.teamNames && a.producer !== undefined && <div>{text('ui.stationAssociation.052', {
      p1: escortNames(runtime, text) ?? '', p2: a.producer + 1,
    })}</div>}
    <div className="app-player-station-project">
      <strong>{text('ui.stationAssociation.008')}</strong>
      <ol>
        <li>{text('ui.stationAssociation.009', { p1: a.callsign! })}</li>
        {route && <li>{text('ui.stationAssociation.010')}</li>}
        {partner && <li>{text('ui.stationAssociation.011', { p1: a.callsign! })}</li>}
      </ol>
    </div>
  </details>
}
