import { useEffect, useState } from 'react'
import { Bot, CircleHelp, History, ShieldCheck } from 'lucide-react'
import { amount, shortTime } from '../format'
import { stockName } from '../texts'
import { DuelBoard, layoutText } from './DuelBoard'
import { chooseAction, DuelModal, DuelNotice, stakeIssue, StockAndStake } from './DuelControls'
import {
  botView,
  defaultLayout,
  different,
  elapsed,
  layoutValid,
  limitNames,
  natural,
  shareQuantity,
  sharesOf,
  spareLayout,
  stopError,
} from './duelModel'
import { ReportDetail, ReportList } from './DuelReports'
import { D } from './duelText'
import type { BotConfig, DuelBot, DuelProps, DuelReport, Layout, StopLimits } from './duelTypes'
import { useDuel, type DuelSession } from './useDuel'
import './duel.css'
import './duelPanels.css'

type Limit = keyof StopLimits
type Fields = Record<Limit, string>

function captions(): Record<Limit, [string, string]> {
  return {
    lossLimit: [D.total, D.totalTip],
    netLimit: [D.balance, D.balanceTip],
    drawdownLimit: [D.dd, D.ddTip],
    streakLimit: [D.streak, D.streakTip],
    roundLimit: [D.rounds, D.roundsTip],
  }
}

function defaults(bot?: DuelBot | null): Fields {
  return {
    lossLimit: String(bot?.lossLimit ?? 1),
    netLimit: String(bot?.netLimit ?? 0),
    drawdownLimit: String(bot?.drawdownLimit ?? 0),
    streakLimit: String(bot?.streakLimit ?? 0),
    roundLimit: String(bot?.roundLimit ?? 5),
  }
}

function unit(key: Limit, n: number) {
  return key === 'streakLimit' || key === 'roundLimit' ? D.streakCount(amount(n)) : D.shares(amount(n))
}

function parseLimit(key: Limit, value: string): number {
  return key === 'streakLimit' || key === 'roundLimit' ? natural(value) : shareQuantity(value)
}

function progress(bot: DuelBot): StopLimits {
  return {
    lossLimit: bot.lost,
    netLimit: Math.max(0, -bot.net),
    drawdownLimit: bot.drawdown,
    streakLimit: bot.streak,
    roundLimit: bot.rounds,
  }
}

function LiveLimits({ config, runner }: { config: StopLimits; runner?: DuelBot }) {
  const labels = captions()
  const totals = runner && progress(runner)
  return (
    <div className="xd-limits">
      {limitNames
        .filter((key) => config[key] > 0)
        .map((key) => (
          <div className="xd-line" key={key}>
            <span title={labels[key][1]}>{labels[key][0]}</span>
            <strong className="ex-num">
              {totals ? D.lossValue(amount(totals[key]), unit(key, config[key])) : unit(key, config[key])}
            </strong>
          </div>
        ))}
    </div>
  )
}

function LimitEditor({ fields, change }: { fields: Fields; change: (next: Fields) => void }) {
  const names = captions()
  return (
    <div className="xd-limit-editor">
      {limitNames.map((key) => (
        <label key={key} className="xd-limit">
          <span className="xd-name">{names[key][0]}</span>
          <span className="xd-input">
            <input
              value={fields[key]}
              inputMode={key === 'streakLimit' || key === 'roundLimit' ? 'numeric' : 'decimal'}
              autoComplete="off"
              maxLength={key === 'streakLimit' || key === 'roundLimit' ? 8 : 18}
              aria-label={names[key][0]}
              aria-invalid={!Number.isFinite(parseLimit(key, fields[key]))}
              onChange={(e) => {
                const next = e.target.value.replace(/[^0-9.]/g, '')
                if (key === 'streakLimit' || key === 'roundLimit') {
                  change({ ...fields, [key]: next.replace(/\./g, '') })
                } else if (/^\d{0,8}(?:\.\d{0,6})?$/.test(next)) {
                  change({ ...fields, [key]: next })
                }
              }}
            />
            <span>{key === 'streakLimit' || key === 'roundLimit' ? D.roundUnit : D.shareUnit}</span>
          </span>
          <span className="xd-small">{names[key][1]}</span>
        </label>
      ))}
    </div>
  )
}

function Program({ config }: { config: BotConfig }) {
  return (
    <div className="xd-program">
      <h3>{D.confirmStake(stockName(config.code), amount(config.qty))}</h3>
      <strong>{D.mainLayout}</strong>
      <span>{layoutText(config)}</span>
      {config.alternate && (
        <>
          <strong>{config.alternateMode === 'even' ? D.alternateEven : D.alternateLose}</strong>
          <span>{layoutText(config.alternate)}</span>
        </>
      )}
    </div>
  )
}

function BotEditor({
  props,
  session,
  previous,
}: {
  props: DuelProps
  session: DuelSession
  previous?: DuelBot | null
}) {
  const prior = previous?.code === props.code ? previous : null
  const [layout, setLayout] = useState<Layout>(
    prior ? { votes: prior.votes, insider: prior.insider } : defaultLayout,
  )
  const [spare, setSpare] = useState<Layout>(prior?.alternate ?? spareLayout)
  const [useSpare, setUseSpare] = useState(!!prior?.alternate)
  const [mode, setMode] = useState<'loss' | 'even'>(prior?.alternateMode === 'even' ? 'even' : 'loss')
  const [qtyInput, setQtyInput] = useState(String(prior?.qty ?? 1))
  const [fields, setFields] = useState<Fields>(() => defaults(prior))
  const [confirm, setConfirm] = useState(false)
  const { code, snap } = props
  const action = chooseAction(props)
  const qty = shareQuantity(qtyInput)
  const held = sharesOf(snap, code)
  const config: BotConfig = {
    code,
    qty,
    ...layout,
    ...(useSpare ? { alternate: spare, alternateMode: mode } : {}),
    lossLimit: parseLimit('lossLimit', fields.lossLimit),
    netLimit: parseLimit('netLimit', fields.netLimit),
    drawdownLimit: parseLimit('drawdownLimit', fields.drawdownLimit),
    streakLimit: natural(fields.streakLimit),
    roundLimit: natural(fields.roundLimit),
  }
  const check = stopError(config)
  const only = action?.hint ?? (session.data?.queue ? D.waitingManual : '')
  const issue =
    only ||
    stakeIssue(qty, held.available) ||
    (!layoutValid(layout) || (useSpare && !layoutValid(spare)) ? D.completeLayout : '') ||
    (useSpare && !different(layout, spare) ? D.altError : '') ||
    (check === 'invalid' ? D.limitWarn : check === 'none' ? D.limitsError : check === 'small' ? D.limitLow : '')
  const canStart = !action && session.ready && !session.data?.queue && !issue
  const start = () => {
    if (!canStart) return
    setConfirm(false)
    void session.submit({ path: '/duel/bot', body: { action: 'start', ...config } })
  }
  return (
    <div className="xd-bot-grid">
      <section className="xd-panel">
        <h3>{D.stockGroup}</h3>
        <StockAndStake
          props={props}
          text={qtyInput}
          setText={setQtyInput}
          canEdit={!action && !session.data?.queue}
        />
        {action?.hint && <p>{action.hint}</p>}
        {action && (
          <button
            type="button"
            className="xd-button xd-primary xd-block"
            disabled={!action.run}
            onClick={action.run}
          >
            {action.text}
          </button>
        )}
        <p className="xd-small">{D.botHold}</p>
      </section>
      <section className="xd-panel">
        <h3>{D.mainLayout}</h3>
        <DuelBoard compact layout={layout} onChange={setLayout} />
        <label className="xd-check">
          <input type="checkbox" checked={useSpare} onChange={(e) => setUseSpare(e.target.checked)} />
          {D.applyBot}
        </label>
        {useSpare && (
          <>
            <label className="xd-control">
              <span>{D.switchRule}</span>
              <select value={mode} onChange={(e) => setMode(e.target.value === 'even' ? 'even' : 'loss')}>
                <option value="loss">{D.alternateLose}</option>
                <option value="even">{D.alternateEven}</option>
              </select>
            </label>
            <p className="xd-small">{mode === 'even' ? D.altEvenNote : D.altHint}</p>
            <h3>{D.altBoard}</h3>
            <DuelBoard compact layout={spare} onChange={setSpare} />
          </>
        )}
      </section>
      <section className="xd-panel">
        <div className="xd-label">
          <ShieldCheck size={17} aria-hidden />
          {D.limits}
        </div>
        <p>{D.stopHint}</p>
        <LimitEditor fields={fields} change={setFields} />
        {issue && !action && (
          <span className="xd-warn" role="status">
            {issue}
          </span>
        )}
        <button
          type="button"
          className="xd-button xd-primary xd-block"
          disabled={!canStart}
          onClick={() => setConfirm(true)}
        >
          {session.busy ? D.sending : D.start}
        </button>
      </section>
      {confirm && (
        <DuelModal
          title={D.botConfirm}
          onClose={() => setConfirm(false)}
          footer={
            <>
              <button type="button" className="xd-button" onClick={() => setConfirm(false)}>
                {D.cancel}
              </button>
              <button type="button" className="xd-button xd-primary" disabled={!canStart} onClick={start}>
                {D.botCTA}
              </button>
            </>
          }
        >
          <Program config={config} />
          <LiveLimits config={config} />
          <p>{D.botRivals}</p>
          <strong className="xd-warn">{D.botRisk(amount(qty))}</strong>
          {(!canStart || issue) && <p role="alert">{issue || session.problem || D.refreshing}</p>}
        </DuelModal>
      )}
    </div>
  )
}

function RunSummary({ bot, session }: { bot: DuelBot; session: DuelSession }) {
  const [now, setNow] = useState(Date.now)
  const [stop, setStop] = useState(false)
  useEffect(() => {
    if (!bot.enabled) return
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [bot.enabled])
  const remaining = bot.nextAt - (session.data?.now ?? now) - Math.max(0, now - session.receivedAt)
  return (
    <div className="xd-bot-run">
      <section className="xd-panel">
        <div className="xd-line">
          <h3>{bot.enabled ? D.botStats : D.lastRun}</h3>
          <span className={bot.enabled ? 'xd-good' : 'xd-warn'}>{bot.enabled ? D.botActive : D.botStopped}</span>
        </div>
        <p>{D.runSince(shortTime(bot.startedAt))}</p>
        <div className="xd-line">
          <strong className={bot.net < 0 ? 'xd-danger' : 'xd-good'}>
            {bot.net > 0 ? D.botWon(amount(bot.net)) : bot.net < 0 ? D.botLost(amount(-bot.net)) : D.noChanges}
          </strong>
          <span>{D.record(bot.wins, bot.draws, bot.losses)}</span>
        </div>
        <div className="xd-line">
          <span>{D.fromPeak}</span>
          <strong>{D.shares(amount(bot.peak))}</strong>
        </div>
        {bot.reason && <span className="xd-warn">{bot.reason}</span>}
        {bot.enabled && (
          <>
            <p>{remaining > 0 ? D.next(elapsed(remaining)) : D.botReady}</p>
            <button
              type="button"
              className="xd-button xd-stop"
              disabled={!session.ready}
              onClick={() => setStop(true)}
            >
              {session.busy ? D.stopping : D.stop}
            </button>
          </>
        )}
      </section>
      <section className="xd-panel">
        <Program config={bot} />
      </section>
      <section className="xd-panel">
        <h3>{D.limits}</h3>
        <LiveLimits config={bot} runner={bot} />
        <span className="xd-small">{D.runRules}</span>
      </section>
      {stop && bot.enabled && (
        <DuelModal
          title={D.stop}
          onClose={() => setStop(false)}
          footer={
            <>
              <button type="button" className="xd-button" onClick={() => setStop(false)}>
                {D.cancel}
              </button>
              <button
                type="button"
                className="xd-button xd-stop"
                disabled={!session.ready}
                onClick={() => {
                  setStop(false)
                  void session.submit({ path: '/duel/bot', body: { action: 'stop' } })
                }}
              >
                {D.stopCTA}
              </button>
            </>
          }
        >
          {D.stopNote}
        </DuelModal>
      )}
    </div>
  )
}

export function DuelBotPanel(props: DuelProps) {
  const session = useDuel(props)
  const [info, setInfo] = useState(false)
  const [history, setHistory] = useState(false)
  const [report, setReport] = useState<DuelReport>()
  const bot = botView(session.data?.bot)
  const reports = (session.data?.reports ?? []).filter((r) => r.auto)
  return (
    <div className="xd xd-bot">
      <div className="xd-line xd-nav">
        <div className="xd-label">
          <Bot size={18} aria-hidden />
          {D.bot}
        </div>
        <div className="xd-tools">
          <button type="button" className="xd-button" onClick={() => setHistory(true)}>
            <History size={15} aria-hidden />
            {D.botReports}
          </button>
          <button type="button" className="xd-button" onClick={() => setInfo(true)}>
            <CircleHelp size={15} aria-hidden />
            {D.botTips}
          </button>
        </div>
      </div>
      <DuelNotice session={session} />
      <div className="xd-bot-scroll">
        <p>
          {D.botIntro} {D.botRivals}
        </p>
        {bot && <RunSummary session={session} bot={bot} />}
        {props.guest ? (
          <div className="xd-empty">
            <p>{D.noAccess}</p>
            <button type="button" className="xd-button xd-primary" onClick={props.onRequireLogin}>
              {D.login}
            </button>
          </div>
        ) : !session.data ? (
          <div role="status">{session.problem || D.refreshing}</div>
        ) : (
          !bot?.enabled && (
            <BotEditor
              key={props.code + '-' + (bot?.startedAt ?? 0)}
              props={props}
              session={session}
              previous={bot}
            />
          )
        )}
      </div>
      {info && (
        <DuelModal title={D.botTips} onClose={() => setInfo(false)}>
          <div className="xd-guide">
            <p>{D.botIntro}</p>
            <p>{D.botRivals}</p>
            <p>{D.runRules}</p>
            <strong>{D.limits}</strong>
            <p>{D.stopHint}</p>
            <p>{D.limitExample}</p>
          </div>
        </DuelModal>
      )}
      {history && !report && (
        <DuelModal title={D.botReports} onClose={() => setHistory(false)}>
          <ReportList code={bot?.code ?? props.code} reports={reports} open={setReport} bot />
        </DuelModal>
      )}
      {report && (
        <DuelModal
          title={D.reportDetail}
          onClose={() => setReport(undefined)}
          footer={
            <button type="button" className="xd-button" onClick={() => setReport(undefined)}>
              {D.back}
            </button>
          }
        >
          <ReportDetail report={report} />
        </DuelModal>
      )}
    </div>
  )
}
