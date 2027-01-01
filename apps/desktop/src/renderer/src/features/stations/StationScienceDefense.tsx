import { useState } from 'react'
import type { PlayerStationGameRuntime as Runtime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { researchCompleted } from '../../../../../../../packages/core/src/playerStation/research'
import { PLAN_LINES, recentWaves, validReliefPoint, wavePositions, type WavePoint } from '../../../../../../../packages/core/src/playerStation/defenseModel'
import { fallbackChoices, reliefCheck, reserveCheck, waveAvailable } from '../../../../../../../packages/core/src/playerStation/defenseOrders'
import { practiceCases, practiceGroups, replayWave, sparGroups, type PracticeCase,
  type PracticeGroup } from '../../../../../../../packages/core/src/playerStation/defensePractice'
import { crewBattleEventText, type CrewBattleEvent } from '../../../../../../../packages/core/src/playerStation/crewBattleEvents'
import type { PlayerStationText } from './PlayerStationPanel'
import { stationGameLabel, type StationGameCommand } from './PlayerStationGameSupport'
import { crewNameMap } from './stationCrewNames'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import { objective, stageName } from './StationDebrief'
import { siegeShipName } from './StationSiegeOrders'
import { reportTime } from './StationSiegeSummary'
import { actionName } from './StationPirates'
import { StationChoiceModal, type StationChoiceOption } from './StationChoiceModal'

type Props = { runtime: Runtime; text: PlayerStationText; onCommand: StationGameCommand }
const pointId = (p: WavePoint) => [p.line, p.round, p.wave].join('/')
const pointName = (text: PlayerStationText, p: WavePoint) =>
  stageName(text, { line: p.line, round: p.round + 1, wave: p.wave + 1 })

function teamNames(names: ReadonlyMap<string, string>, text: PlayerStationText, ids: string[]) {
  return ids.map(id => names.get(id) ?? text('ui.playerStationGame.security.unknownTeam')).join(' / ')
}

function Ammunition({ runtime: rt, text, onCommand }: Props) {
  const { g } = rt
  const [open, setOpen] = useState(false)
  const [shipModal, setShipModal] = useState(false)
  const [selected, select] = useState('')
  const names = crewNameMap(text, g.crew)
  const ships = g.crew.teams.flatMap(t => t.shipId && rt.state.fleet[t.shipId] && !t.archived
    ? [{ id: t.shipId, team: names.get(t.id) }] : [])
  const shipId = ships.some(s => s.id === selected) ? selected : g.security.guard?.shipIds[0] ?? ships[0]?.id
  const rows = open && shipId ? fallbackChoices(rt, shipId) : []
  const busy = g.siege.critical || !!g.siege.assigned.rescue || !!g.frontier.battle || !!g.security.raid
    || [g.security.mission, g.security.mission2].some(m => m?.shipIds.includes(shipId))
  const shipChoices: StationChoiceOption[] = ships.map(ship => ({ id: ship.id, title: siegeShipName(rt, text, ship.id), detail: ship.team,
    selected: ship.id === shipId }))
  const item = (id: string) => text('ui.scienceDefense.004', { p1: rt.host.itemName(id), p2: number.format(rt.host.available(id)) })
  return <details className="app-player-station-project" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{text('ui.scienceDefense.001')}</summary>
    <p className="app-dim">{text('ui.scienceDefense.002')}</p>
    {!!ships.length && <label className="app-player-station-field">{text('ui.scienceDefense.003')}
      <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setShipModal(true)}>{siegeShipName(rt, text, shipId)} · {ships.find(ship => ship.id === shipId)?.team}</button></label>}
    {busy && <p className="is-missing">{text('ui.scienceDefense.005')}</p>}
    {!rows.length && <p className="app-dim">{text('ui.scienceDefense.006')}</p>}
    {rows.map(row => <div className="app-player-station-actions" key={row.type}>
      <span>{text('ui.scienceDefense.007', { p1: item(row.primary), p2: number.format(row.need) })}</span>
      <label className="app-player-station-field">{text('ui.scienceDefense.008')}
        <select disabled={busy} value={row.permitted ?? ''} onChange={e => onCommand('siege', {
          kind: 'defense-fallback', shipId, type: row.type, itemId: e.target.value || null,
        })}>
          <option value="">{text('ui.scienceDefense.009')}</option>
          {row.tiers.map(t => <option key={t.id} value={t.id}>{item(t.id)}</option>)}
        </select>
      </label>
    </div>)}
    {shipModal && <StationChoiceModal text={text} title={text('ui.scienceDefense.003')} options={shipChoices}
      onClose={() => setShipModal(false)} onSelect={id => { select(id); setShipModal(false) }} />}
  </details>
}

function WaveOrders({ runtime: rt, text, onCommand }: Props) {
  const z = rt.g.siege
  const [open, setOpen] = useState(false)
  const [pointModal, setPointModal] = useState(false)
  const [selected, select] = useState(z.wavePlan ? pointId(z.wavePlan) : '')
  const [damaged, setDamaged] = useState(z.wavePlan?.condition === 'damaged')
  const choices = open ? PLAN_LINES.flatMap(wavePositions).filter(p => validReliefPoint(p) && waveAvailable(rt, p)) : []
  const point = choices.find(p => pointId(p) === selected) ?? choices[0]
  const pointChoices: StationChoiceOption[] = choices.map(p => ({ id: pointId(p), title: pointName(text, p), selected: pointId(p) === (point ? pointId(point) : '') }))
  const check = point && reserveCheck(rt)
  const busy = z.critical || !!z.assigned.rescue || !!rt.g.security.raid || !!rt.g.frontier.battle
  return <details className="app-player-station-project" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{text('ui.scienceDefense.014')} · {z.wavePlan ? pointName(text, z.wavePlan) : text('ui.scienceDefense.015')}</summary>
    <p className="app-dim">{text('ui.scienceDefense.016')}</p>
    {z.wavePlan && <div className="app-player-station-actions">
      <strong>{text(z.wavePlan.condition === 'damaged' ? 'ui.scienceDefense.018' : 'ui.scienceDefense.017')}</strong>
      <button className="app-btn" type="button" disabled={busy}
        onClick={() => onCommand('siege', { kind: 'defense-waves', point: null })}>{text('ui.scienceDefense.019')}</button>
    </div>}
    {!point || !check ? <p className="is-missing">{text('ui.scienceDefense.020')}</p> : <>
      <div className="app-player-station-actions">
        <label className="app-player-station-field">{text('ui.scienceDefense.021')}
          <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setPointModal(true)}>{pointName(text, point)}</button>
        </label>
        <label className="app-player-station-toggle"><input type="checkbox" checked={damaged}
          onChange={e => setDamaged(e.target.checked)} />{text('ui.scienceDefense.018')}</label>
        <button type="button" className="app-btn" disabled={busy || !check.ok}
          onClick={() => onCommand('siege', { kind: 'defense-waves', point, condition: damaged ? 'damaged' : 'always' })}>
          {text('ui.scienceDefense.022')}</button>
      </div>
      {(busy || !check.ok) && <span className="is-missing">{busy ? text('ui.scienceDefense.005')
        : !check.ok && stationGameLabel(text, check.reason)}</span>}
    </>}
    {pointModal && <StationChoiceModal text={text} title={text('ui.scienceDefense.021')} options={pointChoices}
      onClose={() => setPointModal(false)} onSelect={id => { select(id); setPointModal(false) }} />}
  </details>
}

export function DefenseOrders(props: Props) {
  const { runtime: rt, text, onCommand } = props
  const { g } = rt, ids = g.siege.orders.reserve
  if (!researchCompleted(g.research, 'station-fallback')) return null
  const relief = reliefCheck(rt)
  return <>
    <Ammunition {...props} />
    {researchCompleted(g.research, 'station-relief') && <details className="app-player-station-project">
      <summary>{text('ui.scienceDefense.010')} · {ids.length ? teamNames(crewNameMap(text, g.crew), text, ids) : text('ui.scienceDefense.011')}</summary>
      <p className="app-dim">{text('ui.scienceDefense.012')}</p>
      <div className="app-player-station-actions">
        <button type="button" className="app-btn" disabled={!relief.ok}
          onClick={() => onCommand('siege', { kind: 'defense-relief' })}>{text('ui.scienceDefense.013')}</button>
        {!relief.ok && <span className="is-missing">{ids.length ? stationGameLabel(text, relief.reason) : text('ui.scienceDefense.020')}</span>}
      </div>
    </details>}
    {researchCompleted(g.research, 'station-waves') && <WaveOrders {...props} />}
  </>
}

const sources = {
  sample: 'ui.scienceDefense.027', drill: 'ui.scienceDefense.028', battle: 'ui.scienceDefense.029',
  saved: 'ui.scienceDefense.030', raid: 'ui.scienceDefense.031',
}
type Replay = NonNullable<ReturnType<typeof replayWave>>
type Match = NonNullable<ReturnType<typeof sparGroups>>
type PracticeResult = { label: string; replay?: Replay; match?: Match }

export function DefensePractice(props: Props) {
  const { runtime, text } = props
  const [open, setOpen] = useState(false)
  if (!researchCompleted(runtime.g.research, 'station-replay')) return null
  return <details className="app-player-station-project" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{text('ui.scienceDefense.023')}{researchCompleted(runtime.g.research, 'station-spar') &&
      <> · {text('ui.scienceDefense.024')}</>}</summary>
    {open && <PracticeForm {...props} />}
  </details>
}

export function PracticeForm({ runtime: rt, text, onCommand }: Props) {
  const [left, setLeft] = useState('')
  const [right, setRight] = useState('')
  const [sample, setSample] = useState('')
  const [choiceModal, setChoiceModal] = useState<'left' | 'right' | 'sample'>()
  const [result, setResult] = useState<PracticeResult>()
  const { g } = rt
  const names = crewNameMap(text, g.crew)
  const groups = practiceGroups(rt)
  const a = groups.find(t => t.key === left) ?? groups[0]
  const other = groups.filter(t => !t.shipIds.some(id => a.shipIds.includes(id)))
  const b = other.find(t => t.key === right) ?? other[0]
  const cases = practiceCases(rt)
  const wave = cases.find(c => c.key === sample) ?? cases[0]
  function groupName(t: PracticeGroup) {
    const name = teamNames(names, text, t.teamIds)
    return t.key === 'guard' ? text('ui.playerStationGame.security.guardTitle') + ' · ' + name
      : t.key === 'reserve' ? text('ui.stationSiege.020') + ' · ' + name
        : t.key.startsWith('slot-') ? text('ui.playerStationGame.security.slot', { p1: Number(t.key.slice(5)) + 1 }) + ' · ' + name : name
  }
  function caseName(c: PracticeCase) {
    const label = c.source === 'raid' ? text('ui.stationDebrief.016', { p1: actionName(text, c.action), p2: c.wave + 1 })
      + ' · ' + reportTime(text, c.at, g.security.clockMs) : pointName(text, c.order)
    return text(sources[c.source]) + ' · ' + label
  }
  const options = (rows: PracticeGroup[]): StationChoiceOption[] => rows.map(t => ({ id: t.key, title: groupName(t), selected: t.key === (rows === groups ? left : right) }))
  const sampleOptions: StationChoiceOption[] = cases.map(c => ({ id: c.key, title: caseName(c), selected: c.key === sample }))
  const events = (rows: CrewBattleEvent[]) => rows.map((e, i) => <div key={i}>
    {teamNames(names, text, [e.teamId])} · {crewBattleEventText(e, text, id => siegeShipName(rt, text, id))}
  </div>)
  const play = (spar: boolean) => {
    if (spar && a && b) setResult({ label: groupName(a) + ' / ' + groupName(b), match: sparGroups(rt, a.key, b.key) })
    else if (!spar && a && wave) setResult({ label: groupName(a) + ' · ' + caseName(wave), replay: replayWave(rt, a.key, wave.key) })
  }
  const replay = result?.replay, match = result?.match
  return <>
    <p className="app-dim">{text('ui.scienceDefense.025')}</p>
    {recentWaves(g) && <button type="button" className="app-btn is-small"
      disabled={g.siege.critical || !!g.siege.assigned.rescue || !!g.frontier.battle || !!g.security.raid}
      onClick={() => onCommand('siege', { kind: 'defense-archive' })}>
      {text(g.siege.drillWaves ? 'ui.scienceDefense.033' : 'ui.scienceDefense.032')}</button>}
    {!a ? <p className="is-missing">{text('ui.scienceDefense.034')}</p> : <>
      <label className="app-player-station-field">{text('ui.scienceDefense.026')}
        <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('left')}>{groupName(a)}</button>
      </label>
      {wave && <div className="app-player-station-actions">
        <label className="app-player-station-field">{text('ui.scienceDefense.035')}
          <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('sample')}>{caseName(wave)}</button>
        </label>
        <button className="app-btn" type="button" onClick={() => play(false)}>{text('ui.scienceDefense.036')}</button>
      </div>}
      {researchCompleted(g.research, 'station-spar') && (b ? <div className="app-player-station-actions">
        <label className="app-player-station-field">{text('ui.scienceDefense.037')}
          <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('right')}>{groupName(b)}</button>
        </label>
        <button className="app-btn" type="button" onClick={() => play(true)}>{text('ui.scienceDefense.038')}</button>
      </div> : <p className="app-dim">{text('ui.scienceDefense.039')}</p>)}
    </>}
    {result && <div role="status" aria-atomic="true">
      <strong>{result.label}</strong>
      {!replay && !match && <p className="is-missing">{text('ui.scienceDefense.040')}</p>}
      {replay && <>
        <div>{stationGameLabel(text, replay.outcome)} · {text('ui.scienceDefense.041', { p1: Math.ceil(replay.durationMs / 1000),
          p2: replay.destroyed, p3: replay.total, p4: number.format(replay.ammo) })}</div>
        {!!replay.targets.length && <div>{objective(text, replay.targets, true)}</div>}
        {events(replay.events)}
      </>}
      {match && <>
        <div>{text('ui.playerStationGame.security.battleTime', { p1: Math.ceil(match.durationMs / 1000) })} · {text(
          !!match.left.able === !!match.right.able ? 'ui.scienceDefense.042' : match.left.able ? 'ui.scienceDefense.043' : 'ui.scienceDefense.044')}</div>
        {[match.left, match.right].map((s, i) => <div key={i}>
          {text('ui.scienceDefense.045', { p1: text(i ? 'ui.scienceDefense.037' : 'ui.scienceDefense.026'),
            p2: s.able, p3: s.total, p4: number.format(s.damage), p5: number.format(s.ammo) })}
          {events(s.events)}
        </div>)}
      </>}
    </div>}
    {choiceModal === 'left' && <StationChoiceModal text={text} title={text('ui.scienceDefense.026')} options={options(groups)}
      onClose={() => setChoiceModal(undefined)} onSelect={id => { setLeft(id); setChoiceModal(undefined) }} />}
    {choiceModal === 'right' && <StationChoiceModal text={text} title={text('ui.scienceDefense.037')} options={options(other)}
      onClose={() => setChoiceModal(undefined)} onSelect={id => { setRight(id); setChoiceModal(undefined) }} />}
    {choiceModal === 'sample' && <StationChoiceModal text={text} title={text('ui.scienceDefense.035')} options={sampleOptions}
      onClose={() => setChoiceModal(undefined)} onSelect={id => { setSample(id); setChoiceModal(undefined) }} />}
  </>
}
