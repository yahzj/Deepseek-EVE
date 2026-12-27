import { useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Bot, Crosshair, History, Hourglass, Shield } from 'lucide-react'
import type { ExchangeClient } from '../client'
import { DuelJourney } from '../components/ExchangeJourney'
import { amount, formatShareUnits, price as fmtPrice, SHARE_UNITS, shareUnits, shareUnitsText } from '../format'
import { stockName, T } from '../texts'
import { P } from '../trading/poolText'
import { reportDelta } from '../trading/poolModel'
import { budgetForShares, QuickBuyStock, SmallDuel } from './QuickBuyStock'
import { duelStart } from '../journey'
import { tr } from '../../../i18n/locale'
import { confirmedJoinCue } from './duelFeedback'
import { DuelBoard, layoutText } from './DuelBoard'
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
  restoredStake,
  natural,
  sharesOf,
  votesLeft,
} from './duelModel'
import { ReportDetail, ReportList, strategyReminder } from './DuelReports'
import { ProfileButton } from './DuelCommunity'
import { D } from './duelText'
import type { DuelEntry, DuelProps, DuelQueue, DuelReport, Layout } from './duelTypes'
import { useDuel } from './useDuel'
import './duel.css'
import './duelPanels.css'
import './duelReveal.css'
import './autoNext.css'

interface Draft {
  layout: Layout
  qty: string
}

const drafts = new WeakMap<ExchangeClient, Map<string, Draft>>()
const acknowledgedClients = new WeakSet<ExchangeClient>()
const JOIN_ACK_KEY = 'whale-idle:exchange-duel-join-ack'

function joinAcknowledged(client: ExchangeClient): boolean {
  if (acknowledgedClients.has(client)) return true
  try {
    return window.localStorage.getItem(JOIN_ACK_KEY) === '1'
  } catch {
    return false
  }
}

function acknowledgeJoin(client: ExchangeClient): void {
  acknowledgedClients.add(client)
  try {
    window.localStorage.setItem(JOIN_ACK_KEY, '1')
  } catch {
  }
}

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
  warning,
  next,
  archive,
  autoNext,
  autoNextChecked,
  onAutoNextChange,
}: {
  report: DuelReport
  fresh: boolean
  close: () => void
  reuse?: (layout: Layout) => void
  warning?: string
  next?: ReturnType<typeof chooseAction>
  archive: boolean
  autoNext?: () => void
  autoNextChecked?: boolean
  onAutoNextChange?: (checked: boolean) => void
}) {
  const [step, setStep] = useState(() =>
    fresh && !report.auto && !document.hidden && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ? 0
      : 4,
  )
  const [skipped, setSkipped] = useState(step === 4)
  const revealing = step < 4
  const canAutoNext = step === 4 && !!autoNext && !!onAutoNextChange
  const autoNextRef = useRef(autoNext)
  autoNextRef.current = autoNext
  const [autoSeconds, setAutoSeconds] = useState<number | null>(null)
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
  useEffect(() => {
    if (!canAutoNext || !autoNextChecked) {
      setAutoSeconds(null)
      return
    }
    const started = Date.now()
    setAutoSeconds(5)
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((5000 - (Date.now() - started)) / 1000))
      setAutoSeconds(left)
      if (left === 0) {
        window.clearInterval(timer)
        if (!document.hidden) autoNextRef.current?.()
      }
    }, 200)
    return () => window.clearInterval(timer)
  }, [autoNextChecked, canAutoNext])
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
            ) : autoNext ? (
              <button type="button" className="xd-button xd-primary" onClick={autoNext}>
                {D.autoNext}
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
      <ReportDetail report={report} step={step} animate={!skipped} onTry={reuse} />
      {!revealing && warning && <div role="status" className="xd-form-note">{warning}</div>}
      {canAutoNext && onAutoNextChange && (
        <label className="xd-auto-next">
          <input
            type="checkbox"
            checked={!!autoNextChecked}
            onChange={(event) => onAutoNextChange(event.currentTarget.checked)}
          />
          <span>{D.autoNextFive}</span>
          {autoNextChecked && autoSeconds !== null && <b>{D.autoNextLeft(autoSeconds)}</b>}
        </label>
      )}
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
  const [smallOpen, setSmallOpen] = useState(false)
  const [archive, setArchive] = useState(false)
  const [report, setReport] = useState<DuelReport>()
  const [autoNextEnabled, setAutoNextEnabled] = useState(false)
  const [cancelTicket, setCancelTicket] = useState('')
  const queue = data?.queue
  const bot = data?.bot?.enabled ? data.bot : null
  const selected = queue?.code ?? code
  const selection = selected === code ? props : { ...props, code: selected }
  const held = sharesOf(snap, selected)
  const entry = queue ?? draft.layout
  const qty = natural(draft.qty)
  const current = result ?? report
  const issue = stakeIssue(qty, held.available)
  const quickPool =
    !queue && !props.guest && selection.ipoPhase === 'listed' && selection.pool?.enabled ? selection.pool : undefined
  const supply = useRef<HTMLElement>(null)
  const availablePool = quickPool?.code === selected && !bot && !snap.stocks.find((s) => s.code === selected)?.halted
  const smallTier = availablePool && quickPool?.tierMatching
    ? quickPool.tiers?.find((tier) => tier.credits === 10)
    : undefined
  const canOpenSmall = !!smallTier
  const oneShare = useMemo(() => quickPool ? budgetForShares(quickPool) : NaN, [quickPool])
  const start = availablePool && quickPool && !(held.total > 0 && held.available === 0)
    ? duelStart(snap.account.cash, held.available, held.pending, oneShare, (smallTier?.units ?? 0) / SHARE_UNITS)
    : null
  const openSmall = () => setSmallOpen(true)
  const focusBuy = () => {
    const input = supply.current?.querySelector<HTMLInputElement>('.xd-quick-buy input')
    input?.focus({ preventScroll: true })
    input?.select()
    input?.closest('.xd-quick-buy')?.scrollIntoView({ block: 'nearest' })
  }
  const entryAction = (() => {
    if (!start) return null
    if (start.kind === 'quick') return {
      text: tr('ui.stockEntry.006'),
      hint: tr('ui.stockEntry.007', { p1: fmtPrice(start.cost) }),
      run: focusBuy,
    }
    if (start.kind === 'topUp') return {
      text: tr('ui.stockRebuild.077'),
      hint: tr('ui.stockEntry.008', { p1: fmtPrice(start.missing) }),
      run: () => props.onTopUp ? props.onTopUp(start.missing, openSmall) : props.onDeposit(),
    }
    return {
      text: D.smallEntry,
      hint: start.hasStake ? tr('ui.stockEntry.004') : tr('ui.stockEntry.009'),
      run: openSmall,
    }
  })()
  const prompt = entryAction ?? chooseAction(props)
  const canPlay = !prompt && !queue && !bot && ready
  const reports = data?.reports.filter((item) => item.code === selected) ?? []
  const warning = strategyReminder(data?.reports ?? [], code, draft.layout)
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
    const next = { ...draft.layout, code, qty }
    if (joinAcknowledged(client)) {
      setBoardAccepted(true)
      void submit({ path: '/duel/join', body: next })
      return
    }
    setConfirm(next)
  }
  const lock = () => {
    if (!confirm || !canPlay || issue || confirm.qty !== qty || confirm.code !== code) return
    acknowledgeJoin(client)
    setBoardAccepted(true)
    setConfirm(undefined)
    void submit({ path: '/duel/join', body: confirm })
  }
  const reuse = (layout: Layout) => {
    change({
      layout: { votes: [...layout.votes], insider: layout.insider },
    })
    setArchive(false)
    dismiss()
    setReport(undefined)
  }
  const reuseAndMatch = (layout: Layout) => {
    const nextLayout: Layout = { votes: [...layout.votes], insider: layout.insider }
    const stakeText = restoredStake(draft.qty, held.available)
    const nextQty = natural(stakeText)
    const nextIssue = stakeIssue(nextQty, held.available)
    change({ layout: nextLayout, qty: stakeText })
    setArchive(false)
    dismiss()
    setReport(undefined)
    if (!ready || !canPlay || nextIssue || nextQty <= 0 || !layoutValid(nextLayout)) return
    acknowledgeJoin(client)
    setBoardAccepted(true)
    void submit({ path: '/duel/join', body: { ...nextLayout, code, qty: nextQty } })
  }
  const autoNextAction =
    result && result.code === code && result.tierCredits !== 10 && Number.isInteger(entryQuantity(result)) && reportDelta(result) > 0 && !queue && !bot
      ? () => reuseAndMatch(result.mine)
      : undefined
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
          <ProfileButton {...selection} />
          <button type="button" className="xd-button xd-open-log" onClick={() => setArchive(true)}>
            <History size={15} aria-hidden />
            {D.report}
          </button>
          <button type="button" className="xd-button" onClick={onBot}>
            <Bot size={15} aria-hidden />
            {tr('ui.duelHall.032')}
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
          joinConfirmed={joinAcknowledged(client)}
          matchDisabled={!canPlay || !!issue || !layoutValid(entry)}
          entryAction={entryAction}
          needsDeposit={start?.kind === 'topUp'}
          busy={!ready}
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
          {canOpenSmall && (
            <button type="button" className="xd-button xd-small-entry" disabled={!ready} onClick={() => setSmallOpen(true)}>
              {D.smallEntry}
            </button>
          )}
          <span>{P.poolRule}</span>
        </div>
      )}
      <div className="xd-grid">
        <section ref={supply} className="xd-panel xd-supply" aria-label={D.stockGroup}>
          <StockAndStake
            props={selection}
            text={queue ? shareUnitsText(shareUnits(entryQuantity(queue))) : draft.qty}
            setText={(v) => change({ qty: v })}
            locked={!!queue}
            canEdit={!prompt && !bot && ready}
            extra={
              quickPool ? (
                <QuickBuyStock
                  client={client}
                  snap={snap}
                  code={selected}
                  pool={quickPool}
                  onPurchased={(qty) => change({ qty })}
                  onToast={selection.onToast}
                  onRefresh={selection.onRefresh}
                  refreshPool={selection.refreshPool}
                  onDeposit={selection.onDeposit}
                  onTopUp={selection.onTopUp}
                />
              ) : undefined
            }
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
                disabled={!prompt.run || (!!entryAction && !ready)}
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
          {!queue && !bot && warning ? (
            <div className="xd-form-note" role="status">{warning}</div>
          ) : (
            <div className="xd-footnote">{queue ? D.waitHint : D.tie}</div>
          )}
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
      {smallOpen && canOpenSmall && quickPool && !current && (
        <SmallDuel
          {...selection}
          pool={quickPool}
          layout={draft.layout}
          warning={warning}
          ready={ready}
          onClose={() => setSmallOpen(false)}
          onFunded={openSmall}
          onJoin={(body) => {
            setSmallOpen(false)
            void submit({ path: '/duel/join', body })
          }}
        />
      )}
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
            {warning && <div className="xd-form-note">{warning}</div>}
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
          {D.queueRefund(amount(entryQuantity(queue)))}
        </DuelModal>
      )}
      {current && (
        <ResultModal
          key={current.id}
          report={current}
          fresh={!!result}
          warning={result && !queue && !bot && current.code === code ? warning : undefined}
          close={closeReport}
          reuse={queue || bot || current.code !== code || !ready ? undefined : reuse}
          next={result && !queue && !bot && current.code === code
            ? result.tierCredits === 10 && canOpenSmall
              ? { text: D.smallEntry, hint: '', run: () => setSmallOpen(true) }
              : prompt
            : null}
          archive={archive}
          autoNext={autoNextAction}
          autoNextChecked={autoNextEnabled}
          onAutoNextChange={setAutoNextEnabled}
        />
      )}
    </div>
  )
}
