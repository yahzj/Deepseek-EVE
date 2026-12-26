import { useState } from 'react'
import { tr } from '../../../i18n/locale'
import { type MarketProps, fmt, when, parseQty, useMarketResource } from './market'
import { stockName } from '../texts'

type Pair = {
  id: string
  code: string
  side: 'long' | 'short'
  role: 'market' | 'issuer' | 'peer'
  qty: number
  margin: number
  leverage: number
  hours: number
  price: number
  due: number
  status: 'open' | 'active' | 'settled' | 'liquidated' | 'expired' | 'cancelled' | 'closed' | 'void'
  pnl: number
  exit: number
  close: '' | 'mine' | 'peer'
}
type PairView = { items: Pair[]; now: number; mark: number }
type Action = { type: 'offer' | 'take' | 'close' | 'cancel'; fields: object; desc: string; mark?: number }
export function Contracts(p: MarketProps) {
  const api = useMarketResource<PairView>(p.client, '/desk', !p.guest)
  const [side, setSide] = useState<'long' | 'short'>('long')
  const [qty, setQty] = useState('1')
  const [lever, setLever] = useState(2)
  const [hours, setHours] = useState(6)
  const [intent, setIntent] = useState<Action | null>(null)
  const [note, setNote] = useState('')
  const mark = api.data?.mark ?? 0
  const units = parseQty(qty)
  const margin = Math.ceil((mark * units) / lever)
  const insufficient = margin > p.snap.account.cash
  const invalid = !mark || units < 1 || units > p.snap.quote.floatShares || !Number.isSafeInteger(margin)
  const statuses = {
    open: tr('ui.stockRebuild.101'),
    active: tr('ui.stockRebuild.102'),
    settled: tr('ui.stockRebuild.103'),
    expired: tr('ui.stockRebuild.104'),
    cancelled: tr('ui.stockRebuild.105'),
    closed: tr('ui.stockRebuild.106'),
    liquidated: tr('ui.stockRebuild.107'),
    void: tr('ui.stockRebuild.108'),
  }
  const direction = (d: string) => (d === 'long' ? tr('ui.stockRebuild.109') : tr('ui.stockRebuild.110'))
  const other = (d: string) => (d === 'long' ? 'short' : 'long')
  const preview = (d: string, n: number, l: number, h: number, price: number, lock: number) =>
    tr('ui.stockRebuild.111', { p1: direction(d), p2: fmt(n), p3: l, p4: h, p5: fmt(price), p6: fmt(lock) })
  const act = (a: Action) => {
    setNote('')
    setIntent(a)
  }
  const send = () => {
    if (!intent || api.busy) return
    void api.send(intent.type, intent.fields, () => {
      setIntent(null)
      setNote(intent.type === 'offer' ? tr('ui.stockRebuild.112') : tr('ui.stockRebuild.113'))
      p.onRefresh()
    })
  }
  return (
    <div className="pvs-scroll pvs-contracts">
      <section className="pvs-panel pvs-form">
        <div className="pvs-row">
          <h3>{tr('ui.stockRebuild.114')}</h3>
          <strong>{stockName(p.code, p.snap.quote.nameKey)}</strong>
        </div>
        <div className="pvs-call">{tr('ui.stockRebuild.115')}</div>
        <div className="pvs-row">
          <span>{tr('ui.stockRebuild.116')}</span>
          <strong className="ex-num">{mark ? fmt(mark) : '—'}</strong>
        </div>
        <div className="pvs-switch">
          {(['long', 'short'] as const).map((d) => (
            <button type="button" disabled={!!intent} key={d} aria-pressed={side === d} onClick={() => setSide(d)}>
              {direction(d)}
            </button>
          ))}
        </div>
        <label>
          {tr('ui.stockRebuild.117')}
          <input
            className="pvs-input"
            disabled={!!intent}
            inputMode="numeric"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </label>
        <label>
          {tr('ui.stockRebuild.118')}
          <select
            className="pvs-input"
            disabled={!!intent}
            value={lever}
            onChange={(e) => setLever(Number(e.target.value))}
          >
            {[2, 3, 5, 10].map((v) => (
              <option key={v} value={v}>
                {v}×
              </option>
            ))}
          </select>
        </label>
        <label>
          {tr('ui.stockRebuild.119')}
          <select
            className="pvs-input"
            disabled={!!intent}
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
          >
            {[1, 6, 24].map((v) => (
              <option key={v} value={v}>
                {tr('ui.stockRebuild.120', { p1: v })}
              </option>
            ))}
          </select>
        </label>
        <div className="pvs-row">
          <span>{tr('ui.stockRebuild.121')}</span>
          <b>{mark ? fmt(margin) : '—'}</b>
        </div>
        {!api.data ? (
          <span>{tr('ui.stockRebuild.122')}</span>
        ) : !mark ? (
          <span className="pvs-warn">{tr('ui.stockRebuild.123')}</span>
        ) : invalid ? (
          <span>{tr('ui.stockRebuild.124')}</span>
        ) : null}
        {insufficient ? (
          <button type="button" className="pvs-btn is-deposit" onClick={p.onDeposit}>
            {tr('ui.stockRebuild.125')}
          </button>
        ) : (
          <button
            type="button"
            className="pvs-btn is-primary"
            disabled={invalid || !!intent || api.busy}
            onClick={() =>
              act({
                type: 'offer',
                fields: { code: p.code, side, qty: units, leverage: lever, hours, price: mark },
                mark,
                desc: preview(side, units, lever, hours, mark, margin),
              })
            }
          >
            {tr('ui.stockRebuild.126')}
          </button>
        )}
        <span className="ex-dim">{tr('ui.stockRebuild.127')}</span>
      </section>
      <div className="pvs-journal">
        <section className="pvs-panel">
          <div className="pvs-row">
            <h3>{tr('ui.stockRebuild.128')}</h3>
            <button className="pvs-btn" type="button" onClick={api.refresh}>
              {tr('ui.stockRebuild.129')}
            </button>
          </div>
          {intent && (
            <div className="pvs-call" role="group" aria-label={tr('ui.stockRebuild.126')}>
              <p>{intent.desc}</p>
              {intent.mark !== undefined && intent.mark !== mark && <p>{tr('ui.stockRebuild.130')}</p>}
              <div className="pvs-actions">
                <button
                  type="button"
                  className="pvs-btn is-primary"
                  disabled={api.busy || (intent.mark !== undefined && intent.mark !== mark)}
                  onClick={send}
                >
                  {api.busy ? tr('ui.stockRebuild.078') : tr('ui.stockRebuild.131')}
                </button>
                <button type="button" className="pvs-btn" disabled={api.busy} onClick={() => setIntent(null)}>
                  {tr('ui.stockRebuild.132')}
                </button>
              </div>
            </div>
          )}
          {note && <span role="status">{note}</span>}
          {api.failure && (
            <div className="pvs-warn" role="alert">
              {api.failure}
            </div>
          )}
          {!api.data?.items.length && <div className="pvs-quiet">{tr('ui.stockRebuild.133')}</div>}
          {api.data?.items.map((r) => {
            const taking = r.role === 'market'
            const dir = taking ? other(r.side) : r.side
            return (
              <div key={r.id} className="pvs-pair">
                <div className="pvs-row">
                  <strong>
                    {r.code} · {taking ? tr('ui.stockRebuild.134') : tr('ui.stockRebuild.135')} · {direction(dir)}{' '}
                    {r.leverage}×
                  </strong>
                  <span>{statuses[r.status]}</span>
                </div>
                <div>
                  {tr('ui.stockRebuild.136', { p1: fmt(r.qty), p2: fmt(r.price), p3: r.hours, p4: fmt(r.margin) })}
                </div>
                {r.exit > 0 ? <b>{tr('ui.stockRebuild.137', { p1: fmt(r.exit), p2: fmt(r.pnl) })}</b> : null}
                <div className="pvs-row">
                  {(r.status === 'open' || r.status === 'active') && (
                    <span className="ex-dim">{tr('ui.stockRebuild.096', { p1: when(r.due) })}</span>
                  )}
                  {r.status === 'open' && (
                    <button
                      type="button"
                      className="pvs-btn"
                      disabled={api.busy || !!intent}
                      onClick={() =>
                        act({
                          type: taking ? 'take' : 'cancel',
                          fields: { id: r.id },
                          desc: taking
                            ? preview(dir, r.qty, r.leverage, r.hours, r.price, r.margin)
                            : tr('ui.stockRebuild.138', { p1: fmt(r.margin) }),
                        })
                      }
                    >
                      {taking ? tr('ui.stockRebuild.139', { p1: direction(dir) }) : tr('ui.stockRebuild.140')}
                    </button>
                  )}
                  {r.status === 'active' && (
                    <button
                      type="button"
                      className="pvs-btn"
                      disabled={api.busy || !!intent}
                      onClick={() =>
                        act({
                          type: 'close',
                          fields: { id: r.id, expectedClose: r.close },
                          desc:
                            r.close === 'peer'
                              ? tr('ui.stockRebuild.141')
                              : r.close === 'mine'
                                ? tr('ui.stockRebuild.142')
                                : tr('ui.stockRebuild.143'),
                        })
                      }
                    >
                      {r.close === 'peer'
                        ? tr('ui.stockRebuild.144')
                        : r.close === 'mine'
                          ? tr('ui.stockRebuild.145')
                          : tr('ui.stockRebuild.146')}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </section>
        <section className="pvs-panel">
          <h3>{tr('ui.stockRebuild.147')}</h3>
          <p>{tr('ui.stockRebuild.148')}</p>
          <p>{tr('ui.stockRebuild.149')}</p>
        </section>
      </div>
    </div>
  )
}
