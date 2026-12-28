import { useState } from 'react'
import { Ban, Pause, Pickaxe, Play } from 'lucide-react'
import type { StationMiningAction, stationMiningView } from '../../../../../../../packages/core/src/playerStation/index'
import type { PlayerStationText } from './PlayerStationPanel'
import { STATION_NUMBER as NUMBER } from './PlayerStationDetails'

interface MiningPanelProps {
  view: ReturnType<typeof stationMiningView>
  ships: readonly { id: string; name: string; available: boolean; capacityM3: number }[]
  people: readonly { index: number; available: boolean }[]
  belts: readonly { id: string; name: string }[]
  text: PlayerStationText
  itemName(id: string): string
  onCommand(action: StationMiningAction): void
}

// 船只/人员/采集点为明确派工输入，货物始终标明在船或已卸货，不把在途量当仓库量。
export function PlayerStationMiningPanel({ view, ships, people, belts, text, itemName, onCommand }: MiningPanelProps) {
  const [shipId, setShipId] = useState(ships[0]?.id ?? '')
  const [personIndex, setPersonIndex] = useState(0)
  const [beltId, setBeltId] = useState(belts[0]?.id ?? '')
  const [reliefs, setReliefs] = useState<Record<string, number>>({})
  const available = people.filter(p => p.available && !view.runs.some(r => r.personIndex === p.index))
  const reliefAvailable = (index: number) => available.some(p => p.index === index) && !view.runs.some(r => r.replacement === index)
  const ship = ships.find(entry => entry.available && entry.id === shipId) ?? ships.find(entry => entry.available) ?? ships[0]
  const person = available.find(entry => entry.index === personIndex) ?? available[0]
  const belt = belts.find(entry => entry.id === beltId) ?? belts[0]
  return <section className="app-player-station app-player-station-mining" aria-label={text('ui.playerStation.mining.title')}>
    <header className="app-player-station-head">
      <h3 className="app-player-station-title"><Pickaxe size={17} aria-hidden="true" />{text('ui.playerStation.mining.title')}</h3>
      <span className="app-dim">{text('ui.playerStation.mining.tasks', { p1: view.runs.length })}</span>
    </header>
    {view.runs.map(run => <div key={run.shipId} className="app-player-station-project" data-mining-ship={run.shipId}>
      <div className="app-player-station-project-head">
        <strong>{ships.find(entry => entry.id === run.shipId)?.name ?? run.shipId} · {belts.find(entry => entry.id === run.beltId)?.name ?? run.beltId}</strong>
        <span data-mining-phase={run.phase} className={run.blocked ? 'is-missing' : 'app-dim'}>
          {text(run.blocked ? `ui.playerStation.mining.blocked.${run.blocked}` : `ui.playerStation.mining.phase.${run.phase}`)}
        </span>
      </div>
      <div className="app-player-station-project-head">
        <span>{text('ui.playerStation.populationNumber', { p1: run.personIndex + 1 })}</span>
        <span>{text('ui.playerStation.mining.remaining', { p1: NUMBER.format(run.remainingMs / 1000) })}</span>
      </div>
      <progress value={run.progressMs} max={run.durationMs} aria-label={text('ui.playerStation.mining.progress')} />
      {run.params && <p className="app-player-station-notice app-dim">{text('ui.playerStation.mining.cycle', {
        p1: run.params.unitsPerCycle, p2: NUMBER.format(run.params.cycleMs / 1000), p3: run.tripsDone,
      })}</p>}
      <h4 className="app-player-station-label">{text('ui.playerStation.mining.cargo')}</h4>
      {Object.keys(run.cargo).length > 0 ? <dl className="app-player-station-stats">
        {Object.entries(run.cargo).map(([id, n]) => <div key={id}><dt>{itemName(id)}</dt><dd>{NUMBER.format(n)}</dd></div>)}
      </dl> : <span className="app-dim">{text('ui.playerStation.mining.emptyCargo')}</span>}
      {run.stopping && <p className="app-player-station-notice is-missing">{text('ui.playerStation.mining.stopping')}</p>}
      {!run.stopping && (run.finishTrip ? <div className="app-player-station-actions">
        <span className="app-dim">{run.replacement === undefined ? text('ui.playerStationGame.residents.finishHint')
          : text('ui.playerStationGame.residents.reliefHint', { p1: run.replacement + 1 })}</span>
        <button type="button" className="app-btn" onClick={() => onCommand({ kind: 'continue', shipId: run.shipId })}>
          {text('ui.playerStationGame.residents.continue')}
        </button>
      </div> : <div className="app-player-station-actions">
        <label className="app-player-station-field">{text('ui.playerStationGame.residents.relief')}
          <select value={reliefs[run.shipId] ?? -1} onChange={event => setReliefs({ ...reliefs, [run.shipId]: Number(event.target.value) })}>
            <option value={-1}>{text('ui.playerStationGame.residents.noRelief')}</option>
            {reliefs[run.shipId] >= 0 && !available.some(p => p.index === reliefs[run.shipId]) &&
              <option value={reliefs[run.shipId]} disabled>{text('ui.playerStation.populationNumber', { p1: reliefs[run.shipId] + 1 })} · {text('ui.playerStation.refining.occupied')}</option>}
            {available.map(p => <option key={p.index} value={p.index} disabled={view.runs.some(r => r.replacement === p.index)}>
              {text('ui.playerStation.populationNumber', { p1: p.index + 1 })}
            </option>)}
          </select>
        </label>
        <button type="button" className="app-btn" disabled={reliefs[run.shipId] >= 0 && !reliefAvailable(reliefs[run.shipId])}
          onClick={() => onCommand({ kind: 'finish-trip', shipId: run.shipId, replacement: reliefs[run.shipId] >= 0 ? reliefs[run.shipId] : undefined })}>
          {text('ui.playerStationGame.residents.finishTrip')}
        </button>
      </div>)}
      <div className="app-player-station-actions">
        {run.phase !== 'returning' && <button type="button" className="app-btn" onClick={() => onCommand({ kind: run.paused ? 'resume' : 'pause', shipId: run.shipId })}>
          {run.paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}{text(run.paused ? 'ui.playerStation.resume' : 'ui.playerStation.pause')}
        </button>}
        <button type="button" className="app-btn is-warn" disabled={run.stopping} onClick={() => onCommand({ kind: 'stop', shipId: run.shipId })}>
          <Ban size={14} aria-hidden="true" />{text('ui.playerStation.mining.stop')}
        </button>
      </div>
    </div>)}
    {people.length === 1 && !view.runs.length && <span className="app-dim">{text('ui.playerStationGame.residents.miningHint')}</span>}
    <div className="app-player-station-actions">
      <label className="app-player-station-field">{text('ui.playerStation.mining.ship')}
        <select aria-label={text('ui.playerStation.mining.ship')} value={ship?.id ?? ''} onChange={event => setShipId(event.target.value)}>
          {ships.map(entry => <option key={entry.id} value={entry.id} disabled={!entry.available}>
            {entry.name} · {NUMBER.format(entry.capacityM3)} m³{entry.available ? '' : ` · ${text('ui.playerStation.refining.occupied')}`}
          </option>)}
        </select>
      </label>
      <label className="app-player-station-field">{text('ui.playerStation.mining.person')}
        <select aria-label={text('ui.playerStation.mining.person')} value={person?.index ?? ''} onChange={event => setPersonIndex(Number(event.target.value))}>
          {!available.length && <option value="">{text('ui.playerStation.refining.noPerson')}</option>}
          {available.map(entry => <option key={entry.index} value={entry.index}>
            {text('ui.playerStation.populationNumber', { p1: entry.index + 1 })}
          </option>)}
        </select>
      </label>
      <label className="app-player-station-field">{text('ui.playerStation.mining.belt')}
        <select aria-label={text('ui.playerStation.mining.belt')} value={belt?.id ?? ''} onChange={event => setBeltId(event.target.value)}>
          {belts.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </label>
      <button type="button" className="app-btn is-primary" disabled={!ship?.available || !person?.available || !belt}
        onClick={() => ship && person && belt && onCommand({ kind: 'assign', shipId: ship.id, personIndex: person.index, beltId: belt.id })}>
        <Play size={14} aria-hidden="true" />{text('ui.playerStation.mining.assign')}
      </button>
    </div>
  </section>
}
