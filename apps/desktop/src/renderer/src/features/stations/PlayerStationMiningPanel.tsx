import { useState } from 'react'
import { Ban, Pause, Pickaxe, Play } from 'lucide-react'
import type { StationMiningAction, stationMiningView } from '../../../../../../../packages/core/src/playerStation/index'
import type { PlayerStationText } from './PlayerStationPanel'
import { STATION_NUMBER as NUMBER } from './PlayerStationDetails'
import { StationChoiceModal, type StationChoiceOption } from './StationChoiceModal'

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
  const [choiceModal, setChoiceModal] = useState<'ship' | 'person' | 'belt' | string | null>(null)
  const available = people.filter(p => p.available && !view.runs.some(r => r.personIndex === p.index))
  const reliefAvailable = (index: number) => available.some(p => p.index === index) && !view.runs.some(r => r.replacement === index)
  const ship = ships.find(entry => entry.available && entry.id === shipId) ?? ships.find(entry => entry.available) ?? ships[0]
  const person = available.find(entry => entry.index === personIndex) ?? available[0]
  const belt = belts.find(entry => entry.id === beltId) ?? belts[0]
  const shipChoices: StationChoiceOption[] = ships.map(entry => ({ id: entry.id, title: entry.name,
    detail: `${NUMBER.format(entry.capacityM3)} m³ · ${text(entry.available ? 'ui.playerStation.shipIdle' : 'ui.playerStation.shipOccupied')}`,
    searchText: entry.name, disabled: !entry.available, selected: ship?.id === entry.id }))
  const personChoices: StationChoiceOption[] = available.map(entry => ({ id: String(entry.index), title: text('ui.playerStation.populationNumber', { p1: entry.index + 1 }),
    selected: person?.index === entry.index }))
  const beltChoices: StationChoiceOption[] = belts.map(entry => ({ id: entry.id, title: entry.name, searchText: entry.name, selected: belt?.id === entry.id }))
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
          <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal(run.shipId)}>
            {reliefs[run.shipId] === undefined || reliefs[run.shipId] < 0 ? text('ui.playerStationGame.residents.noRelief')
              : text('ui.playerStation.populationNumber', { p1: reliefs[run.shipId] + 1 })}
          </button>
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
        <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('ship')}>
          {ship?.name ?? text('ui.playerStation.refining.noShip')}{ship ? ` · ${NUMBER.format(ship.capacityM3)} m³` : ''}
        </button>
      </label>
      <label className="app-player-station-field">{text('ui.playerStation.mining.person')}
        <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('person')}>
          {person ? text('ui.playerStation.populationNumber', { p1: person.index + 1 }) : text('ui.playerStation.refining.noPerson')}
        </button>
      </label>
      <label className="app-player-station-field">{text('ui.playerStation.mining.belt')}
        <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('belt')}>
          {belt?.name ?? text('ui.playerStation.mining.belt')}
        </button>
      </label>
      <button type="button" className="app-btn is-primary" disabled={!ship?.available || !person?.available || !belt}
        onClick={() => ship && person && belt && onCommand({ kind: 'assign', shipId: ship.id, personIndex: person.index, beltId: belt.id })}>
        <Play size={14} aria-hidden="true" />{text('ui.playerStation.mining.assign')}
      </button>
    </div>
    {choiceModal === 'ship' && <StationChoiceModal text={text} title={text('ui.playerStation.mining.ship')} options={shipChoices}
      onClose={() => setChoiceModal(null)} onSelect={id => { setShipId(id); setChoiceModal(null) }} />}
    {choiceModal === 'person' && <StationChoiceModal text={text} title={text('ui.playerStation.mining.person')} options={personChoices}
      onClose={() => setChoiceModal(null)} onSelect={id => { setPersonIndex(Number(id)); setChoiceModal(null) }} />}
    {choiceModal === 'belt' && <StationChoiceModal text={text} title={text('ui.playerStation.mining.belt')} options={beltChoices}
      onClose={() => setChoiceModal(null)} onSelect={id => { setBeltId(id); setChoiceModal(null) }} />}
    {typeof choiceModal === 'string' && !['ship', 'person', 'belt'].includes(choiceModal) && (() => {
      const run = view.runs.find(entry => entry.shipId === choiceModal)
      if (!run) return null
      const reliefChoices: StationChoiceOption[] = [
        { id: '-1', title: text('ui.playerStationGame.residents.noRelief'), selected: (reliefs[run.shipId] ?? -1) < 0 },
        ...available.map(entry => ({ id: String(entry.index), title: text('ui.playerStation.populationNumber', { p1: entry.index + 1 }),
          disabled: view.runs.some(other => other.replacement === entry.index), selected: reliefs[run.shipId] === entry.index })),
      ]
      return <StationChoiceModal text={text} title={text('ui.playerStationGame.residents.relief')} options={reliefChoices}
        onClose={() => setChoiceModal(null)} onSelect={id => { setReliefs({ ...reliefs, [run.shipId]: Number(id) }); setChoiceModal(null) }} />
    })()}
  </section>
}
