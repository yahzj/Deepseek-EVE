import { useState } from 'react'
import { Play, Shield, Square, Truck } from 'lucide-react'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { stationSecurityPreview } from '../../../../../../../packages/core/src/playerStation/security'
import { routeBusy } from '../../../../../../../packages/core/src/playerStation/frontierRoutes'
import { protectedStock } from '../../../../../../../packages/core/src/playerStation/associationLogistics'
import { associationBusy, previewTrade, resumeTradeBlock, tradeCapacity, tradeCargo, tradeConditions, TRADE_GOODS, TRADE_TRIPS_MAX,
  type TradeKind, type TradeRisk, type TradeTerms } from '../../../../../../../packages/core/src/playerStation/trade'
import type { PlayerStationText } from './PlayerStationPanel'
import type { StationGameCommand } from './PlayerStationGameSupport'
import { crewForDisplay } from './stationCrewNames'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import { StationAssociation } from './StationAssociation'
import { confirmDuty, dutyStatus } from './PlayerStationGameCrewDuty'
import { associationIssue, portIssue, StationReturnHint, tradeIssue, waitingTradeIssue, type ReturnJump } from './StationReturn'
import { StationChoiceModal, type StationChoiceOption } from './StationChoiceModal'

interface Props {
  runtime: PlayerStationGameRuntime
  text: PlayerStationText
  onCommand: StationGameCommand
  jump?: ReturnJump
}
const groups = ['parts', 'ammo', 'surplus', 'transfer', 'local', 'harbor'] as const
type Group = typeof groups[number]
const policies = ['open', 'hold', 'escorted'] as const
const prefix = 'ui.playerStationGame.trade.'
const reason = (text: PlayerStationText, code: string) => text(prefix + 'reason.' + code, { p1: TRADE_TRIPS_MAX })

function TradeProgress({ runtime, text, onCommand, jump }: Props) {
  const p = runtime.g.trade
  if (!p) return null
  const { leg } = p
  const closed = runtime.g.siege.closed
  const blocked = closed || resumeTradeBlock(runtime)
  const cause = p.status === 'waiting' || closed && p.reason === 'risk' ? undefined : p.reason
  const ship = p.pickup ? undefined : runtime.shipsView().find(s => s.id === p.shipId)
  return <section className="app-player-station-project" aria-label={text(prefix + 'record')} data-trade-status={p.status}>
    <div className="app-player-station-actions"><strong>{text(prefix + 'picked', {
      p1: text(prefix + p.kind), p2: runtime.host.itemName(p.itemId),
      p3: p.pickup ? text('ui.stationAssociation.026') : ship?.name ?? text('ui.playerStationGame.noShip'),
    })}</strong><span>{text(prefix + 'status.' + p.status)}</span></div>
    <div className="app-player-station-actions">
      <span>{text(prefix + (p.kind === 'transfer' ? 'moved' : 'tally'), { p1: number.format(p.filled), p2: p.runs, p3: p.trips })}</span>
      {p.kind !== 'transfer' && <span>{text(prefix + (p.kind === 'surplus' ? 'sold' : 'paid'), {
        p1: number.format(p.kind === 'surplus' ? p.gross : p.amount), p2: number.format(p.kind === 'surplus' ? p.amount : p.budget - p.gross),
      })}</span>}
    </div>
    <div className="app-dim">{text(prefix + 'terms', { p1: number.format(p.quantity), p2: number.format(p.price),
      p3: number.format(p.budget), p4: number.format(p.reserve) })} · {text(p.pickup ? 'ui.stationAssociation.026' : prefix + 'policy.' + p.risk)}</div>
    {leg && <>
      <progress value={leg.progressMs} max={leg.durationMs} aria-label={text(prefix + 'record')} />
      <div>{text('ui.playerStationGame.status.' + leg.phase)} · {text('ui.playerStationGame.security.remaining', {
        p1: Math.ceil((leg.durationMs - leg.progressMs) / 1000),
      })} · {text(prefix + 'load', { p1: number.format(tradeCargo(p)) })}</div>
    </>}
    {p.pickup && leg && routeBusy(runtime.g) && <span className="is-missing">{text('ui.stationAssociation.030')}</span>}
    {!closed && p.status === 'waiting' && <StationReturnHint issue={waitingTradeIssue(runtime, text)} text={text} jump={jump} here="routes" />}
    {cause && <span role="status" className="app-dim">
      {p.pickup && cause === 'risk' ? text(leg ? 'ui.stationAssociation.029' : 'ui.stationAssociation.028') : reason(text, cause)}</span>}
    {p.status !== 'finished' && <div className="app-player-station-actions">
      {p.status === 'waiting' && <button className="app-btn is-primary" type="button" disabled={!!blocked} onClick={() => onCommand('trade', { kind: 'resume' })}>
        <Play size={14} aria-hidden />{text(prefix + 'resume')}</button>}
      <button className="app-btn is-warn" type="button" disabled={p.status === 'stopping'} onClick={() => onCommand('trade', { kind: 'stop' })}>
        <Square size={14} aria-hidden />{text(prefix + (leg ? 'pause' : 'stop'))}</button>
    </div>}
  </section>
}

function EscortOrder({ runtime, text, onCommand, route }: Props & { route: 'local' | 'harbor' }) {
  const [ids, select] = useState<string[]>([])
  const security = runtime.securityView()
  const host = runtime.securityDutyHost()
  const teams = runtime.g.crew.teams.filter(t => !t.archived && host.team(t.id)?.available)
    .map(crewForDisplay(text, runtime.g.crew))
  const valid = ids.filter(id => teams.some(team => team.id === id))
  const check = stationSecurityPreview(runtime.g.security, host, valid)
  const busy = !!security.mission && (!security.jointReady || !!security.mission2)
  const escort = () => {
    const trainingShipIds = confirmDuty(teams, valid, false, text)
    if (!trainingShipIds) return
    if (!trainingShipIds.length) onCommand('trade', { kind: 'escort', teamIds: valid, route })
    else {
      const dispatch = { teamIds: valid, trainingShipIds }
      onCommand('security', { kind: 'start', missionKind: 'escort', route, target: security.mission ? 'mission2' : 'mission', ...dispatch })
    }
    select([])
  }
  return <>
    <fieldset style={{ minWidth: 0, margin: 0 }}>
      <legend>{text(prefix + 'team')}</legend>
      <div className="app-player-station-actions">{teams.map(team => <label key={team.id} className="app-player-station-toggle">
        <input type="checkbox" checked={valid.includes(team.id)} onChange={event => select(event.target.checked
          ? [...valid, team.id] : valid.filter(id => id !== team.id))} />{team.name}
        {team.planned && <> · {dutyStatus(runtime, team, text)}</>}
      </label>)}</div>
      {!teams.length && <span className="app-dim">{text(prefix + 'noTeam')}</span>}
    </fieldset>
    <div className="app-player-station-actions">
      <span>{text('ui.stationAssociation.056')}</span>
      {check.ok && check.budget && <span>{text('ui.playerStationGame.security.budget', { p1: valid.length, p2: check.budget.maxShips,
        p3: check.budget.cost, p4: check.budget.capacity })}</span>}
    </div>
    {!check.ok && valid.length > 0 && <span className="is-missing">{text('ui.playerStationGame.status.' + check.reason)}</span>}
    {busy && <span className="is-missing">{text('ui.playerStationGame.status.busy')}</span>}
    {security.missions.filter(m => m.kind === 'escort').map(m => <div key={m.id}>
      {text(prefix + 'mission', { p1: text('ui.playerStationGame.security.' + (m.route ?? 'local')),
        p2: text('ui.playerStationGame.status.' + m.phase), p3: Math.ceil(m.remainingMs / 1000) })}</div>)}
    <div className="app-player-station-actions">
      <button type="button" className="app-btn is-primary" disabled={runtime.g.siege.closed || !check.ok || busy || !security.ready}
        onClick={escort}>
        <Shield size={15} aria-hidden />{text(prefix + 'escort')}</button>
      <span className="app-dim">{text(prefix + 'report')}</span>
    </div>
  </>
}

function TradeOrder({ runtime, text, onCommand, kind, jump }: Props & { kind: TradeKind }) {
  const [itemId, setItem] = useState(TRADE_GOODS[kind][0])
  const ships = runtime.shipsView().filter(s => s.auxiliary)
  const [shipId, setShip] = useState(() => ships.find(s => runtime.shipFree(s.id))?.id ?? '')
  const [risk, setRisk] = useState<TradeRisk>('open')
  const [choiceModal, setChoiceModal] = useState<'ship' | 'item' | null>(null)
  const [collect, setCollect] = useState(false)
  const [draft, edit] = useState<Record<string, string>>({})
  const sale = kind === 'surplus', transfer = kind === 'transfer', single = kind === 'parts'
  const pickup = sale && !!runtime.g.association?.route && collect
  const available = runtime.host.available(itemId)
  const read = (field: string, fallback: number) => draft[field] ?? String(fallback)
  const inputs = { quantity: read('quantity', single ? 100 : 60), reserve: read('reserve', 0), trips: read('trips', 1),
    price: read('price', runtime.ctx.marketGoods.get(itemId)?.basePrice ?? 1), budget: read('budget', 10000) }
  const parse = (value: string) => /^\d+$/.test(value) ? Number(value) : NaN
  const terms: TradeTerms = { kind, itemId, shipId, quantity: parse(inputs.quantity), price: transfer ? 0 : parse(inputs.price),
    budget: transfer ? 0 : parse(inputs.budget), reserve: sale || transfer ? parse(inputs.reserve) : 0,
    trips: single ? 1 : parse(inputs.trips), risk: transfer || pickup ? 'open' : risk, ...(pickup && { pickup: true }) }
  const quote = previewTrade(runtime, { ...terms })
  const conditions = tradeConditions(runtime)
  const problem = runtime.g.siege.closed ? undefined : !conditions.service ? 'service' : !conditions.ready ? 'power'
    : !pickup && !shipId ? 'ship' : quote.reason
  const pending = problem === 'risk' || problem === 'escort'
  const input = (field: keyof typeof inputs, label: string) => <label className="app-player-station-field">
    {text(prefix + label)}<input type="number" inputMode="numeric" min={field === 'reserve' ? 0 : 1} step={1}
      max={field === 'trips' ? TRADE_TRIPS_MAX : Number.MAX_SAFE_INTEGER} value={inputs[field]}
      onChange={e => edit({ ...draft, [field]: e.target.value })} />
  </label>
  const shipChoices: StationChoiceOption[] = ships.map(s => ({ id: s.id, title: s.name,
    detail: runtime.shipFree(s.id) ? text('ui.playerStation.shipIdle') : text('ui.playerStation.shipOccupied'), disabled: !runtime.shipFree(s.id), selected: shipId === s.id }))
  const itemChoices: StationChoiceOption[] = TRADE_GOODS[kind].map(id => ({ id, title: runtime.host.itemName(id), selected: itemId === id }))
  return <>
    <div className="app-player-station-actions">
      {sale && runtime.g.association?.route && <label className="app-player-station-toggle">
        <input type="checkbox" checked={pickup} onChange={e => setCollect(e.target.checked)} />
        {text('ui.stationAssociation.026')}
      </label>}
      {!pickup && <label className="app-player-station-field">{text(prefix + 'vessel')}
        <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('ship')}>{ships.find(s => s.id === shipId)?.name ?? text('ui.playerStationGame.crew.selectShip')}</button>
      </label>}
      <label className="app-player-station-field">{text(prefix + 'cargo')}
        <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('item')}>{runtime.host.itemName(itemId)}</button>
      </label>
      {input('quantity', single ? 'target' : 'quantity')}
      {!transfer && <>{input('price', sale ? 'floor' : 'price')}{input('budget', sale ? 'turnover' : 'budget')}</>}
      {(sale || transfer) && input('reserve', 'reserve')}
      {!single && input('trips', 'trips')}
      {!transfer && !pickup && tradeConditions(runtime).routing && <label className="app-player-station-field">{text(prefix + 'risk')}
        <select value={risk} onChange={e => setRisk(e.target.value as TradeRisk)}>
          {policies.map(policy => <option key={policy} value={policy}>{text(prefix + 'policy.' + policy)}</option>)}
        </select>
      </label>}
    </div>
    {pickup && <span className="app-dim">{text('ui.stationAssociation.027')} {Number.isSafeInteger(terms.reserve) &&
      text('ui.stationAssociation.023', { p1: number.format(available), p2: number.format(protectedStock(runtime, itemId, terms.reserve)) })}</span>}
    {!transfer && !pickup && <span className="app-dim">{text(prefix + 'market')} {!tradeConditions(runtime).routing
      ? text(prefix + 'routing') : risk === 'escorted' ? text(prefix + 'holdNote') : ''}</span>}
    <div className="app-player-station-actions">
      <span>{text(prefix + 'stock', { p1: number.format(available), p2: number.format(tradeCapacity(runtime, terms)) })}</span>
      {quote.best && <span>{text(prefix + 'priceNow', { p1: number.format(quote.best) })}</span>}
      {quote.units > 0 && <>
        <span>{text(prefix + (transfer ? 'contents' : 'quote'), { p1: number.format(quote.units),
          p2: number.format(transfer ? runtime.g.population.sourceMaterials[itemId] ?? 0 : quote.gross) })}</span>
        <span>{text(prefix + 'duration', { p1: number.format(quote.durationMs / 60000) })}</span>
      </>}
    </div>
    <div className="app-player-station-actions">
      <button type="button" className="app-btn is-primary" disabled={runtime.g.siege.closed || !!problem && !pending} data-station-trade-start={kind}
        onClick={() => onCommand('trade', { ...terms, kind: 'start', order: kind })}>
        <Truck size={15} aria-hidden />{text(prefix + (pending ? 'blocked' : 'start'))}</button>
      {problem && <StationReturnHint issue={tradeIssue(text, problem, pickup)} text={text} jump={jump} here="routes" />}
    </div>
    {choiceModal === 'ship' && <StationChoiceModal text={text} title={text(prefix + 'vessel')} options={shipChoices}
      onClose={() => setChoiceModal(null)} onSelect={id => { setShip(id); setChoiceModal(null) }} />}
    {choiceModal === 'item' && <StationChoiceModal text={text} title={text(prefix + 'cargo')} options={itemChoices}
      onClose={() => setChoiceModal(null)} onSelect={id => { setItem(id); edit({}); setChoiceModal(null) }} />}
  </>
}

export function StationTrade(props: Props) {
  const { runtime, text } = props
  const [group, change] = useState<Group>('parts')
  const c = tradeConditions(runtime), plan = runtime.g.trade
  const busy = plan && plan.status !== 'finished' || associationBusy(runtime.g)
  const showTradeFirst = plan?.status === 'waiting' && !runtime.g.siege.closed
  const issue = portIssue(runtime, text) ?? associationIssue(runtime, text)
  const [groupModal, setGroupModal] = useState(false)
  const groupChoices: StationChoiceOption[] = groups.map(id => ({ id, title: text(prefix + id), detail: text(prefix + 'help.' + id), selected: group === id }))
  return <section className="app-player-station" data-station-trade aria-label={text(prefix + 'title')}>
    <header className="app-player-station-head">
      <h3 className="app-player-station-title"><Truck size={17} aria-hidden />{text(prefix + 'title')}</h3>
      {c.dispatch && <span className={c.observed && c.threat ? 'is-missing' : 'app-dim'}>
        {text(prefix + (!c.observed ? 'riskUnknown' : c.threat ? 'riskKnown' : 'riskFree'))}</span>}
    </header>
    <StationReturnHint issue={issue} text={text} jump={props.jump} here="routes" />
    {showTradeFirst && <TradeProgress {...props} />}
    <StationAssociation {...props} />
    {!showTradeFirst && <TradeProgress {...props} />}
    {!c.dispatch ? <div className="app-player-station-actions"><span className="app-dim">{text(prefix + 'lock')}</span>
      {props.jump && <button type="button" className="app-btn is-small" onClick={() => props.jump?.('lab')}>{text('ui.stationSections.013')}</button>}
    </div> : <>
      <div className="app-player-station-actions">
        <label className="app-player-station-field">{text(prefix + 'order')}
          <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setGroupModal(true)}>{text(prefix + group)}</button>
        </label>
        <span className="app-dim">{text(prefix + 'help.' + group)}</span>
      </div>
      {groupModal && <StationChoiceModal text={text} title={text(prefix + 'order')} options={groupChoices}
        onClose={() => setGroupModal(false)} onSelect={id => { change(id as Group); setGroupModal(false) }} />}
      {group === 'local' || group === 'harbor' ? <EscortOrder {...props} route={group} /> : busy
        ? !runtime.g.siege.closed && <span className="app-dim">{reason(text, 'busy')}</span> : <TradeOrder key={group} {...props} kind={group} />}
    </>}
  </section>
}
