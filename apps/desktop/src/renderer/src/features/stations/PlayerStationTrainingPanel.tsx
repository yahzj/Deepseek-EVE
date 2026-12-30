import { useState } from 'react'
import { GraduationCap, Pause, Play, Plus, X } from 'lucide-react'
import type { StationQualification, StationTrainingAction, stationTrainingView } from '../../../../../../../packages/core/src/playerStation/index'
import type { PlayerStationText } from './PlayerStationPanel'
import { STATION_NUMBER as NUMBER } from './PlayerStationDetails'

interface TrainingPanelProps {
  view: ReturnType<typeof stationTrainingView>
  text: PlayerStationText
  onCommand(action: StationTrainingAction): void
}

// 主信息为受训人/进度与单席位，队列次之；沿用站点表格、按钮和进度令牌。
export function PlayerStationTrainingPanel({ view, text, onCommand }: TrainingPanelProps) {
  const [course, setCourse] = useState<StationQualification>('engineer')
  const [count, setCount] = useState('1')
  const [person, setPerson] = useState(-1)
  const active = view.active
  const lines = view.lines.length ? view.lines : active ? [active] : []
  const index = view.qualified.includes(person) ? person : view.qualified[0]
  const from = view.qualifications[index]
  const changeTo = from === 'engineer' ? 'researcher' : 'engineer'
  const total = from === 'engineer' ? view.engineers : view.researchers
  const role = from ? text(`ui.playerStationGame.residents.${from}`) : ''
  const amount = Number(count)
  const valid = Number.isInteger(amount) && amount >= 1 && amount <= view.slots
  const groups: { kind: StationQualification; index: number; count: number }[] = []
  view.queue.forEach((kind, i) => {
    const previous = groups.at(-1)
    if (previous?.kind === kind) previous.count++
    else groups.push({ kind, index: i, count: 1 })
  })
  return <section className="app-player-station app-player-station-training" aria-label={text('ui.playerStation.training.title')}>
    <header className="app-player-station-head">
      <h3 className="app-player-station-title"><GraduationCap size={17} aria-hidden="true" />{text('ui.playerStation.training.title')}</h3>
      <span>{text('ui.playerStation.training.seat', { p1: view.seatUsed, p2: view.seatCount })}</span>
    </header>
    <dl className="app-player-station-stats">
      {(['ordinary', 'engineers', 'researchers'] as const).map(key => <div key={key}><dt>{text(`ui.playerStation.training.${key}`)}</dt><dd>{view[key]}</dd></div>)}
      <div><dt>{text('ui.playerStation.duration')}</dt><dd>{text('ui.playerStation.minutes', { p1: NUMBER.format(view.durationMs * view.courseFactor / 60_000) })}</dd></div>
    </dl>
    <div className="app-player-station-actions">
      <label className="app-player-station-field">{text('ui.playerStation.training.course')}
        <select aria-label={text('ui.playerStation.training.course')} value={course} onChange={event => setCourse(event.target.value as StationQualification)}>
          {(['engineer', 'researcher'] as const).map(kind => <option key={kind} value={kind}>{text(`ui.playerStation.training.course.${kind}`)}</option>)}
        </select>
      </label>
      <label className="app-player-station-field">{text('ui.playerStationGame.residents.courseCount')}
        <input type="number" min={1} max={Math.max(1, view.slots)} value={count} onChange={event => setCount(event.target.value)} />
      </label>
      <button type="button" className="app-btn" disabled={!valid} onClick={() => onCommand({ kind: 'enqueue', course, count: amount })}>
        <Plus size={15} aria-hidden="true" />{text('ui.playerStation.training.enqueue')}
      </button>
    </div>
    {!valid && <span role="status" className="is-missing">{view.slots
      ? <>{text('ui.playerStationGame.residents.courseCount')} · 1–{view.slots}</> : text('ui.playerStation.training.error.queue-full')}</span>}
    {view.residents === 1 && !active && <span className="app-dim">{text('ui.playerStationGame.residents.courseDelay')}</span>}
    {lines.map((line, lineIndex) => {
      const lineStatus = line.paused ? 'ui.playerStation.paused' : line.blocked ? `ui.playerStation.training.wait.${line.blocked}` : 'ui.playerStation.training.running'
      return <div key={`${line.personIndex}.${line.cellIndex ?? -1}.${line.slot ?? 0}`} className="app-player-station-project" data-training-person={line.personIndex}>
        <div className="app-player-station-project-head">
          <h4 className="app-player-station-label">{line.course === null ? text('ui.playerStationGame.residents.returning') : line.from
            ? text('ui.playerStationGame.residents.convert', { p1: text(`ui.playerStationGame.residents.${line.course}`) })
            : text(`ui.playerStation.training.course.${line.course}`)}</h4>
          <span className={line.blocked ? 'is-missing' : 'app-dim'} data-training-status>{text(lineStatus)}</span>
        </div>
        <div className="app-player-station-project-head">
          <span>{text('ui.playerStation.populationNumber', { p1: line.personIndex + 1 })}</span>
          <span>{text('ui.playerStation.progressValue', { p1: NUMBER.format(line.progressMs / 60_000), p2: NUMBER.format(view.durationMs / 60_000) })}</span>
        </div>
        <progress value={line.progressMs} max={view.durationMs} aria-label={text('ui.playerStation.training.progress')} />
        <div className="app-player-station-project-head">
          {line.cellIndex !== undefined && <span className="app-dim">{text('ui.playerStationGame.residents.service', { p1: line.cellIndex + 1 })}</span>}
          <span>{text('ui.playerStationGame.residents.time', { p1: NUMBER.format(line.remainingMs / 60_000) })}</span>
        </div>
        <div className="app-player-station-actions">
          <button type="button" className="app-btn" onClick={() => onCommand({ kind: line.paused ? 'resume' : 'pause', lineIndex })}>
            {line.paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
            {text(line.paused ? 'ui.playerStation.resume' : 'ui.playerStation.pause')}
          </button>
          <button type="button" className="app-btn is-warn" onClick={() => onCommand({ kind: 'cancel', lineIndex })}>
            <X size={14} aria-hidden="true" />{text('ui.playerStationGame.residents.cancel')}
          </button>
        </div>
      </div>
    })}
    {view.residents > 0 && <div className="app-player-station-project">
      <div className="app-player-station-project-head">
        <h4 className="app-player-station-label">{text('ui.playerStationGame.residents.retrain')}</h4>
        <span className="app-dim">{text('ui.playerStationGame.residents.retrainEta', { p1: NUMBER.format(view.durationMs * view.retrainFactor / 60_000) })}</span>
      </div>
      {lines.length || !from || !view.ready ? <span className="app-dim">{text(lines.length ? 'ui.playerStationGame.residents.shared'
        : !view.ready ? 'ui.playerStation.training.wait.facilities' : 'ui.playerStationGame.residents.unavailable')}</span> : <>
        <label className="app-player-station-field">{text('ui.playerStationGame.residents.trainee')}
          <select value={index} onChange={event => setPerson(Number(event.target.value))}>
            {view.qualified.map(i => <option key={i} value={i}>{text('ui.playerStation.populationNumber', { p1: i + 1 })} · {text(`ui.playerStationGame.residents.${view.qualifications[i]}`)}</option>)}
          </select>
        </label>
        <span className="app-dim">{text('ui.playerStationGame.residents.lose', { p1: role })}</span>
        {total === 1 && <span className="is-missing">{text('ui.playerStationGame.residents.last', { p1: role })}</span>}
        {view.targets && view.targets[from] > 0 && <span className={total <= view.targets[from] ? 'is-missing' : 'app-dim'}>
          {text('ui.playerStationGame.residents.impact', { p1: role, p2: total - 1, p3: view.targets[from] })}
        </span>}
        <div className="app-player-station-actions">
          <button type="button" className="app-btn" onClick={() => onCommand({ kind: 'retrain', personIndex: index, course: changeTo })}>
            {text('ui.playerStationGame.residents.convert', { p1: text(`ui.playerStationGame.residents.${changeTo}`) })}
          </button>
          <button type="button" className="app-btn" onClick={() => onCommand({ kind: 'retrain', personIndex: index, course: null })}>
            {text('ui.playerStationGame.residents.release')}
          </button>
        </div>
      </>}
    </div>}
    {view.wait && <p className="app-player-station-notice app-dim" data-training-wait>{text(`ui.playerStation.training.wait.${view.wait}`)}</p>}
    <div className="app-player-station-training-queue">
      <h4 className="app-player-station-label">{text('ui.playerStation.training.queue', { p1: view.queue.length })}</h4>
      {view.queue.length === 0 ? <span className="app-dim">{text('ui.playerStation.training.emptyQueue')}</span> : <ol>
        {groups.map(({ kind, index, count: n }) => <li key={index} data-training-queue-index={index}>
          <span>{text(`ui.playerStation.training.course.${kind}`)} · {text('ui.playerStationGame.residents.queued', { p1: index + 1, p2: n })}</span>
          <div className="app-player-station-actions">
            {n > 1 && <button type="button" className="app-btn" onClick={() => onCommand({ kind: 'remove', index, count: n })}>
              {text('ui.playerStationGame.residents.removeGroup')}
            </button>}
            <button type="button" className="app-btn app-player-station-training-remove"
              title={text('ui.playerStation.training.remove', { p1: index + 1 })} aria-label={text('ui.playerStation.training.remove', { p1: index + 1 })}
              onClick={() => onCommand({ kind: 'remove', index })}><X size={16} aria-hidden="true" /></button>
          </div>
        </li>)}
      </ol>}
    </div>
  </section>
}
