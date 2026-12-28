import { useState } from 'react'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { spoilsSettlement } from '../../../../../../../packages/core/src/playerStation/siegeSpoils'
import { frontierSettlement } from '../../../../../../../packages/core/src/playerStation/frontierSettlement'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import type { PlayerStationText } from './PlayerStationPanel'
import { siegeBill } from './StationSiegeSummary'
import './StationSpoils.css'

interface Props {
  runtime: PlayerStationGameRuntime
  text: PlayerStationText
  onCommand(domain: 'siege', action: Record<string, unknown>): void
}

const objectives = ['ui.stationSpoils.013', 'ui.stationSpoils.014', 'ui.stationSpoils.015', 'ui.stationSpoils.016']
const status = { pending: 'ui.stationSpoils.007', collected: 'ui.stationSpoils.008', unsecured: 'ui.stationSpoils.017' }

function Claim({ runtime, text, onCommand, view }: Props & { view: ReturnType<typeof spoilsSettlement> }) {
  const [ammo, setAmmo] = useState('')
  const option = view.options.find(o => o.id === ammo)
  return <div className="app-station-spoils-claim">
    <div className="app-player-station-project-head">
      <label className="app-player-station-field">
        {text('ui.stationRearm.005')}
        <select value={ammo} onChange={event => setAmmo(event.target.value)}>
          <option value="">{text('ui.stationRearm.006')}</option>
          {view.options.map(({ id, price }) => <option key={id} value={id}>
            {text('ui.stationRearm.007', { p1: runtime.host.itemName(id), p2: number.format(price) })}
          </option>)}
        </select>
      </label>
      <button type="button" className="app-btn is-primary" disabled={!view.pendingValue || (!!ammo && !option)}
        onClick={() => onCommand('siege', { kind: 'spoils-collect', ...(option && { ammo: option.id }) })}>
        {text('ui.stationSpoils.003')}
      </button>
    </div>
    <strong aria-live="polite">{siegeBill(runtime, option?.bill ?? view.pendingGoods)}</strong>
    {view.options.length > 0 && <span className="app-dim">{text('ui.stationRearm.008')}</span>}
  </div>
}

function price(text: PlayerStationText, n?: number) {
  return n === undefined ? text('ui.stationRearm.011') : number.format(n)
}

function RouteSpoils({ runtime, text }: Props) {
  const totals = runtime.g.frontier.totals
  const { value, cost, net } = frontierSettlement(runtime.ctx, totals)
  return <section className="app-player-station-project app-station-spoils wh-route-spoils">
    <div className="app-player-station-project-head">
      <strong>{text('ui.stationReturn.039')}</strong>
      <span>{text('ui.stationReturn.040')}</span>
    </div>
    <dl className="app-station-spoils-values">
      <div><dt>{text('ui.stationReturn.036')}</dt><dd>{price(text, value)}</dd></div>
      <div><dt>{text('ui.stationReturn.041')}</dt><dd>{price(text, cost)}</dd></div>
      <div><dt>{text('ui.stationReturn.042')}</dt><dd className={(net ?? 0) < 0 ? 'is-missing' : undefined}>{price(text, net)}</dd></div>
    </dl>
    <span>{siegeBill(runtime, totals.loot) || text('ui.playerStationGame.none')}</span>
    <span className="app-dim">{text('ui.stationReturn.043')}</span>
    {cost !== 0 && <details><summary>{text('ui.playerStationGame.security.consumed')}</summary>
      {siegeBill(runtime, totals.spent)}</details>}
  </section>
}

export function StationSpoils(props: Props) {
  const { runtime, text } = props
  const view = spoilsSettlement(runtime)
  const value = (n?: number) => price(text, n)
  const lines = [
    ['ui.stationSpoils.009', view.trade], ['ui.stationSpoils.010', view.supply],
    ['ui.stationSpoils.011', view.near], ['ui.stationSpoils.012', view.final],
  ] as const

  return <>
  <RouteSpoils {...props} />
  <section className="app-player-station-project app-station-spoils">
    <div className="app-player-station-project-head">
      <div className="app-player-station-actions">
        <strong>{text('ui.stationSpoils.001')}</strong>
        <span role="status">{text('ui.stationSpoils.002', { p1: view.pending, p2: view.collected })}</span>
      </div>
      {view.pendingValue ? <span>{text('ui.stationRearm.012', { p1: value(view.pendingValue) })}</span>
        : <button type="button" className="app-btn" disabled>{text('ui.stationSpoils.003')}</button>}
    </div>
    <dl className="app-station-spoils-values">
      <div><dt>{text('ui.stationRearm.001')}</dt><dd>{value(view.securedValue)}</dd></div>
      <div><dt>{text('ui.stationRearm.002')}</dt><dd>{value(view.spentValue)}</dd></div>
      <div><dt>{text('ui.stationRearm.003')}</dt>
        <dd className={(view.netValue ?? 0) < 0 ? 'is-missing' : undefined}>{value(view.netValue)}</dd>
      </div>
    </dl>
    <span className="app-dim">{text('ui.stationRearm.004')}</span>
    {!!view.pendingValue && <Claim key={view.collected} {...props} view={view} />}
    <details>
      <summary>{text('ui.stationSpoils.004')}</summary>
      <div className="app-station-spoils-details">
        <span className="app-dim">{text('ui.stationSpoils.005', { p1: view.total })}</span>
        <span>{text('ui.stationSpoils.006')} · {siegeBill(runtime, view.perBatch)}</span>
        {view.totalValue !== undefined && <span>{text('ui.stationRearm.009', {
          p1: value(view.totalValue), p2: value(view.collectedValue),
        })}</span>}
        {view.spentValue !== 0 && <span>{text('ui.stationSiege.078')} · {siegeBill(runtime, runtime.g.siege.spent)}</span>}
        <dl>
          {lines.map(([label, line]) => <div key={label}>
            <dt>{text(label)}</dt>
            <dd>{text('ui.stationSpoils.018', { p1: line.secured, p2: line.total })}</dd>
          </div>)}
        </dl>
        <dl>
          {view.objectives.map((state, i) => <div key={objectives[i]}>
            <dt>{text(objectives[i])}</dt>
            <dd className={state === 'unsecured' ? 'app-dim' : undefined}>{text(status[state])}</dd>
          </div>)}
        </dl>
      </div>
    </details>
  </section>
  </>
}
