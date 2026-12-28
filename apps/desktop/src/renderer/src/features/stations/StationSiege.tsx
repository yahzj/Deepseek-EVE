import { Shield } from 'lucide-react'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { siegeView } from '../../../../../../../packages/core/src/playerStation/siegeHost'
import { warView, type WarView } from '../../../../../../../packages/core/src/playerStation/siegeWar'
import type { PlayerStationText } from './PlayerStationPanel'
import { crewNameMap } from './stationCrewNames'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import { StationSiegeOrders, siegeRoleName, siegeShipName, type SiegeCommand } from './StationSiegeOrders'
import { siegeBlock, siegeBill, siegeClock, siegeHeading, siegeStats } from './StationSiegeSummary'
import './StationSiege.css'

interface Props {
  runtime: PlayerStationGameRuntime
  text: PlayerStationText
  onCommand: SiegeCommand
}
type Panel = Props & { defence: ReturnType<typeof siegeView>; war: WarView }

const lineState = {
  ready: 'ui.stationSiege.027', fighting: 'ui.stationSiege.028', waiting: 'ui.stationSiege.029',
  cut: 'ui.stationSiege.030', lost: 'ui.stationSiege.031',
} satisfies Record<WarView['fronts'][number]['state'], string>

function Port({ runtime, text, defence, onCommand }: Panel) {
  const { closed, reason, blocking, canReopen, closedAt, missing } = defence
  if (!closed) return null
  return <div className="wh-siege-status is-alert">
    <div className="app-player-station-project-head">
      <strong className="is-missing">{text(reason === 'raid' ? 'ui.stationSiege.080' : reason === 'siege'
        ? 'ui.stationSiege.081' : 'ui.stationSiege.079')}</strong>
      <span>{text('ui.stationSiege.094', { p1: missing.length })}</span>
      {closedAt !== undefined && <span>{text('ui.stationSiege.096', {
        p1: siegeClock(text, runtime.g.security.clockMs - closedAt, true),
      })}</span>}
    </div>
    <span>{text('ui.stationSiege.082')}</span>
    {blocking === 'rescue' && !runtime.ready() && <strong className="is-missing">{text('ui.stationSiege.084')}</strong>}
    <div className="app-player-station-actions">
      <button type="button" className="app-btn is-warn" disabled={!canReopen}
        onClick={() => onCommand('siege', { kind: 'reopen' })}>{text('ui.stationSiege.088')}</button>
      {blocking ? <strong className="is-missing">{siegeBlock(text, blocking)}</strong>
        : <span>{text(canReopen ? 'ui.stationSiege.089' : 'ui.stationSiege.121')}</span>}
    </div>
  </div>
}

function Strike({ war, text, onCommand, defence }: Panel) {
  if (!war.canSetStrike) return null
  return <div className="wh-siege-section">
    <label className="app-player-station-toggle">
      <input type="checkbox" checked={war.strike} disabled={defence.critical}
        onChange={event => onCommand('siege', { kind: 'war-strike', enabled: event.target.checked })} />
      {text('ui.stationSiege.046')}
    </label>
    <span className="app-dim">{text('ui.stationSiege.047', { p1: 36 })}</span>
    {war.strike && !defence.orders.supply.length && <span className="is-missing">{text('ui.stationSiege.107')}</span>}
  </div>
}

function Intelligence(props: Panel & { nearOnly: boolean }) {
  const { war, text } = props
  if (war.resolved) return null
  if (war.drillOnly) {
    return <details className="app-player-station-disclosure">
      <summary>{text('ui.stationFarewell.009')}</summary>
      <div className="wh-siege-section">
        <span className="app-dim">{text('ui.stationFarewell.011')}</span>
        {props.nearOnly && <span className="app-dim">{text('ui.stationSiege.106')}</span>}
        <Strike {...props} />
      </div>
    </details>
  }
  return <details className="app-player-station-disclosure">
    <summary>{text('ui.stationSiege.036')}
      {war.strike && <span>{text('ui.stationSiege.048')}</span>}
      {!war.active && war.cooldownMs > 0 &&
        <span>{text('ui.stationSiege.014', { p1: siegeClock(text, war.cooldownMs) })}</span>}
    </summary>
    <div className="wh-siege-section">
      <div className="app-player-station-actions">
        <span>{text('ui.stationSiege.037', { p1: war.population, p2: 40 })}</span>
        <span>{text(war.located ? 'ui.stationSiege.039' : 'ui.stationSiege.038')}</span>
        <span>{text('ui.stationSiege.040', { p1: war.reports, p2: 2 })}</span>
        <span>{text(war.strategic ? 'ui.stationSiege.041' : 'ui.stationSiege.042')}</span>
        <span>{text(war.joint ? 'ui.stationSiege.043' : 'ui.stationSiege.044')}</span>
      </div>
      <span className="app-dim">{text('ui.stationSiege.045')}</span>
      {!war.active && <Strike {...props} />}
    </div>
  </details>
}

function Lines({ runtime, text, war, defence }: Panel) {
  if (!war.fronts.length && !defence.participating.length) return null
  const names = crewNameMap(text, runtime.g.crew)
  const reserve = runtime.g.siege.reserveFor
  return <>
    {war.fronts.length > 0 && <div className="wh-siege-lines">
      {war.fronts.map(front => <div className="app-player-station-project" key={front.line}>
        <div className="app-player-station-project-head">
          <strong>{siegeRoleName(text, front.line)}</strong>
          <span className={front.state === 'lost' ? 'is-missing' : undefined}>{text(lineState[front.state])}</span>
        </div>
        {front.state !== 'cut' && front.state !== 'lost' && <div className="app-player-station-actions">
          {front.wave > 0 && <span>{text('ui.stationPirates.050', { p1: front.wave, p2: front.waves })}</span>}
          {front.remainingMs > 0 && <span>{front.state === 'waiting'
            ? text('ui.stationSiege.013', { p1: siegeClock(text, front.remainingMs) })
            : text('ui.playerStationGame.security.remaining', { p1: Math.ceil(front.remainingMs / 1000) })}</span>}
        </div>}
      </div>)}
    </div>}
    {defence.participating.length > 0 && <div className="app-player-station-actions">
      <strong>{text('ui.stationSiege.077')}</strong>
      {defence.participating.map(unit => <span key={unit.role}>
        {siegeRoleName(text, unit.role)}{unit.role === 'reserve' && reserve && ' → ' + siegeRoleName(text, reserve)}
        {' · '}{unit.teamIds.map(id => names.get(id) ?? text('ui.playerStationGame.security.unknownTeam')).join(' / ')}
      </span>)}
    </div>}
  </>
}

function DisabledShips({ runtime, text, defence, onCommand }: Panel) {
  if (!defence.disabled.length) return null
  return <div className="app-player-station-project">
    <div className="app-player-station-actions">
      <strong className="is-missing">{text('ui.stationSiege.090', { p1: defence.disabled.length })}</strong>
      <span>{text('ui.stationSiege.092', { p1: 5 })}</span>
    </div>
    {defence.disabled.map(shipId => {
      const remaining = defence.repairing[shipId] - runtime.g.security.clockMs
      return <div key={shipId} className="app-player-station-actions">
        <span>{siegeShipName(runtime, text, shipId)}</span>
        {remaining > 0 ? <span>{text('ui.stationSiege.093')} · {siegeClock(text, remaining)}</span> :
          <button type="button" className="app-btn is-small" disabled={defence.critical || !!runtime.g.siege.assigned.rescue}
            onClick={() => onCommand('siege', { kind: 'recover-ship', shipId })}>{text('ui.stationSiege.091')}</button>}
      </div>
    })}
  </div>
}

function Progress({ war, text, runtime }: Panel) {
  if (!war.active && (!war.outcome || !runtime.g.siege.war.sequence)) return null
  return <div className="app-player-station-actions">
    <span>{text('ui.stationSiege.034', { p1: number.format(2040), p2: number.format(war.deployed), p3: number.format(war.destroyed) })}</span>
    {!war.active && !war.deployed && <span>{text('ui.stationSiege.127')}</span>}
    <span>{text('ui.stationSiege.032', { p1: war.relays, p2: war.finalScale.toFixed(2) })}</span>
    {war.active && war.tradeBlocked && <strong className="is-missing">{text('ui.stationSiege.033')}</strong>}
  </div>
}

export function StationSiege(props: Props) {
  const { runtime, text } = props
  const defence = siegeView(runtime), war = warView(runtime)
  const panel = { ...props, defence, war }
  const { remaining, orders, missingStock, spent } = defence
  const guard = runtime.g.security.guard
  const nearOnly = orders.auto && !!guard && !guard.paused && !orders.supply.length && !orders.trade.length
  return <section className="app-player-station wh-siege" aria-label={text('ui.stationSiege.001')}>
    <header className="app-player-station-head">
      <h3 className="app-player-station-title"><Shield size={17} aria-hidden />{text('ui.stationSiege.001')}</h3>
      {(!war.drillOnly || war.outcome) && <strong className={war.active ? 'is-missing' : undefined}>{siegeHeading(war, text)}</strong>}
    </header>
    <Port {...panel} />
    <div className={war.active ? 'wh-siege-status is-alert' : 'wh-siege-section'}
      role="group" aria-label={text('ui.stationSiege.130')}>
      <div className="app-player-station-project-head">
        <strong>{text(orders.auto ? 'ui.stationSiege.114' : war.active ? 'ui.stationSiege.051' : 'ui.stationSiege.113')}</strong>
        <span className={remaining ? undefined : 'is-missing'}>
          {text('ui.stationSiege.062', { p1: number.format(remaining), p2: number.format(orders.budget) })}
        </span>
      </div>
      {orders.expensive && <span>{text('ui.stationSiege.124', { p1: runtime.g.siege.kits, p2: runtime.g.siege.drones })}</span>}
      {!war.active && runtime.g.frontier.blockade && <span className="is-missing">{text('ui.stationSiege.033')}</span>}
      {!orders.auto && !war.drillOnly && !war.resolved && !defence.critical && <span>{text('ui.stationSiege.052')}</span>}
      {orders.auto && defence.critical && <span className="app-dim">{text('ui.stationSiege.128')}</span>}
      {orders.auto && !war.resolved && !defence.critical && <>
        {!guard ? <span className="is-missing">{text('ui.stationSiege.076')}</span>
          : guard.paused ? <span className="is-missing">{text('ui.stationAssociation.039')}</span>
          : !war.drillOnly && nearOnly && <span className="app-dim">{text('ui.stationSiege.106')}</span>}
      </>}
      {!!Object.keys(missingStock).length && <span className="is-missing">{text('ui.playerStationGame.security.short', {
        p1: siegeBill(runtime, missingStock),
      })}</span>}
      {war.active && <>
        <Progress {...panel} />
        <Strike {...panel} />
      </>}
      <Lines {...panel} />
    </div>
    <DisabledShips {...panel} />
    <StationSiegeOrders {...panel} />
    <Intelligence {...panel} nearOnly={nearOnly} />
    {((!!war.outcome && !!runtime.g.siege.war.sequence) || defence.engaged > 0) && <details className="app-player-station-disclosure">
      <summary>{text('ui.stationSiege.105')} · {text('ui.stationSiege.110')} · {siegeStats(text, defence)}</summary>
      {!war.active && <Progress {...panel} />}
      <div>{text('ui.stationSiege.078')} · {siegeBill(runtime, spent) || text('ui.playerStationGame.none')}</div>
    </details>}
  </section>
}
