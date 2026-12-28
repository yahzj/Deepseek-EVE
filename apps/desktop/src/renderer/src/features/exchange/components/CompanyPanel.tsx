import { useEffect, useState } from 'react'
import { tr } from '../../../i18n/locale'
import type { CompanyInfo, CompanyReport, CompanyWeek, ExchangeClient, StockQuote } from '../client'
import { money } from '../format'
import { T } from '../texts'

export function reportPeriod(weekKey: string): string {
  const start = new Date(weekKey + 'T00:00:00Z')
  if (!Number.isFinite(start.getTime()) || start.toISOString().slice(0, 10) !== weekKey) {
    return tr('ui.stockReports.009')
  }
  const end = new Date(start)
  end.setUTCDate(start.getUTCDate() + 6)
  return tr('ui.stockReports.008', { p1: weekKey, p2: end.toISOString().slice(0, 10) })
}

function Figures({
  revenue,
  cost,
  gross,
  trades,
  labels,
}: {
  revenue: number
  cost: number
  gross: number
  trades: number
  labels: { revenue: string; cost: string; gross: string }
}) {
  return (
    <dl className="xr-values">
      <div>
        <dt>{labels.revenue}</dt>
        <dd>{money(revenue)}</dd>
      </div>
      <div>
        <dt>{labels.cost}</dt>
        <dd>{money(cost)}</dd>
      </div>
      <div>
        <dt>{labels.gross}</dt>
        <dd className={gross > 0 ? 'xr-positive' : gross < 0 ? 'xr-negative' : ''}>{money(gross)}</dd>
      </div>
      <div>
        <dt>{tr('ui.stockReports.006')}</dt>
        <dd>{tr('ui.stockReports.007', { p1: money(trades) })}</dd>
      </div>
    </dl>
  )
}

function WeekFigures({ week }: { week: CompanyWeek }) {
  return (
    <section className="xr-week" aria-label={tr('ui.stockReports.054')}>
      <header className="xr-subhead">
        <strong>{tr('ui.stockReports.054')}</strong>
        <span className="xr-tag">{tr('ui.stockReports.055')}</span>
      </header>
      <Figures
        revenue={week.revenue}
        cost={week.cost}
        gross={week.gross}
        trades={week.trades}
        labels={{
          revenue: tr('ui.stockReports.059'),
          cost: tr('ui.stockReports.060'),
          gross: tr('ui.stockReports.061'),
        }}
      />
      <p className="xr-note">{tr('ui.stockReports.056')}</p>
    </section>
  )
}

function ReportFigures({ report }: { report: CompanyReport }) {
  return (
    <section className="xr-settled" aria-label={tr('ui.stockReports.063')}>
      <header className="xr-subhead">
        <strong>{tr('ui.stockReports.063')}</strong>
        <span>{reportPeriod(report.weekKey)}</span>
      </header>
      <Figures
        revenue={report.revenue}
        cost={report.cost}
        gross={report.gross}
        trades={report.trades}
        labels={{
          revenue: tr('ui.stockReports.003'),
          cost: tr('ui.stockReports.004'),
          gross: tr('ui.stockReports.005'),
        }}
      />
    </section>
  )
}

export function CompanyRow({ company, price }: { company: CompanyInfo; price?: number }) {
  const report = company.lastReport
  const week = company.week
  return (
    <article className="xr-company">
      <header className="xr-summary">
        <h4>
          {company.name}{' '}
          <span>
            {company.company} · {company.sector}
          </span>
        </h4>
        {price !== undefined && Number.isFinite(price) && price > 0 && (
          <span className="xr-price">
            {tr('ui.stockReports.058')}
            <strong className="ex-num">{money(price)}</strong>
          </span>
        )}
      </header>
      {week && <WeekFigures week={week} />}
      {report && <ReportFigures report={report} />}
      {!week && !report && (
        <div className="xr-empty">
          <p>{tr('ui.stockReports.010')}</p>
          <p className="xr-note">{tr('ui.stockReports.057')}</p>
        </div>
      )}
    </article>
  )
}

export function CompanyPanel({
  client,
  stocks,
}: {
  client: ExchangeClient
  stocks?: readonly StockQuote[]
}) {
  const [companies, setCompanies] = useState<CompanyInfo[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    let busy = false
    const pull = async (): Promise<void> => {
      if (!alive || busy) return
      busy = true
      setLoading(true)
      try {
        const rows = await client.getCompanies?.()
        if (!alive) return
        setCompanies(rows ?? [])
        setFailed(false)
      } catch {
        if (alive) setFailed(true)
      } finally {
        busy = false
        if (alive) setLoading(false)
      }
    }
    void pull()
    const timer = window.setInterval(() => {
      if (!document.hidden) void pull()
    }, 30_000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [client, attempt])

  const priceOf = (code: string) => stocks?.find((stock) => stock.code === code)?.price
  return (
    <section className="ex-company-panel xr-panel" aria-label={T.companyTitle} aria-busy={loading}>
      <div className="xr-summary">
        <h3>{T.companyTitle}</h3>
        <button
          type="button"
          className="pvs-btn"
          disabled={loading || !client.getCompanies}
          onClick={() => setAttempt((value) => value + 1)}
        >
          {loading ? tr('ui.stockReports.016') : tr('ui.stockReports.002')}
        </button>
      </div>
      {failed && (
        <p role="alert" className="xr-warning">
          {companies?.length ? tr('ui.stockReports.012') : T.companyLoadFailed}
        </p>
      )}
      {companies === null ? (
        !failed && <p role="status">{tr('ui.stockReports.001')}</p>
      ) : companies.length === 0 ? (
        <p role="status">{tr('ui.stockReports.011')}</p>
      ) : (
        <>
          <div className="xr-about">
            <p>{T.companyHint}</p>
            <p>{tr('ui.stockReports.056')}</p>
            <p>
              {tr('ui.stockReports.013')} {tr('ui.stockReports.014')}
            </p>
          </div>
          <div className="xr-reports">
            {companies.map((company) => (
              <CompanyRow key={company.company} company={company} price={priceOf(company.company)} />
            ))}
          </div>
        </>
      )}
    </section>
  )
}
