import { useState } from 'react'
import { X } from 'lucide-react'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { siegeView } from '../../../../../../../packages/core/src/playerStation/siegeHost'
import { defaultOrders, type DefenceRole, type ExtraRole, type SiegeOrders } from '../../../../../../../packages/core/src/playerStation/siegeModel'
import { ordinaryAmmoBudget } from '../../../../../../../packages/core/src/playerStation/siegeSpoils'
import { rescueWindowMs } from '../../../../../../../packages/core/src/playerStation/siegeRescueModel'
import { shipDisplayName } from '../../../../../../../packages/core/src/instances'
import { STATION_NUMBER as number } from './PlayerStationDetails'
import type { PlayerStationText } from './PlayerStationPanel'
import { crewNameMap } from './stationCrewNames'

type Defence = ReturnType<typeof siegeView>
export type SiegeCommand = (domain: 'siege', action:
  | { kind: 'orders'; orders: SiegeOrders }
  | { kind: 'war-strike'; enabled: boolean }
  | { kind: 'reopen' }
  | { kind: 'recover-ship'; shipId: string }
) => void
interface Props {
  runtime: PlayerStationGameRuntime
  war: { drillOnly: boolean }
  defence: Defence
  text: PlayerStationText
  onCommand: SiegeCommand
}

const roleNames = {
  trade: 'ui.stationSiege.017', supply: 'ui.stationSiege.018', near: 'ui.stationSiege.019',
  reserve: 'ui.stationSiege.020', rescue: 'ui.stationSiege.021',
} satisfies Record<DefenceRole, string>
const roleHelp = {
  trade: 'ui.stationSiege.022', supply: 'ui.stationSiege.023',
  reserve: 'ui.stationSiege.025', rescue: 'ui.stationSiege.026',
}
const roles: ExtraRole[] = ['trade', 'supply', 'reserve', 'rescue']
const teamLimit = 6
const presets = [
  { id: 'ui.stationSiege.064', amount: 31000 },
  { id: 'ui.stationSiege.065', amount: 57000 },
  { id: 'ui.stationSiege.066', amount: defaultOrders().budget },
]

export function siegeRoleName(text: PlayerStationText, role: string) {
  return text(roleNames[role as DefenceRole] ?? 'ui.playerStationGame.security.teams')
}

export function siegeShipName(runtime: PlayerStationGameRuntime, text: PlayerStationText, id: string) {
  return runtime.state.fleet[id] ? shipDisplayName(runtime.state, runtime.ctx, id) : text('ui.playerStationGame.security.lost')
}

function OrderForm({ runtime, defence, war, text, onCommand }: Props) {
  const { orders, available, remaining } = defence
  const [draft, setDraft] = useState(orders)
  const [limit, setLimit] = useState(String(orders.budget))
  const budget = /^\d+$/.test(limit) ? Number(limit) : NaN
  const invalid = !Number.isSafeInteger(budget)
  const estimate = invalid ? undefined : ordinaryAmmoBudget(runtime, budget)
  const members = new Map(available.map(t => [t.id, t]))
  const taken = new Set(roles.flatMap(role => draft[role]))
  const free = available.filter(t => !taken.has(t.id))
  const slots = runtime.securityHost.jointReady?.() ? 2 : 1
  const freeSlots = slots - Number(!!runtime.g.security.mission) - Number(slots > 1 && !!runtime.g.security.mission2)
  const teams = crewNameMap(text, runtime.g.crew)
  const pending = roles.some(role => draft[role].join('|') !== orders[role].join('|'))
    || draft.expensive !== orders.expensive || draft.auto !== orders.auto || limit !== String(orders.budget)
  const lines = roles.map(role => {
    const ids = draft[role]
    const ships = ids.flatMap(id => members.get(id)?.shipId ?? [])
    const command = ships.length ? runtime.securityHost.budget?.(ships) : undefined
    const issue = ids.length > teamLimit ? 'ui.playerStationGame.status.command-limit'
      : ids.length !== ships.length ? 'ui.stationSiege.060'
      : command && !command.ok ? command.errorId === 'core.command.004' ? 'ui.playerStationGame.status.command-standing'
        : command.errorId === 'core.command.005' ? 'ui.playerStationGame.status.command-points' : 'ui.playerStationGame.status.teams'
      : undefined
    return { role, ids, command, issue }
  })
  const label = (t: Defence['available'][number]) => [
    teams.get(t.id) ?? t.name, siegeShipName(runtime, text, t.shipId), text('ui.playerStationGame.security.cost', { p1: t.cost }),
  ].join(' · ')
  function assign(role: ExtraRole, ids: string[]) {
    setDraft({ ...draft, [role]: ids })
  }
  function save() {
    const next: SiegeOrders = { ...draft, budget }
    onCommand('siege', { kind: 'orders', orders: next })
  }
  return <div className="wh-siege-section">
    <div className="app-player-station-actions">
      <label className="app-player-station-toggle">
        <input type="checkbox" checked={draft.auto} onChange={event => setDraft({ ...draft, auto: event.target.checked })} />
        {text('ui.stationSiege.050')}
      </label>
      {!war.drillOnly && <span className="app-dim">{text(draft.auto ? 'ui.stationSiege.053' : 'ui.stationSiege.052')}</span>}
    </div>
    <span>{text('ui.stationSiege.024')} {text('ui.stationSiege.055', { p1: teamLimit })}</span>
    <div className="app-player-station-actions">
      <strong>{text('ui.stationSiege.122', { p1: freeSlots, p2: slots })}</strong>
      <span className="app-dim">{text('ui.stationSiege.123')}</span>
    </div>
    {draft.auto && Number(!!draft.trade.length) + Number(!!draft.supply.length) > freeSlots &&
      <span className="is-missing">{text('ui.stationSiege.126')}</span>}
    <div className="wh-siege-roles">
      {lines.map(({ role, ids, command, issue }) => <div className="app-player-station-project" key={role}>
        <div className="app-player-station-project-head">
          <strong>{siegeRoleName(text, role)}</strong>
          <span>{!ids.length ? text('ui.stationSiege.058') : command ? text('ui.playerStationGame.security.budget', {
            p1: ids.length, p2: teamLimit, p3: command.cost, p4: command.capacity,
          }) : text('ui.stationSiege.059', { p1: ids.length, p2: teamLimit })}</span>
        </div>
        <span className="app-dim">{role === 'rescue' ? text(roleHelp[role], { p1: rescueWindowMs() / 60_000 }) : text(roleHelp[role])}</span>
        {ids.map(id => {
          const team = members.get(id)
          const name = team ? label(team) : teams.get(id) ?? text('ui.playerStationGame.security.unknownTeam')
          return <button type="button" key={id} className="app-btn is-small wh-siege-remove"
            aria-label={text('ui.stationSiege.057', { p1: siegeRoleName(text, role), p2: name })}
            onClick={() => assign(role, ids.filter(other => other !== id))}>
            <span className={team ? undefined : 'is-missing'}>{name}</span><X size={14} aria-hidden />
          </button>
        })}
        {ids.length < teamLimit && <label className="app-player-station-field wh-siege-add">
          <select value="" disabled={!free.length} aria-label={siegeRoleName(text, role) + ' · ' + text('ui.stationSiege.056')}
            onChange={event => assign(role, [...ids, event.target.value])}>
            <option value="" disabled>{text(free.length ? 'ui.stationSiege.056' : 'ui.playerStationGame.security.noAvailable')}</option>
            {free.map(team => <option key={team.id} value={team.id}>{label(team)}</option>)}
          </select>
        </label>}
        {issue && <span className="is-missing">{text(issue)}</span>}
      </div>)}
    </div>
    <div className="app-player-station-project">
      <div className="app-player-station-actions">
        <label className="app-player-station-field">{text('ui.stationSiege.061')}
          <input type="text" inputMode="numeric" value={limit} aria-invalid={invalid} onChange={event => setLimit(event.target.value)} />
        </label>
        {presets.map(({ id, amount }) => <button type="button" key={id} className="app-btn is-small"
          aria-pressed={budget === amount} onClick={() => setLimit(String(amount))}>{text(id, { p1: number.format(amount) })}</button>)}
      </div>
      {invalid && <span className="is-missing">{text('ui.stationSiege.072')}</span>}
      {estimate && <span>{text('ui.stationRearm.010', {
        p1: number.format(estimate.min), p2: number.format(estimate.max),
      })}</span>}
      <span className="app-dim">{text('ui.stationSiege.063')}</span>
      <label className="app-player-station-toggle">
        <input type="checkbox" checked={draft.expensive} onChange={event => setDraft({ ...draft, expensive: event.target.checked })} />
        {text('ui.stationSiege.067')}
      </label>
      <span className="app-dim">{text('ui.stationSiege.068', { p1: 60, p2: 40 })}</span>
      <div className="app-player-station-actions">
        <button type="button" className="app-btn is-primary"
          disabled={invalid || lines.some(line => line.issue) || (!pending && remaining === orders.budget && !orders.expensive)}
          onClick={save}>{text(pending ? 'ui.stationSiege.069' : 'ui.stationSiege.070')}</button>
        {pending && <button type="button" className="app-btn" onClick={() => {
          setDraft(orders)
          setLimit(String(orders.budget))
        }}>{text('ui.stationSiege.073')}</button>}
        {!invalid && <span>{text('ui.stationSiege.071', { p1: number.format(budget) })}</span>}
      </div>
    </div>
  </div>
}

export function StationSiegeOrders(props: Props) {
  const { defence, text } = props
  const { orders, critical } = defence
  const locked = critical ? 'ui.stationSiege.054' : props.runtime.g.siege.assigned.rescue ? 'ui.stationSiege.129' : undefined
  if (locked) return <span className="app-dim">{text(locked)}</span>
  return <details className="wh-siege-orders app-player-station-disclosure">
    <summary>
      <strong>{text('ui.stationSiege.049')}</strong>
      <span>{text(orders.rescue.length ? 'ui.stationSiege.074' : 'ui.stationSiege.075')}</span>
      {orders.reserve.length > 0 && <span>{text('ui.stationSiege.104')}</span>}
      <span className="app-dim">{text(orders.expensive ? 'ui.stationSiege.067' : 'ui.stationSiege.112')}</span>
    </summary>
    <OrderForm key={JSON.stringify(orders)} {...props} />
  </details>
}
