import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { RefreshCw, X } from 'lucide-react'
import { fleetFitPlan, shipDisplayName, type FleetFitFile, type FleetFitShip } from '@whale/core'
import type { GameEngine } from '../../game/engine'
import { cmdText, tr } from '../../i18n/locale'
import { rackText } from '../../ui/labelsText'

function FitContents({ ship, engine }: { ship: FleetFitShip; engine: GameEngine }) {
  const parts = [
    ...(['high', 'mid', 'low'] as const).flatMap(rack => ship.fitted[rack].flatMap((id, index) => id ? [`${rackText(rack)} ${index + 1} · ${engine.ctx.modules.get(id)?.name ?? id}`] : [])),
    ...Object.entries(ship.droneLoad).map(([id, count]) => `${tr('ui.FitPage.010')} · ${engine.ctx.items.get(id)?.name ?? id} ×${count}`),
    ...ship.plugs.map(id => `${tr('ui.itemSubs.042')} · ${engine.ctx.modules.get(id)?.name ?? id}`),
    ...Object.values(ship.ammoPref).map(id => `${tr('ui.FitPage.093')} · ${engine.ctx.items.get(id)?.name ?? id}`),
  ]
  return <details className="app-fleet-fit-contents"><summary>{tr('ui.fleetFit.015')}</summary>
    {parts.length ? <ul>{parts.map((part, index) => <li key={index}>{part}</li>)}</ul> : <span className="app-dim">{tr('ui.fleetFit.016')}</span>}
  </details>
}

export function FleetFitImport({ engine, file, onClose, onToast }: {
  engine: GameEngine; file: FleetFitFile; onClose: () => void; onToast: (text: string, error?: boolean) => void
}) {
  const [plan, setPlan] = useState(() => fleetFitPlan(engine.state, engine.ctx, file))
  const [consent, setConsent] = useState(false)
  const [error, setError] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    root.current?.focus()
    return () => previous?.focus()
  }, [])
  useEffect(() => {
    if (error) root.current?.querySelector<HTMLElement>('[role="alert"]')?.focus()
  }, [error])
  function recheck(targets = plan.targets.map(target => target.shipId)): void {
    setPlan(fleetFitPlan(engine.state, engine.ctx, file, targets))
    setConsent(false)
    setError('')
  }
  function apply(): void {
    const result = engine.fleetFitApply(file, plan.targets.map(target => target.shipId), consent ? plan.confirmationKey : undefined)
    if (result.ok) { onToast(tr('ui.fleetFit.014')); onClose() }
    else {
      recheck()
      setError(cmdText(result))
    }
  }
  return createPortal(<div className="app-mkt-confirm-mask app-fleet-fit-mask" onClick={onClose}>
    <div ref={root} className="app-mkt-confirm app-fleet-fit-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
      onClick={event => event.stopPropagation()} onKeyDown={event => {
        if (event.key === 'Escape') { event.stopPropagation(); onClose() }
        if (event.key !== 'Tab') return
        const elements = [...(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled), input:not(:disabled), summary') ?? [])]
        const first = elements[0], last = elements.at(-1)
        if (event.shiftKey && (document.activeElement === first || document.activeElement === root.current)) { event.preventDefault(); last?.focus() }
        else if (!event.shiftKey && (document.activeElement === last || document.activeElement === root.current)) { event.preventDefault(); first?.focus() }
      }}>
      <div className="app-fleet-fit-head">
        <strong id={titleId}>{tr('ui.fleetFit.003')}</strong>
        <button className="app-btn is-small app-fleet-preset-icon" title={tr('ui.FitPage.055')} aria-label={tr('ui.FitPage.055')} onClick={onClose}><X size={16} aria-hidden /></button>
      </div>
      <div className="app-fleet-fit-body">
        {error || plan.issues.length ? <div className="app-warn app-fleet-fit-issues" role="alert" tabIndex={-1}>
          {error ? <div>{error}</div> : null}
          {plan.issues.map((issue, index) => <div key={index}>{issue.index !== undefined ? `${issue.index + 1}. ` : ''}{cmdText(issue)}</div>)}
        </div> : null}
        <ol className="app-fleet-fit-targets">{file.ships.map((ship, index) => {
          const target = plan.targets[index]!
          return <li key={index}>
            <label className="app-fleet-fit-target">
              <span>{engine.ctx.ships.get(ship.defId)?.name ?? ship.defId}{index === 0 ? ` · ${tr('ui.fleetFit.004')}` : ''}</span>
              <select className="app-select" aria-label={tr('ui.fleetFit.005', { p1: index + 1 })} value={target.shipId} onChange={event => {
                const ids = plan.targets.map(row => row.shipId)
                ids[index] = event.target.value
                recheck(ids)
              }}>
                <option value="">{tr('ui.fleetFit.006')}</option>
                {target.candidates.map(id => <option key={id} value={id}>{shipDisplayName(engine.state, engine.ctx, id)}</option>)}
              </select>
            </label>
            <FitContents ship={ship} engine={engine} />
          </li>
        })}</ol>
        <div className="app-fleet-fit-stock"><table>
          <thead><tr><th scope="col">{tr('ui.fleetFit.007')}</th><th scope="col">{tr('ui.fleetFit.008')}</th><th scope="col">{tr('ui.fleetFit.009')}</th><th scope="col">{tr('ui.fleetFit.010')}</th></tr></thead>
          <tbody>{plan.stock.map(row => <tr key={row.id} className={row.missing ? 'app-warn' : ''}>
            <th scope="row">{(row.kind === 'drone' ? engine.ctx.items : engine.ctx.modules).get(row.id)?.name ?? row.id}</th>
            <td>{row.needed}</td><td>{row.available}</td><td>{row.missing}</td>
          </tr>)}</tbody>
        </table></div>
        {plan.newPlugs.length ? <div className="app-fleet-fit-plugs">
          <p className="app-warn">{tr('ui.fleetFit.011')}</p>
          <ul>{plan.newPlugs.map((row, index) => <li key={index}>{shipDisplayName(engine.state, engine.ctx, row.shipId)} · {engine.ctx.modules.get(row.moduleId)?.name ?? row.moduleId}</li>)}</ul>
          <label><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />{tr('ui.fleetFit.012')}</label>
        </div> : null}
      </div>
      <div className="app-fleet-fit-actions">
        <button className="app-btn is-small app-fleet-preset-icon" title={tr('ui.fleetFit.019')} aria-label={tr('ui.fleetFit.019')} onClick={() => recheck()}><RefreshCw size={16} aria-hidden /></button>
        <button className="app-btn is-small" onClick={onClose}>{tr('ui.fleetPreset.009')}</button>
        <button className="app-btn is-small is-primary" disabled={!plan.ok || plan.newPlugs.length > 0 && !consent} onClick={apply}>{tr('ui.fleetFit.013')}</button>
      </div>
    </div>
  </div>, document.querySelector('.app-root') ?? document.body)
}
