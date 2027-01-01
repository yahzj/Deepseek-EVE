import { useEffect, useState } from 'react'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { facilityFitsStation, PLAYER_FACILITIES } from '../../../../../../../packages/core/src/playerStation/rules'
import { isk, MONEY_GLYPH } from '../../pages/common'
import { stationText as text } from './PlayerStationGameSupport'
import { STATION_NUMBER, type FacilityKind } from './PlayerStationDetails'
import { cellName, PowerForecast } from './StationBuildingPreview'
import { StationChoiceModal, type StationChoiceOption } from './StationChoiceModal'
import {
  newBuilding, projectKey, projectMaterials, purchaseQuote, toggleProject,
  type MaterialProject, type PurchaseFocus,
} from './stationMaterials'
import './stationPlanner.css'

const n = STATION_NUMBER.format
const time = (ms: number) => text('ui.playerStation.minutes', { p1: n(Math.ceil(ms / 60000)) })
const money = (amount: number) => MONEY_GLYPH + ' ' + isk(amount)
const name = (kind: FacilityKind) => text(PLAYER_FACILITIES[kind].nameId)
const kinds = Object.keys(PLAYER_FACILITIES) as FacilityKind[]

function projectName(p: MaterialProject) {
  if (p.kind === 'body') return text('ui.stationPlanner.042')
  if (p.kind === 'expand') return text('ui.stationPlanner.043', { p1: p.level + 2 })
  return cellName(p.cellIndex) + ' · ' + name(p.facility) + (p.kind === 'build' ? '' : ' · ' + text('ui.stationPlanner.038', { p1: p.level }))
}

interface Props {
  runtime: PlayerStationGameRuntime
  view: ReturnType<PlayerStationGameRuntime['view']>
  active: number
  onMarket?: (focus: PurchaseFocus, button: HTMLButtonElement) => void
}

function BuyLink({ quote, short, onMarket }: Pick<Props, 'onMarket'> & {
  quote: ReturnType<typeof purchaseQuote>
  short: number
}) {
  if (!short) return null
  if (!quote) return <small>{text('ui.stationPlanner.011')}</small>
  if (quote.locked) return <small>{text('ui.stationPlanner.048')}</small>
  return <div className="wh-actions">
    <span>{text('ui.stationPlanner.009', { p1: n(quote.fill), p2: money(quote.cost) })}</span>
    {quote.remaining > 0 && <small>{text('ui.stationPlanner.040', { p1: n(quote.remaining) })}</small>}
    {onMarket && <button type="button" className="app-btn is-small" data-station-shop={quote.key}
      onClick={e => onMarket({ key: quote.key, quantity: short }, e.currentTarget)}>{text('ui.stationPlanner.010')}</button>}
  </div>
}

function Supplies({ runtime, report, onMarket }: Pick<Props, 'runtime' | 'onMarket'> & { report: ReturnType<typeof projectMaterials> }) {
  return <>
    <div className="wh-actions wh-plan-totals" role="status">
      <strong>{text('ui.stationPlanner.005', { p1: report.projects.length, p2: time(report.durationMs) })}</strong>
      <strong>{text('ui.stationPlanner.012', { p1: money(report.estimate) })}</strong>
      <span>{text('ui.stationPlanner.013', { p1: money(report.quoted) })}</span>
    </div>
    <small>{text('ui.stationPlanner.049')}</small>
    {report.partial && <small>{text('ui.stationPlanner.014')}</small>}
    {report.unpriced && <small className="is-missing">{text('ui.stationPlanner.015')}</small>}
    {!report.affordable && <small className="is-missing">{text('ui.stationPlanner.016')}</small>}
    {report.stalled && <small className="is-missing">{text('ui.stationPlanner.017')}</small>}
    <div className="wh-plan-grid">
      {report.rows.map(row => <article key={row.id} data-material={row.id}>
        <strong>{runtime.host.itemName(row.id)}</strong>
        <span className={row.short ? 'is-missing' : ''}>{text('ui.stationPlanner.008', { p1: n(row.demand), p2: n(row.short) })}</span>
        <small>{text('ui.stationPlanner.006', { p1: n(row.stock), p2: n(row.onWay), p3: n(row.promised) })}</small>
        {row.used > 0 && <small>{text('ui.stationPlanner.007', { p1: n(row.used) })}</small>}
        {row.make && <span>{text('ui.stationPlanner.018', { p1: n(row.make.batches), p2: time(row.make.ms) })}</span>}
        <BuyLink quote={row.quote} short={row.short} onMarket={onMarket} />
      </article>)}
    </div>
    {report.ingredients.length > 0 && <details>
      <summary>{text('ui.stationPlanner.019', { p1: time(report.makeMs) })}</summary>
      <small>{text(report.hasFactory ? 'ui.stationPlanner.020' : 'ui.stationPlanner.021')}</small>
      <small>{text('ui.stationPlanner.045')}</small>
      <small>{text('ui.stationPlanner.044')}</small>
      <div className="wh-plan-grid">{report.ingredients.map(row => <article key={row.id}>
        <strong>{runtime.host.itemName(row.id)}</strong>
        <span className={row.short ? 'is-missing' : ''}>{text('ui.stationPlanner.022', { p1: n(row.available), p2: n(row.need), p3: n(row.short) })}</span>
        <BuyLink quote={row.short ? purchaseQuote(runtime, row.id, row.short) : undefined} short={row.short} onMarket={onMarket} />
      </article>)}</div>
    </details>}
  </>
}

export function StationPlanner({ runtime, view, active, onMarket }: Props) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<MaterialProject[]>([])
  const [cell, setCell] = useState<number>()
  const [kind, setKind] = useState<FacilityKind>('power')
  const [choiceModal, setChoiceModal] = useState<'location' | 'facility'>()
  const [preview, setPreview] = useState(false)
  const report = open ? projectMaterials(runtime, view, list) : undefined
  // 开工后清掉已扣料的项目，日后撤单不会把原选择带回来。
  useEffect(() => {
    if (report && list.length !== report.projects.length) setList(report.projects)
  }, [list, report])
  const empty = report?.empty ?? []
  const location = cell !== undefined && empty.includes(cell) ? cell : empty.includes(active) ? active : empty[0]
  const available = kinds.filter(k => facilityFitsStation(k, view.cellCount))
  const choice = available.includes(kind) ? kind : available[0]
  const candidate = location === undefined ? undefined : newBuilding(location, choice)
  const locationChoices: StationChoiceOption[] = empty.map(i => ({ id: String(i), title: cellName(i), selected: i === location }))
  const facilityChoices: StationChoiceOption[] = available.map(k => ({ id: k, title: name(k), selected: k === choice }))
  const choices = new Map([...(report?.choices ?? []), ...(report?.projects ?? [])].map(p => [projectKey(p), p]))
  const selected = new Set(report?.projects.map(projectKey))
  const forecasts = report?.projects.filter(p => p.kind !== 'body') ?? []
  return <details className="wh-prebuild wh-planner" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{text('ui.playerStationGame.plan.forecastTitle')} · {report?.projects.length ?? list.length}</summary>
    {report && <>
      <p>{text('ui.playerStationGame.plan.forecastHint')}</p>
      <div className="wh-plan-choices">
        {Array.from(choices, ([key, p]) => <label key={key} className="app-player-station-toggle">
          <input type="checkbox" checked={selected.has(key)} onChange={() => setList(toggleProject(report.projects, p))} />
          {projectName(p)}
        </label>)}
      </div>
      {!choices.size && <small>{text('ui.stationPlanner.041')}</small>}
      <div className="wh-actions">
        {candidate && <>
          <button type="button" className="app-btn app-station-choice-trigger" aria-label={text('ui.stationPlanner.039')}
            onClick={() => setChoiceModal('location')}>{location === undefined ? text('ui.stationPlanner.039') : cellName(location)}</button>
          <button type="button" className="app-btn app-station-choice-trigger" aria-label={text('ui.stationPlanner.046')}
            onClick={() => setChoiceModal('facility')}>{name(choice)}</button>
          <button type="button" className="app-btn" disabled={selected.has(projectKey(candidate))}
            onClick={() => setList(toggleProject(report.projects, candidate))}>{text('ui.stationPlanner.003')}</button>
          {report.projects.some(p => p.cellIndex === location && p.facility !== choice) && <small>{text('ui.stationPlanner.047')}</small>}
        </>}
        {!!selected.size && <button type="button" className="app-btn" onClick={() => setList([])}>{text('ui.stationPlanner.004')}</button>}
      </div>
      {!!selected.size && <Supplies report={report} runtime={runtime} onMarket={onMarket} />}
      {view.built && forecasts.length > 0 && <details open={preview} onToggle={e => setPreview(e.currentTarget.open)}>
        <summary>{text('ui.stationPlanner.037')}</summary>
        {preview && <div className="wh-plan-grid">{forecasts.map(p => <article key={projectKey(p)}>
          <strong>{projectName(p)}</strong>
          <PowerForecast action={p} runtime={runtime} />
        </article>)}</div>}
      </details>}
    </>}
    {choiceModal === 'location' && <StationChoiceModal text={text} title={text('ui.stationPlanner.039')} options={locationChoices}
      onClose={() => setChoiceModal(undefined)} onSelect={id => { setCell(Number(id)); setChoiceModal(undefined) }} />}
    {choiceModal === 'facility' && <StationChoiceModal text={text} title={text('ui.stationPlanner.046')} options={facilityChoices}
      onClose={() => setChoiceModal(undefined)} onSelect={id => { setKind(id as FacilityKind); setChoiceModal(undefined) }} />}
  </details>
}
