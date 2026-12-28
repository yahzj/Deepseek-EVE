import { useState } from 'react'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { rescueView } from '../../../../../../../packages/core/src/playerStation/siegeRescue'
import { COMBAT_MAX_SHIPS } from '../../../../../../../packages/core/src/combat/command/rules'
import { stationGameLabel, type StationGameCommand } from './PlayerStationGameSupport'
import { crewForDisplay } from './stationCrewNames'
import type { PlayerStationText } from './PlayerStationPanel'
import { STATION_NUMBER } from './PlayerStationDetails'

interface Props {
  runtime: PlayerStationGameRuntime
  text: PlayerStationText
  onCommand: StationGameCommand
}
const minutes = (ms: number) => STATION_NUMBER.format(Math.ceil(ms / 6000) / 10)

export function StationRescue({ runtime, text, onCommand }: Props) {
  const [choices, setSelected] = useState<string[]>([])
  const rescue = runtime.g.siege.rescue
  if (!rescue.batch && !rescue.last) return null
  const selected = choices.filter(id => runtime.g.crew.teams.some(t => t.id === id && !t.archived))
  const v = rescueView(runtime, selected)
  const source = v.source && text(`ui.playerStationGame.security.sourceName.${v.source}`)
  const remaining = minutes(v.remainingMs)
  const last = v.last && <span className="app-dim">{v.last.count
    ? text('ui.stationRescue.025', { p1: v.last.count }) : text('ui.stationRescue.026')}</span>
  const guild = () => {
    if (v.takenAt !== undefined && window.confirm(text('ui.stationRescue.019', { p1: v.need, p2: v.pending })))
      onCommand('siege', { kind: 'rescue-guild', count: v.pending, takenAt: v.takenAt })
  }
  const available = v.teams.filter(team => team.available || selected.includes(team.id))
  return <section className="app-player-station-project" aria-label={text('ui.stationRescue.001')}>
    <div className="app-player-station-project-head">
      <strong>{text('ui.stationRescue.001')}</strong>{last}
    </div>
    {!!v.missing.length && <>
      <div className="app-player-station-project-head">
        <strong className="is-missing">{text('ui.stationRescue.002', { p1: v.missing.length })}</strong>
        <span>{text('ui.stationRescue.003', { p1: v.missing.map(i => i + 1).join(' / ') })}</span>
      </div>
      {source && v.pending > 0 && <span>{v.escapeMs ? text('ui.stationRescue.004', { p1: source, p2: minutes(v.escapeMs) })
        : v.guards ? text('ui.stationRescue.005', { p1: source, p2: v.guards })
        : text('ui.stationRescue.006', { p1: source, p2: v.pending })}</span>}
      {v.clearing > 0 && <span>{text('ui.stationRescue.007', { p1: v.clearing })}</span>}
      {v.sheltered > 0 && <span>{text('ui.stationRescue.008', { p1: v.sheltered })}</span>}
    </>}
    {v.phase && <span role="status">{v.phase === 'returning'
      ? v.aboard ? text('ui.stationRescue.023', { p1: v.aboard, p2: remaining }) : text('ui.stationRescue.024', { p1: remaining })
      : text(v.phase === 'guild' ? 'ui.stationRescue.020' : v.phase === 'outbound' ? 'ui.stationRescue.021' : 'ui.stationRescue.022',
        { p1: remaining })}</span>}
    {v.free && <>
      {v.chased && v.escapeMs > 0 ? <span>{text('ui.stationRescue.014')}</span> : <>
        <span className="app-dim">{text('ui.stationRescue.012', { p1: v.unitM3 })}</span>
        <div className="app-player-station-actions">
          {available.length === 0 && <span className="is-missing">{text('ui.stationRescue.028')}</span>}
          {available.map(crewForDisplay(text, runtime.g.crew)).map(team => {
            const chosen = selected.includes(team.id)
            return <label key={team.id} className="app-player-station-toggle">
              <input type="checkbox" checked={chosen} disabled={!chosen && selected.length >= COMBAT_MAX_SHIPS}
                onChange={() => setSelected(chosen ? selected.filter(id => id !== team.id) : [...selected, team.id])} />
              {team.name}
            </label>
          })}
        </div>
        {v.reason && <span className="is-missing">{v.reason === 'ship' ? text('ui.stationRescue.027')
          : v.reason === 'requirements' ? text('ui.stationRescue.015') : stationGameLabel(text, v.reason)}</span>}
        {v.seats > 0 && <span>{text('ui.stationRescue.013', { p1: v.seats, p2: minutes(v.legMs) })}</span>}
        <div className="app-player-station-actions">
          <button type="button" className="app-btn is-primary" disabled={!v.seats}
            onClick={() => onCommand('siege', { kind: 'rescue-dispatch', teamIds: selected })}>
            {text(v.escapeMs ? 'ui.stationRescue.009' : v.guards ? 'ui.stationRescue.010' : 'ui.stationRescue.011')}
          </button>
          {v.guards > 0 && <span className="app-dim">{text('ui.stationRescue.029')}</span>}
        </div>
      </>}
      <div className="app-player-station-actions">
        <span>{text('ui.stationRescue.016', { p1: v.pending, p2: minutes(v.durationMs) })}</span>
        <span className={v.available < v.need ? 'is-missing' : 'app-dim'}>{text('ui.stationRescue.017', { p1: v.need, p2: v.available })}</span>
        <button type="button" className="app-btn" disabled={v.available < v.need} onClick={guild}>{text('ui.stationRescue.018')}</button>
      </div>
    </>}
  </section>
}
