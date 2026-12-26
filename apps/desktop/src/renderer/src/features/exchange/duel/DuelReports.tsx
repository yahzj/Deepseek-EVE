import { ChevronRight, History, ScanEye, Trophy } from 'lucide-react'
import './duelReveal.css'
import { amount, shortTime } from '../format'
import { stockName } from '../texts'
import { seatName } from './DuelBoard'
import { moveInsider, reportDelta, reportQuantity, score, seats, summarizeReports } from './duelModel'
import { D } from './duelText'
import type { DuelReport, Seat } from './duelTypes'

const tone = (delta: number) => (delta > 0 ? 'xd-good' : delta < 0 ? 'xd-danger' : '')
const kind = (report: DuelReport) => (report.opponent === 'bot' ? D.robot : D.human)
const earned = (n: number) => (n > 0 ? D.winQty(amount(n)) : n < 0 ? D.loseQty(amount(-n)) : D.drawQty)

function why(report: DuelReport) {
  const { mine, theirs } = report
  const insider = seats.find((i) => mine.votes[i] === theirs.votes[i] && report.seats[i] !== 0)
  if (insider !== undefined) {
    const get = mine.insider === insider ? D.tiebreakMine : D.tiebreakTheirs
    return get(seatName(insider), mine.votes[insider])
  }
  const result = Math.sign(report.delta)
  const awarded = seats.filter((i) => report.seats[i] === result)
  if (awarded.length >= 2 && result)
    return (result > 0 ? D.plainWin : D.plainLose)(seatName(awarded[0]), seatName(awarded[1]))
  if (!awarded.length) return D.plainDraw
  const tied = awarded[0]
  return mine.insider === tied && theirs.insider === tied ? D.both(seatName(tied)) : D.none(seatName(tied))
}

export function ReportDetail({
  report,
  step = 4,
  animate = false,
}: {
  report: DuelReport
  step?: number
  animate?: boolean
}) {
  const done = step >= 4
  const { mine, theirs } = score(report.seats)
  const alternate = moveInsider(report)
  const delta = reportDelta(report)
  return (
    <article className={'xd-details' + (animate ? ' xd-live' : '') + (done ? ' xd-done' : '')}>
      <div className="xd-line" role="status">
        {done ? (
          <strong className={'xd-payout ' + tone(delta)}>{earned(delta)}</strong>
        ) : (
          <strong className="xd-payout">{step < 3 ? D.revealing(step + 1) : D.reveal}</strong>
        )}
        <span>{shortTime(report.ts)}</span>
      </div>
      <div>{D.duelSummary(stockName(report.code), report.name || kind(report), amount(reportQuantity(report)))}</div>
      <div className="xd-combatants">
        <span>
          {D.mine} · {report.auto ? D.auto : D.normal}
        </span>
        <strong>{done ? D.score(mine, theirs) : '···'}</strong>
        <span>
          {D.theirs} · {kind(report)}
        </span>
      </div>
      <div className="xd-faceoff">
        {seats.map((i) =>
          i < step ? (
            <ReportSeat key={i} report={report} i={i} />
          ) : (
            <div aria-hidden="true" className={'xd-lane xd-sealed' + (i === step ? ' is-opening' : '')} key={i}>
              <div>
                <i />
              </div>
              <div>
                <b>{seatName(i)}</b>
                <span>···</span>
              </div>
              <div>
                <i />
              </div>
            </div>
          ),
        )}
      </div>
      {done ? (
        <div className="xd-reading">
          <strong>{why(report)}</strong>
          {alternate && (
            <p>{alternate.result > 0 ? D.swing(seatName(alternate.seat)) : D.saveDraw(seatName(alternate.seat))}</p>
          )}
          {!alternate && <p>{D.opponentMove(seatName(report.theirs.insider))}</p>}
        </div>
      ) : (
        <div className="xd-reveal-track" aria-hidden="true">
          {seats.map((i) => (
            <i key={i} className={i < step ? 'is-lit' : ''} />
          ))}
        </div>
      )}
    </article>
  )
}

function ReportSeat({ report, i }: { report: DuelReport; i: Seat }) {
  const result = report.seats[i]
  return (
    <div className={'xd-lane ' + (result === 0 ? 'is-neutral' : result > 0 ? 'is-mine' : 'is-theirs')}>
      <div>
        <strong>{D.count(report.mine.votes[i])}</strong>
        {i === report.mine.insider && (
          <span>
            <ScanEye size={14} aria-hidden />
            {D.insider}
          </span>
        )}
      </div>
      <div>
        <b>{seatName(i)}</b>
        <span className={tone(result)}>{result > 0 ? D.mine : result < 0 ? D.theirs : D.unclaimed}</span>
      </div>
      <div>
        <strong>{D.count(report.theirs.votes[i])}</strong>
        {i === report.theirs.insider && (
          <span>
            <ScanEye size={14} aria-hidden />
            {D.insider}
          </span>
        )}
      </div>
    </div>
  )
}

export function ReportList({
  reports: history,
  open,
  code,
  short,
  bot,
}: {
  reports: DuelReport[]
  code: string
  open: (report: DuelReport) => void
  short?: boolean
  bot?: boolean
}) {
  const { reports, wins, draws, losses, net, helped, locations, frequent, opportunities } = summarizeReports(
    history,
    code,
  )
  if (!reports.length)
    return (
      <div className="xd-empty">
        <History size={26} aria-hidden />
        <b>{bot ? D.botNoResults : D.reportEmpty}</b>
        {!bot && <span>{D.reportHint}</span>}
      </div>
    )
  const placement =
    reports.length < 3
      ? D.recapSmall
      : frequent === null
        ? D.recapSame
        : D.recapBig(seatName(frequent), reports.length, locations[frequent])
  const details = D.recapPositions(...locations)
  return (
    <div className={'xd-records' + (short ? ' is-short' : '')}>
      <div className="xd-stats">
        <strong>{D.recapName(stockName(code), reports.length)}</strong>
        <div className="xd-line">
          <b>{D.record(wins, draws, losses)}</b>
          <span>
            {D.recapNet}{' '}
            <strong className={tone(net)}>
              {net > 0 ? '+' : ''}
              {D.shares(amount(net))}
            </strong>
          </span>
        </div>
        <div className="xd-streak" aria-hidden>
          {[...reports].reverse().map((r) => (
            <i key={r.id} className={tone(r.delta)} />
          ))}
        </div>
      </div>
      <div className="xd-notes">
        <span title={short && reports.length >= 3 ? details : undefined}>{placement}</span>
        {!short && reports.length >= 3 && <b>{details}</b>}
        {helped > 0 && <span>{D.recapCount(helped)}</span>}
        {opportunities.length > 0 && (
          <>
            {!short && <span>{D.recapReplay(opportunities.length)}</span>}
            <button type="button" className="xd-link" onClick={() => open(opportunities[0])}>
              {D.recapWhatIf}
              <ChevronRight size={13} aria-hidden />
            </button>
          </>
        )}
        {!short && <span>{D.recapNote}</span>}
      </div>
      {reports.slice(0, short ? 3 : undefined).map((r) => {
        const delta = reportDelta(r)
        return (
          <button type="button" key={r.id} onClick={() => open(r)} className="xd-record">
            <span className={'xd-emblem ' + tone(delta)}>
              {delta > 0 && <Trophy size={13} aria-hidden />}
              {delta > 0 ? D.won : delta < 0 ? D.lost : D.draw}
            </span>
            <span className="xd-record-title">
              <span>
                <b>{stockName(r.code)}</b>
                <strong className={tone(delta)}>
                  {delta > 0 ? '+' : ''}
                  {D.shares(amount(delta))}
                </strong>
              </span>
              <span>
                <span>{r.auto ? D.auto : D.normal}</span>
                <time>{shortTime(r.ts)}</time>
              </span>
            </span>
            <ChevronRight size={13} aria-hidden />
          </button>
        )
      })}
    </div>
  )
}
