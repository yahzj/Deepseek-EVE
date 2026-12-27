import { useEffect, useState } from 'react'
import { BookOpen, Bot, Crosshair, History, Hourglass, Shield } from 'lucide-react'
import type { ExchangeClient } from '../client'
import { DuelJourney } from '../components/ExchangeJourney'
import { amount, formatShareUnits, price as fmtPrice, shareUnits, shareUnitsText } from '../format'
import { stockName, T } from '../texts'
import { P } from '../trading/poolText'
import { confirmedJoinCue } from './duelFeedback'
import { DuelBoard, layoutText, seatName } from './DuelBoard'
import {
  chooseAction,
  DuelModal,
  DuelNotice,
  GuideContent,
  GuideSteps,
  stakeIssue,
  StockAndStake,
} from './DuelControls'
import {
  defaultLayout,
  different,
  elapsed,
  entryQuantity,
  layoutValid,
  moveInsider,
  restoredStake,
  shareQuantity,
  sharesOf,
  votesLeft,
} from './duelModel'
import { ReportDetail, ReportList } from './DuelReports'
import { D } from './duelText'
import type { DuelEntry, DuelProps, DuelQueue, DuelReport, Layout } from './duelTypes'
import { useDuel } from './useDuel'
import './duel.css'
import './duelPanels.css'
import './duelReveal.css'

interface Draft {
  layout: Layout
  qty: string
}

const drafts = new WeakMap<ExchangeClient, Map<string, Draft>>()

function getDraft({ client, code, snap }: DuelProps): Draft {
  const saved = drafts.get(client)?.get(code)
  return {
    layout: saved?.layout ?? defaultLayout,
    qty: restoredStake(saved?.qty ?? '1', sharesOf(snap, code).available),
  }
}

function MatchTimer({ queue, serverNow, receivedAt }: { queue: DuelQueue; serverNow: number; receivedAt: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const ts = serverNow + Math.max(0, now - receivedAt)
  const left = Math.max(0, Math.ceil((queue.aiAt - ts) / 1000))
  return (
    <div className="xd-match">
      <div className="xd-line">
        <strong>
          <Hourglass size={15} aria-hidden />
          {D.matching}
        </strong>
        <span className="ex-num">{D.queueElapsed(elapsed(ts - queue.queuedAt))}</span>
      </div>
      <span>{left ? D.aiIn(left) : D.matchAI}</span>
    </div>
  )
}

function ResultModal({
  report,
  fresh,
  close,
  reuse,
  next,
  archive,
}: {
  report: DuelReport
  fresh: boolean
  close: () => void
  reuse?: (layout: Layout) => void
  next?: ReturnType<typeof chooseAction>
  archive: boolean
}) {
  const [step, setStep] = useState(() =>
    fresh && !report.auto && !document.hidden && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ? 0
      : 4,
  )
  const [skipped, setSkipped] = useState(step === 4)
  const revealing = step < 4
  const alternate = reuse && !next ? moveInsider(report) : undefined
  const finish = () => {
    setSkipped(true)
    setStep(4)
  }
  useEffect(() => {
    if (step === 4) return
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const timer = window.setTimeout(() => setStep(step + 1), step === 0 ? 220 : 340)
    const check = () => {
      if (media?.matches || document.hidden) finish()
    }
    media?.addEventListener('change', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearTimeout(timer)
      media?.removeEventListener('change', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [step])
  return (
    <DuelModal
      title={revealing ? D.reveal : D.reportDetail}
      onClose={close}
      footer={
        revealing ? (
          <button type="button" className="xd-button" onClick={finish}>
            {T.tutSkip}
          </button>
        ) : (
          <>
            <button type="button" className="xd-button" onClick={close}>
              {archive ? D.back : D.close}
            </button>
            {reuse && alternate && (
              <button
                type="button"
                className="xd-button"
                onClick={() => reuse({ ...report.mine, insider: alternate.seat })}
              >
                {D.tryInsider(seatName(alternate.seat))}
              </button>
            )}
            {next?.run ? (
              <button
                type="button"
                className="xd-button xd-primary"
                onClick={() => {
                  close()
                  next.run?.()
                }}
              >
                {next.text}
              </button>
            ) : reuse ? (
              <button type="button" className="xd-button xd-primary" onClick={() => reuse(report.mine)}>
                {D.preset}
              </button>
            ) : null}
          </>
        )
      }
    >
      <ReportDetail report={report} step={step} animate={!skipped} />
    </DuelModal>
  )
}

export function DuelArena(props: DuelProps) {
  return <ArenaStage {...props} key={props.code} />
}

function ArenaStage(props: DuelProps) {
  const { code, client, snap, onBot } = props
  const session = useDuel(props)
  const { data, result, dismiss, ready, busy, submit } = session
  const [draft, setDraft] = useState(() => getDraft(props))
  const [boardAccepted, setBoardAccepted] = useState(
    () => layoutValid(draft.layout) && different(draft.layout, defaultLayout),
  )
  const [guide, setGuide] = useState<number | null>(null)
  const [confirm, setConfirm] = useState<DuelEntry>()
  const [archive, setArchive] = useState(false)
  const [report, setReport] = useState<DuelReport>()
  const [cancelTicket, setCancelTicket] = useState('')
  const queue = data?.queue
  const bot = data?.bot?.enabled ? data.bot : null
  const selected = queue?.code ?? code
  const selection = selected === code ? props : { ...props, code: selected }
  const held = sharesOf(snap, selected)
  const entry = queue ?? draft.layout
  const qty = shareQuantity(draft.qty)
  const prompt = chooseAction(props)
  const canPlay = !prompt && !queue && !bot && ready
  const current = result ?? report
  const issue = stakeIssue(qty, held.available)
  const reports = data?.reports.filter((item) => item.code === selected) ?? []
  const closeGuide = () => setGuide(null)
  const change = (updates: Partial<Draft>) => {
    const next = { ...draft, ...updates }
    if (
      updates.layout &&
      layoutValid(updates.layout) &&
      different(updates.layout, defaultLayout)
    ) {
      setBoardAccepted(true)
    }
    let map = drafts.get(client)
    if (!map) {
      map = new Map()
      drafts.set(client, map)
    }
    map.set(code, next)
    setDraft(next)
  }
  const closeReport = () => {
    if (result && result.code === code && issue) change({ qty: restoredStake('1', held.available) })
    dismiss()
    setReport(undefined)
  }
  const enter = () => {
    if (!canPlay || !layoutValid(draft.layout) || issue) return
    setConfirm({ ...draft.layout, code, qty })
  }
  const lock = () => {
    if (!confirm || !canPlay || issue || confirm.qty !== qty || confirm.code !== code) return
    setConfirm(undefined)
    void submit({ path: '/duel/join', body: confirm })
  }
  const reuse = (layout: Layout) => {
    change({
      layout: { votes: [...layout.votes], insider: layout.insider },
      qty: restoredStake(draft.qty, held.available),
    })
    setArchive(false)
    dismiss()
    setReport(undefined)
  }
  return (
    <div className="xd xd-arena">
      <div className="xd-line xd-nav">
        <div className="xd-tools">
          <div className="xd-label">
            <Shield size={17} aria-hidden />
            {D.title}
          </div>
          <span className="xd-nav-note">{queue ? D.queuedBadge : bot ? D.botActive : D.turn}</span>
        </div>
        <div className="xd-tools">
          <button type="button" className="xd-button xd-open-log" onClick={() => setArchive(true)}>
            <History size={15} aria-hidden />
            {D.report}
          </button>
          <button type="button" className="xd-button" onClick={onBot}>
            <Bot size={15} aria-hidden />
            {D.bot}
          </button>
          <button type="button" className="xd-button" onClick={() => setGuide(0)}>
            <BookOpen size={15} aria-hidden />
            {D.guide}
          </button>
        </div>
      </div>
      <DuelNotice session={session} />
      {data && !props.guest && !bot && data.reports.length === 0 && (
        <DuelJourney
          props={selection}
          reviewed={layoutValid(entry) && (boardAccepted || (!!queue && queue.code === selected))}
          reviewable={layoutValid(entry)}
          queued={!!queue}
          matchDisabled={!canPlay || !!issue || !layoutValid(entry)}
          onReview={() => setBoardAccepted(true)}
          onMatch={enter}
        />
      )}
      {props.pool?.enabled && (
        <div className="xd-pool-strip">
          <span>
            {P.poolPrice} <b className="ex-num">{fmtPrice(props.pool.price ?? 0)}</b>
          </span>
          <span>
            {P.poolReserve} <b className="ex-num">{formatShareUnits(props.pool.shareReserveUnits ?? 0)}</b>
          </span>
          <span>{P.poolRule}</span>
        </div>
      )}
      <div className="xd-grid">
        <section className="xd-panel xd-supply" aria-label={D.stockGroup}>
          <StockAndStake
            props={selection}
            text={queue ? shareUnitsText(shareUnits(entryQuantity(queue))) : draft.qty}
            setText={(v) => change({ qty: v })}
            locked={!!queue}
            canEdit={!prompt && !bot && ready}
          />
          <div className="xd-prep">
            {queue && data && <MatchTimer queue={queue} serverNow={data.now} receivedAt={session.receivedAt} />}
            {bot && !queue && <p className="xd-warn">{D.botHint}</p>}
            {!bot && !queue && prompt?.hint && <p>{prompt.hint}</p>}
            {!bot && !queue && !prompt && !issue && <p className="xd-subnote">{D.matchRule}</p>}
            {queue ? (
              <button
                type="button"
                className="xd-button xd-block"
                disabled={!ready}
                onClick={() => setCancelTicket(queue.ticket)}
              >
                {busy ? D.cancelPending : D.cancelQueue}
              </button>
            ) : bot ? (
              <button type="button" className="xd-button xd-block" onClick={onBot}>
                {D.openBot}
              </button>
            ) : prompt ? (
              <button
                type="button"
                className="xd-button xd-primary xd-block"
                disabled={!prompt.run}
                onClick={prompt.run}
              >
                {prompt.text}
              </button>
            ) : (
              <button
                type="button"
                className="xd-button xd-primary xd-block"
                onClick={enter}
                disabled={!canPlay || !!issue || !layoutValid(entry)}
              >
                <Crosshair size={16} aria-hidden />
                {busy
                  ? D.sending
                  : !data && !session.problem
                    ? D.refreshing
                    : votesLeft(entry)
                      ? D.needVotes(votesLeft(entry))
                      : D.match}
              </button>
            )}
          </div>
        </section>
        <section className="xd-panel xd-stage">
          <DuelBoard layout={entry} locked={!!queue} onChange={(v) => change({ layout: v })} />
          <div className="xd-footnote">{queue ? D.waitHint : D.tie}</div>
        </section>
        <aside className="xd-panel xd-history">
          <div className="xd-line">
            <div className="xd-label">
              <History size={16} aria-hidden />
              {D.reportRecent}
            </div>
            <button type="button" className="xd-link" onClick={() => setArchive(true)}>
              {D.archive}
            </button>
          </div>
          <ReportList code={selected} reports={reports} short open={setReport} />
          {reports[0] && (
            <button type="button" className="xd-button xd-block" onClick={() => setReport(reports[0])}>
              {D.reportOpen}
            </button>
          )}
        </aside>
      </div>
      {guide !== null && (
        <DuelModal
          title={D.guide}
          onClose={closeGuide}
          footer={<GuideSteps step={guide} select={setGuide} close={closeGuide} />}
        >
          <GuideContent step={guide} />
        </DuelModal>
      )}
      {archive && !current && (
        <DuelModal title={D.archive} onClose={() => setArchive(false)}>
          <ReportList code={selected} reports={reports} open={setReport} />
        </DuelModal>
      )}
      {!!confirm && !current && (
        <DuelModal
          title={D.confirmMatch}
          onClose={() => setConfirm(undefined)}
          footer={
            <>
              <button type="button" className="xd-button" onClick={() => setConfirm(undefined)}>
                {D.cancel}
              </button>
              <button
                type="button"
                className="xd-button xd-primary"
                disabled={!canPlay || !!issue}
                data-sfx={confirmedJoinCue(confirm.qty, held.available)}
                data-sfx-on="success"
                onClick={lock}
              >
                {D.join}
              </button>
            </>
          }
        >
          <div className="xd-guide">
            <h3>{D.confirmStake(stockName(code), amount(confirm.qty))}</h3>
            <strong className="xd-warn">{layoutText(confirm)}</strong>
            <p>
              {issue ||
                D.confirmRisk(
                  amount(held.total),
                  amount(held.total + confirm.qty),
                  amount(held.total - confirm.qty),
                )}
            </p>
            {confirm.qty === held.total && <b className="xd-danger">{D.allIn(stockName(code))}</b>}
            <p>{D.confirmLock}</p>
            <p>{D.matchRule}</p>
            {!ready && <p role="alert">{session.problem || D.refreshing}</p>}
          </div>
        </DuelModal>
      )}
      {!!cancelTicket && cancelTicket === queue?.ticket && !current && (
        <DuelModal
          title={D.queueCancel}
          onClose={() => setCancelTicket('')}
          footer={
            <>
              <button type="button" className="xd-button" onClick={() => setCancelTicket('')}>
                {D.back}
              </button>
              <button
                type="button"
                className="xd-button xd-primary"
                disabled={!ready}
                onClick={() => {
                  setCancelTicket('')
                  void submit({ path: '/duel/cancel', body: { ticket: cancelTicket } })
                }}
              >
                {D.cancelQueue}
              </button>
            </>
          }
        >
          {D.queueRefund(amount(queue.qty))}
        </DuelModal>
      )}
      {current && (
        <ResultModal
          key={current.id}
          report={current}
          fresh={!!result}
          close={closeReport}
          reuse={queue || bot || current.code !== code ? undefined : reuse}
          next={result && !queue && !bot && current.code === code ? prompt : null}
          archive={archive}
        />
      )}
    </div>
  )
}
