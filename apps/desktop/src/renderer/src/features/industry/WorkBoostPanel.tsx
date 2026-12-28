import { useState } from 'react'
import {
  WORK_BOOST_KEYS, WORK_BOOST_MS, WORK_BOOSTS, validWorkBoostLimits, workBoostView,
  type WorkBoostAction, type WorkBoostKey,
} from '@whale/core'
import type { GameEngine } from '../../game/engine'
import { fmtDuration } from '../../i18n/fmt'
import { cmdText, tr } from '../../i18n/locale'
import type { PageProps } from '../../pages/common'

const controlRow = { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--wui-sp-9)' } as const

export function WorkBoostPanel({ engine, onToast }: { engine: GameEngine; onToast: PageProps['onToast'] }) {
  const { state, ctx } = engine
  const { active, renewal } = state.workBoost ?? {}
  const [key, setKey] = useState<WorkBoostKey>(renewal?.key ?? active?.key ?? 'mining')
  const [limit, setLimit] = useState(String(renewal?.left ?? 1))
  const [reserve, setReserve] = useState(String(renewal?.reserve ?? 0))
  if (!ctx.stationPreview) return null
  const name = (k: WorkBoostKey) => ctx.items.get(WORK_BOOSTS[k].itemId)!.name
  const selected = WORK_BOOSTS[key]
  const view = workBoostView(state, ctx, key)
  const valid = limit !== '' && reserve !== '' && validWorkBoostLimits(Number(limit), Number(reserve))
  const send = (action: WorkBoostAction) => {
    const result = engine.workBoostNow(action)
    if (!result.ok) onToast(cmdText(result), true)
    else if (action.kind === 'cancel') onToast(tr('ui.workBoost.035'))
    else if (action.kind === 'authorize') onToast(tr('ui.workBoost.036', { p1: name(action.key), p2: action.limit }))
    else onToast(tr('ui.workBoost.021', { p1: name(action.key), p2: 1 }))
  }
  return (
    <details style={{ marginBlock: 'var(--wui-sp-6)' }}>
      <summary style={{ cursor: 'pointer' }}>
        <b>{tr('ui.workBoost.022')}</b>{' · '}
        {active ? tr('ui.workBoost.023', { p1: name(active.key), p2: fmtDuration(active.remainingMs) }) : tr('ui.workBoost.024')}
        {' · '}{renewal ? tr('ui.workBoost.025', { p1: name(renewal.key), p2: renewal.left, p3: renewal.reserve }) : tr('ui.workBoost.026')}
      </summary>
      <div className="app-boost-block" style={{ paddingBlock: 'var(--wui-sp-6)' }}>
        <div className="app-boost-now" style={controlRow}>
          <label>{tr('ui.workBoost.027')}{' '}
            <select className="app-select" value={key} onChange={e => setKey(e.target.value as WorkBoostKey)}>
              {WORK_BOOST_KEYS.map(k => <option key={k} value={k}>{name(k)}</option>)}
            </select>
          </label>
          <b>{tr(selected.effectId)} ×{selected.rate.toFixed(2)}</b>
          <span>{tr('ui.workBoost.028', { p1: view.stock, p2: fmtDuration(WORK_BOOST_MS) })}</span>
          <button type="button" className="app-btn is-small is-warn" disabled={!view.canUse}
            onClick={() => send({ kind: 'use', key })}>{tr('ui.workBoost.029')}</button>
        </div>
        <div>{ctx.items.get(selected.itemId)?.description}</div>
        <div className="app-dim">{tr('ui.workBoost.030')}</div>
        <div className="app-boost-now" style={controlRow}>
          <label>{tr('ui.workBoost.031')}{' '}
            <input type="number" className="app-input" style={{ width: '7em' }} min={1} step={1}
              value={limit} onChange={e => setLimit(e.target.value)} />
          </label>
          <label>{tr('ui.workBoost.032')}{' '}
            <input type="number" className="app-input" style={{ width: '7em' }} min={0} step={1}
              value={reserve} onChange={e => setReserve(e.target.value)} />
          </label>
          <button type="button" className="app-btn is-small" disabled={!valid}
            onClick={() => send({ kind: 'authorize', key, limit: Number(limit), reserve: Number(reserve) })}>
            {renewal ? tr('ui.workBoost.037') : tr('ui.workBoost.033')}
          </button>
          {renewal && <button type="button" className="app-btn is-small"
            onClick={() => send({ kind: 'cancel' })}>{tr('ui.workBoost.034')}</button>}
        </div>
        {!valid && <span className="app-bad">{tr('ui.workBoost.018')}</span>}
        <span className="app-dim">{tr('ui.workBoost.038')}</span>
        {renewal?.key === key && <span role="status">
          {active ? tr('ui.workBoost.039') : !view.available ? tr('ui.workBoost.019')
            : view.working ? tr('ui.workBoost.040') : tr('ui.workBoost.041')}
          {' · '}{tr('ui.workBoost.042', { p1: view.dailyLimit })}
        </span>}
      </div>
    </details>
  )
}
