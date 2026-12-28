import { useState } from 'react'
import { CREW_TURN_GROWTH, type CrewPlan } from '../../../../../../../packages/core/src/playerStation/crewCareer'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { CREW_CAREER_TEXT_IDS } from '../../../../../../../packages/data/src/l10n/crewCareer'
import { fmtDurationShort } from '../../i18n/fmt'
import type { PlayerStationText } from './PlayerStationPanel'
import type { StationGameCommand } from './PlayerStationGameSupport'
import { CrewRewardDetail } from './PlayerStationGameCrewTraining'

type View = ReturnType<PlayerStationGameRuntime['crewView']>
type Team = View['teams'][number]
type Props = { team: Team; view: View; text: PlayerStationText; onCommand: StationGameCommand }
type SummaryProps = Pick<Props, 'team' | 'text'>
export type PlanOptions = Omit<CrewPlan, 'course'>

export function careerText(source: PlayerStationText): PlayerStationText {
  return (id, params) => source(CREW_CAREER_TEXT_IDS[id] ?? id, params)
}

const duration = (ms: number) => fmtDurationShort(Math.ceil(ms / 1000) * 1000)

function nextStage(team: Team, text: PlayerStationText) {
  const next = team.milestones[0]
  return next ? text('ui.playerStationGame.career.next', { p1: next.growth, p2: duration(next.remainingMs) })
    : text('ui.playerStationGame.career.full')
}

export function CrewMilestones({ team, text: source }: SummaryProps) {
  const text = careerText(source)
  const exam = team.activity === 'qualifying'
  return <div className="app-player-station-actions app-player-station-crew-milestones">
    {exam ? <span>{text('ui.playerStationGame.career.qualification', { p1: duration(team.qualificationRemainingMs) })}</span>
      : team.growthRemaining > 0 && <span>{text('ui.playerStationGame.career.step', { p1: duration(team.remainingMs) })}</span>}
    <strong>{nextStage(team, text)}</strong>
    {team.planned && <span>{text('ui.playerStationGame.career.planned', { p1: team.career.target ?? team.potential })}
      {team.career.rotate && <> · {text('ui.playerStationGame.career.rotation')}</>}</span>}
  </div>
}

export function CrewPlanFields({ team, text: source, plan, change }: {
  team?: Team; text: PlayerStationText; plan: PlanOptions; change: (plan: PlanOptions) => void
}) {
  const text = careerText(source)
  const end = team && Math.min(plan.target ?? team.potential, team.potential)
  const estimate = team?.milestones.find(stage => stage.growth === end)
  if (team && !team.growthRemaining) return null
  return <div className="app-player-station-actions app-player-station-crew-service">
    <label className="app-player-station-field">{text('ui.playerStationGame.career.target')}
      <select value={plan.target ?? ''} onChange={event => change({ ...plan, target: Number(event.target.value) || undefined })}>
        <option value="">{text('ui.playerStationGame.career.potential')}</option>
        {[12, 24, 48, 72].map(n => <option value={n} key={n} disabled={!!team && n <= team.growth}>
          {text('ui.playerStationGame.career.growth', { p1: n })}
        </option>)}
      </select>
    </label>
    <label className="app-player-station-toggle">
      <input type="checkbox" checked={!!plan.rotate} onChange={event => change({ ...plan, rotate: event.target.checked })} />
      {text('ui.playerStationGame.career.rotate')}
    </label>
    {estimate && <span>{text('ui.playerStationGame.career.estimate', { p1: estimate.growth, p2: duration(estimate.remainingMs) })}</span>}
    {team && !estimate && <span className="is-missing">{text('ui.playerStationGame.career.reached')}</span>}
    <span className="app-dim">{text('ui.playerStationGame.career.release')}{' '}{text('ui.stationCrewShift.001', { p1: CREW_TURN_GROWTH })}</span>
  </div>
}

export function CrewSummary({ team, text: source, target }: SummaryProps & { target?: number }) {
  const text = careerText(source)
  const c = team.career
  return <span className="app-player-station-crew-summary">
    <span>{text('ui.playerStationGame.career.summary', { p1: team.growth, p2: team.potential, p3: c.sorties, p4: c.battles,
      p5: c.mastered.length, p6: c.limit, p7: c.proven.length })}</span>
    {c.options.some(o => o.eligible) && <strong className="app-player-station-crew-active">{text('ui.playerStationGame.career.ready')}</strong>}
    {!team.archived && <span className="app-dim">
      {team.activity === 'qualifying' ? text('ui.playerStationGame.career.qualification', { p1: duration(team.qualificationRemainingMs) })
        : nextStage(team, text)}
      {team.planned && <> · {text('ui.playerStationGame.career.planned', { p1: c.target ?? team.potential })}
        {c.rotate && <> · {text('ui.playerStationGame.career.rotation')}</>}</>}
      {!team.planned && target !== undefined && team.growth >= target && <> · {text('ui.playerStationGame.career.reached')}</>}
    </span>}
  </span>
}

function Mastery({ team, view, text, onCommand, option }: Props & { option: Team['career']['options'][number] }) {
  const c = team.career
  const { skillId, eligible, learned, requiresBattle } = option
  const skill = view.skills.find(item => item.id === skillId)
  if (!skill) return null
  const name = text(skill.nameId)
  const effect = text(`ui.playerStationGame.career.effect.${skillId}`)
  const mastered = c.mastered.includes(skillId)
  const disabled = c.disabled.includes(skillId)
  const proven = c.proven.includes(skillId)
  const action = text(!mastered ? 'ui.playerStationGame.career.master'
    : disabled ? 'ui.playerStationGame.career.enable' : 'ui.playerStationGame.career.disable')
  const allowed = !team.archived && (mastered || eligible)
  const submit = () => {
    if (!allowed) return
    if (mastered) onCommand('crew', { kind: 'masterToggle', teamId: team.id, skillId, enabled: disabled })
    else if (window.confirm(text('ui.playerStationGame.career.confirm', { p1: team.name, p2: name, p3: effect })))
      onCommand('crew', { kind: 'master', teamId: team.id, skillId })
  }
  return <div className="app-player-station-crew-entry app-player-station-crew-mastery">
    <div>
      <div className="app-player-station-actions">
        <strong title={text(skill.descId)}>{name}</strong>
        {mastered ? <>
          <span className={disabled ? 'app-dim' : 'app-player-station-crew-active'}>{text(disabled
            ? 'ui.playerStationGame.career.disabled' : 'ui.playerStationGame.career.enabled')}</span>
          <span className={proven ? 'app-player-station-crew-active' : 'app-dim'}>{text(proven
            ? 'ui.playerStationGame.career.proven' : 'ui.playerStationGame.career.unproven')}</span>
        </> : <>
          {!learned && <span className="app-dim">{text('ui.playerStationGame.career.learn')}</span>}
          {requiresBattle && !c.battles && <span className="app-dim">{text('ui.playerStationGame.career.battle')}</span>}
          {learned && c.mastered.length >= c.limit && <span className="app-dim">{text('ui.playerStationGame.career.noSlot')}</span>}
          {eligible && <span className="app-player-station-crew-active">{text('ui.playerStationGame.career.ready')}</span>}
        </>}
      </div>
      <span>{effect}</span>
    </div>
    <button type="button" className={eligible ? 'app-btn is-primary' : 'app-btn'} disabled={!allowed}
      aria-label={action + ' ' + name} onClick={submit}>{action}</button>
  </div>
}

function Mentoring({ team, text, view, onCommand }: Props) {
  const [choice, setChoice] = useState('')
  const { mentorUsed, mentoring, teachers } = team.career
  const key = (item: typeof teachers[number]) => JSON.stringify([item.teamId, item.skillId])
  const selected = teachers.find(item => key(item) === choice)
  const skill = view.skills.find(item => item.id === (mentoring ?? selected?.skillId))
  const canAssign = !team.archived && !mentorUsed && !mentoring && teachers.length > 0
  const arrange = () => {
    if (!canAssign || !selected || !skill) return
    onCommand('crew', { kind: 'mentor', teamId: team.id, teacherId: selected.teamId, skillId: selected.skillId })
    setChoice('')
  }
  return <details className="app-player-station-disclosure app-player-station-crew-service">
    <summary>{text('ui.playerStationGame.career.mentoring')}
      {mentorUsed ? <span className="app-dim">{text('ui.playerStationGame.career.used')}</span>
        : mentoring && skill ? <span className="app-player-station-crew-active">{text('ui.playerStationGame.career.lesson', { p1: text(skill.nameId) })}</span>
          : canAssign && <span>{text('ui.playerStationGame.career.mentorReady', { p1: teachers.length })}</span>}
    </summary>
    <div className="app-player-station-crew-section">
      <span>{text('ui.playerStationGame.career.mentorRule')}</span>
      <span className="app-dim">{text('ui.playerStationGame.career.canTeach')}</span>
      {mentoring && !team.archived && <div className="app-player-station-actions">
        <button type="button" className="app-btn" onClick={() => onCommand('crew', { kind: 'mentor', teamId: team.id })}>
          {text('ui.playerStationGame.career.cancel')}</button>
      </div>}
      {canAssign && <div className="app-player-station-actions">
        <label className="app-player-station-field">{text('ui.playerStationGame.career.teacher')}
          <select value={selected ? choice : ''} onChange={event => setChoice(event.target.value)}>
            <option value="">{text('ui.playerStationGame.career.choose')}</option>
            {teachers.map(item => {
              const teacher = view.teams.find(entry => entry.id === item.teamId)
              const subject = view.skills.find(entry => entry.id === item.skillId)
              return teacher && subject && <option key={key(item)} value={key(item)}>{teacher.name} · {text(subject.nameId)}</option>
            })}
          </select>
        </label>
        <button type="button" className="app-btn" disabled={!selected || !skill} onClick={arrange}>
          {text('ui.playerStationGame.career.arrange')}</button>
      </div>}
      {!mentorUsed && !mentoring && !canAssign && !team.archived &&
        <span className="app-dim">{text(team.growthRemaining ? 'ui.playerStationGame.career.noTeacher' : 'ui.playerStationGame.career.unavailable')}</span>}
      {skill && (mentoring || canAssign) && <CrewRewardDetail team={team} item={skill} text={text} />}
    </div>
  </details>
}

export function CrewCareer({ team, view, text: source, onCommand }: Props) {
  const text = careerText(source)
  const c = team.career
  const [skill, setSkill] = useState('')
  const option = c.options.find(item => item.skillId === skill) ?? c.options.find(item => item.eligible)
    ?? c.options.find(item => item.learned) ?? c.options[0]
  const next = [3, 6, 12][c.limit]
  const growth = (c.limit + 1) * 24
  const available = c.limit - c.mastered.length
  return <>
    <section className="app-player-station-crew-service wh-crew-mastery">
      <header className="app-player-station-actions">
        {text('ui.playerStationGame.career.masteries', { p1: c.mastered.length, p2: c.limit })}
        <span>{text('ui.playerStationGame.career.service', { p1: c.sorties, p2: c.battles, p3: c.proven.length })}</span>
        {available > 0 && !team.archived && <span className="app-player-station-crew-active">
          {text('ui.playerStationGame.career.available', { p1: available })}</span>}
      </header>
      <div className="app-player-station-crew-section">
        {option && <>
          <label className="app-player-station-field">{text('ui.playerStationGame.crew.trainer.skill')}
            <select value={option.skillId} onChange={event => setSkill(event.target.value)}>
              {c.options.map(item => {
                const info = view.skills.find(row => row.id === item.skillId)
                return info && <option key={item.skillId} value={item.skillId}>{text(info.nameId)}
                  {item.eligible ? ' · ' + text('ui.playerStationGame.career.ready')
                    : c.mastered.includes(item.skillId) ? ' · ' + text(c.disabled.includes(item.skillId)
                      ? 'ui.playerStationGame.career.disabled' : 'ui.playerStationGame.career.enabled') : ''}
                </option>
              })}
            </select>
          </label>
          <Mastery team={team} view={view} text={text} onCommand={onCommand} option={option} />
        </>}
        {next && <div className="app-player-station-actions">
          <strong>{text('ui.playerStationGame.career.nextSlot', { p1: c.limit + 1, p2: team.growth, p3: growth, p4: c.sorties, p5: next })}</strong>
          {team.potential < growth && <span className="is-missing">{text('ui.playerStationGame.career.promote')}</span>}
        </div>}
        <span className="app-dim">{text('ui.playerStationGame.career.sortieRule')}</span>
        <span>{text('ui.playerStationGame.career.rules')}</span>
      </div>
    </section>
    <Mentoring key={team.id} team={team} view={view} text={text} onCommand={onCommand} />
  </>
}
