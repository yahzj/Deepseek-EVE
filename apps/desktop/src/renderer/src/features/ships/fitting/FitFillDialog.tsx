import { useState } from 'react'
import { previewFitFill, type FitFillPreview, type SimContext } from '@whale/core'
import { cmdText, tr } from '../../../i18n/locale'
import { isk, MONEY_GLYPH, type PageProps } from '../../../pages/common'
import { rackText } from '../../../ui/labelsText'
import './fitFill.css'

type ShipRow = FitFillPreview['ships'][number]

function moduleName(ctx: SimContext, id: string) {
  return ctx.modules.get(id)?.name ?? tr('ui.fitFill.025')
}

function slotText(slot: ShipRow['slots'][number]) {
  switch (slot.status) {
    case 'occupied': return tr('ui.fitFill.013')
    case 'outside': return tr('ui.fitFill.014')
    case 'invalid': return tr('ui.fitFill.015')
    case 'missing': return tr('ui.fitFill.016')
    case 'install': return tr('ui.fitFill.017')
    case 'blocked': return cmdText(slot.reason!)
    case 'empty': return tr('ui.fitFill.026')
  }
}

function ShipChoice({ row, ctx, toggle }: { row: ShipRow; ctx: SimContext; toggle: () => void }) {
  const current = Object.entries(row.current).flatMap(([rack, ids]) => ids.map((id, i) =>
    id ? <span key={rack + i}>{rackText(rack)} {i + 1} · {moduleName(ctx, id)}</span> : null)).filter(Boolean)
  const skip = row.blocked ? cmdText(row.blocked) : !row.selectable ? tr('ui.fitFill.019')
    : !row.selected ? tr('ui.fitFill.020') : !row.installed ? tr('ui.fitFill.027') : ''
  const skipped = row.slots.filter(s => !['occupied', 'empty', 'install'].includes(s.status))
  return <div className="app-fit-preset-item app-fit-fill-choice">
    <label className="app-fit-preset-row">
      <input type="checkbox" checked={row.selected} disabled={!row.selectable} onChange={toggle} />
      <b>{row.name}</b>
      <span className="app-dim">{tr('ui.fitFill.021', { p1: row.cpuBefore, p2: row.cpuAfter, p3: row.budget })}</span>
      {skip && <span className="app-fit-preset-detail-note">{tr('ui.fitFill.018', { p1: skip })}</span>}
    </label>
    <details>
      <summary>
        {tr('ui.fitFill.029', { p1: row.installed })}
        {!!skipped.length && <span className="app-fit-preset-detail-note"> · {[...new Set(skipped.map(slotText))].join(' / ')}</span>}
      </summary>
      <div className="app-fit-preset-detail">
      {current.length > 0 && <div className="app-fit-fill-line app-dim">{tr('ui.fitFill.012')} {current}</div>}
      <div className="app-fit-fill-line">
        {row.slots.map(slot => <span key={slot.rack + slot.index}
          className={slot.status === 'install' ? 'app-chip is-ok' : slot.status === 'occupied' || slot.status === 'empty'
            ? 'app-dim' : 'app-fit-preset-detail-note'}>
          {rackText(slot.rack)} {slot.index + 1} · {moduleName(ctx, slot.moduleId)} · {slotText(slot)}
        </span>)}
      </div>
      </div>
    </details>
  </div>
}

type Props = PageProps & { defId: string; index: number; onBack: () => void; onClose: () => void }

export function FitFillDialog({ engine, onToast, defId, index, onBack, onClose }: Props) {
  const { ctx } = engine
  const read = (ids?: string[]) => previewFitFill(engine.state, ctx, defId, index, ids)
  const [plan, setPlan] = useState(() => read())
  const [warning, setWarning] = useState('')
  const title = plan ? tr('ui.fitFill.002', { p1: ctx.ships.get(defId)!.name, p2: plan.name }) : tr('ui.fitFill.001')
  const selected = plan?.ships.filter(row => row.selected).map(row => row.shipId) ?? []
  function refresh(ids?: string[]) {
    setPlan(read(ids))
    setWarning('')
  }
  function confirm() {
    if (!plan?.installed) return
    const result = engine.applyFitFillAt(plan)
    if (!result.ok) {
      setPlan(read(selected))
      setWarning(cmdText(result))
      return
    }
    onToast(tr('core.fitFill.003', { p1: plan.name, p2: plan.changed, p3: plan.installed }))
    onClose()
  }
  return <div className="app-fit-overlay" onClick={onBack}>
    <div className="app-fit-modal app-fit-preset-modal app-fit-fill" role="dialog" aria-label={title}
      onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') onBack() }}>
      <div className="app-fit-modal-head">
        <span>{title}</span>
        <button autoFocus className="app-btn is-small" onClick={onBack}>{tr('ui.fitFill.023')}</button>
      </div>
      {!plan ? <div role="alert">{tr('core.fitPresets.006')}</div> : <>
        <div className="app-info-note">{tr('ui.fitFill.003')}</div>
        <details className="app-fit-fill-stock" open={!!plan.missing}>
          <summary>
            {tr('ui.fitFill.028')} · <b>{tr('ui.fitFill.005', { p1: MONEY_GLYPH + isk(plan.referenceTotal), p2: MONEY_GLYPH + isk(0) })}</b>
            {plan.unpriced > 0 && <span>{tr('ui.fitFill.006', { p1: plan.unpriced })}</span>}
          </summary>
          {plan.stock.map(item => <div className="app-fit-fill-line" key={item.moduleId}>
            <b>{moduleName(ctx, item.moduleId)}</b>
            <span className={item.missing ? 'app-fit-preset-detail-note' : ''}>
              {tr('ui.fitFill.007', { p1: item.available, p2: item.mounted, p3: item.used, p4: item.missing })}
            </span>
            <span className="app-dim">{item.unitPrice === null ? tr('ui.fitFill.009')
              : tr('ui.fitFill.008', { p1: MONEY_GLYPH + isk(item.unitPrice) })}</span>
          </div>)}
        </details>
        <div className="app-fit-fill-line">
          <button className="app-btn is-small" onClick={() => refresh()}>{tr('ui.fitFill.010')}</button>
          <button className="app-btn is-small" onClick={() => refresh([])}>{tr('ui.fitFill.011')}</button>
          <button className="app-btn is-small" onClick={() => refresh(selected)}>{tr('ui.fitFill.024')}</button>
        </div>
        <div className="app-fit-preset-list">
          {plan.ships.map(row => <ShipChoice key={row.shipId} row={row} ctx={ctx}
            toggle={() => refresh(row.selected ? selected.filter(id => id !== row.shipId) : [...selected, row.shipId])} />)}
        </div>
        <div className="app-fit-preset-foot">
          {warning && <div role="alert" className="app-fit-preset-detail-note">{warning}</div>}
          <span role="status">{tr('ui.fitFill.004', { p1: selected.length, p2: plan.changed, p3: plan.installed, p4: plan.missing })}</span>
          <button className="app-btn is-small is-primary" disabled={!plan.installed} onClick={confirm}>
            {tr('ui.fitFill.022')}
          </button>
          <button className="app-btn is-small" onClick={onBack}>{tr('ui.ActivityBar.004')}</button>
        </div>
      </>}
    </div>
  </div>
}
