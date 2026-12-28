import { useState } from 'react'
import { blockLabels } from './stationWorkshopNotice'
import { Pause, Play, Square } from 'lucide-react'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { contractBlock, type StationContract as Terms } from '../../../../../../../packages/core/src/playerStation/contract'
import { contractKeep, contractKit } from '../../../../../../../packages/core/src/playerStation/contractMaterials'
import { CONTRACT_BOX_M3, CONTRACT_CYCLE_MS, CONTRACT_ITEMS, CONTRACT_MINERALS, CONTRACT_SELF_FEE, CONTRACT_TYPES,
  contractCapacity, contractPayment, contractKey, contractSchedule, calibrationFee, type ContractStep, type ContractType,
} from '../../../../../../../packages/core/src/playerStation/contractModel'
import { workBlock, workStatus } from '../../../../../../../packages/core/src/playerStation/workshop'
import { surplusBid, TRADE_TRIPS_MAX } from '../../../../../../../packages/core/src/playerStation/trade'
import type { PlayerStationText } from './PlayerStationPanel'
import type { StationGameCommand } from './PlayerStationGameSupport'
import { STATION_NUMBER as number } from './PlayerStationDetails'

interface Props {
  runtime: PlayerStationGameRuntime
  text: PlayerStationText
  onCommand: StationGameCommand
}
const parse = (s: string) => /^\d+$/.test(s) && Number.isSafeInteger(Number(s)) ? Number(s) : NaN
const name = (type: ContractType) => type === 'large' ? 'ui.stationContract.003' : 'ui.stationContract.002'

function SignContract({ runtime, text, onCommand }: Props) {
  const previous = runtime.g.contract
  const [type, setType] = useState<ContractType>(previous?.type ?? 'normal')
  const [self, setSelf] = useState(previous?.self ?? false)
  const [input, setInput] = useState(String(previous?.trips ?? TRADE_TRIPS_MAX))
  const [floors, setFloors] = useState<Record<string, string>>(() =>
    Object.fromEntries(CONTRACT_MINERALS.map(id => [id, String(previous?.reserve[id] ?? 0)])))
  const reserve = Object.fromEntries(CONTRACT_MINERALS.map(id => [id, parse(floors[id])]))
  const badStock = self && Object.values(reserve).some(Number.isNaN)
  const trips = parse(input), route = runtime.g.association!.route!
  const { span, units, limit } = contractCapacity(route, Number.isNaN(trips) ? 0 : Math.min(trips, TRADE_TRIPS_MAX))
  const tooSmall = 2 * span > TRADE_TRIPS_MAX
  const badTrips = !limit || trips > TRADE_TRIPS_MAX
  const spec = CONTRACT_TYPES[type]
  const kit = self ? contractKit(runtime, units) : undefined
  const lines = kit ? CONTRACT_MINERALS.map(id => ({
    id, amount: kit.input[id], stock: runtime.host.available(id), bid: surplusBid(runtime, id),
    keep: contractKeep(runtime, id, reserve[id] || 0),
  })) : []
  const value = lines.reduce((n, l) => n + l.amount * (runtime.ctx.marketGoods.get(l.id)?.basePrice ?? 0), 0) / units
  const shortage = lines.some(l => l.stock - l.keep < l.amount)
  return <div className="app-player-station-project" data-contract-sign>
    <div className="app-player-station-actions">
      <label className="app-player-station-field">{text('ui.stationContract.004')}
        <select value={type} onChange={e => setType(e.target.value as ContractType)}>
          <option value="normal">{text('ui.stationContract.002')}</option>
          <option value="large">{text('ui.stationContract.003')}</option>
        </select>
      </label>
      <label className="app-player-station-field">{text('ui.stationContract.005')}
        <input type="number" inputMode="numeric" min={2 * span} max={TRADE_TRIPS_MAX} step={1} value={input}
          disabled={tooSmall} aria-invalid={badTrips} onChange={e => setInput(e.target.value)} />
      </label>
    </div>
    {badTrips ? <span className="is-missing" role="status">{tooSmall
      ? text('ui.stationContract.010', { p1: TRADE_TRIPS_MAX })
      : text('ui.stationContract.009', { p1: 2 * span, p2: TRADE_TRIPS_MAX })}</span> :
      <strong>{text('ui.stationContract.006', { p1: CONTRACT_BOX_M3, p2: units, p3: limit, p4: units * limit })}</strong>}
    {span > 1 && !tooSmall && <span>{text('ui.stationContract.008', { p1: span })}</span>}
    <span>{text('ui.stationContract.007', { p1: spec.inspect, p2: spec.assemble,
      p3: CONTRACT_CYCLE_MS / 3600000, p4: number.format(spec.fee) })}</span>
    <span className="app-dim">{text('ui.stationContract.023')} {text('ui.stationContract.053')}</span>
    <label className="app-player-station-toggle">
      <input type="checkbox" checked={self} onChange={e => setSelf(e.target.checked)} />
      {text('ui.stationContract.011')}
    </label>
    {self && <>
      <span>{text('ui.stationContract.012', { p1: CONTRACT_ITEMS['part-circuit'], p2: CONTRACT_ITEMS['part-coolant'],
        p3: CONTRACT_ITEMS['repairkit-civ'], p4: number.format(CONTRACT_SELF_FEE) })}</span>
      <span className="app-dim">{text('ui.stationContract.013')}</span>
      {!kit && <span className="is-missing">{text('ui.stationContract.015')}</span>}
      {kit && <span>{text('ui.stationContract.014', { p1: number.format(kit.cycleMs / 1000), p2: number.format(value) })}
        {' '}{text('ui.stationContract.054', { p1: number.format(CONTRACT_SELF_FEE - value) })}</span>}
      {lines.map(({ id, amount, stock, keep, bid }) => <div key={id} className="app-player-station-actions">
        <label className="app-player-station-field">{text('ui.stationContract.016', { p1: runtime.host.itemName(id) })}
          <input type="number" min={0} max={Number.MAX_SAFE_INTEGER} step={1} inputMode="numeric"
            aria-invalid={Number.isNaN(reserve[id])} value={floors[id]} onChange={e => setFloors({ ...floors, [id]: e.target.value })} />
        </label>
        <span className={stock - keep < amount ? 'is-missing' : undefined}>{text('ui.stationContract.017', {
          p1: number.format(stock), p2: number.format(keep), p3: number.format(amount), p4: number.format(amount * limit),
        })}</span>
        <span className="app-dim">{bid ? text('ui.stationContract.018', { p1: number.format(bid) }) : text('ui.stationContract.019')}</span>
      </div>)}
      {kit && <span role="status" className={badStock || shortage ? 'is-missing' : 'app-dim'}>
        {text(badStock ? 'ui.stationContract.020' : shortage ? 'ui.stationContract.021' : 'ui.stationContract.056')}
      </span>}
    </>}
    <div className="app-player-station-actions">
      <button className="app-btn is-primary" type="button" disabled={badTrips || badStock}
        onClick={() => onCommand('contract', { kind: 'sign', type, self, trips, reserve: self ? reserve : {} })}>
        <Play size={14} aria-hidden />{text('ui.stationContract.022')}
      </button>
    </div>
  </div>
}

function Work({ runtime, text, c, index, step, total }: Props & {
  c: Terms; index: number; step: ContractStep; total: number
}) {
  const key = contractKey(c, index, step), b = c.batches[index]
  const status = workStatus(runtime.g, key)
  const reason = workBlock(runtime, key)
  const cycle = step === 'parts' ? b.kit!.cycleMs : CONTRACT_CYCLE_MS
  const label = step === 'inspect' ? 'ui.stationContract.028' : step === 'parts' ? 'ui.stationContract.029' : 'ui.stationContract.030'
  return <div className="app-player-station-actions">
    <span>{text('ui.stationContract.031', { p1: text(label), p2: b[step], p3: total })}</span>
    {!!status.working && <span className="app-dim">{text('ui.stationContract.032', {
      p1: status.workers, p2: status.working, p3: Math.floor(status.progressMs * 100 / cycle),
    })}</span>}
    {reason && !status.workers && <span className="is-missing">{text('ui.playerStationGame.status.' + reason)}</span>}
  </div>
}

const phaseLabels = { inbound: 'ui.stationContract.034', returning: 'ui.stationContract.035',
  recall: 'ui.stationContract.036', diverted: 'ui.stationContract.037' }
function ContractProgress(props: Props) {
  const { runtime, text, onCommand } = props, { g } = runtime
  const c = g.contract!, { batches, leg } = c, spec = CONTRACT_TYPES[c.type]
  const plan = contractSchedule(c, g.association!.route!)
  const { units, received, paid, finished } = plan
  const reason = !finished && contractBlock(runtime, c)
  const own = batches.filter(b => b.kit).length
  const delivered = batches.slice(0, paid).reduce((n, b) => n + contractPayment(c.type, b, units), 0)
  const ready = batches.slice(paid).filter(b => b.assemble === spec.assemble * units)
  const due = ready.reduce((n, b) => n + contractPayment(c.type, b, units), 0)
  return <div className="app-player-station-project" data-contract-runs={c.runs}>
    <strong>{text(name(c.type))} · {text('ui.stationContract.024', {
      p1: c.runs, p2: c.trips, p3: units * paid, p4: number.format(delivered),
    })}</strong>
    <span>{text('ui.stationContract.050', { p1: batches.length - own, p2: own })}</span>
    {own > 0 && <div className="app-player-station-actions">
      <span>{text('ui.stationContract.047')}</span>
      {CONTRACT_MINERALS.map(id => <span key={id}>{runtime.host.itemName(id)} ×
        {number.format(batches.reduce((n, b) => n + (b.kit?.input[id] ?? 0), 0))}</span>)}
    </div>}
    {finished ? <strong role="status">{text('ui.stationContract.046')}</strong> : <>
      {due > 0 && <span>{text('ui.stationContract.055', { p1: ready.length * units, p2: number.format(due) })}</span>}
      {leg && <span>{text(phaseLabels[leg.phase], { p1: Math.ceil(leg.remainingMs / 1000) })}</span>}
      {reason && <span role="status" className="is-missing">{text(blockLabels[reason])}</span>}
      {g.frontier.disruption?.service === 'industry' && <span className="is-missing">{text('ui.stationContract.049')}</span>}
      {batches.slice(paid).map((b, offset) => {
        const index = offset + paid
        const shipping = plan.outgoing === index && (plan.returning || c.runs % plan.span !== 0)
        return <div className="app-player-station-project" key={index}>
          <strong>{text('ui.stationContract.027', { p1: index + 1, p2: units })} · {text(b.kit ? 'ui.stationContract.025' : 'ui.stationContract.026')}</strong>
          {!!b.reports && <span>{text('ui.fieldService.001', { p1: b.reports, p2: units, p3: number.format(b.reports * calibrationFee(c.type)) })}</span>}
          {!b.kit && c.self && <span className="app-dim">{text('ui.stationContract.051')}</span>}
          {index >= received ? <span>{text(b.kit ? 'ui.stationContract.057' : 'ui.stationContract.052', { p1: index + 1 })}</span>
            : b.assemble === spec.assemble * units ? <span>{text(shipping ? 'ui.stationContract.048' : 'ui.stationContract.033')}</span>
              : <>
                <Work {...props} c={c} index={index} step="inspect" total={units * spec.inspect} />
                {b.kit && <Work {...props} c={c} index={index} step="parts" total={units} />}
                <Work {...props} c={c} index={index} step="assemble" total={units * spec.assemble} />
              </>}
        </div>
      })}
      {c.stopping && <span>{text('ui.stationContract.044')}</span>}
      <div className="app-player-station-actions">
        <button className="app-btn" type="button" onClick={() => onCommand('contract', { kind: c.paused ? 'resume' : 'pause' })}>
          {c.paused ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}
          {text(c.paused ? 'ui.stationContract.041' : 'ui.stationContract.040')}
        </button>
        {!c.stopping && batches.length < plan.limit && <button className="app-btn is-warn" type="button"
          onClick={() => onCommand('contract', { kind: 'stop' })}>
          <Square size={14} aria-hidden />{text('ui.stationContract.042')}
        </button>}
      </div>
      <span className="app-dim">{text('ui.stationContract.043')}</span>
    </>}
  </div>
}

export function StationContract(props: Props) {
  const { g } = props.runtime
  if (!g.association?.partner || !g.association.route) return null
  const done = !g.contract || contractSchedule(g.contract, g.association.route).finished
  return <section data-station-contract className="app-player-station-project">
    <strong>{props.text('ui.stationContract.001')}</strong>
    {g.contract && <ContractProgress {...props} />}
    {done && <SignContract {...props} />}
  </section>
}
