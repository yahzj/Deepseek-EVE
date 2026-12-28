import { useState } from 'react'
import { GraduationCap, Play } from 'lucide-react'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { STATION_COURSE_MS, type StationQualification } from '../../../../../../../packages/core/src/playerStation/training'
import type { PlayerStationText } from './PlayerStationPanel'
import { STATION_NUMBER as NUMBER } from './PlayerStationDetails'
import { stationGameLabel, type StationGameCommand } from './PlayerStationGameSupport'

interface AcademyProps { runtime: PlayerStationGameRuntime; text: PlayerStationText; onCommand: StationGameCommand }

export function PlayerStationAcademyPanel({ runtime, text, onCommand }: AcademyProps) {
  const [course, setCourse] = useState<StationQualification>('engineer')
  const [person, setPerson] = useState(-1)
  const [selection, setSelection] = useState('')
  const { jobs, availableSeats, coursePlansFull } = runtime.academyView()
  const seats = runtime.academyHost.seats ? availableSeats : jobs.length ? [] :
    runtime.g.station.cells.filter(cell => cell.kind === 'training').map(cell => ({ cellIndex: cell.cellIndex, seatIndex: 0 }))
  const seat = seats.find(s => selection === `${s.cellIndex}.${s.seatIndex}`) ?? seats[0]
  const candidates = runtime.trainingHost.residents().filter(i => runtime.academyHost.candidate(i) && !jobs.some(j => j.personIndex === i))
  const personIndex = candidates.includes(person) ? person : candidates[0]
  const label = (cell: number, pos: number) => text('ui.playerStationGame.residents.seat', { p1: cell + 1, p2: pos + 1 })
  const ratio = seat ? runtime.academyHost.factor?.(seat.cellIndex, 'academy') ?? 1 : 1
  return <section className="app-player-station" aria-label={text('ui.playerStationGame.academy.title')}>
    <h3 className="app-player-station-title"><GraduationCap size={17} aria-hidden="true" />{text('ui.playerStationGame.academy.title')}</h3>
    {jobs.map(job => {
      const { cellIndex, seatIndex } = job
      return <div key={`${cellIndex}.${seatIndex}`} className="app-player-station-project">
        <div className="app-player-station-project-head">
          <strong>{label(cellIndex, seatIndex)} · {text('ui.playerStation.populationNumber', { p1: job.personIndex + 1 })}</strong>
          <span>{text(`ui.playerStation.training.course.${job.course}`)}</span>
        </div>
        <progress value={job.progressMs} max={STATION_COURSE_MS} aria-label={text('ui.playerStation.training.progress')} />
        <div className="app-player-station-project-head">
          <span className={job.blocked ? 'is-missing' : 'app-dim'}>{job.blocked ? stationGameLabel(text, job.blocked)
            : text('ui.playerStationGame.residents.time', { p1: NUMBER.format(job.remainingMs / 60_000) })}</span>
          <div className="app-player-station-actions">
            <button type="button" className="app-btn" onClick={() => onCommand('academy', { kind: job.paused ? 'resume' : 'pause', cellIndex, seatIndex })}>
              {text(job.paused ? 'ui.playerStation.resume' : 'ui.playerStation.pause')}
            </button>
            <button type="button" className="app-btn" onClick={() => onCommand('academy', { kind: 'release', cellIndex, seatIndex })}>
              {text('ui.playerStationGame.academy.release')}
            </button>
          </div>
        </div>
      </div>
    })}
    {!seat ? <span className="app-dim">{text(runtime.g.station.cells.some(cell => cell.kind === 'training')
      ? 'ui.playerStationGame.residents.seatTaken' : 'ui.playerStationGame.academy.noFacility')}</span>
      : !candidates.length || coursePlansFull ? <span className="app-dim">{text(coursePlansFull
        ? 'ui.playerStation.training.error.queue-full' : 'ui.playerStationGame.residents.noOrdinary')}</span>
      : <div className="app-player-station-actions">
        <label className="app-player-station-field">{text('ui.playerStationGame.academy.center')}
          <select value={`${seat.cellIndex}.${seat.seatIndex}`} onChange={event => setSelection(event.target.value)}>
            {seats.map(s => <option key={`${s.cellIndex}.${s.seatIndex}`} value={`${s.cellIndex}.${s.seatIndex}`}>{label(s.cellIndex, s.seatIndex)}</option>)}
          </select>
        </label>
        <label className="app-player-station-field">{text('ui.playerStationGame.residents.trainee')}
          <select value={personIndex} onChange={event => setPerson(Number(event.target.value))}>
            {candidates.map(i => <option key={i} value={i}>{text('ui.playerStation.populationNumber', { p1: i + 1 })}</option>)}
          </select>
        </label>
        <label className="app-player-station-field">{text('ui.playerStation.training.course')}
          <select value={course} onChange={event => setCourse(event.target.value as StationQualification)}>
            {(['engineer', 'researcher'] as const).map(key => <option key={key} value={key}>{text(`ui.playerStation.training.course.${key}`)}</option>)}
          </select>
        </label>
        <span className="app-dim">{text('ui.playerStationGame.residents.courseEta', { p1: NUMBER.format(STATION_COURSE_MS * ratio / 60_000) })}</span>
        <button type="button" className="app-btn" onClick={() => onCommand('academy', { kind: 'assign', ...seat, personIndex, course })}>
          <Play size={14} aria-hidden="true" />{text('ui.playerStationGame.academy.assign')}
        </button>
      </div>}
  </section>
}
