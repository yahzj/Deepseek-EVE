import { Wrench } from 'lucide-react'
import { damageView } from '../../../../../../../packages/core/src/playerStation/siegeDamage'
import { PLAYER_FACILITIES } from '../../../../../../../packages/core/src/playerStation/rules'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { PlayerStationText } from './PlayerStationPanel'

type View = ReturnType<typeof damageView>
type Props = {
  runtime: PlayerStationGameRuntime
  text: PlayerStationText
  onCommand: (domain: 'siege', action: Record<string, unknown>) => void
}
const minutes = (ms: number) => Math.ceil(ms / 60_000)

function Supplies({ runtime, text, rows }: Pick<Props, 'runtime' | 'text'> & { rows: View['reserve'] }) {
  return <dl className="app-player-station-recovery-list">
    {rows.map(row => <div key={row.id}>
      <dt>{runtime.host.itemName(row.id)} × {row.required}</dt>
      <dd>{text('ui.stationDamage.027', { p1: row.stock, p2: row.reserved })}
        {row.missing > 0 && <span className="is-missing"> · {text('ui.stationDamage.016', {
          p1: runtime.host.itemName(row.id), p2: row.missing,
        })}</span>}</dd>
    </div>)}
  </dl>
}

function Facility({ view, cellIndex, ...props }: Props & { view: View; cellIndex: number }) {
  const { text, onCommand } = props
  const heavy = view.heavy.find(c => c.cellIndex === cellIndex), light = view.light.find(c => c.cellIndex === cellIndex)
  const cell = heavy ?? light
  if (!cell) return null
  return <div className="app-player-station-project" data-damage-cell={cellIndex}>
    <strong><Wrench size={14} aria-hidden /> {text('ui.stationDamage.004', {
      p1: cellIndex + 1, p2: text(PLAYER_FACILITIES[cell.kind].nameId), p3: cell.level,
    })} · {text(heavy ? 'ui.stationDamage.003' : 'ui.stationDamage.002')}</strong>
    {light && <p>{!light.installation && ['research', 'refinery', 'manufacturing', 'training'].includes(light.kind)
      ? text('ui.stationDamage.005', { p1: light.slot + 1, p2: minutes(light.remainingMs) })
      : text('ui.stationDamage.006', { p1: minutes(light.remainingMs) })}</p>}
    {heavy && <>
      <p>{text(heavy.essential ? 'ui.stationDamage.008' : 'ui.stationDamage.007')}</p>
      {heavy.repairing ? <strong>{heavy.paused ? text('ui.stationDamage.013')
        : text('ui.stationDamage.012', { p1: minutes(heavy.remainingMs) })}</strong> : <>
        <details open><summary>{text('ui.stationDamage.022')}</summary><Supplies {...props} rows={heavy.materials} /></details>
        <div className="app-player-station-actions">
          <button type="button" className="app-btn is-primary" disabled={heavy.busy || heavy.materials.some(m => m.missing > 0)}
            onClick={() => onCommand('siege', { kind: 'damage-repair', cellIndex })}>
            {text('ui.stationDamage.015', {
              p1: text(heavy.essential ? 'ui.stationDamage.009' : heavy.staffed ? 'ui.stationDamage.010' : 'ui.stationDamage.011'),
              p2: minutes(heavy.remainingMs),
            })}
          </button>
          {heavy.busy && <span className="app-dim">{text('ui.stationDamage.014')}</span>}
        </div>
      </>}
    </>}
  </div>
}

export function StationDamageCell(props: Props & { cellIndex: number }) {
  return <Facility {...props} view={damageView(props.runtime)} />
}

export function StationDamage(props: Props) {
  const { runtime, text, onCommand } = props
  const view = damageView(runtime), { light, heavy, last, reserve, authorized } = view
  const affected = [...heavy, ...light]
  return <details className="app-player-station" data-station-damage key={affected.length ? 'damage' : 'normal'}
    open={affected.length > 0 || undefined}>
    <summary><Wrench size={15} aria-hidden /> {text('ui.stationDamage.001')} · {affected.length
      ? text('ui.stationDamage.026', { p1: heavy.length, p2: light.length }) : text('ui.stationDamage.023')}</summary>
    {view.shelter && <p className="is-missing">{text('ui.stationDamage.024')}</p>}
    {!affected.length && last && <p>{text('ui.stationDamage.025', { p1: last.light, p2: Number(last.heavy) })}</p>}
    {affected.map(c => <Facility {...props} key={c.cellIndex} cellIndex={c.cellIndex} view={view} />)}
    <p>{text(authorized ? 'ui.stationDamage.020' : 'ui.stationDamage.019')}</p>
    <details><summary>{text('ui.stationDamage.021')}</summary><Supplies {...props} rows={reserve} /></details>
    <div className="app-player-station-actions">
      <button type="button" className="app-btn" disabled={!authorized && (!reserve.length || reserve.some(r => r.missing > 0))}
        onClick={() => onCommand('siege', { kind: authorized ? 'damage-cancel' : 'damage-authorize' })}>
        {text(authorized ? 'ui.stationDamage.018' : 'ui.stationDamage.017')}
      </button>
    </div>
  </details>
}
