import { useState } from 'react'
import { CREW_SELECTION_CHANCES, CREW_SELECTION_MS, CREW_TALENT_ATTRIBUTES } from '../../../../../../../packages/core/src/playerStation/crewSelection'
import type { CrewTalent } from '../../../../../../../packages/core/src/playerStation/crewTraining'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { PlayerStationText } from './PlayerStationPanel'
import { stationGameLabel, type StationGameCommand } from './PlayerStationGameSupport'
import { TalentInfo, talentName } from './PlayerStationGameCrewTraining'

type View = ReturnType<PlayerStationGameRuntime['crewView']>
type Team = View['teams'][number]
type Props = { view: View; team: Team; text: PlayerStationText; onCommand: StationGameCommand }
const directions = CREW_TALENT_ATTRIBUTES.flatMap(attribute =>
  (['specialist', 'versatile'] as const).map(path => ({ attribute, path })))
const directionName = (text: PlayerStationText, t: Pick<CrewTalent, 'attribute' | 'path'>) =>
  text(`ui.playerStationGame.crew.talent.${t.path}`, { p1: stationGameLabel(text, t.attribute) })
const qualityName = (text: PlayerStationText, q: CrewTalent['quality']) => text(`ui.playerStationGame.crew.talent.quality.${q}`)
const same = (a: CrewTalent, b: CrewTalent) => a.attribute === b.attribute && a.path === b.path && a.quality === b.quality
export const initialTarget = (team: Team): CrewTalent =>
  team.selectionView?.target ?? team.talent ?? team.talentOptions?.[0] ?? { ...directions[0], quality: 0 }

export function goalName(text: PlayerStationText, target: CrewTalent, retire = false) {
  return text(retire ? 'ui.playerStationGame.crew.retire.withTarget' : 'ui.playerStationGame.crew.selection.targetSummary',
    { p1: directionName(text, target), p2: qualityName(text, target.quality) })
}

export function GoalFields({ text, target, change }: {
  text: PlayerStationText; target: CrewTalent; change: (value: CrewTalent) => void
}) {
  const index = directions.findIndex(d => d.attribute === target.attribute && d.path === target.path)
  return <div className="app-player-station-actions">
    <label className="app-player-station-field">{text('ui.playerStationGame.crew.selection.target')}
      <select value={index} onChange={e => change({ ...directions[Number(e.target.value)], quality: target.quality })}>
        {directions.map((d, i) => <option key={i} value={i}>{directionName(text, d)}</option>)}
      </select>
    </label>
    <label className="app-player-station-field">{text('ui.playerStationGame.crew.selection.quality')}
      <select value={target.quality} onChange={e => change({ ...target, quality: Number(e.target.value) as CrewTalent['quality'] })}>
        {([0, 1, 2, 3] as const).map(q => <option key={q} value={q}>{qualityName(text, q)}</option>)}
      </select>
    </label>
  </div>
}

export function SelectionStations({ view, text, focus }: Pick<Props, 'view' | 'text'> & { focus: (id: string) => void }) {
  const cells = view.retraining.cells
  if (!cells.length) return null
  return <details open className="app-player-station-disclosure app-player-station-crew-service">
    <summary>{text('ui.playerStationGame.crew.selection.stations', { p1: cells.filter(c => c.online).length, p2: cells.length })}</summary>
    {cells.map(cell => {
      const team = view.teams.find(entry => entry.id === cell.teamId)
      return <div key={cell.cellIndex} className="app-player-station-actions">
        <strong>{text('ui.playerStationGame.crew.selection.cell', { p1: cell.cellIndex + 1, p2: cell.level })}</strong>
        {team && <button type="button" className="app-btn" onClick={() => focus(team.id)}>{team.name}</button>}
        {!cell.online ? <span className="is-missing">{text('ui.playerStationGame.crew.selection.unavailable')}</span>
          : !team && <span>{text('ui.playerStationGame.crew.emptySeat')}</span>}
        <span className="app-dim">{text('ui.playerStationGame.crew.selection.duration', { p1: Math.round(CREW_SELECTION_MS * cell.factor / 60000) })}</span>
      </div>
    })}
  </details>
}

export function CrewSelection({ view, team, text, onCommand }: Props) {
  const s = team.selectionView
  const [target, setTarget] = useState(() => initialTarget(team))
  if (!s && team.selectionResult && team.talent) return <span className="app-dim">
    {text('ui.playerStationGame.crew.selection.finish', { p1: team.selectionResult.rounds, p2: talentName(text, team.talent) })}
    {team.activity === 'qualifying' && <> · {text('ui.playerStationGame.crew.selection.qualifying',
      { p1: Math.ceil(team.qualificationRemainingMs / 1000) })}</>}
  </span>
  if (!s && (team.talent || team.archived || team.growth || team.progressMs)) return null
  const changing = !!s && !same(s.target, target)
  const ready = team.canSelect && (!s || s.stopped || changing)
  const canAccept = !team.archived && !team.occupied && !!team.shipId && !team.planned
  const submit = () => {
    if (!ready) return
    const label = s ? 'ui.playerStationGame.crew.selection.editConfirm' : 'ui.playerStationGame.crew.selection.confirm'
    if (window.confirm(text(label, { p1: team.name, p2: goalName(text, target) })))
      onCommand('crew', { kind: 'select', teamId: team.id, target })
  }
  const current = s?.current?.target ?? s?.target
  const support = s?.current?.support ?? s?.support
  return <details className="app-player-station-disclosure app-player-station-crew-service" key={s ? 'active' : 'blank'} open>
    <summary>{text('ui.playerStationGame.crew.selection.title')}
      {s && <>
        <span className="app-player-station-crew-active">{text(s.stopped ? 'ui.playerStationGame.crew.selection.stopped' : 'ui.playerStationGame.crew.selection.running')}</span>
        {text('ui.playerStationGame.crew.selection.rounds', { p1: s.rounds, p2: s.best.length })}
      </>}
    </summary>
    <div className="app-player-station-crew-section">
      {s && current && <>
        <div className="app-player-station-actions">
          <strong>{goalName(text, current)}</strong>
          {support !== undefined && <span>{text('ui.playerStationGame.crew.selection.assist', { p1: CREW_SELECTION_CHANCES[support] * 100 })}</span>}
          {s.remainingMs !== null && <span>{text('ui.playerStationGame.crew.selection.clock', { p1: Math.ceil(s.remainingMs / 1000) })}</span>}
          {!s.stopped && <button type="button" className="app-btn" onClick={() => onCommand('crew', { kind: 'stopSelection', teamId: team.id })}>
            {text('ui.playerStationGame.crew.selection.stop')}</button>}
        </div>
        <progress value={s.progressMs} max={CREW_SELECTION_MS} aria-label={text('ui.playerStationGame.crew.selection.title')} />
        {!s.stopped && s.remainingMs === null && <span className="is-missing">{text('ui.playerStationGame.crew.selection.waiting')}</span>}
        {!same(s.target, current) && <span>{text('ui.playerStationGame.crew.selection.next', { p1: goalName(text, s.target) })}</span>}
        {s.remainingMs !== null && <span>{text('ui.playerStationGame.crew.selection.odds', { p1: Math.round(s.chance * 10000) / 100, p2: Math.ceil(s.expectedMs / 60000) })}</span>}
        <span className="app-dim">{text('ui.playerStationGame.crew.selection.timing')}{text('ui.playerStationGame.crew.selection.hold')}</span>
      </>}
      <span>{text('ui.playerStationGame.crew.selection.rules')}{text('ui.playerStationGame.crew.selection.offline')}</span>
      <GoalFields text={text} target={target} change={setTarget} />
      {s?.current && <span className="app-dim">{text('ui.playerStationGame.crew.selection.ruleChange')}</span>}
      <div className="app-player-station-actions">
        <button type="button" className="app-btn is-primary" disabled={!ready} onClick={submit}>
          {text(!s ? 'ui.playerStationGame.crew.selection.start' : s.stopped && !changing
            ? 'ui.playerStationGame.crew.selection.resume' : 'ui.playerStationGame.crew.selection.change')}
        </button>
        {!view.retraining.cells.some(cell => cell.online) && <span className="is-missing">{text('ui.playerStationGame.crew.selection.service')}</span>}
        {(!team.canSelect && view.retraining.cells.some(cell => cell.online) || !!s && !canAccept) && <span className="app-dim">{text('ui.playerStationGame.crew.selection.blank')}</span>}
      </div>
      {s && <>
        <strong>{text('ui.playerStationGame.crew.selection.kept')}</strong>
        {!s.best.length && <span className="app-dim">{text('ui.playerStationGame.crew.selection.noBest')}</span>}
        <div className="app-player-station-crew-options">{s.best.map((talent, choice) => {
          const name = talentName(text, talent)
          return <details key={name} className="app-player-station-crew-option">
            <summary>{name}</summary>
            <div className="app-player-station-crew-section">
              <TalentInfo talent={talent} text={text} />
              <button type="button" className="app-btn" disabled={!canAccept} onClick={() => {
                if (window.confirm(text('ui.playerStationGame.crew.selection.acceptConfirm', { p1: team.name, p2: name })))
                  onCommand('crew', { kind: 'acceptSelection', teamId: team.id, choice })
              }}>{text('ui.playerStationGame.crew.selection.accept', { p1: name })}</button>
            </div>
          </details>
        })}</div>
      </>}
    </div>
  </details>
}
