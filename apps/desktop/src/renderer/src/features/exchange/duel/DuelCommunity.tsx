import { useState } from 'react'
import { Bot, ChevronRight, History, RefreshCw, Swords, Trophy } from 'lucide-react'
import { tr } from '../../../i18n/locale'
import { amount, formatShareUnits, shortTime } from '../format'
import { stockName } from '../texts'
import { useMarketResource } from '../trading/market'
import { DuelBoard } from './DuelBoard'
import { DuelModal } from './DuelControls'
import { defaultLayout, layoutValid, sharesOf } from './duelModel'
import { ReportDetail, strategyReminder } from './DuelReports'
import { D } from './duelText'
import type { DuelProps, Layout } from './duelTypes'
import type { DuelSession } from './useDuel'
import './duelCommunity.css'

interface Challenge {
  code: string
  qty: number
  ticket: string
  readyAt: number
  mine: boolean
}

interface Hall {
  code: string
  now: number
  entries: Challenge[]
}

interface Holder {
  rank: number
  units: number
  mine: boolean
}

interface Profile {
  code: string
  record: {
    wins: number
    draws: number
    losses: number
    auto: number
    bestStreak: number
    netUnits: number
    firstAt: number
  }
  me: Holder
  holders: number
  leaders: Holder[]
}

export function shareholderTitle(rank: number) {
  if (rank === 1) return tr('ui.duelHall.001')
  if (rank > 1 && rank <= 10) return tr('ui.duelHall.002')
  return rank > 0 ? tr('ui.duelHall.003') : tr('ui.duelHall.004')
}

export function StakePreview({ qty }: { qty: number }) {
  if (!Number.isSafeInteger(qty) || qty < 1) return null
  return (
    <div className="xd-stake-return">
      <span>{tr('ui.duelHall.005', { p1: amount(qty) })}</span>
      <strong>{tr('ui.duelHall.006', { p1: amount(qty * 2), p2: amount(qty) })}</strong>
      <span>{tr('ui.duelHall.007', { p1: amount(qty) })}</span>
    </div>
  )
}

function ProfileBody({ profile }: { profile: Profile }) {
  const { me, record: r, leaders } = profile
  const total = r.wins + r.draws + r.losses
  return (
    <div className="xd-profile">
      <div className="xd-line">
        <h3>{stockName(profile.code)}</h3>
        <strong className="xd-warn">{shareholderTitle(me.rank)}</strong>
      </div>
      <div className="xd-stats">
        <div className="xd-line">
          <b>{tr('ui.duelHall.008')}</b>
          <span>{total ? tr('ui.duelHall.009', { p1: shortTime(r.firstAt) }) : D.reportEmpty}</span>
        </div>
        <div className="xd-profile-grid">
          <span>{tr('ui.duelHall.010')}<b>{amount(total)}</b></span>
          <span>{tr('ui.duelHall.011')}<b>{amount(r.bestStreak)}</b></span>
          <span>{D.recapNet}<b className={r.netUnits < 0 ? 'xd-danger' : r.netUnits > 0 ? 'xd-good' : ''}>
            {r.netUnits > 0 ? '+' : ''}{formatShareUnits(r.netUnits)}
          </b></span>
        </div>
        <div className="xd-line">
          <span>{D.record(r.wins, r.draws, r.losses)}</span>
          <span>{tr('ui.duelHall.012', { p1: amount(r.auto) })}</span>
        </div>
      </div>
      <h3>{tr('ui.duelHall.013', { p1: amount(profile.holders) })}</h3>
      <div className="xd-line">
        <span>{me.rank ? tr('ui.duelHall.014', { p1: me.rank }) : tr('ui.duelHall.004')}</span>
        <b>{D.shares(formatShareUnits(me.units))}</b>
      </div>
      <ol className="xd-leaders">
        {leaders.map((row, index) => (
          <li key={index} className={row.mine ? 'is-mine' : ''}>
            <b>#{row.rank}</b>
            <span>{row.mine ? D.mine : tr('ui.duelHall.015')} · {shareholderTitle(row.rank)}</span>
            <strong>{D.shares(formatShareUnits(row.units))}</strong>
          </li>
        ))}
      </ol>
      <p className="xd-small">{tr('ui.duelHall.016')}</p>
    </div>
  )
}

export function ProfileButton({ client, code, guest, ipoPhase }: DuelProps) {
  const [open, setOpen] = useState(false)
  const enabled = !guest && ipoPhase === 'listed' && !!code
  const profile = useMarketResource<Profile>(client, '/duel/profile?code=' + encodeURIComponent(code), enabled && open, 30000)
  if (!enabled) return null
  return (
    <>
      <button type="button" className="xd-button" onClick={() => { profile.refresh(); setOpen(true) }}>
        <Trophy size={15} aria-hidden />{tr('ui.duelHall.017')}
      </button>
      {open && (
        <DuelModal title={tr('ui.duelHall.017')} onClose={() => setOpen(false)}>
          {profile.failure ? (
            <button type="button" className="xd-button" onClick={profile.refresh}>{profile.failure} · {tr('ui.duelHall.019')}</button>
          ) : profile.data?.code === code ? <ProfileBody profile={profile.data} /> : <span role="status">{D.refreshing}</span>}
        </DuelModal>
      )}
    </>
  )
}

export function DuelHall({ props, session, onConfigure }: {
  props: DuelProps
  session: DuelSession
  onConfigure: () => void
}) {
  const { client, code, snap } = props
  const hall = useMarketResource<Hall>(client, '/duel/hall?code=' + encodeURIComponent(code), true, 5000)
  const [selected, select] = useState<Challenge>()
  const [layout, setLayout] = useState<Layout>(defaultLayout)
  const entries = hall.data?.code === code ? hall.data.entries : []
  const now = hall.data?.now ?? 0
  const available = Math.floor(sharesOf(snap, code).available)
  const busy = !session.ready || !!session.data?.queue || !!session.data?.bot?.enabled
  const current = entries.find((item) => item.ticket === selected?.ticket)
  const canAccept = !!current && !current.mine && !busy && !hall.failure && current.qty <= available &&
    current.readyAt <= now && current.code === code && layoutValid(layout)
  const accept = async () => {
    if (!canAccept || !current || !current.ticket) return
    await session.submit({ path: '/duel/join', body: { code, qty: current.qty, ticket: current.ticket, ...layout } })
    select(undefined)
    hall.refresh()
  }
  const view = session.result
  const warning = strategyReminder(session.data?.reports ?? [], code, layout)
  return (
    <section className="xd-hall">
      <div className="xd-line">
        <h3>{stockName(code)} · {tr('ui.duelHall.018')}</h3>
        <button type="button" className="xd-link" onClick={hall.refresh}><RefreshCw size={14} aria-hidden />{tr('ui.duelHall.019')}</button>
      </div>
      <p className="xd-small">{tr('ui.duelHall.020')}</p>
      <div className="xd-line">
        <span>{D.available} · {D.shares(amount(available))}</span>
        <button type="button" className="xd-button xd-primary" onClick={onConfigure}>
          <Bot size={16} aria-hidden />{session.data?.bot?.enabled ? D.openBot : tr('ui.duelHall.021')}
        </button>
      </div>
      {hall.failure ? <p role="alert">{hall.failure}</p> : !hall.data ? <p role="status">{D.refreshing}</p> :
        !entries.length ? <div className="xd-hall-empty"><Swords size={24} aria-hidden />{tr('ui.duelHall.022')}</div> :
        entries.map((entry) => {
          const waiting = entry.readyAt > now
          const short = entry.qty > available
          return (
            <div className="xd-hall-row" key={entry.ticket}>
              <div><b>{entry.mine ? tr('ui.duelHall.023') : tr('ui.duelHall.015')}</b>
                <small>{waiting ? tr('ui.duelHall.024', { p1: Math.ceil((entry.readyAt - now) / 1000) }) : D.botReady}</small>
              </div>
              <div><strong>{tr('ui.duelHall.005', { p1: amount(entry.qty) })}</strong>
                <small>{tr('ui.duelHall.025', { p1: amount(entry.qty) })}</small>
              </div>
              {entry.mine ? <button type="button" className="xd-button" onClick={onConfigure}>{D.openBot}</button> :
                <button type="button" className="xd-button" disabled={busy || waiting || short}
                  onClick={() => select(entry)}>
                  {short ? tr('ui.duelHall.026') : tr('ui.duelHall.027')}<ChevronRight size={14} aria-hidden />
                </button>}
            </div>
          )
        })}
      {session.data?.queue && <p className="xd-warn">{D.waitingManual}</p>}
      {session.data?.bot?.enabled && <p className="xd-warn">{D.botHint}</p>}
      {selected && !view && (
        <DuelModal wide title={tr('ui.duelHall.028')} onClose={() => select(undefined)}
          footer={<>
            <button type="button" className="xd-button" onClick={() => select(undefined)}>{D.cancel}</button>
            <button type="button" className="xd-button xd-primary" disabled={!canAccept}
              onClick={() => void accept()}>{session.busy ? D.sending : tr('ui.duelHall.029')}</button>
          </>}>
          <h3>{stockName(code)}</h3>
          <StakePreview qty={selected.qty} />
          <DuelBoard layout={layout} onChange={setLayout} locked={session.busy} compact />
          {warning && <div role="status" className="xd-form-note">{warning}</div>}
          {!current || hall.failure ? <p className="xd-warn">{tr('ui.duelHall.030')}</p> :
            <p>{tr('ui.duelHall.031')}</p>}
        </DuelModal>
      )}
      {view && (
        <DuelModal title={D.reportDetail} onClose={session.dismiss}
          footer={<button type="button" className="xd-button" onClick={session.dismiss}>
            <History size={15} aria-hidden />{D.back}
          </button>}>
          <ReportDetail report={view} onTry={(next) => {
            setLayout(next)
            session.dismiss()
            props.onToast(tr('ui.duelHall.039'))
          }} />
          {warning && <div role="status" className="xd-form-note">{warning}</div>}
        </DuelModal>
      )}
    </section>
  )
}
