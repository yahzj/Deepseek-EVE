import { useState } from 'react'
import type { StationPopulationPanelProps } from './PlayerStationPopulationPanel'
import { STATION_NUMBER } from './PlayerStationDetails'
import './stationShift.css'

type JobProps = Pick<StationPopulationPanelProps, 'text' | 'onCommand' | 'construction' | 'additionalOccupations'> & {
  jobs: NonNullable<StationPopulationPanelProps['view']['jobs']>
  size: number
}
const roles = ['ordinary', 'engineer', 'researcher'] as const

type BuildingPost = NonNullable<StationPopulationPanelProps['view']['jobs']>['buildingPosts'][number]

export function StationBuildingStaffing({ post, text, onCommand }: {
  post: BuildingPost
  text: StationPopulationPanelProps['text']
  onCommand(action: { kind: 'post'; cellIndex: number; role: 'ordinary' | 'engineer' | 'researcher'; target: number }): void
}) {
  const used = post.targets.ordinary + post.targets.engineer + post.targets.researcher
  return <section className="app-player-station-project" data-station-post-target={post.cellIndex}>
    <strong>{text('ui.playerStationGame.deck.staffing.title')} · {text('ui.playerStationGame.deck.staffing.target', { p1: `${used}/${post.capacity}` })}</strong>
    <div className="wh-actions">
      {roles.map(role => {
        const target = post.targets[role]
        return <div className="wh-shift-row" key={role}>
          <span>{text(`ui.playerStationGame.residents.${role}`)} · {target}</span>
          <button type="button" className="app-btn is-small" disabled={used >= post.capacity}
            aria-label={text('ui.playerStationGame.deck.staffing.increase')}
            onClick={() => onCommand({ kind: 'post', cellIndex: post.cellIndex, role, target: target + 1 })}>+</button>
          <button type="button" className="app-btn is-small" disabled={!target}
            aria-label={text('ui.playerStationGame.deck.staffing.decrease')}
            onClick={() => onCommand({ kind: 'post', cellIndex: post.cellIndex, role, target: target - 1 })}>−</button>
        </div>
      })}
    </div>
  </section>
}

export function PlayerStationResidentJobs({ jobs, text, onCommand, size, construction, additionalOccupations }: JobProps) {
  const { targets, current, planned, unreserved, courses, crew } = jobs.staffing
  const [draft, setDraft] = useState<Partial<Record<keyof typeof targets, string>>>({})
  const values = { ...targets, ...draft }
  const amounts = { ordinary: Number(values.ordinary), engineer: Number(values.engineer), researcher: Number(values.researcher) }
  const changed = roles.some(key => amounts[key] !== targets[key])
  const valid = roles.every(key => values[key] !== '' && Number.isInteger(amounts[key]) && amounts[key] >= 0 && amounts[key] <= size)
  const over = amounts.ordinary + amounts.engineer + amounts.researcher > size
  const last = jobs.last
  const residents = roles.reduce((sum, role) => sum + current[role], 0)
  const free = roles.reduce((sum, role) => sum + jobs.idle[role], 0)
  const work = jobs.workforce
  return <>
    <div className="wh-shift-row wh-shift-people">
      {work && <>
        <strong>{text('ui.stationPopulationPlan.001', { p1: work.counts.working, p2: work.counts.crew, p3: work.counts.standby,
          p4: work.counts.rotation, p5: work.counts.unused })}</strong>
        {!!work.counts.held && <span>{text('ui.stationPopulationPlan.002', { p1: work.counts.held })}</span>}
        <span className="app-dim">{text('ui.stationPopulationPlan.003')}</span>
        {work.factories.length > 0 && <>
          <table className="app-player-station-bill">
            <thead><tr>
              <th scope="col">{text('ui.stationPopulationPlan.004')}</th><th scope="col">{text('ui.stationPopulationPlan.005')}</th>
              <th scope="col">{text('ui.stationPopulationPlan.006')}</th><th scope="col">{text('ui.stationPopulationPlan.007')}</th>
            </tr></thead>
            <tbody>{work.factories.map(f => <tr key={f.cellIndex}>
              <th scope="row">{text(`ui.playerStationGame.residents.${f.kind}`)} · {f.cellIndex + 1}</th>
              <td>{f.installed}</td><td>{f.active}</td>
              <td className={f.powered < f.installed ? 'is-missing' : undefined}>{f.powered}</td>
            </tr>)}</tbody>
          </table>
          <span className="app-dim">{text('ui.stationPopulationPlan.008')}</span>
        </>}
      </>}
      <strong className={!free && residents ? 'is-missing' : undefined}>{text('ui.stationShift.019', { p1: free, p2: residents })}</strong>
      <span>{text('ui.stationShift.020', { p1: jobs.idle.ordinary, p2: jobs.idle.engineer, p3: jobs.idle.researcher })}</span>
      {(jobs.held > 0 || jobs.waiting > 0) && <span className={jobs.held ? 'is-missing' : undefined}>
        {text('ui.stationShift.021', { p1: jobs.held, p2: jobs.waiting })}
      </span>}
      {unreserved > 0 && <span className="is-missing">{text('ui.stationShift.030', { p1: unreserved })}</span>}
    </div>
    <details className="app-player-station-project">
      <summary>{text('ui.playerStationGame.residents.plan')} · {text('ui.playerStationGame.residents.short', { p1: unreserved })} · {text('ui.playerStationGame.residents.crew', { p1: crew })}</summary>
      <table className="app-player-station-bill">
        <thead><tr>{(['post', 'current', 'projected', 'target'] as const).map(k => <th scope="col" key={k}>{text(`ui.playerStationGame.residents.${k}`)}</th>)}</tr></thead>
        <tbody>{roles.map(k => <tr key={k}>
          <th scope="row">{text(`ui.playerStationGame.residents.${k}`)}</th>
          <td>{current[k]}</td><td className={planned[k] < targets[k] ? 'is-missing' : undefined}>{Math.max(0, planned[k])}</td>
          <td><label className="app-player-station-field">
            <input type="number" min={0} max={size} value={values[k]} aria-label={text(`ui.playerStationGame.residents.${k}`)}
              onChange={event => setDraft({ ...draft, [k]: event.target.value })} />
          </label></td>
        </tr>)}</tbody>
      </table>
      <div className="app-player-station-actions">
        <button type="button" className="app-btn" disabled={!changed || !valid || over}
          onClick={() => { onCommand({ kind: 'staff', targets: amounts }); setDraft({}) }}>{text('ui.playerStationGame.residents.planSave')}</button>
        {(courses.engineer > 0 || courses.researcher > 0) && <button type="button" className="app-btn" disabled={changed || !valid}
          onClick={() => onCommand({ kind: 'train-plan' })}>
          {text('ui.playerStationGame.residents.trainPlan', { p1: courses.engineer, p2: courses.researcher })}
        </button>}
      </div>
      <p className={over || !valid ? 'is-missing' : 'app-dim'} role="status">{!valid
        ? text('ui.playerStationGame.residents.range', { p1: size }) : over ? text('ui.playerStationGame.residents.over', { p1: size })
          : text(changed ? 'ui.playerStationGame.residents.busyPlan' : 'ui.playerStationGame.residents.planHint')}</p>
      <table className="app-player-station-bill">
        <thead><tr>{(['post', 'installed', 'assigned', 'vacant'] as const).map(k => <th scope="col" key={k}>{text(`ui.playerStationGame.residents.${k}`)}</th>)}</tr></thead>
        <tbody>{jobs.slots.map(s => <tr key={s.kind}><th scope="row">{text(`ui.playerStationGame.residents.${s.kind}`)}</th>
          <td>{s.installed}</td><td>{s.assigned}</td><td>{Math.max(0, s.installed - s.assigned)}</td></tr>)}</tbody>
      </table>
    </details>
    {(jobs.posts.length > 0 || last) && <details className="app-player-station-project">
      <summary>{text('ui.playerStationGame.residents.handover')} · {jobs.posts.length}</summary>
      {last && <p className="app-dim">{text('ui.playerStationGame.residents.shift')} · {text(last.returned ? 'ui.playerStationGame.residents.back'
        : 'ui.playerStationGame.residents.left', { p1: last.personIndex + 1, p2: last.cellIndex + 1, p3: text(`ui.playerStationGame.residents.${last.work}`) })}</p>}
      <p className="app-dim">{text('ui.playerStationGame.residents.postHint')}</p>
      {jobs.posts.map(({ cellIndex, slot, personIndex, stage, work, canLeave, canResume, held }) => {
        const project = construction?.find(p => p.engineerIndex === personIndex)
        const other = additionalOccupations?.find(o => o.personIndex === personIndex)
        const progress = project?.paused ? text('ui.playerStation.paused')
          : project?.blocked ? text(project.blockedReason === 'engineer' ? 'ui.playerStation.engineerBlocked' : 'ui.playerStation.powerBlocked')
            : project?.durationMs === undefined || project.progressMs === undefined ? undefined
              : text('ui.playerStationGame.residents.time', { p1: STATION_NUMBER.format((project.durationMs - project.progressMs) / 60_000) })
        const command = (mode: 'after' | 'leave' | 'resume' | 'cancel') => onCommand({ kind: 'handover', cellIndex, slot, work, mode })
        return <div key={`${work}.${cellIndex}.${slot}`} className="app-player-station-project">
          <div className="app-player-station-project-head">
            <strong>{text('ui.playerStationGame.residents.postLabel', { p1: text(`ui.playerStationGame.residents.${work}`), p2: cellIndex + 1, p3: slot + 1 })}</strong>
            <span>{text('ui.playerStation.populationNumber', { p1: personIndex + 1 })}</span>
          </div>
          {held && <span className="is-missing">{text('ui.stationShift.022')}</span>}
          {stage && <span className="app-dim">{text(stage === 'after' ? 'ui.playerStationGame.residents.waitingAfter' : `ui.playerStationGame.residents.${stage}`)}</span>}
          {stage === 'away' && (project?.cellIndex !== undefined
            ? <span>{text('ui.playerStation.constructionOccupied', { p1: project.cellIndex + 1 })}{progress && <> · {progress}</>}</span>
            : other && <span>{other.label}</span>)}
          <div className="app-player-station-actions">
            {stage ? <>
              {canResume && <button type="button" className="app-btn" onClick={() => command('resume')}>{text('ui.playerStationGame.residents.resume')}</button>}
              <button type="button" className="app-btn" onClick={() => command('cancel')}>{text(stage === 'after'
                ? 'ui.playerStationGame.residents.continue' : 'ui.playerStationGame.residents.cancelReturn')}</button>
            </> : <>
              {canLeave && <button type="button" className="app-btn" onClick={() => command('leave')}>{text('ui.playerStationGame.residents.leave')}</button>}
              <button type="button" className="app-btn" onClick={() => command('after')}>{text('ui.playerStationGame.residents.after')}</button>
            </>}
          </div>
        </div>
      })}
    </details>}
  </>
}
