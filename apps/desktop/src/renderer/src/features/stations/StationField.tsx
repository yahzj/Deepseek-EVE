import { useState } from 'react'
import type { PlayerStationGameRuntime as Runtime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { researchCompleted, researchParallelLines, type StationResearchAction } from '../../../../../../../packages/core/src/playerStation/research'
import { ATLAS_COUNT, ATLAS_FEE, ATLAS_MS, atlasOffer, atlasPage, atlasRemaining, atlasStart, atlasRotation, fieldPlan, reviewReady } from '../../../../../../../packages/core/src/playerStation/fieldService'
import { ATLAS_INTERVALS, rotationRemaining } from '../../../../../../../packages/core/src/playerStation/sciencePlan'
import { calibrationFee, calibrationMs, contractSchedule, fieldTech } from '../../../../../../../packages/core/src/playerStation/contractModel'
import { TUTOR_DURATION } from '../../../../../../../packages/core/src/playerStation/crewTraining'
import { stationCrewSeats } from '../../../../../../../packages/core/src/playerStation/crew'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import type { PlayerStationText } from './PlayerStationPanel'
import { crewForDisplay } from './stationCrewNames'

interface Props {
  runtime: Runtime
  text: PlayerStationText
  onCommand(action: Record<string, unknown>): void
  onResearch(action: StationResearchAction): void
}

function AtlasSchedule({runtime,text,onCommand,onResearch,offer}:Props & {offer?:number}) {
  const [selected,choose]=useState(0)
  const a=offer===undefined?runtime.g.field?.atlas:undefined
  const hours=a?a.rotation?.hours??0:selected
  const start=atlasStart(runtime)
  const remaining=a?.rotation?Math.ceil(rotationRemaining(a.rotation)/60000):hours*60
  const second=!start.block&&start.second
  return <>
    <div className="app-player-station-actions">
      <label className="app-player-station-field">{text('ui.fieldService.044')}
        <select value={hours} onChange={e=>a?onCommand({kind:'atlas-schedule',period:a.period,hours:+e.target.value}):choose(+e.target.value)}>
          <option value={0}>{text('ui.fieldService.045')}</option>
          {ATLAS_INTERVALS.map(n=><option key={n} value={n}>{text('ui.fieldService.046',{p1:n})}</option>)}
        </select>
      </label>
    </div>
    {a?.paused?<span>{text('ui.fieldService.014')}</span>:<>
      {offer!==undefined && <span className={start.block?'is-missing':'app-dim'}>{text(start.block==='busy'?'ui.fieldService.047':
        start.block==='person'?'ui.fieldService.021':start.block?'ui.fieldService.020':second?'ui.fieldService.048':'ui.fieldService.049')}</span>}
      {a && start.block && !hours && <span className="app-dim">{text('ui.fieldService.011')}</span>}
      {(start.block || second) && (!a || hours>0) && <span>{hours ? remaining
        ? text('ui.fieldService.050',{p1:remaining}) : text('ui.fieldService.051')
        : text('ui.fieldService.007')}</span>}
      {a && second && <div className="app-player-station-actions">
        <button type="button" className="app-btn" onClick={()=>onResearch({kind:'parallel',projectId:'atlas-a',
          cellIndex:start.cellIndex,personIndex:start.personIndex})}>{text('ui.fieldService.052',{p1:start.personIndex+1})}</button>
      </div>}
    </>}
    {offer!==undefined && <div className="app-player-station-actions">
      <button type="button" className="app-btn" onClick={()=>onCommand({kind:'atlas',period:offer,hours})}>
        {text('ui.fieldService.006',{p1:offer})}
      </button>
    </div>}
  </>
}

function Atlas(props: Props) {
  const { runtime, text, onResearch, onCommand } = props
  const { g, researchHost: host } = runtime, s = g.research, a = g.field?.atlas
  const offer = atlasOffer(runtime)
  const rotation=atlasRotation(g)
  const rotating=rotation && !rotationRemaining(rotation)
  const people = host.researchers().filter(i => runtime.personFree(i, 'field'))
  const labs = g.station.cells.filter(c => c.kind === 'research' && host.facilityAvailable(c.cellIndex)
    && host.powered(c.cellIndex))
  const active = a && a.done < ATLAS_COUNT
  return <div className="app-player-station-project" data-station-atlas="">
    <strong>{text('ui.fieldService.003')}</strong>
    <span>{text('ui.fieldService.004', { p1: ATLAS_COUNT, p2: ATLAS_MS / 3600000, p3: number.format(ATLAS_FEE) })}</span>
    {a && <span>{text('ui.fieldService.005', { p1: a.period, p2: a.done, p3: ATLAS_COUNT, p4: number.format(a.done * ATLAS_FEE) })}</span>}
    {offer !== undefined || a?.waiting ? <AtlasSchedule key={offer??'active'} {...props} offer={offer} />
      : !active && <span className="app-dim">{text('ui.fieldService.008')}</span>}
    {active && <>
      <div className="app-player-station-actions">
        <button type="button" className="app-btn" onClick={() => onCommand({ kind: 'atlas-pause', period: a.period, enabled: !a.paused })}>
          {text(a.paused ? 'ui.fieldService.009' : 'ui.fieldService.010')}
        </button>
      </div>
      {(['atlas-a', 'atlas-b'] as const).map((id, index) => {
        if (a.last && a.last !== id) return null
        const borrowed=rotating&&id==='atlas-a'
        const parallel = researchParallelLines(s).find(line => line.projectId === id)
        const second = !a.waiting && (!!parallel || !!s.assignment && s.projectId !== id)
        const seat = borrowed ? s.assignment : parallel ?? (s.projectId === id ? s.assignment : undefined)
        const cell = labs.find(c => {
          const used = Number(s.assignment?.cellIndex === c.cellIndex) + researchParallelLines(s).filter(line => line.cellIndex === c.cellIndex).length
          const slot = second ? used : 0
          return slot < (host.slots?.(c.cellIndex) ?? 1) && !host.damageHeld?.(c.cellIndex, slot)
        })
        const page = atlasPage(g, id)!
        const label = text('ui.fieldService.012', { p1: second ? 2 : 1, p2: number.format(page.progressMs / 60000), p3: ATLAS_MS / 60000 })
        const unavailable = !seat && (a.waiting || second && (parallel || s.projectId === id || s.queue.includes(id))
          || !a.last && index !== Number(second))
        if (unavailable && !page.progressMs) return null
        const slot = parallel?.slot
        const blocked = seat && (seat.paused || !host.powered(seat.cellIndex) || !host.personAvailable(seat.personIndex)
          || !host.facilityAvailable(seat.cellIndex) || host.damageHeld?.(seat.cellIndex, slot ?? (second ? 1 : 0)))
        return <div key={id} className="app-player-station-project">
          <span>{label}</span>
          <progress aria-label={label} max={ATLAS_MS} value={page.progressMs} />
          {seat ? <div className="app-player-station-actions">
            <span>{text('ui.fieldService.013', { p1: seat.personIndex + 1, p2: seat.cellIndex + 1 })}</span>
            {a.paused || blocked ? <span className="is-missing">{text(a.paused || seat.paused ? 'ui.fieldService.014' : 'ui.fieldService.015')}</span>
              : <span>{text('ui.fieldService.016', { p1: Math.ceil(atlasRemaining(g, id, runtime.factor(seat.cellIndex,'research')) / 60000) })}</span>}
            {seat.paused && !a.paused && <button type="button" className="app-btn" onClick={() => onResearch({ kind: second ? 'parallel-resume' : 'resume', ...(second ? { projectId: id } : {}) })}>
              {text('ui.playerStation.resume')}
            </button>}
            {!borrowed && <button type="button" className="app-btn" onClick={() => onResearch({ kind: second ? 'parallel-release' : 'release', ...(second ? { projectId: id } : {}) })}>
              {text('ui.playerStation.science.release')}
            </button>}
          </div> : !unavailable && reviewReady(g, id) && (cell && people.length ?
            <div className="app-player-station-actions">
              <button type="button" className="app-btn" onClick={() => onResearch({ kind: second ? 'parallel' : 'assign',
                projectId: id, cellIndex: cell.cellIndex, personIndex: people[0] })}>
                {text(second ? 'ui.fieldService.017' : 'ui.fieldService.018', { p1: people[0] + 1, p2: cell.cellIndex + 1 })}
              </button>
            </div> : <span className="app-dim">{text(!cell ? second ? 'ui.fieldService.019' : 'ui.fieldService.020' : 'ui.fieldService.021')}</span>)}
        </div>
      })}
    </>}
  </div>
}

export function StationField(props: Props) {
  const { runtime, text, onCommand } = props, { g } = runtime, f = g.field
  const unlocked = (id: string) => researchCompleted(g.research, id)
  const atlas = unlocked('station-atlas'), tutor = unlocked('station-tutor'), calibration = unlocked('station-calibrate')
  const seats = tutor ? stationCrewSeats(g.crew, runtime.crewHost) : []
  const display = crewForDisplay(text, g.crew)
  const plan = fieldPlan(runtime), c = g.contract
  const schedule = c && g.association?.route && contractSchedule(c, g.association.route)
  return <section className="app-player-station" aria-label={text('ui.fieldService.002')} data-station-field="">
    <div className="app-player-station-project-head">
      <h3 className="app-player-station-title">{text('ui.fieldService.002')}</h3>
      {(tutor || calibration) && <span>{text('ui.fieldService.022', { p1: f?.posts.length ?? 0, p2: plan.capacity })}</span>}
    </div>
    {!tutor && !atlas && <span className="app-dim">{text('ui.fieldService.023')}</span>}
    {(tutor || calibration) && <>
      <span>{text('ui.fieldService.024', { p1: number.format(f?.fees ?? 0), p2: number.format((f?.savedMs ?? 0) / 60000) })}</span>
      {plan.block && <span className="is-missing" role="status">{text(plan.block === 'lab' ? 'ui.fieldService.020'
        : plan.block === 'power' ? 'ui.fieldService.025' : plan.block === 'industry' ? 'ui.fieldService.043' : 'ui.fieldService.021')}</span>}
      {tutor && calibration && <label className="app-player-station-toggle">
        <input type="checkbox" checked={!!f?.trainingFirst}
          onChange={e => onCommand({ kind: 'training-first', enabled: e.target.checked })} />
        {text('ui.fieldService.026')}
      </label>}
    </>}
    {calibration && <div className="app-player-station-project">
      <strong>{text('ui.fieldService.027')}</strong>
      {(['normal','large'] as const).map(kind => unlocked(fieldTech(kind)) && <label className="app-player-station-toggle" key={kind}>
        <input type="checkbox" disabled={!g.association?.partner} checked={!!f?.[kind]}
          onChange={e => onCommand({ kind, enabled: e.target.checked })} />
        {text(kind === 'normal' ? 'ui.fieldService.028' : 'ui.fieldService.029', {
          p1: calibrationMs(kind) / 60000, p2: number.format(calibrationFee(kind)) })}
      </label>)}
      <span className="app-dim">{text(!g.association?.partner ? 'ui.fieldService.030' : 'ui.fieldService.031')}</span>
      {c && schedule && c.batches.slice(schedule.paid, schedule.received).map((b, offset) => {
        const i = offset + schedule.paid
        const staff = f?.posts.filter(p => p.kind === 'contract' && p.batch === i) ?? []
        const progress = b.calibration?.[0]?.progressMs ?? 0
        return <div className="app-player-station-project" key={i}>
          <span>{text('ui.fieldService.032', { p1: i + 1, p2: b.reports ?? 0, p3: schedule.units, p4: staff.length })}</span>
          {staff.map(p => <span key={p.personIndex}>{text('ui.fieldService.013', { p1: p.personIndex + 1, p2: p.lab + 1 })}</span>)}
          {!!progress && <progress value={progress} max={calibrationMs(c.type)} aria-label={text('ui.fieldService.033')} />}
        </div>
      })}
    </div>}
    {tutor && <div className="app-player-station-project">
      <strong>{text('ui.fieldService.034')}</strong>
      <span className="app-dim">{text('ui.fieldService.035', { p1: Math.round((1 - TUTOR_DURATION) * 100) })}</span>
      {!seats.length && <span>{text('ui.fieldService.036')}</span>}
      {seats.map(({ cellIndex, slot, team: current }) => {
        const team = current && display(current)
        const post = f?.posts.find(p => p.kind === 'tutor' && p.teamId === team?.id)
        return <div className="app-player-station-actions" key={cellIndex + '/' + slot}>
          <label className="app-player-station-toggle">
            <input type="checkbox" checked={!!f?.training.some(t => t.cellIndex === cellIndex && t.slot === slot)}
              onChange={e => onCommand({ kind: 'tutor', cellIndex, slot, enabled: e.target.checked })} />
            {text('ui.fieldService.037', { p1: cellIndex + 1, p2: slot + 1 })}
          </label>
          {post && team ? <span>{text('ui.fieldService.038', { p1: post.personIndex + 1, p2: team.name })}</span>
            : <span className="app-dim">{team?.activity === 'training' ? team.name : text('ui.fieldService.039')}</span>}
        </div>
      })}
    </div>}
    {atlas && <Atlas {...props} />}
  </section>
}
