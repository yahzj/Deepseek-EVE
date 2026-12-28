import { useState } from 'react'
import { CREW_DRILLS, runCrewDrill, type CrewDrill, type CrewDrillResult, type DrillFailure, type DrillLoadout }
  from '../../../../../../../packages/core/src/playerStation/crewDrill'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { PlayerStationText } from './PlayerStationPanel'
import { categoryName } from './PlayerStationGameCrewTraining'
import './playerStationCrewDrills.css'

type View = ReturnType<PlayerStationGameRuntime['crewView']>
type Props = { runtime: PlayerStationGameRuntime; team: View['teams'][number]; view: View; text: PlayerStationText }
type Report = Extract<CrewDrillResult, { ok: true }>
type Reading = Report['current']['observation']

const failureText: Record<DrillFailure, string> = {
  team: 'ui.stationDrills.093', ship: 'ui.stationDrills.094', setup: 'ui.stationDrills.095',
  weapon: 'ui.stationDrills.096', pair: 'ui.stationDrills.097', repair: 'ui.stationDrills.098',
  free: 'ui.stationDrills.099', drones: 'ui.stationDrills.100',
}

function Readings({ value, text }: { value: Reading; text: PlayerStationText }) {
  switch (value.kind) {
    case 'fire':
      return <>
        {value.shots.map((shot, index) => <div key={index}>
          <div>{text('ui.stationDrills.070', { p1: index + 1, p2: shot.weapon, p3: shot.target })}</div>
          <span className="app-dim">{shot.hit ? text('ui.stationDrills.071', { p1: shot.damage }) : text('ui.stationDrills.072')}</span>
        </div>)}
        {!value.shots.length && <span>{text('ui.stationDrills.073')}</span>}
        <strong>{text('ui.stationDrills.075', { p1: value.damage })}</strong>
        {value.destroyed && <span>{text('ui.stationDrills.074')}</span>}
        {value.locked && <span className="app-dim">{text('ui.stationDrills.076')}</span>}
        {value.immune && <span>{text('ui.stationDrills.107')}</span>}
      </>
    case 'maneuver':
      return <>
        <strong>{text(!value.caught ? 'ui.stationDrills.080' : value.restored ? 'ui.stationDrills.077'
          : value.released ? 'ui.stationDrills.078' : 'ui.stationDrills.079')}</strong>
        <span>{text('ui.stationDrills.081', { p1: value.distance, p2: value.reach })}</span>
        <span>{text(value.firing ? 'ui.stationDrills.082' : 'ui.stationDrills.083')}</span>
      </>
    case 'repair':
      return <>
        <span>{text('ui.stationDrills.084', { p1: value.repaired, p2: value.missing })}</span>
        <strong>{text('ui.stationDrills.085', { p1: value.aid })}</strong>
        <span>{text('ui.stationDrills.086', { p1: value.kits })}</span>
      </>
    case 'drones':
      return <>
        <strong>{text(value.first === 'repair' ? 'ui.stationDrills.087'
          : value.first === 'fighter' ? 'ui.stationDrills.088' : 'ui.stationDrills.089')}</strong>
        <span>{text('ui.stationDrills.090', { p1: value.aid })}</span>
        <span>{text('ui.stationDrills.091', { p1: value.support })}</span>
        <span>{text('ui.stationDrills.103', { p1: value.damage })}</span>
        {value.destroyed && <span>{text('ui.stationDrills.092')}</span>}
      </>
  }
}

function DrillColumn({ title, outcome, text, view }: {
  title: string; outcome: Report['current']; text: PlayerStationText; view: View
}) {
  return <section className="app-player-station-drill-column">
    <strong className="app-player-station-crew-active">{title}</strong>
    <Readings value={outcome.observation} text={text} />
    {outcome.otherSkills.map(id => {
      const action = view.skills.find(item => item.id === id) ?? view.traits.find(item => item.id === id)
      return action && <span key={id}><strong>{text(action.nameId)}</strong> · {text(action.descId)}</span>
    })}
    <div className="app-dim">{outcome.activations
      ? text('ui.stationDrills.067', { p1: outcome.activations }) : text('ui.stationDrills.069')}
      {!!outcome.masteries && <> · {text('ui.stationDrills.068', { p1: outcome.masteries })}</>}
    </div>
  </section>
}

function DrillReport({ drill, skill, report, text, view }: {
  drill: CrewDrill; skill: string; report: Report; text: PlayerStationText; view: View
}) {
  const label = drill.id === 'intercept' ? text(report.enabled ? 'ui.stationDrills.060' : 'ui.stationDrills.059')
    : drill.id === 'rescue' ? text(report.enabled ? 'ui.stationDrills.062' : 'ui.stationDrills.061')
    : text(report.enabled ? 'ui.stationDrills.058' : 'ui.stationDrills.057', { p1: skill })
  const source = text(report.loadout === 'practice' ? 'ui.stationDrills.064' : 'ui.stationDrills.063')
  return <div className="app-player-station-crew-section">
    <strong>{text('ui.stationDrills.065', { p1: source })}</strong>
    <span>{text('ui.stationDrills.066')} · {report.equipped.join(' / ')}</span>
    <div className="app-player-station-drill-columns">
      <DrillColumn title={text('ui.stationDrills.056')} outcome={report.current} text={text} view={view} />
      <DrillColumn title={label} outcome={report.comparison} text={text} view={view} />
    </div>
    <span><strong>{text('ui.stationDrills.102')}</strong> · {text(drill.lesson)}</span>
    <span className="app-dim">{text('ui.stationDrills.101')}</span>
  </div>
}

const categories = CREW_DRILLS.filter(item => !item.alternate)

export function CrewDrills({ runtime, view, team, text }: Props) {
  const [drill, setDrill] = useState<CrewDrill>(CREW_DRILLS[0])
  const [report, setReport] = useState<CrewDrillResult>()
  const choose = (entry: CrewDrill) => {
    setDrill(entry)
    setReport(undefined)
  }
  const run = (loadout: DrillLoadout) => setReport(runCrewDrill(runtime.state, runtime.ctx, team.id, drill.id, loadout))
  const skill = drill.id === 'intercept' ? text('ui.stationDrills.105') : drill.id === 'rescue' ? text('ui.stationDrills.106')
    : text(view.skills.find(item => item.id === drill.skillId)!.nameId)
  return <details className="app-player-station-disclosure app-player-station-crew-service">
    <summary>{text('ui.stationDrills.050', { p1: CREW_DRILLS.length })}</summary>
    <div className="app-player-station-crew-section">
      <span className="app-dim">{text('ui.stationDrills.051')}</span>
      <div className="app-player-station-actions app-player-station-drill-actions">
        <label className="app-player-station-field">{text('ui.stationDrills.052')}
          <select value={drill.category} onChange={event => choose(categories.find(item => item.category === event.target.value)!)}>
            {categories.map(item => <option key={item.category} value={item.category}>{categoryName(text, item.category)}</option>)}
          </select>
        </label>
        {CREW_DRILLS.filter(item => item.category === drill.category).map(item =>
          <button key={item.id} type="button" className="app-btn" aria-pressed={item.id === drill.id}
            onClick={() => choose(item)}>{text(item.title)}</button>)}
      </div>
      <span><strong>{text('ui.stationDrills.104')} · {skill}</strong></span>
      <span>{text(drill.scene)}</span>
      <span><strong>{text('ui.stationDrills.053')}</strong> · {text(drill.equipment)}</span>
      <div className="app-player-station-actions app-player-station-drill-actions">
        <button type="button" className="app-btn is-primary" disabled={!team.shipId}
          onClick={() => run('current')}>{text('ui.stationDrills.054')}</button>
        <button type="button" className="app-btn" onClick={() => run('practice')}>{text('ui.stationDrills.055')}</button>
        {!team.shipId && <span className="app-dim">{text('ui.stationDrills.094')}</span>}
      </div>
      <div aria-live="polite" aria-atomic="true">
        {report && (report.ok ? <DrillReport view={view} report={report} drill={drill} skill={skill} text={text} />
          : <span>{text(failureText[report.reason])}</span>)}
      </div>
    </div>
  </details>
}
