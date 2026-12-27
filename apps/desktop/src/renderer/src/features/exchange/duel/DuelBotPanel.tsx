import { useEffect, useState } from 'react'
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Flame,
  History,
  LineChart,
  ListChecks,
  Minus,
  Plus,
  Scale,
  ShieldCheck,
  TrendingDown,
} from 'lucide-react'
import { amount, shortTime } from '../format'
import { tr } from '../../../i18n/locale'
import { DuelHall, ProfileButton, StakePreview } from './DuelCommunity'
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
  maxShares,
  natural,
  shareQuantity,
  sharesOf,
  spareLayout,
  stopError,
  votesLeft,
} from './duelModel'
import { ReportDetail, ReportList } from './DuelReports'
import { D } from './duelText'
import type { BotConfig, DuelBot, DuelProps, DuelReport, Layout, StopLimits } from './duelTypes'
import { useDuel, type DuelSession } from './useDuel'
import './duel.css'
import './duelPanels.css'

type Limit = keyof StopLimits
type Fields = Record<Limit, string>
type Step = 0 | 1 | 2 | 3

const limitIcons: Record<Limit, typeof TrendingDown> = {
  lossLimit: TrendingDown,
  netLimit: Scale,
  drawdownLimit: LineChart,
  streakLimit: Flame,
  roundLimit: ListChecks,
}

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

export function presetFields(qty: number, preset: 0 | 1 | 2): Fields {
  const base = Number.isFinite(qty) && qty > 0 ? qty : 1
  const loss = (rounds: number) => String(Math.round(Math.min(base * rounds, maxShares) * 1e6) / 1e6)
  if (preset === 0) {
    return { lossLimit: loss(4), netLimit: '0', drawdownLimit: '0', streakLimit: '2', roundLimit: '5' }
  }
  if (preset === 1) {
    return { lossLimit: loss(10), netLimit: '0', drawdownLimit: '0', streakLimit: '3', roundLimit: '10' }
  }
  return { lossLimit: loss(20), netLimit: '0', drawdownLimit: '0', streakLimit: '5', roundLimit: '20' }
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
        .map((key) => {
          const max = config[key]
          const current = totals?.[key] ?? 0
          const pct = max > 0 ? Math.min(100, Math.max(0, (current / max) * 100)) : 0
          return (
            <div className="xd-meter-row" key={key}>
              <div className="xd-line">
                <span title={labels[key][1]}>{labels[key][0]}</span>
                <strong className="ex-num">
                  {totals ? D.lossValue(amount(current), amount(max)) : unit(key, max)}
                </strong>
              </div>
              {totals && (
                <>
                  <div
                    className="xd-meter"
                    role="progressbar"
                    aria-label={labels[key][0]}
                    aria-valuemin={0}
                    aria-valuemax={max}
                    aria-valuenow={current}
                  >
                    <i style={{ width: pct + '%' }} />
                  </div>
                  <span className="xd-small">
                    {current >= max ? D.limitReached : D.limitLeft(unit(key, max - current))}
                  </span>
                </>
              )}
            </div>
          )
        })}
    </div>
  )
}

function LimitCards({ fields, change }: { fields: Fields; change: (next: Fields) => void }) {
  const names = captions()
  return (
    <div className="xd-limit-cards">
      {limitNames.map((key) => {
        const Icon = limitIcons[key]
        const round = key === 'streakLimit' || key === 'roundLimit'
        const value = parseLimit(key, fields[key])
        const adjust = (dir: -1 | 1) => {
          const base = Number.isFinite(value) ? value : 0
          const next = Math.max(0, round ? Math.round(base) + dir : Math.round((base + dir) * 1e6) / 1e6)
          change({ ...fields, [key]: String(next) })
        }
        return (
          <div className={'xd-limit-card' + (Number.isFinite(value) && value > 0 ? ' is-on' : '')} key={key}>
            <div className="xd-limit-top">
              <span className="xd-limit-icon" aria-hidden>
                <Icon size={16} />
              </span>
              <div>
                <strong>{names[key][0]}</strong>
                <p>{names[key][1]}</p>
              </div>
            </div>
            <div className="xd-limit-stepper">
              <button
                type="button"
                aria-label={D.remove(names[key][0])}
                disabled={!Number.isFinite(value) || value <= 0}
                onClick={() => adjust(-1)}
              >
                <Minus size={16} aria-hidden />
              </button>
              <input
                value={fields[key]}
                inputMode={round ? 'numeric' : 'decimal'}
                autoComplete="off"
                maxLength={round ? 8 : 18}
                aria-label={names[key][0]}
                aria-invalid={!Number.isFinite(value)}
                onChange={(e) => {
                  const next = e.target.value.replace(/[^0-9.]/g, '')
                  if (round) {
                    change({ ...fields, [key]: next.replace(/\./g, '') })
                  } else if (/^\d{0,8}(?:\.\d{0,6})?$/.test(next)) {
                    change({ ...fields, [key]: next })
                  }
                }}
              />
              <span>{round ? D.roundUnit : D.shareUnit}</span>
              <button type="button" aria-label={D.add(names[key][0])} onClick={() => adjust(1)}>
                <Plus size={16} aria-hidden />
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Program({ config }: { config: BotConfig }) {
  return (
    <div className="xd-program">
      <h3>{D.confirmStake(stockName(config.code), amount(config.qty))}</h3>
      <StakePreview qty={config.qty} />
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

export function BotWizard({
  props,
  session,
  previous,
}: {
  props: DuelProps
  session: DuelSession
  previous?: DuelBot | null
}) {
  const prior = previous?.code === props.code ? previous : null
  const [step, setStep] = useState<Step>(0)
  const [layout, setLayout] = useState<Layout>(
    prior ? { votes: prior.votes, insider: prior.insider } : defaultLayout,
  )
  const [spare, setSpare] = useState<Layout>(prior?.alternate ?? spareLayout)
  const [useSpare, setUseSpare] = useState(!!prior?.alternate)
  const [mode, setMode] = useState<'loss' | 'even'>(prior?.alternateMode === 'even' ? 'even' : 'loss')
  const [qtyInput, setQtyInput] = useState(() => prior && Number.isSafeInteger(prior.qty) ? String(prior.qty) : '1')
  const [fields, setFields] = useState<Fields>(() => defaults(prior))
  const [confirm, setConfirm] = useState(false)
  const [publish, setPublish] = useState(true)
  const { code, snap } = props
  const action = chooseAction(props)
  const qty = natural(qtyInput)
  const held = sharesOf(snap, code)
  const config: BotConfig = {
    code,
    qty,
    publish,
    ...layout,
    ...(useSpare ? { alternate: spare, alternateMode: mode } : {}),
    lossLimit: parseLimit('lossLimit', fields.lossLimit),
    netLimit: parseLimit('netLimit', fields.netLimit),
    drawdownLimit: parseLimit('drawdownLimit', fields.drawdownLimit),
    streakLimit: natural(fields.streakLimit),
    roundLimit: natural(fields.roundLimit),
  }
  const check = stopError(config)
  const baseProblem = action?.hint ?? (session.data?.queue ? D.waitingManual : '')
  const stakeProblem = baseProblem || (qty > 0 ? stakeIssue(qty, held.available) : D.pickStake)
  const layoutProblem = !layoutValid(layout) ? D.needVotesLeft(votesLeft(layout)) : ''
  const spareProblem = useSpare
    ? !layoutValid(spare)
      ? D.spareNeedVotes
      : !different(layout, spare)
        ? D.spareSame
        : ''
    : ''
  const limitProblem =
    check === 'invalid' ? D.limitInvalid : check === 'none' ? D.noLimit : check === 'small' ? D.limitOverStake : ''
  const stepProblems = [stakeProblem, layoutProblem, spareProblem, limitProblem]
  const stepIssue = stepProblems[step]
  const issue = stepProblems.find(Boolean) ?? ''
  const canStart = !action && session.ready && !session.data?.queue && !issue
  const stepLabels = [D.stepStake, D.stepMain, D.stepSpare, D.stepLimits]
  const lossLimit = parseLimit('lossLimit', fields.lossLimit)
  const roundLimit = parseLimit('roundLimit', fields.roundLimit)
  const start = () => {
    if (!canStart) return
    setConfirm(false)
    void session.submit({ path: '/duel/bot', body: { action: 'start', ...config } })
  }
  const goNext = () => {
    if (stepIssue || step === 3) return
    setStep((step + 1) as Step)
  }
  return (
    <div className="xd-wizard">
      <ol className="xd-steps" aria-label={D.wizardIntro}>
        {stepLabels.map((label, index) => {
          const active = index === step
          const done = index < step
          const content = (
            <>
              <span aria-hidden>{index + 1}</span>
              <b>{label}</b>
            </>
          )
          return (
            <li
              key={label}
              className={active ? 'is-current' : done ? 'is-done' : ''}
              aria-current={active ? 'step' : undefined}
            >
              {done ? (
                <button type="button" className="xd-step-btn" onClick={() => setStep(index as Step)}>
                  {content}
                </button>
              ) : (
                <span className="xd-step-btn">{content}</span>
              )}
            </li>
          )
        })}
      </ol>
      <div className="xd-wizard-head">
        <span className="xd-small">{D.wizardStep(step + 1, 4)}</span>
        <span className="xd-small">{D.wizardIntro}</span>
      </div>
      <section className="xd-panel xd-wizard-panel">
        {step === 0 && (
          <>
            <h3>{D.stepStake}</h3>
            {publish && <p className="xd-lead">{D.stakeLead}</p>}
            <label className="xd-check">
              <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.currentTarget.checked)} />
              <span>{tr('ui.duelHall.033')}</span>
            </label>
            <p className="xd-small">{publish ? tr('ui.duelHall.034') : tr('ui.duelHall.035')}</p>
            <StockAndStake
              props={props}
              text={qtyInput}
              setText={setQtyInput}
              canEdit={!action && !session.data?.queue}
            />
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
            <StakePreview qty={qty} />
          </>
        )}
        {step === 1 && (
          <>
            <h3>{D.stepMain}</h3>
            <p className="xd-lead">{D.layoutLead}</p>
            <DuelBoard layout={layout} onChange={setLayout} />
          </>
        )}
        {step === 2 && (
          <>
            <h3>{D.stepSpare}</h3>
            <label className="xd-check xd-spare-toggle">
              <input type="checkbox" checked={useSpare} onChange={(e) => setUseSpare(e.target.checked)} />
              <span>
                <strong>{D.spareQuestion}</strong>
                <span className="xd-small">{D.spareLead}</span>
              </span>
            </label>
            {useSpare && (
              <>
                <div className="xd-choice-cards" role="radiogroup" aria-label={D.whenSwitch}>
                  {(
                    [
                      ['loss', D.switchLose, D.altLoseLead],
                      ['even', D.switchEven, D.altEvenLead],
                    ] as const
                  ).map(([value, title, note]) => (
                    <button
                      type="button"
                      key={value}
                      role="radio"
                      aria-checked={mode === value}
                      className={'xd-choice' + (mode === value ? ' is-picked' : '')}
                      onClick={() => setMode(value)}
                    >
                      <strong>{title}</strong>
                      <span>{note}</span>
                    </button>
                  ))}
                </div>
                <h3>{D.altBoard}</h3>
                <DuelBoard layout={spare} onChange={setSpare} />
              </>
            )}
          </>
        )}
        {step === 3 && (
          <>
            <h3>{D.stepLimits}</h3>
            <p className="xd-lead">{D.limitsLead}</p>
            <div className="xd-preset-row" role="group" aria-label={D.limitPresets}>
              {(
                [
                  [0, D.presetCalm],
                  [1, D.presetNormal],
                  [2, D.presetLong],
                ] as const
              ).map(([index, label]) => (
                <button
                  type="button"
                  key={label}
                  className="xd-chip"
                  onClick={() => setFields(presetFields(qty, index))}
                >
                  {label}
                </button>
              ))}
            </div>
            <LimitCards fields={fields} change={setFields} />
            <div className="xd-summary-card">
              <strong>{D.setupSummary}</strong>
              <ul>
                {qty > 0 && <li>{D.perRound(amount(qty))}</li>}
                {Number.isFinite(lossLimit) && lossLimit > 0 && <li>{D.maxLoss(amount(lossLimit))}</li>}
                {Number.isFinite(roundLimit) && roundLimit > 0 && (
                  <li>{D.maxRounds(amount(roundLimit))}</li>
                )}
              </ul>
              <p className="xd-small">{D.runNote}</p>
            </div>
          </>
        )}
      </section>
      {stepIssue && (
        <p className="xd-warn xd-step-warn" role="status">
          {stepIssue}
        </p>
      )}
      <footer className="xd-wizard-foot">
        {step > 0 && (
          <button type="button" className="xd-button" onClick={() => setStep((step - 1) as Step)}>
            <ChevronLeft size={16} aria-hidden />
            {D.prev}
          </button>
        )}
        <span className="xd-spacer" />
        {step < 3 ? (
          <button type="button" className="xd-button xd-primary" disabled={!!stepIssue} onClick={goNext}>
            {D.forward}
            <ChevronRight size={16} aria-hidden />
          </button>
        ) : (
          <button
            type="button"
            className="xd-button xd-primary"
            disabled={!canStart}
            onClick={() => setConfirm(true)}
          >
            <ShieldCheck size={16} aria-hidden />
            {D.checkStart}
          </button>
        )}
      </footer>
      {step === 3 && !stepIssue && !canStart && (
        <p className="xd-small" role="status">
          {session.busy ? D.sending : session.problem || D.refreshing}
        </p>
      )}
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
          <p>{publish ? tr('ui.duelHall.034') : tr('ui.duelHall.035')}</p>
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
      <section className="xd-panel xd-run-score">
        <div className="xd-line">
          <h3>{bot.enabled ? D.botStats : D.lastRun}</h3>
          <span className={bot.enabled ? 'xd-good' : 'xd-warn'}>{bot.enabled ? D.botActive : D.botStopped}</span>
        </div>
        <p>{D.runSince(shortTime(bot.startedAt))}</p>
        {bot.enabled && <p className="xd-small">{bot.challenge
          ? tr('ui.duelHall.036', { p1: amount(bot.qty) })
          : tr('ui.duelHall.035')}</p>}
        <strong className={bot.net < 0 ? 'xd-danger xd-run-net' : 'xd-good xd-run-net'}>
          {bot.net > 0 ? D.botWon(amount(bot.net)) : bot.net < 0 ? D.botLost(amount(-bot.net)) : D.noChanges}
        </strong>
        <div className="xd-line">
          <span>{D.record(bot.wins, bot.draws, bot.losses)}</span>
          <span>{D.roundsDone(amount(bot.rounds))}</span>
        </div>
        <div className="xd-line">
          <span>{D.fromPeak}</span>
          <strong>{D.shares(amount(bot.peak))}</strong>
        </div>
        {bot.reason && (
          <p className="xd-warn xd-reason" role="status">
            {bot.reason}
          </p>
        )}
        {bot.enabled ? (
          <>
            <div className="xd-line">
              <span>{D.nextGame}</span>
              <strong>{remaining > 0 ? D.next(elapsed(remaining)) : D.botReady}</strong>
            </div>
            <p className="xd-small">{D.runNote}</p>
            <button
              type="button"
              className="xd-button xd-stop"
              disabled={!session.ready}
              onClick={() => setStop(true)}
            >
              {session.busy ? D.stopping : D.stop}
            </button>
          </>
        ) : (
          <p className="xd-small">{D.runEnded}</p>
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
  const [manage, setManage] = useState(false)
  const hall = props.ipoPhase === 'listed' && !props.guest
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
          {hall && (
            <button type="button" className="xd-button" onClick={() => setManage(!manage)}>
              {manage ? tr('ui.duelHall.018') : tr('ui.duelHall.037')}
            </button>
          )}
          <ProfileButton {...props} />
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
      {hall && !manage && (
        <div className="xd-bot-scroll">
          <DuelHall key={props.code} props={props} session={session} onConfigure={() => setManage(true)} />
        </div>
      )}
      <div className="xd-bot-scroll" hidden={hall && !manage}>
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
            <BotWizard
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
            <p>{D.stakeFrozenNote}</p>
            <p>{D.runRules}</p>
            <p>{D.limitExample}</p>
            <strong>{D.limits}</strong>
            <p>{D.stopHint}</p>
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
