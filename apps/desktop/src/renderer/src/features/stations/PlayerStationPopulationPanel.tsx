import { Ban, Play, Users } from 'lucide-react'
import { receptionEstimate, incomingEstimate, receptionPreview, receptionSupply } from '../../../../../../../packages/core/src/playerStation/arrivalEstimate'
import { useState } from 'react'
import type { PopulationAction, stationPopulationView, stationTrainingView } from '../../../../../../../packages/core/src/playerStation/index'
import type { PlayerStationText } from './PlayerStationPanel'
import { STATION_NUMBER as NUMBER } from './PlayerStationDetails'

import { PlayerStationResidentJobs } from './PlayerStationResidentJobs'
import { receptionIssue, StationReturnHint, type ReturnIssue, type ReturnJump } from './StationReturn'

export interface StationPopulationPanelProps {
  view: ReturnType<typeof stationPopulationView>
  training?: ReturnType<typeof stationTrainingView>
  construction?: readonly { engineerIndex?: number; cellIndex?: number; durationMs?: number; progressMs?: number
    paused?: boolean; blocked?: boolean; blockedReason?: string }[]
  refining?: readonly { personIndex?: number; cellIndex: number }[]
  mining?: readonly { personIndex: number; phase: string }[]
  research?: { personIndex: number; cellIndex: number }
  additionalOccupations?: readonly { personIndex: number; label: string }[]
  ships: readonly { id: string; name: string; available: boolean; freeM3: number; location: 'home' | 'source' | 'elsewhere' }[]
  text: PlayerStationText
  port?: ReturnIssue
  jump?: ReturnJump
  onCommand(action: PopulationAction): void
}

const PAGE_SIZE = 10
function Roster({ view, training, construction = [], refining = [], mining = [], research, additionalOccupations = [], text }: StationPopulationPanelProps) {
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(0)
  const jobs = new Map<number, string>()
  if (training?.active) jobs.set(training.active.personIndex, text(training.active.paused ? 'ui.playerStation.training.personPaused' : 'ui.playerStation.training.personBusy'))
  for (const run of refining) if (run.personIndex !== undefined) jobs.set(run.personIndex, text('ui.playerStation.refining.personOccupied', { p1: run.cellIndex + 1 }))
  for (const run of mining) jobs.set(run.personIndex, text(run.phase === 'returning' ? 'ui.playerStation.mining.personReturning' : 'ui.playerStation.mining.personOccupied'))
  for (const project of construction) if (project.engineerIndex !== undefined) jobs.set(project.engineerIndex,
    text('ui.playerStation.constructionOccupied', { p1: (project.cellIndex ?? 0) + 1 }))
  if (research) jobs.set(research.personIndex, text('ui.playerStation.science.personOccupied', { p1: research.cellIndex + 1 }))
  for (const entry of additionalOccupations) jobs.set(entry.personIndex, entry.label)
  const rows = view.people.flatMap((person, index) => {
    if (person.status === 'dormant') return []
    const qualification = training?.qualifications[index] ?? 'ordinary'
    const resident = person.status === 'resident'
    if (filter === 'transit' ? resident : !resident || (filter !== 'all' && filter !== qualification && filter !== (jobs.has(index) ? 'working' : 'idle'))) return []
    return [{ index, status: person.status, qualification, resident }]
  })
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE)), current = Math.min(page, pages - 1)
  return <details className="app-player-station-project">
    <summary>{text('ui.playerStationGame.residents.detail')} · {text('ui.playerStationGame.residents.roster', { p1: view.residents - jobs.size, p2: jobs.size })}</summary>
    <div className="app-player-station-actions">
      <label className="app-player-station-field">{text('ui.playerStationGame.residents.filter')}
        <select value={filter} onChange={e => { setFilter(e.target.value); setPage(0) }}>
          {['all','idle','working','ordinary','engineer','researcher','transit'].map(k => <option key={k} value={k}>{text(`ui.playerStationGame.residents.${k}`)}</option>)}
        </select>
      </label>
      {pages > 1 && <>
        <button type="button" className="app-btn" disabled={current === 0} onClick={() => setPage(current - 1)}>{text('ui.playerStationGame.residents.prev')}</button>
        <span>{text('ui.playerStationGame.residents.page', { p1: current + 1, p2: pages })}</span>
        <button type="button" className="app-btn" disabled={current === pages - 1} onClick={() => setPage(current + 1)}>{text('ui.playerStationGame.residents.next')}</button>
      </>}
    </div>
    {rows.length === 0 ? <p className="app-dim">{text('ui.playerStationGame.residents.emptyFilter')}</p> : <table className="app-player-station-bill">
      <thead><tr><th scope="col">{text('ui.playerStation.populationUnit')}</th><th scope="col">{text('ui.playerStationGame.residents.skill')}</th>
        <th scope="col">{text('ui.playerStation.populationStatus')}</th></tr></thead>
      <tbody>{rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map(({ index, status, qualification, resident }) => <tr key={index}>
        <th scope="row">{text('ui.playerStation.populationNumber', { p1: index + 1 })}</th>
        <td>{resident && text(`ui.playerStationGame.residents.${qualification}`)}</td>
        <td data-person-status={status} data-person-qualification={training?.qualifications[index] ?? undefined}>
          {jobs.get(index) ?? text(`ui.playerStation.personStatus.${status}`)}
        </td>
      </tr>)}</tbody>
    </table>}
  </details>
}

export function PlayerStationPopulationPanel(props: StationPopulationPanelProps) {
  const { view, ships, text, onCommand } = props
  const [shipId, setShipId] = useState('')
  const [amount, setAmount] = useState({ value: '1', target: false })
  const [beds, setBeds] = useState('0')
  const [mode, setMode] = useState('once')
  const [stock, setStock] = useState<Record<string, string>>({})
  const trip = view.trip, plan = view.plan
  const score = view.prosperity
  const linked = mode === 'prosperity' && !!score
  const reserve: Record<string, number> = {}
  const validStock = (value: string) => value !== '' && Number.isSafeInteger(Number(value)) && Number(value) >= 0
  const validReserve = view.revivalBill.every(row => validStock(stock[row.itemId] ?? '0'))
  for (const row of view.revivalBill) if (validStock(stock[row.itemId]) && Number(stock[row.itemId]) > 0)
    reserve[row.itemId] = Number(stock[row.itemId])
  const selectedShip = ships.find(ship => ship.id === (plan?.shipId ?? shipId))
    ?? (plan ? undefined : ships.find(ship => ship.available && ship.freeM3 >= view.unitM3) ?? ships[0])
  const remaining = view.dormant + view.protected
  const count = linked ? score.target - view.residents : Number(amount.value) - (amount.target ? view.residents : 0)
  const keepFree = view.dispatchUnlocked ? Number(beds) : 0
  const seats = Math.floor((selectedShip?.freeM3 ?? 0) / view.unitM3)
  const fill = Math.min(remaining, view.protected + Math.max(0, view.freeBeds - keepFree))
  const gap = Math.min(remaining, Math.max(view.protected, view.jobs?.staffing.gap ?? 0))
  const validCount = Number.isSafeInteger(count) && count >= 1 && count <= remaining
  const validBeds = Number.isInteger(keepFree) && keepFree >= 0 && keepFree <= view.people.length
  const issue = receptionIssue(view, text, props.port)
  const canStart = !view.departureBlocked && !!selectedShip && seats > 0 && validBeds && validReserve && view.sourceKnown && view.built
  const estimate = !plan && canStart && validCount && selectedShip.location !== 'elsewhere'
    ? receptionEstimate(count, seats, !view.residents, view.lanes, {
      people: view.people, sourceSupplied: selectedShip.location === 'source' ? view.sourceSupplied : undefined,
    }) : undefined
  const arrival = trip && view.receptionReady ? incomingEstimate(view, trip) : undefined
  const draft = {
    ...(mode !== 'once' && { goal: linked ? 'prosperity' as const : view.residents + count }),
    ...(Object.keys(reserve).length && { reserve }),
  }
  const start = (n: number, byGap = false) => selectedShip && onCommand({ kind: 'start', shipId: selectedShip.id, count: n, keepFree, byGap, ...draft })
  const pending = view.outstanding
  const units = plan ? Math.max(0, (plan.stopped ? 0 : pending) - view.reserved) : validCount ? Math.max(0, count - view.protected) : 0
  const materials = plan ? view.revivalBill : receptionPreview(view.revivalBill, draft)
  const supplied = receptionSupply(materials, draft.goal === undefined ? view.dormant : units).total
  return <section className="app-player-station app-player-station-population" aria-label={text('ui.playerStation.populationTitle')}>
    <header className="app-player-station-head">
      <h3 className="app-player-station-title"><Users size={17} aria-hidden="true" />{text('ui.playerStation.populationTitle')}</h3>
      <span className="app-dim">{text(view.sourceKnown ? 'ui.playerStation.sourceKnown' : 'ui.playerStation.sourceUnknown')}</span>
    </header>
    <dl className="app-player-station-stats">
      {(['residents', 'reserved', 'dormant', 'protected', 'capacity'] as const).map(key => <div key={key}>
        <dt>{text(`ui.playerStation.population.${key}`)}</dt><dd>{view[key]}</dd>
      </div>)}
    </dl>
    <div className="app-player-station-project-head">
      <strong>{text('ui.playerStationGame.residents.freeBeds')} · {view.freeBeds}</strong>
      <span data-reception-lanes={view.lanes} title={text('ui.stationReception.004', { p1: view.laneLimit })}>
        {text('ui.stationReception.002', { p1: view.lanes })}
      </span>
      <span className="app-dim">{text('ui.playerStationGame.residents.stages', { p1: view.processing, p2: view.waiting, p3: view.aboard, p4: view.receiving })}</span>
    </div>
    {view.protected > 0 && <span className="is-missing">{text('ui.playerStationGame.residents.protected', { p1: view.protected })}</span>}
    {score && view.built && <div className="wh-shift-row" role="status">
      <strong>{text('ui.stationPopulationPlan.009', { p1: score.total, p2: score.threshold, p3: score.base, p4: score.target })}</strong>
      {view.missing.length > 0 && <span className="is-missing">{text('ui.stationPopulationPlan.010', { p1: view.missing.length })}</span>}
    </div>}
    {!plan && !remaining ? <span className="app-dim">{text('ui.playerStationGame.residents.empty')}</span> : !plan ? <>
    <div className="app-player-station-actions">
      {score && <label className="app-player-station-field">{text('ui.stationPopulationPlan.011')}
        <select value={mode} onChange={event => {
          setMode(event.target.value)
          if (event.target.value === 'fixed') setAmount({ value: String(validCount ? view.residents + count : view.residents + 1), target: true })
        }}>
          <option value="once">{text('ui.stationPopulationPlan.012')}</option>
          <option value="fixed">{text('ui.stationPopulationPlan.013')}</option>
          <option value="prosperity">{text('ui.stationPopulationPlan.014', { p1: score.threshold })}</option>
        </select>
      </label>}
      <label className="app-player-station-field">{text('ui.playerStation.transferShip')}
        <select aria-label={text('ui.playerStation.transferShip')} value={selectedShip?.id ?? ''} onChange={event => setShipId(event.target.value)}>
          {ships.map(ship => <option key={ship.id} value={ship.id}>{ship.name} · {NUMBER.format(ship.freeM3)} m³ · {text(ship.available ? 'ui.playerStation.shipIdle' : 'ui.playerStation.shipOccupied')}</option>)}
        </select>
      </label>
      {mode === 'once' && <label className="app-player-station-field">{text('ui.stationReception.001')}
        <input type="number" min={1} max={remaining} step={1} value={!amount.target ? amount.value : validCount ? count : ''}
          aria-label={text('ui.stationReception.001')} aria-invalid={!amount.target && !validCount}
          onChange={event => setAmount({ value: event.target.value, target: false })} />
      </label>}
      {!linked && <label className="app-player-station-field">{text('ui.playerStation.transferCount')}
        <input type="number" min={view.residents + 1} max={view.residents + remaining} step={1}
          value={amount.target ? amount.value : validCount ? view.residents + count : ''}
          aria-label={text('ui.playerStation.transferCount')} aria-invalid={amount.target && !validCount}
          onChange={event => setAmount({ value: event.target.value, target: true })} />
      </label>}
      {view.dispatchUnlocked && <label className="app-player-station-field">{text('ui.playerStationGame.residents.keepFree')}
        <input type="number" min={0} max={view.people.length} value={beds} onChange={event => setBeds(event.target.value)} />
      </label>}
      {score && view.revivalBill.map(row => <label key={row.itemId} className="app-player-station-field">
        {text('ui.stationPopulationPlan.015', { p1: row.itemName })}
        <input type="number" inputMode="numeric" min={0} step={1} value={stock[row.itemId] ?? '0'}
          aria-invalid={!validStock(stock[row.itemId] ?? '0')}
          onChange={event => setStock({ ...stock, [row.itemId]: event.target.value })} />
      </label>)}
      {mode === 'once' && <button type="button" className="app-btn" disabled={!fill || !validBeds} onClick={() => setAmount({ value: String(fill), target: false })}>
        {text('ui.playerStationGame.residents.space')}
      </button>}
      <button type="button" className="app-btn is-primary" disabled={!canStart || !validCount} onClick={() => start(count)}>
        <Play size={15} aria-hidden="true" />{text('ui.playerStation.startTransfer')}
      </button>
      {mode === 'once' && view.dispatchUnlocked && <button type="button" className="app-btn" disabled={!canStart || !gap} onClick={() => start(gap, true)}>
        {text('ui.playerStationGame.residents.gapStart', { p1: gap })}
      </button>}
    </div>
    {score && <span className="app-dim">{text('ui.stationPopulationPlan.016')}</span>}
    {issue ? <StationReturnHint issue={issue} text={text} jump={props.jump} here="reception" /> : <div role="status">
      {!view.built ? <span className="is-missing">{text('ui.playerStationGame.status.body-required')}</span>
        : !validBeds ? <span className="is-missing">{text('ui.playerStationGame.residents.range', { p1: view.people.length })}</span>
        : !validReserve ? <span className="is-missing">{text('ui.stationPopulationPlan.017')}</span>
        : linked && count <= 0 ? <span>{text('ui.stationPopulationPlan.018')}</span>
        : !validCount ? <span className="is-missing">{amount.target
          ? text('ui.stationReception.003', { p1: view.residents + 1, p2: view.residents + remaining })
          : text('ui.playerStationGame.residents.invalid', { p1: remaining })}</span>
        : !selectedShip || seats < 1 ? <span className="is-missing">{text('ui.playerStationGame.residents.noShip', { p1: view.unitM3 })}</span>
        : <span className="app-dim">{text(`ui.playerStation.shipLocation.${selectedShip.location}`)} · {view.residents
          ? text('ui.playerStationGame.residents.supply', { p1: supplied, p2: seats })
          : text('ui.playerStationGame.residents.first', { p1: seats })}</span>}
    </div>}
    {!issue && !view.receptionReady && view.built && <span className="is-missing">{text('ui.playerStation.transferWait.facilities')}</span>}
    {estimate && <span className="app-dim" data-trip-estimate="">{text('ui.stationWorks.015', { p1: estimate.trips, p2: NUMBER.format(estimate.ms / 60_000) })}</span>}
    {validCount && validBeds && count > fill && <span className="is-missing">{text('ui.stationWorks.016', { p1: count - fill })}</span>}
    {!view.dispatchUnlocked && view.residents > 0 && <span className="app-dim">{text('ui.playerStationGame.residents.gapLocked')}</span>}
    </> : <>
      <div className="app-player-station-project-head">
        <strong>{selectedShip?.name ?? plan.shipId}</strong>
        <span>{text('ui.playerStation.transferRemaining', { p1: pending })}</span>
        <button type="button" className="app-btn is-warn" disabled={plan.stopped} onClick={() => onCommand({ kind: 'stop' })}>
          <Ban size={15} aria-hidden="true" />{text('ui.playerStation.stopTransfer')}
        </button>
      </div>
      {!plan.stopped && !plan.byGap && <span className="app-dim">{plan.goal === 'prosperity' && score
        ? text('ui.stationPopulationPlan.014', { p1: score.threshold }) : plan.goal !== undefined
          ? text('ui.stationPopulationPlan.019', { p1: plan.goal }) : text('ui.stationReception.005', { p1: view.residents + plan.remaining })}</span>}
      {!plan.stopped && (plan.reserve || plan.goal !== undefined) && <div className="wh-shift-row">
        {view.revivalBill.map(row => <span key={row.itemId}>{text('ui.stationPopulationPlan.020', {
          p1: row.itemName, p2: NUMBER.format(plan.reserve?.[row.itemId] ?? 0), p3: NUMBER.format(row.floor) })}</span>)}
      </div>}
      {plan.byGap && <span className="app-dim">{text('ui.playerStationGame.residents.goal')}</span>}
      {!!plan.keepFree && <span className="app-dim">{text('ui.playerStationGame.residents.hold', { p1: plan.keepFree })}</span>}
      {trip ? <div className="app-player-station-project" data-population-phase={trip.phase}>
        <div className="app-player-station-project-head">
          <strong>{text(`ui.playerStation.transferPhase.${trip.phase}`)}</strong>
          <span>{text('ui.playerStation.transferPhaseRemaining', { p1: NUMBER.format(trip.remainingMs / 60_000) })}</span>
        </div>
        {arrival !== undefined && <span data-arrival-estimate="">{text('ui.stationWorks.017', { p1: NUMBER.format(Math.ceil(arrival / 6000) / 10) })}</span>}
        <span className="app-dim">{trip.phase === 'empty-home' ? text('ui.playerStationGame.residents.emptyTrip')
          : text('ui.playerStation.transferLoad', { p1: trip.slots, p2: trip.slots * view.unitM3 })}</span>
      </div> : null}
      {/* ⟪文案调整 2026-12-27⟫ 接人停航时先显示封港和复航条件，保留本趟进度。 */}
      {!plan.stopped && <StationReturnHint issue={issue} text={text} jump={props.jump} here="reception" />}
      {plan.stopped && <p className="app-player-station-notice is-missing">{text('ui.playerStation.transferStopping')}</p>}
      {trip?.safety && <p className="app-player-station-notice is-missing">{text('ui.playerStation.transferSafety')}</p>}
    </>}
    {view.receptionReady && !view.freeBeds && !view.protected && remaining > 0 && <span className="is-missing">{text('ui.playerStationGame.residents.full')}</span>}
    {view.jobs && <PlayerStationResidentJobs jobs={view.jobs} text={text} onCommand={onCommand} size={view.people.length}
      construction={props.construction} additionalOccupations={props.additionalOccupations} />}
    {(view.residents > 0 || view.reserved > 0) && <Roster {...props} />}
    <table className="app-player-station-bill app-player-station-revival-bill">
      <caption>{text('ui.playerStation.revivalBill')} · {text('ui.playerStationGame.residents.batch', { p1: units })}</caption>
      <thead><tr><th scope="col">{text('ui.playerStation.material')}</th><th scope="col">{text('ui.playerStationGame.residents.cost')}</th>
        <th scope="col">{text('ui.playerStation.available')}</th><th scope="col">{text('ui.playerStation.sourceMaterials')}</th>
        <th scope="col">{text('ui.playerStationGame.residents.missing')}</th></tr></thead>
      <tbody>{materials.map(row => <tr key={row.itemId}><th scope="row">{row.itemName}</th><td>{NUMBER.format(row.need)}</td>
        <td>{NUMBER.format(Math.max(0, row.available - row.floor))}</td><td>{NUMBER.format(row.sourceAvailable)}</td>
        <td>{NUMBER.format(Math.max(0, units * row.need - Math.max(0, row.available - row.floor) - row.sourceAvailable - row.inTransit))}</td></tr>)}</tbody>
    </table>
  </section>
}
