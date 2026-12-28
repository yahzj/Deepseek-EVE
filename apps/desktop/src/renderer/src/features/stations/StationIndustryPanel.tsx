import { useStationTarget, type StationGameCommand } from './PlayerStationGameSupport'
import { useState } from 'react'
import { Pause, Play, X } from 'lucide-react'
import { INDUSTRY_BATCH_LIMIT, industryPreview, industrySlots, validIndustryPlan,
  type IndustryAddress, type IndustryControl, type IndustryPlan, type StationIndustryHost, type industryView } from '../../../../../../../packages/core/src/playerStation/industryLines'
import type { PlayerStationText } from './PlayerStationPanel'
import { STATION_NUMBER as NUMBER } from './PlayerStationDetails'
import { operatorStatus, shiftDecision, ShiftControls, ShiftPolicy, stalledTime, waitReason } from './StationShift'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { RESIDENT_ORDER_LIMIT, residentPreview, type ResidentPlan } from '../../../../../../../packages/core/src/playerStation/residentOrders'
import { OrderPriority, ResidentForecast, StationResidentOrders } from './StationResidentOrders'

type View = ReturnType<typeof industryView>
type Order = IndustryAddress & IndustryPlan & { kind: 'assign'; personIndex: number; id: string }
type Spec = { input: Record<string, number>; output: Record<string, number>; cycleMs: number; equipment?: true }
interface IndustryProps {
  runtime?: PlayerStationGameRuntime
  onOrder?: StationGameCommand
  refining?: boolean
  host: StationIndustryHost
  view: View
  facilities: readonly number[]
  people: readonly { index: number; available: boolean }[]
  recipes: readonly { id: string; name: string }[]
  recipe(id: string): Spec | undefined
  itemName(id: string): string
  source?(id: string): string | undefined
  text: PlayerStationText
  onControl(action: IndustryControl): void
  onAssign(order: Order): void
}

function address({ cellIndex, slot = 0 }: IndustryAddress) { return `${cellIndex}-${slot}` }
function label(text: PlayerStationText, { cellIndex, slot = 0 }: IndustryAddress) {
  return text('ui.playerStationGame.industry.slot', { p1: cellIndex + 1, p2: slot + 1 })
}
function reason(text: PlayerStationText, key: string) {
  return key === 'committed' ? text('ui.playerStationGame.industry.committed') : text(`ui.playerStationGame.status.${key}`)
}

function IndustryJob({ run, text, itemName, onControl, refining, source, available }: Pick<IndustryProps, 'text' | 'itemName' | 'onControl' | 'refining' | 'source'> & {
  run: View['runs'][number]; available: readonly number[]
}) {
  const { cellIndex, slot, blocked, personIndex, input, output } = run
  const primary = Object.keys(refining ? input : output)[0]
  const open = personIndex !== undefined || run.waitingFor !== undefined
  const decision = shiftDecision(run, text)
  return <div className="app-player-station-project" data-refining-cell={refining ? cellIndex : undefined} data-industry-slot={slot}>
    <div className="app-player-station-project-head">
      <strong>{label(text, run)} · {itemName(primary)}</strong>
      <span data-refining-status={refining || undefined} className={blocked && open ? 'is-missing' : 'app-dim'}>
        {blocked ? waitReason(run, text) ?? reason(text, blocked) : text(refining ? 'ui.playerStation.refining.status.running' : 'ui.playerStationGame.manufacturing.running')}
        {run.stalled && <> · {stalledTime(run.stalled.ms, text)}</>}
      </span>
    </div>
    <div className="app-player-station-project-head">
      <span>{run.batches !== undefined ? text('ui.playerStationGame.manufacturing.progress', { p1: run.batchesDone, p2: run.batches })
        : text('ui.playerStation.refining.batches', { p1: run.batchesDone })}</span>
      {run.targetItemId && <span>{text('ui.playerStationGame.industry.goal', {
        p1: itemName(run.targetItemId), p2: NUMBER.format(run.targetStock!), p3: NUMBER.format(run.target!),
      })}</span>}
      {open && <span>{operatorStatus(run, text)}</span>}
    </div>
    {open && <>
      {run.deficits.length > 0 && <div className="wh-shift-short">
        {run.deficits.map(({ id, need, reserve, stock, short }) => <div key={id}>
          {text('ui.stationShift.009', { p1: itemName(id), p2: NUMBER.format(short), p3: NUMBER.format(need),
            p4: NUMBER.format(stock), p5: NUMBER.format(reserve) })} {source?.(id)}
        </div>)}
      </div>}
      <progress value={run.progressMs} max={run.cycleMs} aria-label={text('ui.playerStation.progressLabel')} />
      {decision && <strong className="wh-shift-forecast">{decision.message}</strong>}
      <div className="app-player-station-project-head">
        <span className="app-dim">{text('ui.playerStation.refining.secondsRemaining', { p1: NUMBER.format(run.remainingMs / 1000) })}</span>
        <div className="app-player-station-actions">
          <button type="button" className="app-btn" onClick={() => onControl({ kind: run.paused ? 'resume' : 'pause', cellIndex, slot })}>
            {run.paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}{text(run.paused ? 'ui.playerStation.resume' : 'ui.playerStation.pause')}
          </button>
          <button type="button" className="app-btn is-warn" title={text('ui.playerStationGame.industry.stopHint')}
            onClick={() => onControl({ kind: 'stop', cellIndex, slot })}>
            <X size={14} aria-hidden="true" />{text(refining ? 'ui.playerStation.refining.stop' : 'ui.playerStationGame.manufacturing.stop')}
          </button>
        </div>
      </div>
      <ShiftControls run={run} text={text} available={available} onControl={onControl} />
    </>}
    <details>
      <summary>{text('ui.playerStationGame.industry.ledger', { p1: NUMBER.format(run.capacity), p2: Math.round((1 - run.factor) * 100) })}</summary>
      {Object.entries(input).map(([id, n]) => {
        const reserve = run.reserve?.[id] ?? 0
        return <div key={id}>
          {text('ui.playerStationGame.industry.input', { p1: itemName(id), p2: NUMBER.format(n), p3: NUMBER.format(run.stock[id]), p4: NUMBER.format(reserve) })}
        </div>
      })}
      {Object.entries(output).map(([id, n]) => <div key={id}>{text('ui.playerStationGame.industry.output', { p1: itemName(id), p2: NUMBER.format(n) })}</div>)}
      {decision && <span className="app-dim">{text('ui.stationShift.018')}</span>}
      {Object.entries(run.downtime ?? {}).map(([key, ms]) => <div key={key} className="app-dim">{text('ui.playerStationGame.industry.delay', {
        p1: reason(text, key), p2: NUMBER.format(ms / 1000),
      })}</div>)}
    </details>
  </div>
}

export function StationIndustryPanel(props: IndustryProps) {
  const { host, view, facilities, people, recipes, recipe, text, itemName, onAssign, source, refining = false, runtime, onOrder } = props
  const target=useStationTarget()
  const [station, setStation] = useState(target?.cellIndex!==undefined&&facilities.includes(target.cellIndex)?address({cellIndex:target.cellIndex}):'')
  const [person, setPerson] = useState(-1)
  const [item, setItem] = useState(refining ? 'ore-veldspar' : '')
  const [automatic, setAutomatic] = useState(false)
  const [priority, setPriority] = useState<ResidentPlan['priority']>(1)
  const [manualMode, setManualMode] = useState(refining ? 'continuous' : 'batches')
  const [residentMode, setResidentMode] = useState('batches')
  const auto = !!(automatic && runtime && onOrder)
  const mode = auto ? residentMode : manualMode
  const setMode = auto ? setResidentMode : setManualMode
  const byStock = mode === 'target' || mode === 'maintain'
  const [quantity, setQuantity] = useState('1')
  const [product, setProduct] = useState('')
  const [keep, setKeep] = useState<Record<string, string>>({})
  const [shift, setShift] = useState<'keep' | NonNullable<IndustryPlan['shortage']>>('keep')
  const occupied = new Set(view.runs.filter(run => run.personIndex !== undefined || run.waitingFor !== undefined).map(address))
  const taken = new Set(view.runs.map(run => run.personIndex))
  const stations = facilities.flatMap(cellIndex => Array.from({ length: industrySlots(host, cellIndex) }, (_, slot) => ({ cellIndex, slot })))
  const selected = stations.find(entry => address(entry) === station) ?? stations.find(entry => !occupied.has(address(entry))) ?? stations[0]
  const borrowed = new Set(runtime?.g.workshop?.lanes.flatMap(lane => lane.seat ? [lane.seat.personIndex] : []))
  const available = people.filter(entry => !taken.has(entry.index) && (entry.available ||
    borrowed.has(entry.index) && runtime?.personFree(entry.index, 'workshop')))
    .sort((a, b) => Number(borrowed.has(a.index)) - Number(borrowed.has(b.index)))
  const personIndex = available.find(entry => entry.index === person)?.index ?? available[0]?.index
  const selectedItem = recipes.find(entry => entry.id === item) ?? recipes[0]
  const spec = selectedItem && recipe(selectedItem.id)
  const inputs = Object.entries(spec?.input ?? {}), outputs = Object.keys(spec?.output ?? {})
  const targetItemId = outputs.includes(product) ? product : outputs[0]
  const reserve = Object.fromEntries(inputs.map(([id]) => [id, Number(keep[id] ?? 0)]).filter(([, n]) => n !== 0))
  const plan: IndustryPlan = { ...(Object.keys(reserve).length && { reserve }), ...(!auto && shift !== 'keep' && { shortage: shift }),
    ...(byStock ? { target: Number(quantity), targetItemId } : mode === 'batches' ? { batches: Number(quantity) } : {}) }
  const valid = !!spec && validIndustryPlan(plan, spec.input, spec.output, !auto && refining)
  const resident: ResidentPlan | undefined = auto && valid && selectedItem ? { ...plan, recipe: selectedItem.id,
    industry: refining ? 'refining' : 'manufacturing', priority, ...(mode === 'maintain' && { maintain: true }) } : undefined
  const forecast = resident && runtime && residentPreview(runtime, resident)
  const preview = !auto && spec && valid && selected && industryPreview(host, selected.cellIndex,
    refining ? 'refine' : spec.equipment ? 'equipment' : 'make', spec, plan, view.promised)
  const busy = selected && occupied.has(address(selected))
  const manualError = !selected ? text('ui.playerStationGame.status.facility') : busy ? text('ui.playerStationGame.industry.occupied')
    : personIndex === undefined ? text('ui.playerStationGame.industry.noPerson')
    : preview && preview.needed === 0 ? text(preview.stock >= plan.target! ? 'ui.playerStationGame.industry.full' : 'ui.playerStationGame.industry.committed') : undefined
  const orderError = (runtime?.g.orders?.list.length ?? 0) >= RESIDENT_ORDER_LIMIT ? text('ui.stationOrders.023')
    : mode === 'target' && forecast && forecast.stock >= plan.target! ? text('ui.playerStationGame.industry.full') : undefined
  const error = !spec ? text('ui.playerStationGame.status.recipe') : !valid ? text('ui.playerStationGame.industry.invalid', { p1: INDUSTRY_BATCH_LIMIT })
    : auto ? orderError : manualError
  const runs = target?.cellIndex === undefined ? view.runs : [...view.runs].sort((a, b) =>
    Number(b.cellIndex === target.cellIndex) - Number(a.cellIndex === target.cellIndex)
    || Number(address(b) === target.sourceId) - Number(address(a) === target.sourceId))
  const availableIndices = available.map(entry => entry.index)
  return <>
    {runtime && onOrder && <StationResidentOrders runtime={runtime} onOrder={onOrder} text={text} itemName={itemName} refining={refining} />}
    {runs.map(run => <IndustryJob key={address(run)} run={run} text={text} refining={refining}
      itemName={itemName} onControl={props.onControl} source={source} available={availableIndices} />)}
    {!facilities.length ? <span className="app-dim">{text(refining ? 'ui.playerStation.refining.noFacility' : 'ui.playerStationGame.manufacturing.noFacility')}</span> :
      <div className="app-player-station-project">
        {runtime && onOrder && <div className="app-player-station-actions">
          <button type="button" className={auto ? 'app-btn' : 'app-btn is-primary'} aria-pressed={!auto}
            onClick={() => setAutomatic(false)}>{text('ui.stationOrders.001')}</button>
          <button type="button" className={auto ? 'app-btn is-primary' : 'app-btn'} aria-pressed={auto}
            onClick={() => setAutomatic(true)}>{text('ui.stationOrders.002')}</button>
        </div>}
        <div className="app-player-station-actions">
          {!auto && <>
            <label className="app-player-station-field">{text(refining ? 'ui.playerStation.refining.facility' : 'ui.playerStationGame.manufacturing.facility')}
              <select value={selected ? address(selected) : ''} onChange={event => setStation(event.target.value)}>
                {stations.map(entry => <option key={address(entry)} value={address(entry)}>
                  {label(text, entry)}{occupied.has(address(entry)) ? ' · ' + text('ui.playerStation.refining.occupied') : ''}
                </option>)}
              </select>
            </label>
            <label className="app-player-station-field">{text(refining ? 'ui.playerStation.refining.person' : 'ui.playerStationGame.person')}
              <select value={personIndex ?? ''} onChange={event => setPerson(Number(event.target.value))}>
                {!available.length && <option value="">{text('ui.playerStationGame.industry.noPerson')}</option>}
                {available.map(entry => <option key={entry.index} value={entry.index}>
                  {text('ui.playerStation.populationNumber', { p1: entry.index + 1 })}{borrowed.has(entry.index) ? ' · ' + text('ui.stationOrders.028') : ''}
                </option>)}
              </select>
            </label>
          </>}
          <label className="app-player-station-field">{text(refining ? 'ui.playerStation.refining.material' : 'ui.playerStationGame.industry.product')}
            <select value={selectedItem?.id ?? ''} onChange={event => { setItem(event.target.value); setProduct('') }}>
              {recipes.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
          </label>
        </div>
        <div className="app-player-station-actions">
          <label className="app-player-station-field">{text('ui.playerStationGame.industry.plan')}
            <select value={mode} onChange={event => setMode(event.target.value)}>
              {refining && !auto && <option value="continuous">{text('ui.playerStationGame.industry.continuous')}</option>}
              <option value="batches">{text('ui.playerStationGame.industry.fixed')}</option>
              <option value="target">{text(auto ? 'ui.stationOrders.003' : 'ui.playerStationGame.industry.target')}</option>
              {auto && <option value="maintain">{text('ui.stationOrders.004')}</option>}
            </select>
          </label>
          {byStock && outputs.length > 1 && <label className="app-player-station-field">{text('ui.playerStationGame.industry.product')}
            <select value={targetItemId} onChange={event => setProduct(event.target.value)}>
              {outputs.map(id => <option key={id} value={id}>{itemName(id)}</option>)}
            </select>
          </label>}
          {mode !== 'continuous' && <label className="app-player-station-field">
            {text(byStock ? 'ui.playerStationGame.industry.targetUnits' : 'ui.playerStationGame.manufacturing.batches')}
            <input type="number" inputMode="numeric" min={1} max={byStock ? Number.MAX_SAFE_INTEGER : INDUSTRY_BATCH_LIMIT}
              step={1} value={quantity} onChange={event => setQuantity(event.target.value)} />
          </label>}
          {auto && <OrderPriority text={text} value={priority} change={setPriority} />}
        </div>
        {auto ? <span className="app-dim">{text(mode === 'maintain' ? 'ui.stationOrders.005' : 'ui.stationOrders.006')}</span>
          : <ShiftPolicy text={text} value={shift} change={setShift} />}
        {inputs.map(([id, n]) => <div className="app-player-station-project-head" key={id}>
          <span>{itemName(id)} · {forecast ? text('ui.stationOrders.015', {
            p1: NUMBER.format(n), p2: NUMBER.format(host.available(id)), p3: NUMBER.format(forecast.available[id]),
          }) : text('ui.playerStationGame.materialAvailable', { p1: NUMBER.format(n), p2: NUMBER.format(host.available(id)) })}</span>
          <label className="app-player-station-field">{text('ui.playerStationGame.industry.reserve')}
            <input type="number" inputMode="numeric" min={0} step={1} value={keep[id] ?? '0'}
              aria-label={text('ui.playerStationGame.industry.reserveItem', { p1: itemName(id) })}
              onChange={event => setKeep({ ...keep, [id]: event.target.value })} />
          </label>
        </div>)}
        {spec && <div className="app-player-station-actions">{outputs.map(id => <span key={id}>{text('ui.playerStationGame.industry.output', {
          p1: itemName(id), p2: NUMBER.format(spec.output[id]),
        })}</span>)}</div>}
        {spec && preview && <>
          <span className="app-dim">{text('ui.playerStationGame.industry.cycle', {
            p1: NUMBER.format(spec.cycleMs / 1000), p2: Math.round((1 - preview.factor) * 100), p3: NUMBER.format(preview.cycleMs / 1000),
          })}</span>
          {mode === 'target' && <span>{text('ui.playerStationGame.industry.stock', {
            p1: itemName(targetItemId), p2: NUMBER.format(preview.stock), p3: NUMBER.format(preview.committed), p4: NUMBER.format(preview.needed!),
          })}</span>}
          <span>{text('ui.playerStationGame.industry.forecast', { p1: NUMBER.format(preview.possible), p2: NUMBER.format(preview.stopMs / 1000) })}</span>
          {preview.deficits.map(({ id, short }) => <span key={id} className="is-missing">
            {text('ui.playerStationGame.industry.short', { p1: itemName(id), p2: NUMBER.format(short) })} {source?.(id)}
          </span>)}
        </>}
        {runtime && forecast && <ResidentForecast runtime={runtime} row={forecast} text={text} itemName={itemName} facilities={facilities} />}
        <div className="app-player-station-actions">
          <button type="button" className="app-btn is-primary" disabled={!!error}
            onClick={() => {
              if (error) return
              if (auto) {
                if (resident) onOrder('residentOrders', { kind: 'create', ...resident })
                return
              }
              if (selected && selectedItem && personIndex !== undefined) {
                onAssign({ ...selected, ...plan, kind: 'assign', personIndex, id: selectedItem.id })
                setStation('')
              }
            }}>
            <Play size={14} aria-hidden="true" />{text(auto ? 'ui.stationOrders.011' : refining ? 'ui.playerStation.refining.assign' : 'ui.playerStationGame.manufacturing.assign')}
          </button>
          {error && <span role="status" className="is-missing">{error}</span>}
          {!error && preview && !preview.possible && <span className="app-dim">{text('ui.playerStationGame.industry.queue')}</span>}
        </div>
      </div>}
  </>
}
