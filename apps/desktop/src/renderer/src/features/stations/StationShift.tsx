import { useState } from 'react'
import type { IndustryControl, IndustryPlan, industryView } from '../../../../../../../packages/core/src/playerStation/industryLines'
import type { PlayerStationText } from './PlayerStationPanel'
import { STATION_NUMBER as NUMBER } from './PlayerStationDetails'
import './stationShift.css'

type Run = ReturnType<typeof industryView>['runs'][number]
type Policy = 'keep' | NonNullable<IndustryPlan['shortage']>

export function shiftDecision(run: Run, text: PlayerStationText) {
  if (!run.decision) return
  if (run.manualHandover) return { ms: run.remainingMs, message: text('ui.stationShift.017', { p1: Math.ceil(run.remainingMs / 60_000) }) }
  const { ms, batches, completes } = run.decision
  return { ms, message: text(completes ? 'ui.stationShift.015' : 'ui.stationShift.016',
    { p1: NUMBER.format(batches), p2: NUMBER.format(Math.ceil(ms / 60_000)) }) }
}

export function stalledTime(ms: number, text: PlayerStationText) {
  if (ms >= 3600000) return text('ui.stationReturn.010', {
    p1: text('ui.stationSiege.016', { p1: NUMBER.format(Math.floor(ms / 3600000)), p2: Math.floor(ms / 60000) % 60 }),
  })
  return ms < 60_000 ? text('ui.stationShift.031') : text('ui.stationShift.010', { p1: NUMBER.format(Math.floor(ms / 60_000)) })
}

export function operatorStatus(run: Run, text: PlayerStationText) {
  const person = run.waitingFor ?? run.personIndex
  if (person === undefined) return
  const unit = text('ui.playerStation.populationNumber', { p1: person + 1 })
  if (run.waitingFor !== undefined) return text('ui.stationShift.008', { p1: unit })
  return run.blocked === 'materials' ? text('ui.stationShift.007', { p1: unit }) : unit
}

export function waitReason(run: Run, text: PlayerStationText) {
  if (run.blocked === 'paused') return text('ui.stationReturn.011')
  if (run.blocked === 'materials' && run.deficits.some(row => row.reserve && row.stock >= row.need))
    return text('ui.stationReturn.012')
  if (run.blocked === 'person' && run.waitingFor !== undefined) {
    return text(run.shortage === 'handoff' ? 'ui.stationShift.012' : 'ui.stationShift.011')
  }
}

export function ShiftPolicy({ text, value, change, waiting }: {
  text: PlayerStationText; value: Policy; change: (mode: Policy) => void; waiting?: boolean
}) {
  return <div className="wh-shift-row">
    <label className="app-player-station-field">{text('ui.stationShift.001')}
      <select value={value} onChange={event => change(event.target.value as Policy)}>
        {!waiting && <option value="keep">{text('ui.stationShift.002')}</option>}
        <option value="return">{text('ui.stationShift.003')}</option>
        <option value="handoff">{text('ui.stationShift.004')}</option>
      </select>
    </label>
    {value !== 'keep' && <span className="app-dim">{text(value === 'handoff' ? 'ui.stationShift.005' : 'ui.stationShift.006')}</span>}
  </div>
}

export function ShiftControls({ run, text, available, onControl }: {
  run: Run; text: PlayerStationText; available: readonly number[]; onControl(action: IndustryControl): void
}) {
  const [selected, setSelected] = useState<number>()
  if (run.manualHandover) return <span className="app-dim">{text('ui.stationShift.014')}</span>
  const { cellIndex, slot, waitingFor } = run
  const personIndex = selected !== undefined && available.includes(selected) ? selected : undefined
  return <>
    <ShiftPolicy text={text} value={run.shortage ?? 'keep'} waiting={waitingFor !== undefined}
      change={mode => onControl({ kind: 'shift', mode, cellIndex, slot })} />
    {waitingFor !== undefined && <div className="wh-shift-row">
      <label className="app-player-station-field">{text('ui.stationShift.028')}
        <select value={personIndex ?? ''} onChange={event => setSelected(event.target.value === '' ? undefined : Number(event.target.value))}>
          <option value="">{text(available.length ? 'ui.stationShift.028' : 'ui.playerStationGame.industry.noPerson')}</option>
          {available.map(index => <option key={index} value={index}>{text('ui.playerStation.populationNumber', { p1: index + 1 })}</option>)}
        </select>
      </label>
      <button type="button" className="app-btn" disabled={personIndex === undefined}
        onClick={() => {
          if (personIndex !== undefined) onControl({ kind: 'takeover', cellIndex, slot, personIndex })
          setSelected(undefined)
        }}>{text('ui.stationShift.013')}</button>
      <span className="app-dim">{text('ui.stationShift.029')}</span>
    </div>}
  </>
}
