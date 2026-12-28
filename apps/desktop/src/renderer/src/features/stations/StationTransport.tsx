import { useState } from 'react'
import { combatRosterOf, departureView, transitStatus } from '@whale/core'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { fmtDuration } from '../../i18n/fmt'
import { constructionStage, FleetControls } from './ConstructionFleet'
import { stationText as text, type TransportCommand } from './PlayerStationGameSupport'
import { STATION_NUMBER as NUMBER } from './PlayerStationDetails'
import type { PlayerStationView } from './PlayerStationPanel'
import { TransportCargo } from './StationProgress'

type Ships = ReturnType<PlayerStationGameRuntime['shipsView']>
type Summary = ReturnType<PlayerStationGameRuntime['supplyView']>

function Dispatch({ fleet, disabled, send }: {
  fleet?: boolean; disabled: boolean; send: (repeat: boolean) => void
}) {
  return <div className="app-player-station-actions">
    <button type="button" className="app-btn" disabled={disabled} data-station-single={fleet ? 'fleet' : 'ships'}
      onClick={() => send(false)}>{text('ui.playerStationGame.supply.single')}</button>
    <button type="button" className="app-btn is-primary" disabled={disabled} data-station-bulk={fleet ? 'fleet' : 'start'}
      onClick={() => send(true)}>{text('ui.stationTransport.029')}</button>
  </div>
}

function AuxiliaryDispatch({ ships, roster, disabled, command }: {
  ships: Ships; roster: string[]; disabled: boolean; command: TransportCommand
}) {
  const idle = ships.filter(ship => ship.auxiliary && ship.available && ship.location === 'home')
  const [selected, setSelected] = useState<string[]>([])
  const selectedSet = new Set(selected)
  const shipIds = idle.map(ship => ship.id).filter(id => selectedSet.has(id))
  const all = !!idle.length && idle.length === shipIds.length
  const send = (repeat: boolean) => {
    if (!shipIds.length) return
    const result = command('delivery', { target: 'body', shipIds, ...(repeat && { repeat: true }) })
    if (result.ok) setSelected([])
  }
  return <section className="app-player-station-project" aria-label={text('ui.Expedition.261')} data-station-dispatch="ships">
    <div className="app-player-station-project-head">
      <h4 className="app-player-station-title">{text('ui.Expedition.261')}</h4>
      <div className="app-player-station-actions">
        <span>{text('ui.stationTransport.030', { p1: shipIds.length, p2: idle.length })}</span>
        <button type="button" className="app-btn is-small" data-station-select-all disabled={!idle.length}
          onClick={() => setSelected(all ? [] : idle.map(ship => ship.id))}>
          {text(all ? 'ui.fitFill.011' : 'ui.stationTransport.031')}</button>
      </div>
    </div>
    {idle.length ? <>
      <span className="app-dim">{text('ui.stationTransport.032')}</span>
      <div className="wh-transport-ships">
        {idle.map(ship => <label key={ship.id} className="app-player-station-toggle">
          <input type="checkbox" data-station-ship={ship.id} checked={selectedSet.has(ship.id)} value={ship.id}
            onChange={event => setSelected(event.target.checked ? [...shipIds, ship.id] : shipIds.filter(id => id !== ship.id))} />
          <span>{ship.name}</span>
          <span className="app-dim">{NUMBER.format(ship.freeM3)} m³</span>
          {roster.includes(ship.id) && <span className="app-dim">{text('ui.stationTransport.009')}</span>}
        </label>)}
      </div>
    </> : <span className="app-dim">{text('ui.Expedition.206')}</span>}
    <Dispatch disabled={disabled || !shipIds.length} send={send} />
  </section>
}

export function StationTransport({ runtime, ships, view, summary, command, onDeck }: {
  runtime: PlayerStationGameRuntime; ships: Ships; view: PlayerStationView; summary: Summary
  command: TransportCommand; onDeck: () => void
}) {
  const { state, ctx, host } = runtime
  const stage = constructionStage(state)
  const preparing = !view.built && !view.project
  const blocked = !view.bodyApproved || view.bodyPaused || summary.waiting
  const roster = stage ? stage.run.loads.map(load => load.shipId) : combatRosterOf(state)
  const departure = stage && departureView(state)
  const progress = stage && (departure?.kind === 'siteDeliver' ? departure : transitStatus(state, ctx))
  const byId = new Map(ships.map(ship => [ship.id, ship]))
  return <>
    {preparing && <div className="app-player-station-actions">
      <button type="button" className="app-btn is-small" onClick={onDeck}>{text('ui.stationSections.033')}</button>
      <span className="app-dim">{text(!view.bodyApproved ? 'ui.stationTransport.033' : view.bodyPaused
        ? 'ui.stationTransport.034' : 'ui.playerStationGame.supply.bulkHint')}</span>
    </div>}
    {(preparing || stage) && <section className="app-player-station-project" aria-label={text('ui.stationTransport.009')} data-station-dispatch="fleet">
      <div className="app-player-station-project-head">
        <h4 className="app-player-station-title">{text('ui.stationTransport.009')}</h4>
        {stage ? <FleetControls stage={stage} command={command} />
          : <Dispatch fleet disabled={blocked} send={repeat => command('delivery', {
            target: 'body', fleet: true, ...(repeat && { repeat: true }),
          })} />}
      </div>
      {stage && progress ? <>
        <div className="app-player-station-actions">
          <strong>{stage.label}</strong>
          {departure?.kind === 'siteDeliver' && <span>{text(departure.textId)}</span>}
          <span>{stage.mode}</span>
          <span>{text('ui.stationTransport.018', { p1: roster.length, p2: stage.run.trips })}</span>
          <span className="app-dim">{text('ui.boost.005', { p1: fmtDuration(progress.remainingMs) })}</span>
        </div>
        <progress value={progress.percent} max={100} aria-label={stage.label} />
        <span className="app-dim">{text(stage.canReturn ? 'ui.stationTransport.012' : 'ui.stationTransport.035')}</span>
      </> : <span className="app-dim">{text('ui.stationTransport.036')}</span>}
      <div className="wh-transport-ships">
        {roster.map((id, i) => {
          const ship = byId.get(id)
          return <div key={id} className="app-player-station-actions">
            <span>{ship?.name ?? text('ui.playerStationGame.security.lost')}</span>
            {stage ? <TransportCargo cargo={stage.run.loads[i].cargo} itemName={host.itemName} />
              : ship && <>
                <span className="app-dim">{NUMBER.format(ship.freeM3)} m³</span>
                {ship.auxiliary && (!ship.available || ship.location !== 'home') &&
                  <span className="is-missing">{text('ui.playerStation.shipOccupied')}</span>}
              </>}
          </div>
        })}
      </div>
    </section>}
    {preparing && <AuxiliaryDispatch ships={ships} roster={roster} command={command} disabled={blocked} />}
    {!view.built && <details className="app-player-station-disclosure">
      <summary>{text('ui.playerStationGame.deck.materials')}</summary>
      {view.bill.map(row => <div key={row.itemId}>{row.itemName} · {text('ui.playerStationGame.deck.available', {
        p1: NUMBER.format(host.available(row.itemId)), p2: NUMBER.format(summary.incoming[row.itemId] ?? 0),
        p3: NUMBER.format(view.recoveryMaterials[row.itemId] ?? 0),
      })}</div>)}
    </details>}
  </>
}
