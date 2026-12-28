import { useState } from 'react'
import { GROWTH_PER_DRIVE } from '../../../../../../../packages/core/src/playerStation/crewRetraining'
import { CREW_CHOICE_EVENTS, type CrewAttribute } from '../../../../../../../packages/core/src/playerStation/crewContent'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { PlayerStationText } from './PlayerStationPanel'
import { stationGameLabel, type StationGameCommand } from './PlayerStationGameSupport'
import { talentName } from './PlayerStationGameCrewTraining'
import { careerText } from './PlayerStationGameCrewCareer'
import { GoalFields, goalName, initialTarget } from './PlayerStationGameCrewSelection'

type View = ReturnType<PlayerStationGameRuntime['crewView']>
type Team = View['teams'][number]
type Props = { view: View; team: Team; text: PlayerStationText; onCommand: StationGameCommand; shipName: string; focus: (id: string) => void }

function losses({ team, text, view, shipName }: Props) {
  const none = text('ui.playerStationGame.none')
  const named = (items: readonly { id: string; nameId: string }[], ids: string[]) =>
    ids.map(id => items.find(entry => entry.id === id)).map(item => item ? text(item.nameId) : none).join(' · ') || none
  const attributes = (values: Record<CrewAttribute, number>) =>
    Object.entries(values).map(([key, n]) => stationGameLabel(text, key) + ' ' + n).join(' · ')
  const pending = CREW_CHOICE_EVENTS.find(e => e.id === team.pending?.eventId)
  const rewards = team.pending?.options.map(r => named(r.kind === 'skill' ? view.skills : view.traits, [r.id]))
  const relief = view.teams.filter(t => t.id !== team.id && !t.archived && t.shipAvailable && !t.planned && !t.occupied && t.activity === 'idle')
  return [
    text('ui.playerStationGame.crew.retire.identity', { p1: team.name, p2: shipName, p3: team.tier, p4: team.members.map(n => n + 1).join(' / ') }),
    text('ui.playerStationGame.crew.retire.warning'),
    text('ui.playerStationGame.crew.talent.title') + ' · ' + (team.talent ? talentName(text, team.talent)
      : team.talentOptions?.map(t => talentName(text, t)).join(' / ') || none),
    text('ui.playerStationGame.crew.retire.growth', { p1: team.growth, p2: team.potential, p3: Math.floor(team.progressMs / 1000) }),
    text('ui.playerStationGame.crew.retire.attributes') + ' · ' + attributes(team.attributes),
    text('ui.playerStationGame.crew.retire.extra') + ' · ' + attributes(team.talentAttributes),
    text('ui.playerStationGame.crew.retire.points', { p1: team.pointsAvailable, p2: team.spentPoints,
      p3: team.specialtyPoints, p4: team.specialtyEarned - team.specialtyPoints }),
    text('ui.playerStationGame.crew.learned') + ' · ' + named(view.skills, team.skills),
    text('ui.playerStationGame.crew.opportunities') + ' · ' + named(view.skills, team.opportunities),
    text('ui.playerStationGame.crew.traits') + ' · ' + named(view.traits, team.traits),
    text('ui.playerStationGame.crew.retire.pending') + ' · ' + (pending && rewards ? text(pending.nameId) + ' · ' + rewards.join(' / ') : none),
    ...(team.career?.mastered.length ? [careerText(text)('ui.playerStationGame.career.loss', { p1: named(view.skills, team.career.mastered) })] : []),
    ...(team.career?.mentoring ? [careerText(text)('ui.playerStationGame.career.endLesson', { p1: named(view.skills, [team.career.mentoring]) })] : []),
    text('ui.playerStationGame.crew.retire.records'),
    text('ui.playerStationGame.crew.retire.yield', { p1: team.retireYield }),
    text('ui.playerStationGame.crew.retire.next', { p1: team.tier }),
    relief.length ? text('ui.playerStationGame.crew.retire.reliefTeams', { p1: relief.length })
      : text('ui.playerStationGame.crew.retire.noRelief'),
    text('ui.playerStationGame.crew.retire.relief'),
  ]
}

export function CrewReorganize(props: Props) {
  const { view, team, text, onCommand, focus } = props
  const [auto, setAuto] = useState(false)
  const [target, setTarget] = useState(() => initialTarget(team))
  const [review, setReview] = useState(false)
  const allowed = view.retraining.service && team.canReorganize
  const blocked = auto && !view.retraining.cells.some(c => c.online)
  const lines = review && allowed ? [...losses(props), auto ? goalName(text, target, true) : text('ui.playerStationGame.crew.retire.withoutTarget')] : []
  const submit = () => {
    if (!review || !allowed || blocked || !window.confirm([text('ui.playerStationGame.crew.retire.confirm', { p1: team.name }), ...lines].join('\n'))) return
    const result: unknown = onCommand('crew', { kind: 'reorganize', teamId: team.id, confirm: true, ...(auto ? { target } : {}) })
    setReview(false)
    if (result && typeof result === 'object' && 'ok' in result && result.ok && 'teamId' in result && typeof result.teamId === 'string') focus(result.teamId)
  }
  return <details className="app-player-station-disclosure app-player-station-crew-service" open={!!team.talent || !!team.growth} onToggle={e => {
    if (!e.currentTarget.open) setReview(false)
  }}>
    <summary>{text('ui.playerStationGame.crew.retire.title')} · {text('ui.playerStationGame.crew.retire.yield', { p1: team.retireYield })}</summary>
    <div className="app-player-station-crew-section">
      <span>{text('ui.playerStationGame.crew.retire.rule', { p1: GROWTH_PER_DRIVE })}</span>
      {blocked && <span className="is-missing">{text('ui.playerStationGame.crew.selection.service')}</span>}
      {!allowed ? <span className="is-missing">{text(!view.retraining.service
        ? 'ui.playerStationGame.crew.retire.service' : 'ui.playerStationGame.crew.retire.busy')}</span> : !review ? <>
        <label className="app-player-station-toggle">
          <input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} />
          {text('ui.playerStationGame.crew.retire.auto')}
        </label>
        {auto && <>
          <GoalFields text={text} target={target} change={setTarget} />
          <span className="app-dim">{text('ui.playerStationGame.crew.selection.rules')}</span>
        </>}
        <div className="app-player-station-actions">
          <button type="button" className="app-btn" disabled={blocked} onClick={() => setReview(true)}>{text('ui.playerStationGame.crew.retire.review')}</button>
        </div>
      </> : <>
        <div className="app-player-station-crew-review">
          {lines.map((line, i) => <p key={i} className={i === 1 ? 'is-missing' : undefined}>{line}</p>)}
        </div>
        <div className="app-player-station-actions">
          <button type="button" className="app-btn" onClick={() => setReview(false)}>{text('ui.playerStationGame.crew.retire.cancel')}</button>
          <button type="button" className="app-btn is-warn" disabled={blocked} onClick={submit}>{text('ui.playerStationGame.crew.retire.submit')}</button>
        </div>
      </>}
    </div>
  </details>
}
